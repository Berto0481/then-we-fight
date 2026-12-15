// Direct messages (💬 Messages): the header button and unread badge, opening a chat from a profile, sending,
// messages arriving live, "Seen", text shown as text (never as HTML), the phone layout, and Report.
// Uses a small in-memory stand-in for Firestore (the real rules are checked in the Firebase console).
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8134, BASE = `http://localhost:${PORT}/`;
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };

(async () => {
	const PUB = path.join(__dirname, '../public');
	const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css' };
	const server = http.createServer((req, res) => {
		const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
		const file = path.join(PUB, rel);
		if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
		res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
		fs.createReadStream(file).pipe(res);
	}).listen(PORT);
	const browser = await chromium.launch();
	const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
	await page.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; localStorage.setItem('dr-vol-fx', '0'); localStorage.setItem('dr-vol-music', '0'); });
	await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
	await page.route(/pages\.dev|pokemonshowdown\.com|pokestats|githubusercontent/, r => r.fulfill({ status: 404, body: '' }));
	const errors = [];
	page.on('pageerror', e => { if (!/play\(\) request was interrupted/.test(String(e))) errors.push(String(e)); });
	page.on('dialog', d => d.accept());
	try {
		await page.goto(BASE);
		await page.waitForFunction(() => typeof CHAT !== 'undefined' && typeof GROUP !== 'undefined');
		// a tiny Firestore: documents by path, live listeners re-run on every write
		await page.evaluate(() => {
			const docs = new Map(), subs = new Set();
			const ts = ms => ({ toMillis: () => ms });
			const fire = () => subs.forEach(f => f());
			const deepMerge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = v && typeof v === 'object' && !Array.isArray(v) && !v.toMillis && o[k] && typeof o[k] === 'object' ? deepMerge(o[k], v) : v; return o; };
			const resolve = v => (v && v.__server ? ts(Date.now()) : v);
			const clean = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, resolve(v)]));
			const docRef = p => ({ id: p.split('/').pop(), path: p,
				set: async (d, opt) => { docs.set(p, opt && opt.merge && docs.has(p) ? deepMerge(docs.get(p), clean(d)) : clean(d)); fire(); },
				update: async d => { if (!docs.has(p)) throw { code: 'not-found' }; const cur = { ...docs.get(p) }; for (const [k, v] of Object.entries(d)) { const ks = k.split('.'); let o = cur; while (ks.length > 1) { const x = ks.shift(); o = o[x] = { ...(o[x] || {}) }; } o[ks[0]] = v; } docs.set(p, cur); fire(); },
				delete: async () => { docs.delete(p); fire(); } });
			let n = 0;
			const coll = (p, q = {}) => ({
				doc: id => docRef(`${p}/${id || 'auto' + (++n)}`),
				add: async d => { const r = docRef(`${p}/auto${++n}`); await r.set(d); return r; },
				where: (f, op, v) => coll(p, { ...q, where: [f, v] }),
				orderBy: f => coll(p, { ...q, order: f }),
				limitToLast: k => coll(p, { ...q, last: k }),
				onSnapshot: cb => {
					const run = () => {
						let list = [...docs.entries()].filter(([k]) => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/')).map(([k, d]) => ({ id: k.split('/').pop(), d }));
						if (q.where) list = list.filter(x => (x.d[q.where[0]] || []).includes(q.where[1]));
						if (q.order) list.sort((a, b) => a.d[q.order].toMillis() - b.d[q.order].toMillis());
						if (q.last) list = list.slice(-q.last);
						cb({ size: list.length, docs: list.map(x => ({ id: x.id, data: () => x.d })) });
					};
					subs.add(run); run(); return () => subs.delete(run);
				},
			});
			window.firebase = { firestore: { FieldValue: { serverTimestamp: () => ({ __server: true }) } } };
			window.FAKEDB = { docs, coll, docRef,
				collection: p => coll(p), doc: p => docRef(p),
				batch: () => { const ops = []; return { set: (r, d, o) => ops.push(() => r.set(d, o)), commit: async () => { for (const op of ops) await op(); } }; } };
			ACCOUNT.db = window.FAKEDB; ACCOUNT.profile = { uid: 'aaa', name: 'Berto' }; ACCOUNT.bypass = () => false;
			GROUP.players = [{ uid: 'aaa', name: 'Berto', lastSeen: Date.now() }, { uid: 'zzz', name: 'Mei', lastSeen: Date.now() }];
			GROUP.results = []; GROUP.loaded = true; GROUP.loadedAt = Date.now();
			if (!document.getElementById('acctBtn')) { const b = document.createElement('button'); b.id = 'acctBtn'; document.querySelector('header').appendChild(b); }
			CHAT.start();
		});
		const a = await page.evaluate(async () => {
			const out = { btn: !!document.getElementById('chatBtn') };
			GROUP.openProfile('zzz');
			await new Promise(r => setTimeout(r, 200));
			out.msgBtn = !!document.getElementById('pMsg');
			document.getElementById('pMsg').click();
			await new Promise(r => setTimeout(r, 50));
			out.panel = !!document.querySelector('#chatPanel textarea') && !document.querySelector('.modal.profilem');
			out.title = document.querySelector('#chatPanel .chathead h3').textContent;
			const ta = document.querySelector('#chatPanel textarea');
			ta.value = 'hey <b>Mei</b>, rematch?'; document.querySelector('#chatPanel form').requestSubmit();
			await new Promise(r => setTimeout(r, 50));
			out.pair = FAKEDB.docs.get('dms/aaa_zzz');
			out.mine = [...document.querySelectorAll('.chatmsg.mine p')].map(p => p.textContent);
			out.noHtml = !document.querySelector('.chatmsg b');
			out.seenBefore = document.querySelector('.chatseen').hidden;
			// Mei reads it and answers: it shows up live, with "Seen" first
			await FAKEDB.doc('dms/aaa_zzz').update({ 'read.zzz': Date.now() + 1 });
			out.seen = !document.querySelector('.chatseen').hidden;
			await FAKEDB.collection('dms/aaa_zzz/msgs').add({ from: 'zzz', text: 'yes! after this pack', at: { __server: true } });
			await FAKEDB.doc('dms/aaa_zzz').set({ users: ['aaa', 'zzz'], last: { from: 'zzz', text: 'yes! after this pack', at: Date.now() + 5 }, updated: Date.now() + 5 }, { merge: true });
			out.theirs = [...document.querySelectorAll('.chatmsg.theirs p')].map(p => p.textContent);
			out.readNow = (FAKEDB.docs.get('dms/aaa_zzz').read || {}).aaa >= FAKEDB.docs.get('dms/aaa_zzz').updated; // reading it marks it read
			out.badgeOpen = document.querySelector('#chatBtn .chatbadge').hidden;
			// panel closed: a new message makes the badge show 1
			CHAT.close();
			await FAKEDB.collection('dms/aaa_zzz/msgs').add({ from: 'zzz', text: 'ready', at: { __server: true } });
			await FAKEDB.doc('dms/aaa_zzz').set({ last: { from: 'zzz', text: 'ready', at: Date.now() + 9 }, updated: Date.now() + 9 }, { merge: true });
			out.badge = document.querySelector('#chatBtn .chatbadge').textContent;
			out.badgeShown = !document.querySelector('#chatBtn .chatbadge').hidden;
			// the list: the conversation, bold while unread
			document.getElementById('chatBtn').click();
			out.list = [...document.querySelectorAll('#chatPanel .chatrow')].map(r => r.textContent.replace(/\s+/g, ' ').trim());
			out.unreadRow = !!document.querySelector('#chatPanel .chatrow.unread');
			document.querySelector('#chatPanel .chatrow').click();
			await new Promise(r => setTimeout(r, 30));
			out.badgeAfter = document.querySelector('#chatBtn .chatbadge').hidden;
			// report: the latest messages go to the admin's reports, readable there
			await CHAT.report();
			const rep = [...FAKEDB.docs.entries()].find(([k]) => k.startsWith('reports/'));
			out.report = rep && rep[1].kind === 'report' && JSON.parse(rep[1].ctx).dm.msgs.length === 3;
			out.reportHTML = rep && /rematch\?/.test(GROUP.dmReportHTML(rep[1])) && !/<b>Mei<\/b>/.test(GROUP.dmReportHTML(rep[1]));
			return out;
		});
		ok(a.btn && a.msgBtn && a.panel && a.title === 'Mei', 'a 💬 Messages button in the header; 💬 Message on a profile opens a chat with them');
		ok(a.pair && a.pair.users.join() === 'aaa,zzz' && a.mine.length === 1 && a.mine[0] === 'hey <b>Mei</b>, rematch?' && a.noHtml, 'sending saves the conversation for the two of them; text shows as text, never HTML');
		ok(a.seenBefore && a.seen, '"Seen" shows once they open it');
		ok(a.theirs.join() === 'yes! after this pack' && a.readNow && a.badgeOpen, 'their answer arrives live, and reading it marks it read');
		ok(a.badgeShown && a.badge === '1' && a.unreadRow && a.list.length >= 1 && /Mei/.test(a.list[0]) && /ready/.test(a.list[0]) && a.badgeAfter,
			`new messages light up the badge and the list until opened (${JSON.stringify({ badge: a.badge, list: a.list })})`);
		ok(a.report && a.reportHTML, 'Report sends the latest messages to the admin, shown as a conversation');
		if (process.env.SHOT) await page.screenshot({ path: '/tmp/chat-desk.png' });
		// phone: a bottom sheet that fits the screen
		await page.setViewportSize({ width: 360, height: 740 });
		const ph = await page.evaluate(() => { const r = document.getElementById('chatPanel').getBoundingClientRect(), f = document.querySelector('#chatPanel form').getBoundingClientRect(); return { l: r.left, r: r.right, b: r.bottom, fb: f.bottom, w: innerWidth, h: innerHeight }; });
		if (process.env.SHOT) await page.screenshot({ path: '/tmp/chat-phone.png' });
		ok(ph.l === 0 && Math.abs(ph.r - ph.w) < 1 && Math.abs(ph.b - ph.h) < 1 && ph.fb <= ph.h, `on phones it's a bottom sheet with the message box on screen (${JSON.stringify(ph)})`);
		ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
	} catch (e) { ok(false, 'crashed: ' + e.message); }
	await browser.close(); server.close();
	console.log(failures ? `\n${failures} failed` : '\nall passed');
	process.exit(failures ? 1 : 0);
})();
