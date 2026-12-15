// And Then We Fight: direct messages between two players (Dec 2026).
// Saved in Firestore so they survive refreshes and sign-outs; everything is kept.
//   dms/{uidA_uidB}        (the two account ids, sorted): users, names, last { from, text, at }, updated, read { uid: when they last read }
//   dms/{uidA_uidB}/msgs/* : from, text, at (server time)
// Only the two players can read a conversation. "Report" sends its latest messages to the admin's Reports.
'use strict';
const CHAT = {
	MAX: 1000,         // characters a message
	PAGE: 60,          // messages loaded at a time ("Show older" loads more)
	list: [],          // my conversations (dm docs)
	view: null,        // the open panel: { mode: 'list' } or { mode: 'thread', uid, name, pair, limit, msgs }
};
CHAT.me = () => (typeof ACCOUNT !== 'undefined' && ACCOUNT.profile ? ACCOUNT.profile.uid : null);
CHAT.on = () => typeof GROUP !== 'undefined' && GROUP.on();
CHAT.pairOf = (a, b) => [a, b].sort().join('_');
CHAT.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
CHAT.nameOf = (uid, fallback) => (typeof GROUP !== 'undefined' && GROUP.currentName ? GROUP.currentName(fallback, uid) : fallback) || 'Player';
CHAT.ms = t => !t ? Date.now() : typeof t === 'number' ? t : t.toMillis ? t.toMillis() : Date.now();
CHAT.unreadIn = d => { const me = CHAT.me(); return !!(d.last && d.last.from !== me && (d.updated || 0) > ((d.read || {})[me] || 0)); };
CHAT.unread = () => CHAT.list.filter(CHAT.unreadIn).length;

// ---------- start: the header button and the live list of my conversations ----------
CHAT.start = () => {
	if (!CHAT.on() || CHAT.started) return;
	CHAT.started = true;
	if (!document.getElementById('chatBtn')) {
		const b = document.createElement('button');
		b.id = 'chatBtn'; b.className = 'acctbtn chatbtn'; b.title = 'Messages';
		b.innerHTML = '💬<span class="chatlbl"> Messages</span><b class="chatbadge" hidden></b>';
		b.onclick = () => CHAT.toggle();
		const anchor = document.getElementById('groupBtn') || document.getElementById('acctBtn') || document.getElementById('themeBtn');
		if (anchor) anchor.parentNode.insertBefore(b, anchor);
	}
	let first = true;
	CHAT.unwatch = ACCOUNT.db.collection('dms').where('users', 'array-contains', CHAT.me()).onSnapshot(s => {
		const before = new Map(CHAT.list.map(d => [d.pair, d.updated || 0]));
		CHAT.list = s.docs.map(d => ({ pair: d.id, ...d.data() })).sort((a, b) => (b.updated || 0) - (a.updated || 0));
		// a new message from someone else, not the conversation you're reading: a sound and a note
		if (!first) for (const d of CHAT.list) {
			if ((d.updated || 0) > (before.get(d.pair) || 0) && CHAT.unreadIn(d) && !CHAT.reading(d.pair)) {
				CHAT.ding();
				const other = d.users.find(u => u !== CHAT.me());
				if (!CHAT.view) toast(`💬 ${CHAT.nameOf(other, (d.names || {})[other])}: ${d.last.text}`);
			}
		}
		first = false;
		CHAT.badge();
		if (CHAT.view && CHAT.view.mode === 'list') CHAT.draw();
		if (CHAT.view && CHAT.view.mode === 'thread') CHAT.drawSeen();
	}, e => console.warn('chat list', e.code || e));
};
CHAT.reading = pair => !!(CHAT.view && CHAT.view.mode === 'thread' && CHAT.view.pair === pair && document.visibilityState === 'visible');
CHAT.badge = () => {
	const n = CHAT.unread(), b = document.querySelector('#chatBtn .chatbadge');
	if (b) { b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n); }
	const btn = document.getElementById('chatBtn');
	if (btn) btn.title = n ? `Messages: ${n} unread` : 'Messages';
};
// a soft two-note blip, at the sound-effects volume
CHAT.ding = () => {
	try {
		const g = typeof VOL !== 'undefined' ? VOL.gain('fx') : 0.5;
		if (!g) return;
		const ac = CHAT.ac || (CHAT.ac = new (window.AudioContext || window.webkitAudioContext)());
		[[880, 0], [1320, 0.09]].forEach(([f, d]) => {
			const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + d;
			o.type = 'sine'; o.frequency.value = f;
			v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(0.12 * g, t + 0.01); v.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
			o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.2);
		});
	} catch { /* no audio */ }
};

