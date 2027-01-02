// And Then We Fight: clean what other people's browsers wrote, before any page shows it (Orion's security review, Jan 2027).
// Players write their own profile, card collection, rooms, results, tournaments, trades and price cache, and a room's
// host or guest sends the other one whatever they like. The site's own pages always write numbers where numbers go,
// but someone could write text there by hand, and text can carry code into another person's page. So everything that
// comes from someone else goes through here first: numbers become numbers, ids and sprite names keep only safe
// characters, and what's left is text that each page escapes as usual.
'use strict';
const CLEAN = {};
CLEAN.num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
CLEAN.int = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(CLEAN.num(v))));
CLEAN.str = (v, max = 200) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max);
CLEAN.obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
CLEAN.list = v => (Array.isArray(v) ? v : []);
// ids, sprite names, card ids and rarities: letters, digits and a few separators, nothing that can end a tag or an attribute
CLEAN.id = (v, max = 120) => CLEAN.str(v, max).replace(/[^\w.:+-]/g, '');
CLEAN.sprite = v => CLEAN.str(v, 80).toLowerCase().replace(/[^a-z0-9-]/g, '');
CLEAN.https = v => { const s = CLEAN.str(v, 400); return /^https:\/\/[^\s"'<>]+$/.test(s) ? s : ''; };
// a number map: { hard: { w: 3, l: 1 } } with every leaf a number
CLEAN.nums = o => Object.fromEntries(Object.entries(CLEAN.obj(o)).map(([k, v]) => [CLEAN.id(k, 40), v && typeof v === 'object' && !Array.isArray(v) ? CLEAN.nums(v) : CLEAN.num(v)]));

// a card as shared in a profile or a trade: { i, n, img, t, r, x }
CLEAN.RARITY = /^[CURH1-5]$/;
CLEAN.card = c => {
	c = CLEAN.obj(c);
	const out = { ...c, i: CLEAN.id(c.i), n: CLEAN.str(c.n, 80), img: CLEAN.str(c.img, 400), r: CLEAN.str(c.r, 40), t: CLEAN.RARITY.test(String(c.t)) ? String(c.t) : 'C' };
	if ('x' in c) out.x = CLEAN.num(c.x);
	return out;
};
// players/{uid}.tcg: the collection summary the group sees
CLEAN.look = t => {
	t = CLEAN.obj(t);
	const cards = l => CLEAN.list(l).filter(c => c && typeof c === 'object').map(CLEAN.card);
	return { ...t, unique: CLEAN.num(t.unique), total: CLEAN.num(t.total), sets: CLEAN.num(t.sets), best: cards(t.best), showcase: cards(t.showcase), dupes: cards(t.dupes), own: typeof t.own === 'string' ? t.own.replace(/[^\w.:,+-]/g, '') : '' };
};
// players/{uid}: someone's profile
CLEAN.player = p => {
	p = { ...CLEAN.obj(p) };
	p.uid = CLEAN.id(p.uid, 128);
	p.name = CLEAN.str(p.name, 40);
	p.lastSeen = CLEAN.num(p.lastSeen);
	p.trainer = /^[\w.-]{1,40}$/.test(String(p.trainer || '')) ? p.trainer : '';
	if ('motto' in p) p.motto = CLEAN.str(p.motto, 40);
	if ('title' in p) p.title = CLEAN.str(p.title, 60);
	if (p.fav) { const f = CLEAN.obj(p.fav); p.fav = f.s ? { ...f, s: CLEAN.sprite(f.s), n: CLEAN.str(f.n, 40), shiny: !!f.shiny } : null; }
	if (p.pet) { const x = CLEAN.obj(p.pet); p.pet = { ...CLEAN.nums(x), s: CLEAN.sprite(x.s), n: CLEAN.str(x.n, 40), shiny: !!x.shiny, sleeping: !!x.sleeping }; }
	if (p.petBest) p.petBest = Object.fromEntries(Object.entries(CLEAN.obj(p.petBest)).map(([k, b]) => { b = CLEAN.obj(b); return [CLEAN.id(k, 20), { ...b, v: CLEAN.num(b.v), s: CLEAN.sprite(b.s), n: CLEAN.str(b.n, 40) }]; }));
	if (p.cpu) p.cpu = CLEAN.nums(p.cpu);
	if (p.cpuS) p.cpuS = CLEAN.nums(p.cpuS);
	if (p.tcg) p.tcg = CLEAN.look(p.tcg);
	if (p.badges) p.badges = Object.fromEntries(Object.entries(CLEAN.obj(p.badges)).map(([k, b]) => [CLEAN.id(k, 80), { t: CLEAN.num(CLEAN.obj(b).t), at: CLEAN.num(CLEAN.obj(b).at) }]));
	if (p.showcase) p.showcase = CLEAN.list(p.showcase).map(k => CLEAN.id(k, 80));
	p.hearts = CLEAN.num(p.hearts);
	return p;
};
// results/{id}: a match result, written by the host's browser
CLEAN.result = r => {
	r = { ...CLEAN.obj(r) };
	r.score = [0, 1].map(i => CLEAN.num(CLEAN.list(r.score)[i]));
	r.players = [0, 1].map(i => CLEAN.id(CLEAN.list(r.players)[i], 128));
	r.names = [0, 1].map(i => CLEAN.str(CLEAN.list(r.names)[i], 40));
	r.winner = r.winner === 0 || r.winner === 1 ? r.winner : null;
	r.started = CLEAN.num(r.started); r.updated = CLEAN.num(r.updated);
	r.mode = CLEAN.id(r.mode, 30); r.status = CLEAN.id(r.status, 10);
	return r;
};
// rooms/{uid}: an open room
CLEAN.room = r => {
	r = { ...CLEAN.obj(r) };
	r.rounds = CLEAN.int(r.rounds, 0, 99); r.updated = CLEAN.num(r.updated);
	r.code = CLEAN.id(r.code, 10); r.mode = CLEAN.id(r.mode, 30); r.phase = CLEAN.id(r.phase, 20);
	r.name = CLEAN.str(r.name, 40); r.friendName = CLEAN.str(r.friendName, 40); r.friend = !!r.friend;
	return r;
};
// tournaments/{id}: every member's page writes these. The rules already limit the level (and pages write the
// tournament back whole, so it's left as it is: the page escapes it), but not the scores
CLEAN.tour = t => {
	t = { ...CLEAN.obj(t) };
	t.m = Object.fromEntries(Object.entries(CLEAN.obj(t.m)).map(([k, m]) => { m = { ...CLEAN.obj(m) }; if ('sc' in m) m.sc = [0, 1].map(i => CLEAN.num(CLEAN.list(m.sc)[i])); return [CLEAN.id(k, 20), m]; }));
	return t;
};
// trades/{id}: the offer's own id (the sender can choose it) and its cards
CLEAN.TRADE_STATUS = ['open', 'accepted', 'declined', 'done', 'closed', 'cancelled'];
CLEAN.tradeOk = id => /^[\w-]{1,64}$/.test(id);
CLEAN.trade = (id, t) => ({ ...CLEAN.obj(t), id, status: CLEAN.TRADE_STATUS.includes(CLEAN.obj(t).status) ? t.status : 'cancelled', give: CLEAN.list(CLEAN.obj(t).give), want: CLEAN.list(CLEAN.obj(t).want) });
// cardprices/{pid}: any member's page can write the cache
CLEAN.prices = d => {
	d = CLEAN.obj(d);
	const raw = CLEAN.list(d.raw);
	return {
		at: CLEAN.num(d.at), url: CLEAN.https(d.url),
		raw: raw.length && CLEAN.num(raw[0]) ? [CLEAN.num(raw[0]), CLEAN.num(raw[1])] : null,
		g: CLEAN.list(d.g).slice(0, 40).filter(x => x && typeof x === 'object').map(x => ({ by: CLEAN.str(x.by, 20), gr: CLEAN.str(x.gr, 20), v: CLEAN.num(x.v), n: CLEAN.num(x.n), last: x.last ? 1 : 0, ch: x.ch == null ? null : CLEAN.num(x.ch) })).filter(x => x.v),
	};
};
// members/{uid}/tcg/state as the admin sees it (⚙ Adjust, the Cards page): the player writes it
CLEAN.tcgState = s => {
	s = { ...CLEAN.obj(s) };
	for (const k of ['bp', 'freeBank', 'opened', 'spentPacks', 'freePacks']) if (k in s) s[k] = CLEAN.num(s[k]);
	s.cards = Object.fromEntries(Object.entries(CLEAN.obj(s.cards)).map(([k, v]) => [CLEAN.id(k), CLEAN.num(v)]));
	s.bpLog = CLEAN.list(s.bpLog).filter(x => x && typeof x === 'object').map(x => ({ ...x, t: CLEAN.num(x.t), bp: CLEAN.num(x.bp), w: CLEAN.str(x.w, 200) }));
	if (s.weekBuy) s.weekBuy = { k: CLEAN.id(CLEAN.obj(s.weekBuy).k, 20), n: CLEAN.num(CLEAN.obj(s.weekBuy).n) };
	return s;
};
// what a room's host sends its guest (the draft state, a battle's status and request): it comes from another person's
// browser, so no text in it may hold < or " (no Pokémon, move, ability, name or setting does; a few descriptions use >)
CLEAN.peer = v => typeof v === 'string' ? v.replace(/[<"]/g, '')
	: Array.isArray(v) ? v.map(CLEAN.peer)
	: v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [CLEAN.peer(k), CLEAN.peer(x)])) : v;
if (typeof module !== 'undefined') module.exports = CLEAN;
