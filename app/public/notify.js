// And Then We Fight!: phone and computer notifications (Firebase Cloud Messaging).
// The site asks for permission and saves this device's push token at members/{uid}/push/{id}; what you want to hear
// about is members/{uid}/settings/notify { on, trades, messages, packs, pet, tz }. The senders are Cloud Functions
// (app/functions): a trade offered / answered, a message, your free packs at 8 a.m. your time, your partner Pokémon
// when it needs you (not at night). The service worker (sw.js) shows them when the site is closed.
'use strict';
const NOTIFY = {
	// the public half of the Web Push key pair (Firebase console → Project settings → Cloud Messaging → Web Push certificates)
	VAPID: 'BGyCB5zUHAeQ-V86QtJIEY8mg_OKY1BN_rPu3316e2eEZSSqLxOwUFeobSYPlXB3zrzFMsocpp4KzJsIQP2ADwM',
	KINDS: [['trades', '🤝 Trades', 'An offer for you, or an answer to yours'], ['messages', '💬 Messages', 'A new message while the chat isn\'t open'],
		['packs', '🎁 Free packs', 'Every morning at 8, when your free packs are waiting'], ['pet', '🐾 Partner Pokémon', 'When your partner needs you (never at night)'],
		['turns', '⚔ Your turn', 'A friend is waiting on your move in a match while the site is in the background']],
};
NOTIFY.supported = () => typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator && typeof firebase !== 'undefined' && !!firebase.messaging && !!NOTIFY.VAPID;
NOTIFY.me = () => (typeof ACCOUNT !== 'undefined' && ACCOUNT.profile ? ACCOUNT.profile.uid : null);
NOTIFY.prefsRef = () => ACCOUNT.db.doc(`members/${NOTIFY.me()}/settings/notify`);
NOTIFY.prefs = async () => { try { return { on: false, trades: true, messages: true, packs: true, pet: true, turns: true, ...((await NOTIFY.prefsRef().get()).data() || {}) }; } catch { return { on: false, trades: true, messages: true, packs: true, pet: true, turns: true }; } };
NOTIFY.tokenId = t => { let h = 7; for (const c of t) h = Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0; return 'd' + h.toString(36) + t.length; };
// turn it on for this device: permission, then the push token saved to the account
NOTIFY.enable = async () => {
	if (!NOTIFY.supported()) throw new Error('This browser can\'t show notifications from the site.');
	const perm = await Notification.requestPermission();
	if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Notifications are blocked for this site. Allow them in the browser\'s site settings, then try again.' : 'Notifications weren\'t allowed.');
	const reg = await navigator.serviceWorker.register('sw.js');
	const token = await firebase.messaging().getToken({ vapidKey: NOTIFY.VAPID, serviceWorkerRegistration: reg });
	if (!token) throw new Error('Couldn\'t get this device ready for notifications.');
	await ACCOUNT.db.doc(`members/${NOTIFY.me()}/push/${NOTIFY.tokenId(token)}`).set({ token, at: Date.now(), ua: navigator.userAgent.slice(0, 160) });
	try { localStorage.setItem('dr-push', token); } catch { /* private mode */ }
	return token;
};
NOTIFY.disableHere = async () => {
	let token = null; try { token = localStorage.getItem('dr-push'); } catch { /* */ }
	if (token) { await ACCOUNT.db.doc(`members/${NOTIFY.me()}/push/${NOTIFY.tokenId(token)}`).delete().catch(() => {}); try { await firebase.messaging().deleteToken(); } catch { /* */ } }
	try { localStorage.removeItem('dr-push'); } catch { /* */ }
};
NOTIFY.hereOn = () => { try { return !!localStorage.getItem('dr-push') && Notification.permission === 'granted'; } catch { return false; } };
// keep this device's token fresh (they change now and then) and the time zone right, on every visit
NOTIFY.start = async () => {
	if (!NOTIFY.me() || NOTIFY.started) return;
	NOTIFY.started = true;
	NOTIFY.route();
	if (!NOTIFY.supported()) return;
	const p = await NOTIFY.prefs(), tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
	if (p.on && p.tz !== tz) NOTIFY.prefsRef().set({ tz }, { merge: true }).catch(() => {});
	if (NOTIFY.hereOn()) NOTIFY.enable().catch(e => console.warn('push refresh', e));
	// with the site open, show it as a little note instead (and not at all for the chat you're reading)
	try {
		firebase.messaging().onMessage(m => {
			const d = m.data || {};
			if (d.kind === 'message' && typeof CHAT !== 'undefined' && CHAT.view && CHAT.view.pair === d.pair) return;
			if (d.kind === 'message') return; // (the chat already shows its own note and sound)
			toast(`${d.title || ''}${d.body ? `: ${d.body}` : ''}`);
		});
	} catch (e) { console.warn('push foreground', e); }
};