// ---------- the panel ----------
CHAT.toggle = () => { if (CHAT.view) CHAT.close(); else { CHAT.view = { mode: 'list' }; CHAT.draw(); } };
CHAT.close = () => {
	if (CHAT.msgUnsub) { CHAT.msgUnsub(); CHAT.msgUnsub = null; }
	CHAT.view = null;
	const p = document.getElementById('chatPanel');
	if (p) p.remove();
};
CHAT.panel = () => {
	let p = document.getElementById('chatPanel');
	if (!p) {
		p = document.createElement('section');
		p.id = 'chatPanel'; p.className = 'chatpanel panel'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Messages');
		document.body.appendChild(p);
	}
	return p;
};
// open a conversation with someone (from their profile, or the list)
CHAT.openWith = (uid, name) => {
	if (!CHAT.on() || !uid || uid === CHAT.me()) return;
	if (CHAT.msgUnsub) { CHAT.msgUnsub(); CHAT.msgUnsub = null; }
	const pair = CHAT.pairOf(CHAT.me(), uid);
	CHAT.view = { mode: 'thread', uid, name: CHAT.nameOf(uid, name), pair, limit: CHAT.PAGE, msgs: null };
	CHAT.draw();
	CHAT.listen();
};
CHAT.listen = () => {
	const v = CHAT.view;
	if (CHAT.msgUnsub) CHAT.msgUnsub();
	CHAT.msgUnsub = ACCOUNT.db.collection(`dms/${v.pair}/msgs`).orderBy('at').limitToLast(v.limit).onSnapshot(s => {
		if (CHAT.view !== v) return;
		v.msgs = s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
		v.more = s.size >= v.limit;
		CHAT.drawMsgs();
		CHAT.markRead();
	}, e => { console.warn('chat msgs', e.code || e); if (CHAT.view === v) { v.msgs = []; v.err = true; CHAT.drawMsgs(); } });
};
CHAT.markRead = () => {
	const v = CHAT.view, d = v && CHAT.list.find(x => x.pair === v.pair);
	if (!d || !CHAT.unreadIn(d) || document.visibilityState !== 'visible') return;
	const me = CHAT.me();
	d.read = { ...(d.read || {}), [me]: Date.now() }; CHAT.badge();
	ACCOUNT.db.doc(`dms/${v.pair}`).update({ [`read.${me}`]: Date.now() }).catch(e => console.warn('chat read', e.code || e));
};
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (CHAT.view && CHAT.view.mode === 'thread') CHAT.markRead(); });

