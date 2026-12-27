// 🏆 Tournaments: the bracket's rules (tour.js, no browser): seats (players spread out, bots with different trainers),
// matches opening as the ones before finish, walkovers, the 24-hour deadline, hidden bot results, places.
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const PUB = path.join(__dirname, '../public/');
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };
const ctx = { console, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
	TRAINERS: ['red', 'blue', 'cynthia', 'cynthia-gen7', 'iono', 'leon', 'misty', 'brock', 'n', 'marnie', 'hop'], trainerName: t => t.replace(/-gen\d+$/, ' (Gen 7)').replace(/^./, c => c.toUpperCase()) };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(PUB + 'tour.js', 'utf8').replace(/^const TOUR =/m, 'var TOUR ='), ctx);
const T = ctx.TOUR;
const mk = (humans, mode = 'innate') => T.seat({ mode, format: 'singles', level: 'hard', status: 'running', entrants: humans.map((n, i) => ({ uid: 'u' + i, name: n, trainer: i === 0 ? 'iono' : '' })) });
const win = (t, k, side, now, sc) => { const m = t.m[k]; m.st = 'done'; m.w = side === 'a' ? m.a : m.b; m.l = side === 'a' ? m.b : m.a; m.sc = sc || (side === 'a' ? [2, 1] : [1, 2]); T.settle(t, now); };

// seats
let t = mk(['Berto', 'Mei']);
const slotOf = uid => t.slots.findIndex(s => s.h && s.uid === uid);
ok(t.slots.length === 8 && t.slots.filter(s => s.h).length === 2, 'two players and six bots');
ok(Math.floor(slotOf('u0') / 4) !== Math.floor(slotOf('u1') / 4), `two players sit on opposite halves (seats ${slotOf('u0')} and ${slotOf('u1')}): they can only meet in the final`);
const bots = t.slots.filter(s => !s.h);
ok(new Set(bots.map(b => b.trainer)).size === 6 && !bots.some(b => b.trainer === 'iono'), `bots have different trainers, none of the players' own (${bots.map(b => b.trainer).join(', ')})`);
ok(new Set(t.slots.map(s => s.name.toLowerCase())).size === 8, 'no two names alike');
const t4 = mk(['A', 'B', 'C', 'D']);
ok([0, 1, 2, 3].every(q => t4.slots.slice(q * 2, q * 2 + 2).filter(s => s.h).length === 1), 'four players: one in each quarter');

// the bracket moving along
t = mk(['Berto', 'Mei']);
let now = 1e12;
T.settle(t, now);
ok(['q0', 'q1', 'q2', 'q3'].every(k => t.m[k].st === 'open' && t.m[k].dl === now + T.DAY), 'the quarterfinals open, 24 hours each');
ok(t.m.s0.st === 'wait' && t.m.f.st === 'wait', 'the rest waits');
const bb = ['q0', 'q1', 'q2', 'q3'].find(k => T.isBot(t, t.m[k].a) && T.isBot(t, t.m[k].b));
const hk = ['q0', 'q1', 'q2', 'q3'].filter(k => !(T.isBot(t, t.m[k].a) && T.isBot(t, t.m[k].b)));
win(t, bb, 'a', now + 1000);
ok(T.hidden(t, bb), 'a bot-vs-bot result stays hidden while that round\'s players are still playing');
const next = Object.keys(T.FEED).find(k => T.FEED[k].includes(bb) && T.FEED[k][2] === 'w');
const side = T.FEED[next][0] === bb ? 'a' : 'b';
ok(T.shownSlot(t, next, side) === null, 'so the next round doesn\'t show who comes through it yet');
hk.forEach(k => win(t, k, T.isHuman(t, t.m[k].a) ? 'a' : 'b', now + 2000));
['q0', 'q1', 'q2', 'q3'].filter(k => k !== bb && !hk.includes(k)).forEach(k => win(t, k, 'b', now + 2000)); // the other bot-vs-bot match
ok(!T.hidden(t, bb), 'once the players have finished their matches, it shows');
ok(t.m.s0.st === 'open' && t.m.s1.st === 'open', 'both semifinals open when their quarterfinals are done');
ok(['q0', 'q1', 'q2', 'q3'].every(k => t.m[k].need === 2) && t.m.s0.need === 2, 'Bo3 before the final');
win(t, 's0', 'a', now + 3000); win(t, 's1', 'b', now + 3000);
ok(t.m.f.st === 'open' && t.m.t.st === 'open' && t.m.f.need === 3, 'the final (Bo5) and the match for 3rd open together');
ok(t.m.t.a === t.m.s0.l && t.m.t.b === t.m.s1.l, 'the semifinal losers play for 3rd');
win(t, 't', 'a', now + 4000);
ok(t.status === 'running', 'not over until the final is');
win(t, 'f', 'b', now + 5000, [1, 3]);
ok(t.status === 'done', 'over after the final and the match for 3rd');
const place = s => t.places[t.slots[s].uid];
const fw = t.m.f.w, fl = t.m.f.l;
ok(!T.isHuman(t, fw) || place(fw) === 1, 'the winner of the final is 1st');
ok(Object.values(t.places).every(p => [1, 2, 3, 4, 5].includes(p)) && Object.keys(t.places).length === 2, `both players got a place (${JSON.stringify(t.places)})`);
void fl;