// a tapped notification opens the right screen: #trades, #packs, #chat-<uid>, #pet
NOTIFY.route = () => {
	const h = location.hash.slice(1);
	if (!h || !NOTIFY.me()) return;
	history.replaceState(null, '', location.pathname + location.search);
	setTimeout(() => {
		if (h === 'trades' && typeof TCG !== 'undefined') { TCG.view.tab = 'trades'; TCG.open('trades'); }
		else if (h === 'packs' && typeof TCG !== 'undefined') TCG.open('packs');
		else if (h.startsWith('chat-') && typeof CHAT !== 'undefined') CHAT.openWith(h.slice(5));
		else if (h === 'pet') { const b = document.getElementById('petBtn'); if (b) b.click(); }
	}, 600);
};
if (typeof window !== 'undefined') window.addEventListener('hashchange', NOTIFY.route);

// ---------- the settings dialog (profile → 🔔 Notifications) ----------
NOTIFY.dialog = async () => {
	const p = await NOTIFY.prefs(), e = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
	const box = document.createElement('div');
	box.className = 'modal';
	const draw = () => {
		const here = NOTIFY.hereOn(), ok = NOTIFY.supported();
		box.innerHTML = `<div class="panel modal-card notifm" role="dialog" aria-label="Notifications"><h2 style="margin:0 0 6px">🔔 Notifications</h2>
			${!ok ? `<div class="sub">${NOTIFY.VAPID ? 'This browser can\'t show notifications from the site. On a phone, install the site from Chrome (⋮ → Install app) and open it from its icon.' : 'Notifications are being set up. Check back soon.'}</div>`
			: `<div class="notifhere"><div><b>On this device</b><div class="note">${here ? 'On: this device gets notifications.' : 'Off. Turn it on for each phone or computer you use.'}</div></div>
				<button id="nHere" class="${here ? '' : 'primary'}">${here ? 'Turn off here' : 'Turn on'}</button></div>`}
			<div class="notifkinds">${NOTIFY.KINDS.map(([k, n, d]) => `<label class="notifkind"><input type="checkbox" data-nk="${k}" ${p[k] !== false ? 'checked' : ''}><span><b>${e(n)}</b><span class="note">${e(d)}</span></span></label>`).join('')}</div>
			<div class="note">Times are your own: free packs at 8 a.m., and your partner Pokémon stays quiet from 10 p.m. to 8 a.m.</div>
			<div class="center" style="padding-top:10px"><button id="nClose">Close</button></div></div>`;
		box.querySelector('#nClose').onclick = () => box.remove();
		box.querySelectorAll('[data-nk]').forEach(cb => cb.onchange = () => { p[cb.dataset.nk] = cb.checked; NOTIFY.prefsRef().set({ [cb.dataset.nk]: cb.checked }, { merge: true }).catch(() => toast("Couldn't save. Check your connection.")); });
		const h = box.querySelector('#nHere');
		if (h) h.onclick = async () => {
			h.disabled = true;
			try {
				if (NOTIFY.hereOn()) { await NOTIFY.disableHere(); toast('Notifications off on this device'); }
				else { await NOTIFY.enable(); p.on = true; await NOTIFY.prefsRef().set({ on: true, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }, { merge: true }); toast('🔔 Notifications on for this device'); }
			} catch (err) { toast(String(err.message || err)); }
			draw();
		};
	};
	draw();
	box.onclick = ev => { if (ev.target === box) box.remove(); };
	document.body.appendChild(box);
};