CHAT.draw = () => {
	const v = CHAT.view; if (!v) return;
	const p = CHAT.panel(), e = CHAT.esc, me = CHAT.me();
	if (v.mode === 'list') {
		const players = (typeof GROUP !== 'undefined' ? GROUP.players || [] : []).filter(x => x.uid !== me && !CHAT.list.some(d => d.users.includes(x.uid)))
			.sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
		const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };
		const row = d => { const o = d.users.find(u => u !== me), un = CHAT.unreadIn(d);
			return `<button class="chatrow ${un ? 'unread' : ''}" data-chatwith="${e(o)}" data-chatname="${e((d.names || {})[o] || '')}">${typeof GROUP !== 'undefined' ? GROUP.favHTML(o, 'chatfav') : ''}
				<span class="chatwho"><b>${e(CHAT.nameOf(o, (d.names || {})[o]))}</b><span class="chatlast">${d.last ? `${d.last.from === me ? 'You: ' : ''}${e(d.last.text)}` : ''}</span></span>
				<span class="chatwhen">${d.updated ? ago(d.updated) : ''}${un ? '<i class="chatdot" aria-label="unread"></i>' : ''}</span></button>`; };
		p.innerHTML = `<header class="chathead"><h3>💬 Messages</h3><button class="chatx" data-chatclose aria-label="Close messages">✕</button></header>
			<div class="chatbody">
				${CHAT.list.length ? CHAT.list.map(row).join('') : '<div class="note chatempty">No conversations yet. Pick someone below, or tap 💬 Message on a profile.</div>'}
				${players.length ? `<div class="chatsub">Start a chat</div>${players.map(x => `<button class="chatrow" data-chatwith="${e(x.uid)}" data-chatname="${e(x.name)}">${GROUP.favHTML(x.uid, 'chatfav')}<span class="chatwho"><b>${e(x.name)}</b></span></button>`).join('')}` : ''}
			</div>`;
	} else {
		p.innerHTML = `<header class="chathead"><button class="chatback" data-chatback aria-label="All conversations">‹</button>
				<button class="chattitle" data-chatprofile="${e(v.uid)}" title="See ${e(v.name)}'s profile">${typeof GROUP !== 'undefined' ? GROUP.favHTML(v.uid, 'chatfav') : ''}<h3>${e(v.name)}</h3></button>
				<button class="chatrep" data-chatreport title="Send this conversation to the admin">Report</button>
				<button class="chatx" data-chatclose aria-label="Close messages">✕</button></header>
			<div class="chatmsgs" aria-live="polite"><div class="note chatempty">Loading…</div></div>
			<form class="chatform"><textarea rows="1" maxlength="${CHAT.MAX}" placeholder="Message ${e(v.name)}" aria-label="Message ${e(v.name)}"></textarea><button class="primary" type="submit">Send</button></form>`;
		const ta = p.querySelector('textarea'), form = p.querySelector('form');
		const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px'; };
		ta.oninput = grow;
		ta.onkeydown = ev => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); form.requestSubmit(); } };
		form.onsubmit = ev => { ev.preventDefault(); const t = ta.value.trim(); if (!t) return; ta.value = ''; grow(); CHAT.send(t); ta.focus(); };
		if (v.msgs) CHAT.drawMsgs();
		if (matchMedia('(pointer: fine)').matches) setTimeout(() => ta.focus(), 30);
	}
	p.querySelectorAll('[data-chatclose]').forEach(b => b.onclick = CHAT.close);
	p.querySelectorAll('[data-chatwith]').forEach(b => b.onclick = () => CHAT.openWith(b.dataset.chatwith, b.dataset.chatname));
	const back = p.querySelector('[data-chatback]');
	if (back) back.onclick = () => { if (CHAT.msgUnsub) { CHAT.msgUnsub(); CHAT.msgUnsub = null; } CHAT.view = { mode: 'list' }; CHAT.draw(); };
	const prof = p.querySelector('[data-chatprofile]');
	if (prof) prof.onclick = () => GROUP.openProfile(prof.dataset.chatprofile);
	const rep = p.querySelector('[data-chatreport]');
	if (rep) rep.onclick = () => CHAT.report();
};
CHAT.drawMsgs = () => {
	const v = CHAT.view, box = v && document.querySelector('#chatPanel .chatmsgs');
	if (!box || !v.msgs) return;
	const e = CHAT.esc, me = CHAT.me();
	const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60, firstFill = !box.dataset.filled;
	const day = t => new Date(t).toDateString();
	let lastDay = '';
	const html = v.msgs.map(m => {
		const t = CHAT.ms(m.at), d = day(t), sep = d !== lastDay ? `<div class="chatday">${e(new Date(t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }))}</div>` : '';
		lastDay = d;
		return `${sep}<div class="chatmsg ${m.from === me ? 'mine' : 'theirs'}" data-at="${t}"><p>${e(m.text)}</p><time>${e(new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}</time></div>`;
	}).join('');
	box.innerHTML = (v.more ? '<button class="chatolder" data-chatolder>Show older messages</button>' : '')
		+ (html || `<div class="note chatempty">${v.err ? "Couldn't load these messages. Check your connection." : `Say hi to ${e(v.name)}! Messages are saved, and only the two of you can read them.`}</div>`)
		+ '<div class="chatseen" hidden>Seen</div>';
	box.dataset.filled = '1';
	const older = box.querySelector('[data-chatolder]');
	if (older) older.onclick = () => { v.limit += CHAT.PAGE; v.keepTop = box.scrollHeight - box.scrollTop; CHAT.listen(); };
	if (v.keepTop) { box.scrollTop = box.scrollHeight - v.keepTop; v.keepTop = 0; }
	else if (firstFill || atBottom) box.scrollTop = box.scrollHeight; // (otherwise stay put: they're reading further up)
	CHAT.drawSeen();
};
// "Seen" under your last message once they've opened the conversation after it
CHAT.drawSeen = () => {
	const v = CHAT.view, box = v && document.querySelector('#chatPanel .chatmsgs'), seen = box && box.querySelector('.chatseen');
	if (!seen || !v.msgs || !v.msgs.length) return;
	const last = v.msgs[v.msgs.length - 1], d = CHAT.list.find(x => x.pair === v.pair);
	seen.hidden = !(last.from === CHAT.me() && d && ((d.read || {})[v.uid] || 0) >= CHAT.ms(last.at));
};