// random mode: one mode per round, kept for the round
const tr = mk(['Berto'], 'random');
T.settle(tr, now);
ok(T.PLAY_MODES.includes(tr.rm[0]), `random mode: the quarterfinals got a mode (${tr.rm[0]})`);

// the deadline
let td = mk(['Berto', 'Mei']);
T.settle(td, now);
const mine = ['q0', 'q1', 'q2', 'q3'].find(k => T.isHuman(td, td.m[k].a) && td.slots[td.m[k].a].uid === 'u0' || T.isHuman(td, td.m[k].b) && td.slots[td.m[k].b].uid === 'u0');
T.settle(td, now + T.DAY + 1);
const md = td.m[mine];
ok(md.st === 'done' && T.isBot(td, md.w) && md.why === 'time', 'a player who doesn\'t play within 24 hours loses to the bot');
td = mk(['Berto', 'Mei']); T.settle(td, now);
const mine2 = ['q0', 'q1', 'q2', 'q3'].find(k => [td.m[k].a, td.m[k].b].some(s => T.isHuman(td, s) && td.slots[s].uid === 'u0'));
const m2 = td.m[mine2], meA = T.isHuman(td, m2.a);
m2.st = 'live'; m2.sc = meA ? [1, 0] : [0, 1];
T.settle(td, now + T.DAY + 1);
ok(T.isHuman(td, m2.w), 'ahead in games when time runs out: that one wins');
// two players, nobody shows up: both are out, and the next match is a walkover
const t2 = T.seat({ mode: 'innate', status: 'running', entrants: [] });
t2.slots[0] = { h: 1, uid: 'x', name: 'X' }; t2.slots[1] = { h: 1, uid: 'y', name: 'Y' };
T.settle(t2, now);
T.settle(t2, now + T.DAY + 1);
ok(t2.m.q0.st === 'done' && t2.m.q0.w === -1, 'two players, neither showed up: both are out');
win(t2, 'q1', 'a', now + T.DAY + 2);
ok(t2.m.s0.st === 'done' && t2.m.s0.wo && t2.m.s0.w === t2.m.q1.w, 'the next match is a walkover for the other side');
const t3 = T.seat({ mode: 'innate', status: 'running', entrants: [] });
t3.slots[0] = { h: 1, uid: 'x', name: 'X' }; t3.slots[1] = { h: 1, uid: 'y', name: 'Y' };
T.settle(t3, now); t3.m.q0.rd = { y: now + 5 };
T.settle(t3, now + T.DAY + 1);
ok(t3.m.q0.w === 1, 'two players, only one showed up: that one goes through');

// prizes
ok(T.buyin({ level: 'easy' }) === 100 && T.buyin({ level: 'normal' }) === 200 && T.buyin({ level: 'hard' }) === 300 && T.buyin({ level: 'expert' }) === 400, 'the buy-in goes with the bots\' level (100 / 200 / 300 / 400)');
const H = { level: 'hard' };
ok(T.prize(H, 1).join() === '1500,3' && T.prize(H, 2).join() === '600,2' && T.prize(H, 3).join() === '375,1' && T.prize(H, 4).join() === '225,0' && T.prize(H, 5).join() === '180,0', 'Hard prizes: 1500 + 3 packs, 600 + 2, 375 + 1, 225, 180');
ok(T.prize({ level: 'easy' }, 1)[1] === 1 && !T.prize({ level: 'easy' }, 2)[1] && T.prize({ level: 'expert' }, 3)[1] === 2, 'packs scale with the level too');
// the balance at Hard: the same record pays about what it would against Claudio (300 + a free pack a win, 120 a
// loss; a pack counts as 100 BP), and the prize is on top: the final pays more than Claudio, 3rd about the same, 4th or out early less
const pack = 100, cl = { w: 400, l: 120 }, pay = { w: 300, l: 120 }; // in a tournament: Claudio's BP, not his pack
const run = (place, w, l) => w * pay.w + l * pay.l + T.prize(H, place)[0] + T.prize(H, place)[1] * pack - T.buyin(H);
const champ = run(1, 3, 0), third = run(3, 2, 1), fourth = run(4, 1, 2), qf = run(5, 0, 1);
ok(champ >= 2 * 3 * cl.w && Math.abs(third - (2 * cl.w + cl.l)) < 60 && run(2, 2, 1) > 2 * cl.w + cl.l && fourth < cl.w + 2 * cl.l && qf <= 0 && qf > -100, `the balance: champion ${champ} (Claudio 3–0: ${3 * cl.w}), 3rd ${third} (Claudio 2–1: ${2 * cl.w + cl.l}), 4th ${fourth} (Claudio 1–2: ${cl.w + 2 * cl.l}), out in the quarterfinals ${qf}`);

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
