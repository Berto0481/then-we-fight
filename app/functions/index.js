// And Then We Fight! notifications (Firebase Cloud Messaging), sent from here; the site side is app/public/notify.js.
//   members/{uid}/push/{id}            { token, at, ua }                  a device that wants notifications
//   members/{uid}/settings/notify      { on, trades, messages, packs, pet, tz }   what they want (written by the site)
//   members/{uid}/settings/notifyLog   { packsDay, petAt }                 what was sent (written here)
// Messages are data-only: the service worker (sw.js) shows them, a tap opens #trades / #packs / #chat-<uid> / #pet.
'use strict';
const { onDocumentCreated, onDocumentUpdated } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { setGlobalOptions, logger } = require('firebase-functions/v2');
const admin = require('firebase-admin');
admin.initializeApp();
const db = admin.firestore();
setGlobalOptions({ region: 'us-central1', maxInstances: 3, memory: '256MiB' });

const PACKS_HOUR = 8, QUIET_FROM = 22, QUIET_TO = 8, PET_GAP = 8 * 3600e3;
const clip = (s, n = 120) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const nameOf = async (uid, fallback) => { try { return ((await db.doc(`players/${uid}`).get()).data() || {}).name || fallback || 'A friend'; } catch { return fallback || 'A friend'; } };
const prefsOf = async uid => ({ on: false, trades: true, messages: true, packs: true, pet: true, ...((await db.doc(`members/${uid}/settings/notify`).get()).data() || {}) });

// send one notification to every device of a player who wants this kind; forget devices that are gone
async function send(uid, kind, msg, prefs) {
	const p = prefs || await prefsOf(uid);
	if (!p.on || p[kind] === false) return 0;
	const snap = await db.collection(`members/${uid}/push`).get();
	const docs = snap.docs.filter(d => d.get('token'));
	if (!docs.length) return 0;
	const data = { kind: msg.kind || kind, title: clip(msg.title, 80), body: clip(msg.body), url: msg.url || './', tag: msg.tag || kind };
	if (msg.pair) data.pair = msg.pair;
	const res = await admin.messaging().sendEachForMulticast({
		tokens: docs.map(d => d.get('token')), data,
		webpush: { headers: { Urgency: 'high', TTL: String(msg.ttl || 86400) } },
	});
	const gone = [];
	res.responses.forEach((r, k) => { const c = r.error && r.error.code; if (c && /registration-token-not-registered|invalid-registration-token|invalid-argument/.test(c)) gone.push(docs[k].ref.delete()); });
	await Promise.all(gone);
	return res.successCount;
}

// ---------- trades ----------
exports.tradeOffered = onDocumentCreated('trades/{id}', async ev => {
	const t = ev.data && ev.data.data();
	if (!t || t.status !== 'open') return;
	const from = t.fromName || await nameOf(t.from), g = (t.give || []).length, w = (t.want || []).length;
	await send(t.to, 'trades', { title: `🤝 ${from} sent you a trade`, body: `${plural(g, 'card')} for ${w ? plural(w, 'card') : 'nothing'} of yours. Tap to look.`, url: './#trades', tag: `trade-${ev.params.id}` });
});
exports.tradeAnswered = onDocumentUpdated('trades/{id}', async ev => {
	const a = ev.data.before.data(), b = ev.data.after.data();
	if (!a || !b || a.status !== 'open' || !['accepted', 'declined'].includes(b.status)) return;
	const to = b.toName || await nameOf(b.to);
	await send(b.from, 'trades', b.status === 'accepted'
		? { title: `🤝 ${to} accepted your trade`, body: `${plural((b.want || []).length, 'card')} on the way to your binder.`, url: './#trades', tag: `trade-${ev.params.id}` }
		: { title: `${to} declined your trade`, body: 'Your cards are back in your binder.', url: './#trades', tag: `trade-${ev.params.id}` });
});

// ---------- messages ----------
exports.messageSent = onDocumentCreated('dms/{pair}/msgs/{id}', async ev => {
	const m = ev.data && ev.data.data(), pair = ev.params.pair;
	if (!m || !m.from) return;
	const to = pair.split('_').find(u => u !== m.from);
	if (!to) return;
	const from = await nameOf(m.from);
	await send(to, 'messages', { title: `💬 ${from}`, body: m.text, url: `./#chat-${m.from}`, tag: `chat-${pair}`, pair, kind: 'message' });
});

// ---------- every hour: free packs at 8 a.m. their time, and the partner Pokémon when it needs them ----------
const { local, petStep, petNeed } = require('./logic');
exports.hourly = onSchedule({ schedule: '0 * * * *', timeZone: 'UTC' }, async () => {
	const now = Date.now(), members = await db.collection('members').listDocuments();
	let sent = 0, on = 0;
	for (const ref of members) {
		const uid = ref.id, doc = await db.doc(`members/${uid}/settings/notify`).get();
		if (!doc.exists || !doc.get('on')) continue;
		on++;
		const p = { on: false, trades: true, messages: true, packs: true, pet: true, ...doc.data() };
		const t = local(p.tz || 'America/Puerto_Rico', now);
		if (!t) continue;
		const logRef = db.doc(`members/${uid}/settings/notifyLog`), log = (await logRef.get()).data() || {};
		try {
			// 🎁 8 a.m.: their free packs, unless they've already been in today
			if (p.packs !== false && t.hour === PACKS_HOUR && log.packsDay !== t.day) {
				const st = (await db.doc(`members/${uid}/tcg/state`).get()).data() || {};
				if (st.freeDay !== t.day) {
					sent += await send(uid, 'packs', { title: '🎁 Your free packs are ready', body: `3 new free packs today${st.freeBank ? `, plus ${st.freeBank} saved` : ''}. Good morning!`, url: './#packs', tag: 'packs' }, p);
				}
				await logRef.set({ packsDay: t.day }, { merge: true });
			}
			// 🐾 the partner Pokémon: when it needs something, at most every 8 hours, never between 10 p.m. and 8 a.m.
			if (p.pet !== false && t.hour >= QUIET_TO && t.hour < QUIET_FROM && now - (log.petAt || 0) > PET_GAP) {
				const look = (await db.doc(`players/${uid}`).get()).data() || {};
				if (look.pet && look.fav && look.pet.s === look.fav.s && look.pet.t) {
					const need = petNeed(petStep(look.pet, now));
					if (need) {
						sent += await send(uid, 'pet', { title: `🐾 ${look.fav.n || 'Your partner'} ${need}`, body: 'It misses you. Come say hi!', url: './#pet', tag: 'pet', ttl: 4 * 3600 }, p);
						await logRef.set({ petAt: now }, { merge: true });
					}
				}
			}
		} catch (e) { logger.warn('hourly', uid, e); }
	}
	logger.info('hourly done', { players: on, sent });
});