// ---------- send ----------
CHAT.send = async text => {
	const v = CHAT.view; if (!v || v.mode !== 'thread') return;
	text = String(text).slice(0, CHAT.MAX);
	const me = CHAT.me(), now = Date.now(), db = ACCOUNT.db, batch = db.batch();
	batch.set(db.collection(`dms/${v.pair}/msgs`).doc(), { from: me, text, at: firebase.firestore.FieldValue.serverTimestamp() });
	batch.set(db.doc(`dms/${v.pair}`), {
		users: v.pair.split('_'), names: { [me]: ACCOUNT.profile.name, [v.uid]: v.name },
		last: { from: me, text: text.slice(0, 120), at: now }, updated: now, read: { [me]: now },
	}, { merge: true });
	try { await batch.commit(); }
	catch (e) { console.warn('chat send', e.code || e); toast(e && e.code === 'permission-denied' ? "Couldn't send: messages aren't switched on yet." : "Couldn't send. Check your connection."); }
};

// ---------- report: the latest messages go to the admin's Reports ----------
CHAT.report = async () => {
	const v = CHAT.view; if (!v || !v.msgs) return;
	if (!confirm(`Report your conversation with ${v.name}?\n\nThe admin will see its latest messages (up to 30). ${v.name} isn't told.`)) return;
	const me = CHAT.me(), msgs = v.msgs.slice(-30).map(m => ({ who: m.from === me ? ACCOUNT.profile.name : v.name, at: new Date(CHAT.ms(m.at)).toISOString(), text: m.text }));
	let ctx = { dm: { with: v.name, withUid: v.uid, msgs } };
	while (JSON.stringify(ctx).length > 6000 && ctx.dm.msgs.length > 1) ctx.dm.msgs.shift();
	try {
		await ACCOUNT.db.collection('reports').add({
			uid: me, name: ACCOUNT.profile.name, kind: 'report', text: `Reported their messages with ${v.name}`,
			at: firebase.firestore.FieldValue.serverTimestamp(), v: (typeof CARE !== 'undefined' && CARE.BUILD) || '',
			ctx: JSON.stringify(ctx).slice(0, 6000), errors: '[]',
		});
		toast('Reported. The admin will take a look.');
	} catch (e) { console.warn('chat report', e.code || e); toast("Couldn't send the report. Check your connection."); }
};

