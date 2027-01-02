// ✨ Draft help: hints while you draft, seen only by you (nothing is sent to the other player or saved in the draft).
// - a ✨ suggested pick on the option that fits your team best, with a one-line reason
// - ★ stars on every option, so they're easy to compare
// - a "your team" panel: weak spots piling up, speed, physical/special balance, missing roles (hazards, removal, pivots)
// - mode help: Fusion (which roles to give the three), Mega Stone (which stone on which Pokémon, which stone to ban,
//   which pair to keep), abilities (which suits which Pokémon, weather combos), the evolution stage (Eviolite)
// It scores like Claudio does on Hard (stats, typing, how the pick covers the team's weak spots, ability fits).
// On or off: in rooms the host chooses whether it's allowed (a draft setting); against Claudio it starts on for Easy and
// Normal, off for Hard and Expert. Everyone can switch it on or off for themselves.
const DHELP = (() => {
	const TYPES = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'];
	const eff = (a, t) => effOf(a, t || []);
	const tOf = e => ((e && (e.final || e.mon)) || e || {}).t || [];
	const stOf = m => (m && (m.st || (CPU.full(m) || {}).st)) || [50, 50, 50, 50, 50, 50];
	// Claudio's Hard scoring, borrowed (his level only switches parts of it on)
	// (and his idea of "the other player" is swapped for yours: your opponent's Pokémon, no memory of past drafts)
	let helpSeat = 0;
	const asHard = fn => {
		const was = CPU.level, opp = CPU.oppTypes, mem = CPU.mem;
		CPU.level = 'hard'; CPU.oppTypes = () => theirTypes(helpSeat); CPU.mem = () => ({ drafted: {}, leads: {}, games: 0 });
		try { return fn(); } finally { CPU.level = was; CPU.oppTypes = opp; CPU.mem = mem; }
	};
	const key = () => MODE === 'cpu' ? 'dr-help-cpu-' + CPU.level : 'dr-help-room';
	const allowed = () => MODE === 'cpu' || MODE === 'test' || !S.settings || S.settings.draftHelp !== false;
	const on = () => {
		if (!allowed()) return false;
		const v = localStorage.getItem(key());
		if (v === '1') return true; if (v === '0') return false;
		return MODE === 'cpu' ? ['easy', 'normal'].includes(CPU.level) : true;
	};
	const toggle = () => { localStorage.setItem(key(), on() ? '0' : '1'); render(); };

	// ---- ratings from simulated games (data/draft-ratings.json, tools/rate-fit.js): how much a Pokémon, ability,
	// typing donor or stone adds to a team's chance to win, per mode (in log-odds), plus each Pokémon + ability's 1-v-1
	// strength from the proven-sets library. k turns them into the same points as the formula.
	let RT = (typeof globalThis !== 'undefined' && globalThis.__DHRT) || null, rtAsked = false, libAsked = false;
	const W = () => Object.assign({ k: 0, kab: null }, (RT && RT.w) || {}, (typeof globalThis !== 'undefined' && globalThis.DHELP_W) || {});
	const ratings = () => {
		if (RT || rtAsked || typeof fetch !== 'function') return RT;
		rtAsked = true;
		fetch('data/draft-ratings.json?v=__BUILD__').then(r => r.ok ? r.json() : null).then(j => { RT = j; if (j && typeof render === 'function') render(); }).catch(() => {});
		return RT;
	};
	const rmode = () => { const m = S.settings.mode; return m === 'innate' ? 'standard' : m === 'standard' ? 'random' : m; };
	const RTab = () => { const r = ratings(); return (r && r.modes && r.modes[rmode()]) || null; };
	const libOf = (mon, ab) => {
		const L = typeof REC_LIB !== 'undefined' ? REC_LIB : null;
		if (!L && !libAsked && typeof loadRecommendData === 'function' && typeof fetch === 'function') { libAsked = true; loadRecommendData().then(() => typeof render === 'function' && render()).catch(() => {}); }
		const e = L && L[mon + '|' + ab]; return e && e[0] ? (e[0][5] - 50) / 50 : null;
	};
	const rOf = (kind, n) => { const t = RTab(); return (t && t[kind] && t[kind][n]) || 0; };
	const rAb = (a, monName) => { const t = RTab(); if (!t) return 0; let v = rOf('ab', a); const l = monName ? libOf(monName, a) : null; if (l !== null && t.libW) v += t.libW * l; return v; };
	// a Pokémon's rating with the best of its own abilities (modes where it keeps its own)
	const rMon = m => { const own = !['random', 'fusion', 'megastone'].includes(rmode()); const abs = own ? (m.a || (CPU.full(m) || {}).a || []) : []; return rOf('mon', m.n) + (abs.length ? Math.max(...abs.map(a => rAb(a, m.n))) : 0); };

	// ---- movepools (data/learnsets + moves): how strong its best attacks of its own type are, how many types its strong
	// attacks hit super-effectively, recovery, set-up moves, and the team roles (hazards, removal, pivots) it can fill.
	// mq scales all of it (0 = off); the parts have their own weights.
	const MVCACHE = new Map();
	const movesOf = s => {
		if (MVCACHE.has(s)) return MVCACHE.get(s);
		const L = DATA && DATA.moveData && DATA.moveData.learn, M = DATA && DATA.moveData && DATA.moveData.moves;
		let out = null;
		if (L && M && L.by && L.by[s] !== undefined && L.lists[L.by[s]]) out = L.lists[L.by[s]].split(',').map(x => M[parseInt(x, 36)]).filter(Boolean);
		MVCACHE.set(s, out); return out;
	};
	const AWKWARD = new Set(['Explosion', 'Self-Destruct', 'Final Gambit', 'Memento', 'Misty Explosion', 'Focus Punch', 'Sky Attack', 'Solar Beam', 'Solar Blade', 'Hyper Beam', 'Giga Impact', 'Blast Burn', 'Frenzy Plant', 'Hydro Cannon', 'Prismatic Laser', 'Eternabeam', 'Roar of Time', 'Meteor Assault', 'Dream Eater', 'Belch', 'Steel Beam', 'Mind Blown', 'Shell Trap', 'Fly', 'Dig', 'Dive', 'Bounce', 'Phantom Force', 'Shadow Force', 'Sky Drop', 'Synchronoise', 'Last Resort', 'Future Sight', 'Doom Desire', 'Freeze Shock', 'Ice Burn', 'Geomancy', 'Razor Wind', 'Skull Bash', 'Meteor Beam', 'Electro Shot', 'Burn Up', 'Double Shock', 'Hyperspace Fury', 'Dragon Ascent', 'Aura Wheel', 'Spit Up', 'Fling', 'Natural Gift', 'Trump Card', 'Snore', 'Sleep Talk', 'Dragon Rage', 'Sonic Boom', 'Super Fang', 'Self Destruct']);
	const MOVEROLE = { hazards: ['stealthrock', 'spikes', 'toxicspikes', 'stickyweb'], removal: ['rapidspin', 'defog', 'courtchange', 'tidyup', 'mortalspin'], pivot: ['uturn', 'voltswitch', 'flipturn', 'partingshot', 'teleport', 'chillyreception', 'shedtail'] };
	const HEAL = ['recover', 'roost', 'slackoff', 'softboiled', 'moonlight', 'synthesis', 'morningsun', 'milkdrink', 'shoreup', 'strengthsap', 'healorder', 'junglehealing', 'lunarblessing', 'lifedew', 'wish', 'rest'];
	const SETUP = ['swordsdance', 'nastyplot', 'dragondance', 'calmmind', 'quiverdance', 'shellsmash', 'bulkup', 'tidyup', 'victorydance', 'shiftgear', 'coil', 'bellydrum', 'tailglow', 'geomancy', 'filletaway', 'clangoroussoul', 'noretreat', 'agility', 'rockpolish', 'autotomize', 'curse', 'workup', 'growth', 'honeclaws'];
	const moveInfo = (speciesList, types, st) => {
		const lists = speciesList.map(movesOf);
		if (!lists.length || lists.some(l => !l)) return null;
		const ms = [...new Set(lists.flat())];
		const top = Math.max(st[1], st[3]) || 1;
		let stab = 0; const strong = new Set();
		for (const m of ms) {
			if (m.c === 'Status' || !m.p || m.p < 30 || AWKWARD.has(m.n)) continue;
			const pw = m.p * (m.a ? Math.min(100, m.a) / 100 : 1) * ((m.c === 'Physical' ? st[1] : st[3]) / top);
			if (types.includes(m.t)) stab = Math.max(stab, pw * 1.5);
			if (pw >= 65) strong.add(m.t);
		}
		const hits = TYPES.filter(d => [...strong].some(a => eff(a, [d]) > 1)).length;
		const ids = new Set(ms.map(m => mid(m.n)));
		const has = l => l.some(x => ids.has(x));
		return { stab, hits, rec: has(HEAL), setup: has(SETUP), hazards: has(MOVEROLE.hazards), removal: has(MOVEROLE.removal), pivot: has(MOVEROLE.pivot) };
	};
	const speciesOfEntry = e => e.fusion ? e.fusion.donors.map(d => d.s) : e.mega ? [e.mon.s, (stoneOf(e.mega.stone) || {}).bs].filter(Boolean) : [(e.final || e.mon).s];
	const moveScore = (info, team) => {
		const w = W(); if (!w.mq || !info) return { s: 0, why: [] };
		const why = []; let s = 0;
		const a = w.mq * (w.mstab ?? 22) * Math.max(-1.5, Math.min(1.5, (info.stab - 125) / 55)); s += a;
		if (a >= 15) why.push({ v: a, t: 'has strong attacks of its own type' });
		const c = w.mq * (w.mcov ?? 12) * (info.hits - 9) / 4; s += c;
		if (c >= 10) why.push({ v: c, t: `its attacks hit ${info.hits} types super-effectively` });
		if (info.rec) s += w.mq * (w.mrec ?? 10);
		if (info.setup) s += w.mq * (w.mset ?? 10);
		if (team.length >= 2) {
			const teamInfo = team.map(e => moveInfo(speciesOfEntry(e), tOf(e), stOf(e.final || e.mon))).filter(Boolean);
			for (const [k, label] of [['hazards', 'sets hazards, which your team lacks'], ['removal', 'clears hazards, which your team lacks'], ['pivot', 'can pivot (U-turn, Volt Switch), which your team lacks']]) {
				if (info[k] && !teamInfo.some(t => t[k])) { const v = w.mq * (w.mrole ?? 10); s += v; why.push({ v, t: label }); }
			}
		}
		return { s, why };
	};

	// ---- scoring
	const myTeam = P => P.team.map(e => e.final || e.mon).filter(Boolean);
	const theirTypes = seat => { const o = S.players[1 - seat]; return ((o && o.team) || []).map(e => e.final && e.final.t).filter(Boolean); };
	// how a Pokémon with these types and stats fits the team, with reasons (v: how much it counts)
	const fit = (types, st, team, opp) => {
		const why = []; let s = 0;
		const teamT = team.map(m => m.t || []);
		for (const a of TYPES) {
			const weak = teamT.filter(t => eff(a, t) > 1).length, res = teamT.filter(t => eff(a, t) < 1).length, e = eff(a, types);
			if (e > 1 && weak >= 2) { const v = -18 * (weak - 1); s += v; why.push({ v, t: `also weak to ${a}, like ${weak} of your team` }); }
			if (e < 1 && weak >= 2 && res < weak) { const v = 12 + 5 * (weak - 2); s += v; why.push({ v, t: `${e === 0 ? 'immune to' : 'resists'} ${a}, which ${weak} of your team are weak to` }); }
		}
		if (team.length) {
			const have = new Set(teamT.flat()), fresh = types.filter(t => !have.has(t));
			if (fresh.length) { s += 8 * fresh.length; why.push({ v: 8 * fresh.length, t: `adds ${fresh.join('/')} attacks your team doesn't have` }); }
			const fast = team.filter(m => stOf(m)[5] >= 95).length;
			if (!fast && st[5] >= 100 && team.length >= 2) { s += 16; why.push({ v: 16, t: `fast (${st[5]} Speed), and your team has no fast Pokémon yet` }); }
			const phys = team.filter(m => stOf(m)[1] > stOf(m)[3] + 10).length, spec = team.filter(m => stOf(m)[3] > stOf(m)[1] + 10).length;
			if (phys >= 3 && !spec && st[3] > st[1] + 15) { s += 10; why.push({ v: 10, t: 'a special attacker to balance your physical ones' }); }
			if (spec >= 3 && !phys && st[1] > st[3] + 15) { s += 10; why.push({ v: 10, t: 'a physical attacker to balance your special ones' }); }
		}
		for (const o of opp) if (types.some(t => eff(t, o) > 1)) { s += 5; why.push({ v: 5, t: 'hits the other team\'s Pokémon hard' }); break; }
		return { s, why };
	};
	const strongWhy = (st, base) => {
		const bst = st.reduce((a, b) => a + b, 0);
		if (bst >= base + 120) return `very strong stats (${bst} total)`;
		if (Math.max(st[1], st[3]) >= 120) return `hits very hard (${Math.max(st[1], st[3])} ${st[1] >= st[3] ? 'Attack' : 'Sp. Atk'})`;
		if (st[5] >= 110) return `very fast (${st[5]} Speed)`;
		return 'the best all-round option here';
	};
	// stars: by how good it is for a Pokémon in this mode (legendaries and Megas are all strong, so the bar is higher)
	const modeBase = () => ['legendary', 'mega'].includes(S.settings.mode) ? 110 : 0;
	const stars = v => { const b = modeBase(), n = v < 560 + b ? 1 : v < 640 + b ? 2 : v < 720 + b ? 3 : 4; return '★'.repeat(n) + '<span class="dh-off">' + '★'.repeat(4 - n) + '</span>'; };
	// a Pokémon option: its value with its best later stage (you choose the stage next)
	const monScore = (m, P, seat) => asHard(() => {
		const team = myTeam(P), opp = theirTypes(seat), mode = S.settings.mode;
		const k = W().k;
		const one = x => { const st = stOf(x), ty = x.t || CPU.full(x).t || [], f = fit(ty, st, team, opp), mv = moveScore(W().mq ? moveInfo([x.s], ty, st) : null, P.team.filter(e => e.final || e.mon)); return { v: CPU.monValue(x) + f.s + mv.s + (k ? k * rMon(x) : 0), why: f.why.concat(mv.why), st, x }; };
		let best = one(m);
		const full = CPU.full(m), later = ['standard', 'innate', 'generations'].includes(mode) ? (full.e || []).filter(x => mode !== 'generations' || ((CPU.full(x).g || full.g) === full.g)) : [];
		for (const x of later) { const o = one(CPU.full(x)); if (o.v > best.v) best = { ...o, evo: o.x.n }; }
		if (mode === 'innate') { const abs = full.a || []; if (abs.length) best.v += Math.max(...abs.map(a => CPU.abRating(a))) * 18; }
		return best;
	});
	const reason = (r, others) => {
		const pos = r.why.filter(w => w.v > 0).sort((a, b) => b.v - a.v)[0];
		const neg = r.why.filter(w => w.v < 0).sort((a, b) => a.v - b.v)[0];
		const strong = others.every(o => o === r || stOf(o.x).reduce((a, b) => a + b, 0) <= r.st.reduce((a, b) => a + b, 0) - 30);
		let t = pos && (!strong || pos.v >= 12) ? pos.t : strongWhy(r.st, modeBase());
		if (r.evo) t += ` (as ${r.evo})`;
		return { good: t, warn: neg && neg.v <= -18 ? neg.t : '' };
	};

	// ---- the "your team" panel
	const MOVES = { hazards: ['stealthrock', 'spikes', 'toxicspikes', 'stickyweb'], removal: ['rapidspin', 'defog', 'courtchange', 'tidyup', 'mortalspin'], pivot: ['uturn', 'voltswitch', 'flipturn', 'partingshot', 'teleport', 'chillyreception', 'shedtail'] };
	const mid = n => String(n).toLowerCase().replace(/[^a-z0-9]/g, '');
	let dataAsked = false;
	const roleCheck = P => {
		const has = { hazards: 0, removal: 0, pivot: 0 };
		let any = false;
		for (const e of P.team) {
			if (!e.final && !e.mon) continue;
			const info = moveInfo(speciesOfEntry(e), tOf(e), stOf(e.final || e.mon));
			if (!info) continue; any = true;
			for (const k of Object.keys(has)) if (info[k]) has[k]++;
		}
		return any ? has : null;
	};
	const panel = P => {
		const team = myTeam(P);
		if (!team.length) return '<div class="dh-panel"><b>✨ Your team</b> <span class="note">Pick your first Pokémon: anything strong works. Hints get sharper as your team grows.</span></div>';
		const chips = [];
		const teamT = team.map(m => m.t || []);
		const weak = TYPES.map(a => ({ a, w: teamT.filter(t => eff(a, t) > 1).length, r: teamT.filter(t => eff(a, t) < 1).length })).filter(x => x.w >= 2 && x.w > x.r).sort((a, b) => b.w - a.w);
		weak.slice(0, 3).forEach(x => chips.push(`<span class="dh-chip warn">⚠ ${x.w} weak to ${x.a}${x.r ? '' : ', nothing resists it'}</span>`));
		if (!weak.length && team.length >= 2) chips.push('<span class="dh-chip ok">✓ No shared weak spots</span>');
		const fast = team.filter(m => stOf(m)[5] >= 95).length;
		chips.push(fast ? `<span class="dh-chip ok">⚡ ${fast} fast</span>` : `<span class="dh-chip ${team.length >= 3 ? 'warn' : ''}">⚡ No fast Pokémon yet</span>`);
		const phys = team.filter(m => stOf(m)[1] > stOf(m)[3] + 10).length, spec = team.filter(m => stOf(m)[3] > stOf(m)[1] + 10).length;
		chips.push(`<span class="dh-chip ${team.length >= 3 && (!phys || !spec) ? 'warn' : ''}">⚔ ${phys} physical · ${spec} special</span>`);
		const roles = roleCheck(P);
		if (roles) {
			const L = { hazards: 'hazards (Stealth Rock, Spikes)', removal: 'hazard removal (Rapid Spin, Defog)', pivot: 'a pivot (U-turn, Volt Switch)' };
			for (const k of Object.keys(L)) chips.push(roles[k] ? `<span class="dh-chip ok">✓ ${k === 'pivot' ? 'Pivot' : k === 'hazards' ? 'Hazards' : 'Hazard removal'}</span>` : `<span class="dh-chip ${team.length >= 4 ? 'warn' : ''}" title="None of your Pokémon learn ${L[k]}">✗ No ${L[k].split(' (')[0]}</span>`);
		}
		return `<div class="dh-panel"><b>✨ Your team</b> ${chips.join(' ')}</div>`;
	};

	// ---- marking up the options on screen
	const tag = (el, html, cls = '') => { if (!el) return; const d = document.createElement('div'); d.className = 'dh-note ' + cls; d.innerHTML = html; el.appendChild(d); };
	const badge = el => { if (!el || el.querySelector('.dh-badge')) return; const b = document.createElement('div'); b.className = 'dh-badge'; b.textContent = '✨ Suggested'; el.prepend(b); el.classList.add('dh-best'); };
	const bestOf = arr => arr.reduce((b, x, i) => x.v > arr[b].v ? i : b, 0);

	const markMons = (P, seat, sel) => {
		const rs = P.options.map(m => monScore(m, P, seat));
		const b = bestOf(rs);
		rs.forEach((r, i) => {
			const el = document.querySelector(`${sel}="${i}"]`); if (!el) return;
			const rr = reason(r, rs);
			if (i === b) badge(el);
			tag(el, `<span class="dh-stars">${stars(r.v)}</span>${i === b ? `<span>${esc(rr.good)}</span>` : rr.warn ? `<span class="dh-w">${esc(rr.warn)}</span>` : ''}`);
		});
	};
	const markEvo = P => {
		const team = myTeam(P).slice(0, -1);
		const rs = P.options.map(f => asHard(() => { const full = CPU.full(f), nfe = (full.e || []).length > 0; const plain = CPU.monValue(f), ev = nfe ? CPU.monValue(f, { eviolite: true }) : -Infinity; return { v: Math.max(plain - (nfe ? 40 : 0), ev), ev: nfe && ev > plain - 40 }; }));
		const b = bestOf(rs);
		rs.forEach((r, i) => { const el = document.querySelector(`[data-evo="${i}"]`); if (!el) return; if (i === b) badge(el); tag(el, `<span class="dh-stars">${stars(r.v)}</span>${i === b ? `<span>${r.ev ? 'with an Eviolite it gets much bulkier' : 'the strongest stage'}</span>` : ''}`); });
	};
	// abilities that only boost some moves (Dragon's Maw, Iron Fist, Technician…) are worth what they boost on THIS
	// Pokémon: the best boosted attack it learns, by power and the attacking stat it uses. One weak move (Twister on
	// Masquerain) keeps the ability alive for rerolls, but it isn't a strong pick.
	const NOT_BOOSTS = new Set(['Prankster', 'Mycelium Might', 'Triage', 'Poison Touch', 'Rock Head', 'Unseen Fist', 'Piercing Drill', 'Serene Grace']);
	const boostFit = (name, mon, entry) => {
		const need = typeof DraftEngine !== 'undefined' && DraftEngine.MOVE_NEEDS && DraftEngine.MOVE_NEEDS[name];
		if (!need || NOT_BOOSTS.has(name) || !mon) return { pen: 0 };
		const lists = (entry ? speciesOfEntry(entry) : [mon.s]).map(movesOf);
		if (!lists.length || lists.some(l => !l)) return { pen: 0 };
		const st = stOf(mon), top = Math.max(st[1], st[3]) || 1;
		let best = 0, bestMove = null;
		for (const m of [...new Set(lists.flat())]) {
			if (m.c === 'Status' || !m.p || AWKWARD.has(m.n) || !need(m)) continue;
			const hits = m.f && m.f.includes('M') ? (name === 'Skill Link' ? 5 : 3) : 1;
			const pw = m.p * hits * (m.a ? Math.min(100, m.a) / 100 : 1) * ((m.c === 'Physical' ? st[1] : st[3]) / top);
			if (pw > best) { best = pw; bestMove = m.n; }
		}
		const pen = best >= 75 ? 0 : best >= 55 ? -25 : -60;
		return { pen, best, bestMove };
	};
	// what an ability does for THIS Pokémon, in a line for its card ("On Zapdos: …"), and how much that changes the pick:
	// Contrary with no stat-lowering attacks, Triage with no healing moves, an Attack booster on a special attacker…
	const STAT = ['HP', 'Attack', 'Defense', 'Sp. Atk', 'Sp. Def', 'Speed'];
	const IMMUNE = { 'Levitate': ['Ground'], 'Eelevate': ['Ground'], 'Earth Eater': ['Ground'], 'Flash Fire': ['Fire'], 'Well-Baked Body': ['Fire'], 'Water Absorb': ['Water'], 'Storm Drain': ['Water'], 'Dry Skin': ['Water'],
		'Volt Absorb': ['Electric'], 'Lightning Rod': ['Electric'], 'Motor Drive': ['Electric'], 'Sap Sipper': ['Grass'], 'Thick Fat': ['Fire', 'Ice'], 'Heatproof': ['Fire'], 'Purifying Salt': ['Ghost'], 'Water Bubble': ['Fire'] };
	const PHYS_ONLY = ['Huge Power', 'Pure Power', 'Intrepid Sword', 'Hustle', 'Gorilla Tactics', 'Guts', 'Moxie', 'Toxic Boost', 'Tough Claws', 'Iron Fist', 'Strong Jaw', 'Sharpness', 'Reckless', 'Supreme Overlord', 'Defiant'];
	const names = (ms, n = 3) => { const u = [...new Map(ms.map(m => [m.n, m])).values()].sort((x, y) => (y.p || 0) - (x.p || 0)).map(m => m.n); return u.length > n ? `${u.slice(0, n).join(', ')} and more` : u.join(' and ').replace(/ and (?=.* and )/g, ', '); };
	const abEffect = (name, mon, entry) => {
		if (!mon) return null;
		const lists = (entry ? speciesOfEntry(entry) : [mon.s]).map(movesOf);
		const ms = lists.length && !lists.some(l => !l) ? [...new Set(lists.flat())] : null;
		const st = stOf(mon), ty = mon.t || (CPU.full(mon) || {}).t || [], n = mon.n, phys = st[1] >= st[3] + 10, spec = st[3] >= st[1] + 10;
		const attack = m => m.c !== 'Status' && m.p >= 60 && !AWKWARD.has(m.n);
		if (name === 'Contrary' && ms) {
			const drops = ms.filter(m => attack(m) && /Lowers the user's/.test(m.d || ''));
			const ups = ms.filter(m => m.c === 'Status' && /Raises the user's/.test(m.d || ''));
			const foes = 'drops from foes (Intimidate, Snarl, Icy Wind…) become boosts';
			return drops.length ? { t: `turns the stat drops of ${names(drops)} into boosts; ${foes} too${ups.length ? `, but ${names(ups, 2)} would lower its stats` : ''}`, v: 30 }
				: { t: `only ${foes}: ${n} learns no attacks that lower its own stats${ups.length ? `, and ${names(ups, 2)} would lower its stats instead` : ''}`, v: ups.length ? -70 : -40 };
		}
		if (name === 'Simple' && ms) {
			const ups = ms.filter(m => /Raises the user's/.test(m.d || ''));
			return ups.length ? { t: `doubles the boosts from ${names(ups)}`, v: 0 } : { t: `does little: ${n} learns no moves that raise its stats`, v: -80 };
		}
		if (name === 'Triage' && ms) {
			const heal = ms.filter(m => (m.f || '').includes('H'));
			return heal.length ? { t: `${names(heal)} go${heal.length > 1 ? '' : 'es'} first (+3 priority)`, v: 25 } : { t: `does nothing: ${n} learns no healing moves`, v: -150 };
		}
		if (PHYS_ONLY.includes(name)) {
			if (name === 'Huge Power' || name === 'Pure Power') return { t: `doubles its Attack (${st[1]} → ${st[1] * 2})${st[1] * 2 > st[3] ? '' : `, still below its Sp. Atk ${st[3]}`}`, v: 0 };
			if (spec) return { t: `only helps physical attacks, but ${n} hits harder with Sp. Atk (${st[3]}) than Attack (${st[1]})`, v: -45 };
		}
		if (IMMUNE[name]) {
			const weak = IMMUNE[name].filter(t => eff(t, ty) > 1), what = name === 'Thick Fat' || name === 'Heatproof' || name === 'Water Bubble' || name === 'Purifying Salt' ? 'halves' : 'blocks';
			// Eelevate is Levitate plus a boost to its best stat after each knockout (Levitate with something on top)
			const ko = name === 'Eelevate' ? `, and +1 to its best stat (${STAT[[1, 2, 3, 4, 5].reduce((b, i) => st[i] > st[b] ? i : b, 1)]}) after each KO` : '';
			return { t: `${what} ${IMMUNE[name].join(' and ')} attacks${weak.length ? `: covers its ${weak.join(' and ')} weakness` : ''}${ko}`, v: (weak.length ? 20 : 0) + (ko ? 15 : 0) };
		}
		const pick = re => ms ? ms.filter(m => re(m)) : [];
		const PRANK = ['Thunder Wave', 'Will-O-Wisp', 'Taunt', 'Encore', 'Tailwind', 'Spore', 'Roost', 'Recover', 'Moonlight', 'Reflect', 'Light Screen', 'Nasty Plot', 'Swords Dance', 'Calm Mind', 'Substitute', 'Destiny Bond', 'Parting Shot', 'Haze', 'Toxic', 'Leech Seed', 'Memento', 'Trick Room'];
		const hasType = t => ty.includes(t), sun = { Drought: 1, 'Orichalcum Pulse': 1, 'Desolate Land': 1 }, rain = { Drizzle: 1, 'Primordial Sea': 1 };
		if (sun[name]) { const fire = pick(m => attack(m) && m.t === 'Fire'), sb = pick(m => m.n === 'Solar Beam' || m.n === 'Solar Blade'); return { t: `sets sun: Fire attacks ×1.5${fire.length ? ` (${names(fire, 2)})` : ''}, Water attacks halved${sb.length ? `, ${names(sb)} in one turn` : ''}${hasType('Water') ? `, which hurts ${n}'s own Water attacks` : ''}`, v: 0 }; }
		if (rain[name]) { const wat = pick(m => attack(m) && m.t === 'Water'), acc = pick(m => ['Thunder', 'Hurricane', 'Bleakwind Storm', 'Wildbolt Storm', 'Sandsear Storm'].includes(m.n)); return { t: `sets rain: Water attacks ×1.5${wat.length ? ` (${names(wat, 2)})` : ''}, Fire attacks halved${acc.length ? `, ${names(acc)} never miss${acc.length > 1 ? '' : 'es'}` : ''}`, v: 0 }; }
		if (name === 'Sand Stream') return { t: `sets sand: chip damage to non-Rock/Ground/Steel foes${hasType('Rock') ? `, and ${n}'s Sp. Def ×1.5 (Rock type)` : ''}`, v: 0 };
		if (name === 'Snow Warning') { const bz = pick(m => m.n === 'Blizzard'); return { t: `sets snow${hasType('Ice') ? `: ${n}'s Defense ×1.5 (Ice type)` : ''}${bz.length ? `${hasType('Ice') ? ',' : ':'} Blizzard never misses` : ''}`, v: 0 }; }
		const wspeed = { 'Swift Swim': 'rain', Chlorophyll: 'sun', 'Sand Rush': 'sand', 'Slush Rush': 'snow' };
		if (wspeed[name]) return { t: `doubles its Speed in ${wspeed[name]} (${st[5]} → ${st[5] * 2}); needs a teammate that sets ${wspeed[name]}`, v: 0 };
		if (name === 'Solar Power') return { t: `Sp. Atk ×1.5 in sun (${st[3]} → ${Math.round(st[3] * 1.5)}), loses a little HP each turn; needs sun`, v: spec ? 0 : -30 };
		if (name === 'Intimidate') return { t: `lowers the foe's Attack when it comes in: helps ${n} (Defense ${st[2]}) and the team take physical hits`, v: 0 };
		if (name === 'Regenerator') { const piv = pick(m => MOVEROLE.pivot.includes(mid(m.n))); return { t: `heals 1/3 of its HP each time it switches out${piv.length ? `: great with its ${names(piv, 2)}` : ''}`, v: piv.length ? 10 : 0 }; }
		if (name === 'Multiscale' || name === 'Shadow Shield') { const heal = pick(m => (m.f || '').includes('H') && m.c === 'Status'); return { t: `takes half damage at full HP${heal.length ? `: ${names(heal, 2)} get${heal.length > 1 ? '' : 's'} it back to full` : ', so it wants Leftovers or Heavy-Duty Boots to stay topped up'}`, v: heal.length ? 10 : 0 }; }
		if (name === 'Magic Guard') { const rec = pick(m => attack(m) && /recoil|damage to the user|User loses/i.test(m.d || '')); return { t: `only attacks hurt it: no hazard, poison, burn or Life Orb damage${rec.length ? `, and no recoil from ${names(rec, 2)}` : ': Life Orb is free power'}`, v: 0 }; }
		if (name === 'Sturdy') return { t: `survives any one hit from full HP with 1 HP left`, v: 0 };
		if (name === 'Prankster') { const stm = pick(m => m.c === 'Status' && !/Swagger|Flatter/.test(m.n)); return stm.length ? { t: `status moves go first: ${(k => k.length ? k.slice(0, 3) : stm.slice(0, 3).map(m => m.n))(PRANK.filter(x => stm.some(m => m.n === x))).join(', ').replace(/, ([^,]*)$/, ' and $1')}`, v: 0 } : { t: `does nothing: ${n} learns no status moves`, v: -100 }; }
		if (name === 'Serene Grace') { const se = pick(m => attack(m) && (m.f || '').includes('E')).sort((x, y) => /flinch|paralyz/i.test(y.d || '') - /flinch|paralyz/i.test(x.d || '')).map(m => ({ ...m, p: (/flinch/i.test(m.d || '') ? 2000 : /paralyz/i.test(m.d || '') ? 1000 : 0) + m.p * (m.a ? Math.min(100, m.a) / 100 : 1) })); return se.length ? { t: `doubles the chance of added effects: ${names(se)}`, v: 0 } : { t: `does nothing: no attacks with added effects`, v: -80 }; }
		if (name === 'Protean' || name === 'Libero') return { t: `every attack gets the same-type ×1.5 bonus (${ms ? `${new Set(ms.filter(attack).map(m => m.t)).size} types` : 'all its moves'})`, v: 0 };
		if (name === 'Poison Heal') return { t: `heals 1/8 each turn while poisoned (give it a Toxic Orb)`, v: 0 };
		if (name === 'Unburden') return { t: `doubles its Speed (${st[5]} → ${st[5] * 2}) once its item is used up (a berry, a Gem, a seed)`, v: 0 };
		if (name === 'Speed Boost') return { t: `+1 Speed every turn (${st[5]} → ${Math.round(st[5] * 1.5)} after one turn)`, v: 0 };
		if (name === 'Adaptability') return { t: `its ${ty.join(' and ')} attacks hit harder (×2 instead of ×1.5)`, v: 0 };
		const need = typeof DraftEngine !== 'undefined' && DraftEngine.MOVE_NEEDS && DraftEngine.MOVE_NEEDS[name];
		if (need && ms && !NOT_BOOSTS.has(name)) {
			const hit = ms.filter(m => attack(m) && need(m));
			return hit.length ? { t: `boosts ${names(hit)}`, v: 0 } : { t: `boosts nothing ${n} learns`, v: 0 };
		}
		return null;
	};
	const abScore = (name, mon, team, dead, sig, entry) => { const w = W(), ka = w.kab ?? w.k, fx = abEffect(name, mon, entry); return (dead ? -300 : 0) + (sig ? 60 : 0) + asHard(() => CPU.abFit(name, mon, team)) + boostFit(name, mon, entry).pen + (fx ? fx.v : 0) + (ka ? ka * rAb(name, mon && mon.n) : 0); };
	const abWhy = (name, mon, team, sig, entry) => {
		const W = typeof WEATHER_AB !== 'undefined' ? WEATHER_AB : {}, U = typeof WEATHER_USERS !== 'undefined' ? WEATHER_USERS : {};
		for (const w of Object.keys(U)) {
			if (U[w].includes(name) && team.some(e => e.ability && W[e.ability.n] === w)) return `uses your team's ${w}`;
			if (W[name] === w && team.some(e => e.ability && U[w].includes(e.ability.n))) return `sets ${w} for your team`;
		}
		if (sig) return `${mon.n}'s signature ability`;
		const bf = boostFit(name, mon, entry);
		if (bf.pen < 0) return bf.bestMove ? `only boosts ${bf.bestMove} here` : 'the best fit here';
		const r = CPU.abRating(name);
		return r >= 4 ? 'one of the strongest abilities' : r >= 3 ? 'a strong ability' : 'the best fit here';
	};
	const advInnate = (P, k) => {
		const picks = P.innatePicks || [], e = P.team[k];
		const mon = e.final, others = P.team.map((x, j) => j === k ? null : { final: x.final, ability: picks[j] !== null && picks[j] !== undefined ? (P.options[j] || [])[picks[j]] : null }).filter(Boolean);
		const opts = P.options[k] || []; if (!opts.length) return null;
		const rs = opts.map(a => ({ v: abScore(a.n, mon, others, a.dead, false, e) }));
		return { b: bestOf(rs), rs, mon, others, opts };
	};
	const markInnate = P => {
		P.team.forEach((e, k) => {
			const A = advInnate(P, k); if (!A) return;
			const { b, mon, others, opts } = A, el = document.querySelector(`[data-islot="${k}"][data-iidx="${b}"]`);
			if (el && !el.querySelector('.dh-mini')) { const s = document.createElement('em'); s.className = 'dh-mini'; s.textContent = '✨ ' + abWhy(opts[b].n, mon, others, false, P.team[k]); el.appendChild(s); }
		});
	};
	const advAbility = P => {
		const free = S.settings.freeAbilities, open = P.team.map((e, k) => ({ e, k })).filter(x => !x.e.ability && x.e.final);
		const targets = free ? open : open.slice(0, 1);
		if (!targets.length || !P.options.length) return null;
		const team = P.team.filter(e => e.ability);
		const rs = P.options.map(a => { let best = null; targets.forEach(({ e, k }) => { const live = !a.liveFor || a.liveFor.includes(e.final.n); const v = abScore(a.n, e.final, team, !live || a.dead, a.sig && live, e); if (!best || v > best.v) best = { v, k, mon: e.final, e }; }); return best; });
		return { b: bestOf(rs), rs, team, targets, free };
	};
	const markAbility = (P, seat) => {
		const A = advAbility(P); if (!A) return;
		const { b, rs, team, targets, free } = A;
		rs.forEach((r, i) => {
			const el = document.querySelector(`[data-ab="${i}"]`); if (!el) return;
			if (i === b) badge(el);
			const a = P.options[i];
			const fx = abEffect(a.n, r.mon, r.e);
			if (fx) tag(el, `<span class="dh-fx${fx.v < 0 ? ' dh-w' : ''}">On ${esc(r.mon.n)}: ${esc(fx.t)}</span>`);
			tag(el, `${i === b ? `<span>${esc(abWhy(a.n, r.mon, team, a.sig, r.e))}${free ? ` · best on <b>${esc(r.mon.n)}</b>` : ''}</span>` : r.v < -100 ? '<span class="dh-w">does nothing here</span>' : free ? `<span class="note">best on ${esc(r.mon.n)}</span>` : ''}`);
		});
		// choosing who gets the selected ability
		if (free && selectedAbility !== null && P.options[selectedAbility]) {
			const a = P.options[selectedAbility];
			let bk = null, bv = -Infinity;
			targets.forEach(({ e, k }) => { const live = !a.liveFor || a.liveFor.includes(e.final.n); const v = abScore(a.n, e.final, team, !live, a.sig && live, e); if (v > bv) { bv = v; bk = k; } });
			const btn = document.querySelector(`[data-give="${bk}"]`);
			if (btn && !btn.querySelector('.dh-mini')) btn.insertAdjacentHTML('beforeend', ' <em class="dh-mini">✨</em>');
		}
	};
	const advFuse = (P, seat) => {
		const o = P.options, perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]], team = myTeam(P), opp = theirTypes(seat);
		let best = null;
		asHard(() => {
			for (const [b, t, a] of perms) for (const ab of o[a].ab || []) {
				const dead = (ab.deadOn || []).includes(o[b].n), body = { ...o[b], t: o[t].t };
				const f = fit(o[t].t, o[b].st, team, opp);
				const k = W().k, r = k ? k * (rOf('mon', o[b].n) + rOf('tdon', o[t].n) + rAb(ab.n)) : 0;
				const mv = W().mq ? moveScore(moveInfo([o[b].s, o[t].s, o[a].s], o[t].t, o[b].st), P.team) : { s: 0, why: [] };
				const v = (dead ? -300 : 0) + CPU.monValue(o[b], { types: o[t].t }) + CPU.abFit(ab.n, body, team.map(m => ({ final: m }))) + f.s + r + mv.s;
				if (!best || v > best.v) best = { v, b, t, a, ab: ab.n, why: f.why.concat(mv.why) };
			}
		});
		return best;
	};
	const markFuse = (P, seat) => {
		const o = P.options, best = advFuse(P, seat);
		if (!best) return;
		const box = document.querySelector('.cards.fuse3');
		if (!box || document.querySelector('.dh-fuse')) return;
		const pos = best.why.filter(w => w.v > 0).sort((x, y) => y.v - x.v)[0];
		box.insertAdjacentHTML('beforebegin', `<div class="dh-fuse"><span>✨ Try <b>${esc(o[best.b].n)}</b>'s body, <b>${esc(o[best.t].n)}</b>'s ${esc(o[best.t].t.join('/'))} typing and <b>${esc(best.ab)}</b> from ${esc(o[best.a].n)}${pos ? `: ${esc(pos.t)}` : ''}.</span> <span class="dh-stars">${stars(best.v)}</span> <button id="dhFuse">Use this</button></div>`);
		document.getElementById('dhFuse').onclick = () => { const f = fuseState(P); f.roles = { body: best.b, type: best.t, ability: best.a }; f.ab = best.ab; render(); };
	};
	const megaTeam = P => P.team.map(e => ({ final: e.final, ability: e.ability }));
	const advMegaAssign = P => {
		const ms = P.ms, team = megaTeam(P), perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
		let best = null;
		const kk = W().k;
		asHard(() => perms.forEach(p => { const vs = ms.mons.map((m, k) => CPU.megaBest(m, ms.stones[p[k]], team).v + (kk ? kk * (rOf('mon', m.n) + rOf('stone', ms.stones[p[k]])) : 0)).sort((a, b) => b - a); const v = vs[1] * 2 + vs[2]; if (!best || v > best.v) best = { v, p }; }));
		return best;
	};
	const stoneGain = n => { const s = stoneOf(n); return s ? s.d.reduce((a, b) => a + Math.max(0, b), 0) + (/Primal|Rayquaza/.test(s.mega) ? 60 : 0) : 0; };
	const advMegaBan = slots => slots.reduce((bi, x, i) => stoneGain(x.stone) > stoneGain(slots[bi].stone) ? i : bi, 0);
	const advMegaPick = P => {
		const ms = P.ms, team = megaTeam(P);
		const kk = W().k;
		const rs = ms.slots.map((x, j) => asHard(() => { const mb = CPU.megaBest(x.mon, x.stone, team); return { v: mb.v + Math.max(...(ms.abilities[j] || ['']).map(a => CPU.abRating(a) * 18 + (kk ? kk * rAb(a) : 0))) + (kk ? kk * (rOf('mon', x.mon.n) + rOf('stone', x.stone)) : 0), mb }; }));
		return { rs, b: bestOf(rs) };
	};
	const markMega = (P, seat) => {
		const ms = P.ms; if (!ms) return;
		const team = P.team.map(e => ({ final: e.final, ability: e.ability }));
		if (P.stage === 'assign' && ms.mons && ms.stones) {
			const best = advMegaAssign(P);
			if (!best || document.querySelector('.dh-fuse')) return;
			const box = document.querySelector('.cards.fuse3');
			box && box.insertAdjacentHTML('beforebegin', `<div class="dh-fuse"><span>✨ Spread your power: ${ms.mons.map((m, k) => `<b>${esc(ms.stones[best.p[k]])}</b> → ${esc(m.n)}`).join(', ')}. Your opponent bans one, so the two left should still be good.</span> <button id="dhMega">Use this</button></div>`);
			const btn = document.getElementById('dhMega'); if (btn) btn.onclick = () => { megaState(P).assign = best.p.slice(); render(); };
		}
		if (P.stage === 'ban') {
			const other = S.players[1 - seat], slots = (other.ms && other.ms.slots) || [];
			if (!slots.length) return;
			const b = advMegaBan(slots);
			const el = document.querySelector(`[data-mslook="${b}"]`);
			if (el) { badge(el); tag(el, '<span>gives the biggest boost</span>'); }
		}
		if (P.stage === 'megaPick' && ms.slots) {
			const { rs, b } = advMegaPick(P);
			rs.forEach((r, j) => { const el = document.querySelector(`[data-mspick="${j}"]`); if (!el) return; if (j === b) badge(el); tag(el, `<span class="dh-stars">${stars(r.mb.v)}</span>${j === b ? `<span>best as ${esc(r.mb.t.join('/'))}</span>` : ''}`); });
			const f = megaState(P);
			if (f.pick !== null && rs[f.pick]) {
				const mb = rs[f.pick].mb;
				const t1 = document.querySelector(`[data-mst1="${mb.t1}"]`), t2 = document.querySelector(`[data-mst2="${mb.t2}"]`);
				[t1, t2].forEach(x => { if (x && !x.textContent.includes('✨')) x.textContent += ' ✨'; });
			}
		}
	};

	// ---- after each render of the draft screen
	const decorate = seat => {
		const P = seat !== null && S && S.players ? S.players[seat] : null;
		const stage = document.getElementById('stage');
		if (!stage || !P || S.phase !== 'drafting' || P.stage === 'done' || MODE === 'watch' || !DATA) return;
		if (!allowed()) return;
		helpSeat = seat;
		const isOn = on();
		const head = document.createElement('div');
		head.className = 'dh-head';
		head.innerHTML = `<button class="dh-toggle ${isOn ? 'on' : ''}" aria-pressed="${isOn}" title="Hints only you can see">✨ Draft help: ${isOn ? 'on' : 'off'}</button>`;
		head.querySelector('button').onclick = toggle;
		stage.prepend(head);
		if (!isOn) return;
		try {
			head.insertAdjacentHTML('afterend', panel(P));
			const mode = S.settings.mode;
			if (mode === 'megastone') markMega(P, seat);
			else if (P.stage === 'pickMon') markMons(P, seat, '[data-mon');
			else if (P.stage === 'chooseEvo') markEvo(P);
			else if (P.stage === 'pickInnate') markInnate(P);
			else if (P.stage === 'pickAbility') markAbility(P, seat);
			else if (P.stage === 'fuse') markFuse(P, seat);
		} catch (e) { console.warn('draft help:', e); }
	};
	return { decorate, on, allowed, toggle, setSeat: k => { helpSeat = k; }, monScore, advInnate, advAbility, advFuse, advMegaAssign, advMegaBan, advMegaPick, bestOf, abScore, abEffect };
})();

(() => {
	if (typeof document === 'undefined' || !document.head) return;
	const css = document.createElement('style');
	css.textContent = `
.dh-head { display: flex; justify-content: flex-end; margin: -4px 0 6px; }
.dh-toggle { font-size: 12px; padding: 4px 10px; border-radius: 999px; opacity: .8; }
.dh-toggle.on { opacity: 1; background: linear-gradient(135deg, #fff6cf, #ffe39a); border-color: #e0b84a; color: #4a3000; }
.dh-panel { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px 10px; margin: 0 0 10px; border-radius: 12px; background: rgba(255, 236, 170, .25); border: 1px dashed #e0b84a; font-size: 13px; }
.dh-chip { display: inline-block; padding: 2px 8px; border-radius: 999px; background: rgba(0,0,0,.06); white-space: nowrap; }
.dh-chip.warn { background: #ffe1dc; color: #9a2b19; }
.dh-chip.ok { background: #ddf5e3; color: #1d6b37; }
.dh-badge { position: absolute; top: -10px; left: 50%; transform: translateX(-50%); z-index: 3; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 800; white-space: nowrap;
	background: linear-gradient(135deg, #ffe58a, #ffbf3c); color: #5a3b00; box-shadow: 0 2px 8px rgba(200,140,0,.4); }
.dh-best { position: relative; box-shadow: 0 0 0 3px #ffcc45, 0 6px 20px rgba(255,190,40,.35) !important; }
.dh-note { margin-top: 6px; font-size: 12px; line-height: 1.35; text-align: center; display: flex; flex-direction: column; gap: 2px; }
.dh-stars { color: #e3a300; letter-spacing: 1px; font-size: 14px; } .dh-off { color: rgba(0,0,0,.15); }
.dh-w { color: #b3412c; }
.dh-fx { font-weight: 600; color: #8fd0ff; }
.dh-fx.dh-w { color: #ff9a85; }
.dh-mini { display: block; font-style: normal; font-size: 11px; font-weight: 700; color: #a06b00; margin-top: 3px; }
.dh-fuse { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: center; padding: 8px 12px; margin: 0 0 10px; border-radius: 12px; background: rgba(255, 236, 170, .3); border: 1px dashed #e0b84a; font-size: 13px; text-align: center; }
.dh-fuse button { font-size: 12px; padding: 4px 12px; }
`;
	document.head.appendChild(css);
})();