if (typeof document !== 'undefined') (function () {
	const css = document.createElement('style');
	css.textContent = `
.notifm { max-width: 420px; }
.notifhere { display: flex; align-items: center; gap: 12px; justify-content: space-between; padding: 10px; border-radius: 10px; background: var(--panel2); margin-bottom: 10px; }
.notifkinds { display: grid; gap: 6px; margin-bottom: 8px; }
.notifkind { display: flex; gap: 10px; align-items: flex-start; padding: 6px 4px; cursor: pointer; }
.notifkind input { margin-top: 4px; width: 18px; height: 18px; flex: none; }
.notifkind > span { display: flex; flex-direction: column; }
`;
	document.head.appendChild(css);
})();

// ---------- "your turn": a friend is waiting on your move ----------
// Friend matches run between the two pages directly, so the waiting player's page does this: when the match waits on
// the other player (their move, their ban, or the next game they haven't started) while their page is in the
// background or their connection dropped, it leaves a nudge (nudges/{id}) after 20 seconds, and the turnNudge function
// sends "⚔ Your move" to their devices (if they want turn alerts). One per wait, at most one every 3 minutes.
NOTIFY.turn = { key: '', since: 0, sent: 0, done: '' };
NOTIFY.waitingOnFriend = () => {
	if (typeof MODE === 'undefined' || (MODE !== 'host' && MODE !== 'guest') || typeof BT === 'undefined' || !BT.status) return null;
	const st = BT.status, me = MODE === 'host' ? 0 : 1, them = 1 - me;
	if (st.matchWinner === 0 || st.matchWinner === 1) return null;
	if (st.banPending && st.banPending.by === them) return 'ban';
	if (st.phase === 'waiting') return st.ready && st.ready[me] && !st.ready[them] ? 'start' : null;
	if (st.phase !== 'battle') return null;
	if (MODE === 'host') { const r = BT.req.p2, mine = BT.req.p1; return r && !r.wait && !BT.chosen.p2 && (!mine || mine.wait || BT.chosen.p1) ? 'move' : null; }
	const mine = BT.req.p2; return !mine || mine.wait || BT.chosen.p2 ? 'move' : null; // (the guest can't see the host's choice: it waits once its own is in)
};
setInterval(() => {
	const T = NOTIFY.turn, kind = NOTIFY.waitingOnFriend();
	const key = kind ? `${kind}:${BT.status.game}:${(BT.logs.p2 || []).length}` : '';
	const away = !!kind && typeof NET !== 'undefined' && (NET.friendHidden || NET.lost || !(NET.conn && NET.conn.open));
	if (key !== T.key) { T.key = key; T.since = Date.now(); }
	if (!away) { T.since = Date.now(); return; }
	if (Date.now() - T.since < 20000 || Date.now() - T.sent < 180000 || T.done === key) return;
	T.done = key; T.sent = Date.now();
	NOTIFY.nudge(kind);
}, 5000);
NOTIFY.nudge = kind => {
	const to = typeof NET !== 'undefined' && NET.friendUid, me = typeof ACCOUNT !== 'undefined' && ACCOUNT.profile;
	if (!to || !me || to === me.uid || !ACCOUNT.db) return;
	// only to the account that's really in the room with you (group.js: GROUP.peerOk)
	if (typeof GROUP !== 'undefined' && GROUP.peerOk && !GROUP.peerOkNow()) { GROUP.peerOk().then(ok => ok && NOTIFY.nudge(kind)).catch(() => {}); return; }
	ACCOUNT.db.collection('nudges').add({ to, from: me.uid, fromName: String(me.name || '').slice(0, 40), kind, at: firebase.firestore.FieldValue.serverTimestamp() })
		.catch(e => console.warn('nudge', e.code || e));
};
// tell the other player right away when this page goes into the background or comes back
document.addEventListener('visibilitychange', () => {
	if (typeof MODE === 'undefined' || (MODE !== 'host' && MODE !== 'guest') || typeof NET === 'undefined' || !NET.conn || !NET.conn.open) return;
	try { NET.conn.send({ type: 'vis', hid: document.hidden }); } catch {}
});