// ---------- looks ----------
if (typeof document !== 'undefined') (function () {
	const css = document.createElement('style');
	css.textContent = `
.chatbtn { position: relative; }
.chatbadge { position: absolute; top: -6px; right: -6px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--red); color: #fff; font-size: 11px; line-height: 18px; text-align: center; box-shadow: 0 0 0 2px var(--box); }
@media (max-width: 700px) { .chatlbl { display: none; } }
.chatpanel { position: fixed; right: 16px; bottom: 16px; z-index: 30; width: min(380px, calc(100vw - 32px)); height: min(540px, calc(100vh - 100px)); display: flex; flex-direction: column;
	padding: 0; overflow: hidden; border-radius: 16px; box-shadow: 0 12px 40px rgba(10,16,40,.35); zoom: var(--ui, 1); }
.chathead { display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-bottom: 2px solid var(--frame-in); background: var(--panel2); }
.chathead h3 { margin: 0; font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chathead > h3 { flex: 1; padding-left: 4px; }
.chattitle { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; background: none; border: 0; padding: 2px; text-align: left; color: inherit; font: inherit; cursor: pointer; }
.chatx, .chatback { background: none; border: 0; font-size: 18px; line-height: 1; padding: 6px 8px; color: inherit; cursor: pointer; }
.chatback { font-size: 26px; padding: 0 8px 4px; }
.chatrep { font-size: 12px; padding: 4px 8px; }
.chatbody { flex: 1; overflow-y: auto; padding: 6px; }
.chatsub { font-size: 12px; color: var(--dim); margin: 12px 8px 4px; }
.chatrow { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; background: none; border: 0; border-radius: 10px; padding: 8px; color: inherit; font: inherit; cursor: pointer; }
.chatrow:hover, .chatrow:focus-visible { background: var(--hover); }
.chatfav { width: 36px; height: 36px; flex: none; object-fit: contain; image-rendering: pixelated; }
.chatwho { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.chatlast { font-size: 13px; color: var(--dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chatrow.unread .chatlast { color: var(--text); font-weight: 700; }
.chatwhen { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; font-size: 11px; color: var(--dim); }
.chatdot { width: 9px; height: 9px; border-radius: 50%; background: var(--red); }
.chatempty { padding: 16px 10px; text-align: center; }
.chatmsgs { flex: 1; overflow-y: auto; padding: 10px 10px 4px; display: flex; flex-direction: column; gap: 4px; overscroll-behavior: contain; }
.chatday { align-self: center; font-size: 11px; color: var(--dim); margin: 8px 0 2px; }
.chatmsg { max-width: 80%; display: flex; flex-direction: column; }
.chatmsg p { margin: 0; padding: 7px 11px; border-radius: 16px; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.35; font-size: 14px; }
.chatmsg time { font-size: 10px; color: var(--dim); margin: 1px 6px 0; }
.chatmsg.mine { align-self: flex-end; align-items: flex-end; }
.chatmsg.mine p { background: var(--p1); color: #fff; border-bottom-right-radius: 5px; }
.chatmsg.theirs { align-self: flex-start; }
.chatmsg.theirs p { background: var(--panel2); border: 1px solid var(--frame-in); border-bottom-left-radius: 5px; }
.chatseen { align-self: flex-end; font-size: 11px; color: var(--dim); margin: 0 6px 4px; }
.chatolder { align-self: center; font-size: 12px; padding: 4px 10px; margin-bottom: 6px; }
.chatform { display: flex; gap: 6px; align-items: flex-end; padding: 8px; border-top: 2px solid var(--frame-in); }
.chatform textarea { flex: 1; resize: none; min-height: 38px; max-height: 120px; padding: 8px 10px; border-radius: 12px; font: inherit; font-size: 14px; line-height: 1.35; }
.chatform button { flex: none; min-height: 38px; }
@media (max-width: 560px) {
	.chatpanel { left: 0; right: 0; bottom: 0; width: auto; height: min(78vh, calc(100vh - 60px)); border-radius: 16px 16px 0 0; }
}
.pmsg { margin-top: 6px; }
#chatPanel .chatx, #chatPanel .chatback, #chatPanel .chattitle, #chatPanel .chatrow { border: 0; box-shadow: none; background: transparent; min-height: 0; transform: none; }
#chatPanel .chatrow:hover, #chatPanel .chatrow:focus-visible, #chatPanel .chattitle:hover { background: var(--hover); }
#chatPanel .chatx:focus-visible, #chatPanel .chatback:focus-visible, #chatPanel .chattitle:focus-visible { outline: 2px solid var(--p1); outline-offset: 1px; }
`;
	document.head.appendChild(css);
})();
