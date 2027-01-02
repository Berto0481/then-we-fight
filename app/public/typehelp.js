// Type help during battles (for players still learning type matchups). Uses the type chart in recommend.js.
//   - each move button says how well it works on the opposing Pokémon (super effective, not very effective, no effect):
//     always on
//   - switch buttons say who matches up well, and one gets a ⭐ suggestion; plus the damage calc in move tooltips:
//     these follow the "Hints" switch in the battle header
//   - a type chart you can open any time, starting with what works against the current foe
// Only uses what both players can see: the foe's species, types (incl. Fusion types, Tera, type changes), and any
// revealed ability or item. A fainted foe counts as gone, so while both sides pick replacements there are no hints at
// all: the other player's pick is unknown until both are sent out. Each player can turn it off for themselves ("Type hints" in the battle header).
'use strict';

const hintsOn = () => localStorage.getItem('dr-hints') !== 'off';
const TH_ID = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
let TH_MOVE_ID = null;
const moveById = id => {
	if (!BD) return null;
	if (!TH_MOVE_ID) TH_MOVE_ID = new Map(BD.moves.map(m => [TH_ID(m.n), m]));
	return TH_MOVE_ID.get(TH_ID(id)) || (BD.moveByName && BD.moveByName.get(String(id).toLowerCase())) || null;
};

// the opposing active Pokémon, as far as this player can see them
function foeView(seat) {
	const me = sideOf(seat), foe = me === 'p1' ? 'p2' : 'p1';
	const vb = typeof viewerBattle === 'function' ? viewerBattle() : null;
	const names = foeActives(seat);
	const oppTeam = (S.players[1 - seat] && S.players[1 - seat].team) || [];
	const w = typeof viewerWin === 'function' ? viewerWin() : null;
	return names.map((name, k) => {
		if (!name) return null;
		const f = vb && vb[foe] && vb[foe].active ? vb[foe].active[k] : null;
		if (f && (f.hp === 0 || f.fainted)) return null;
		if (f && f.speciesForme && f.speciesForme.split('-')[0] !== name.split('-')[0] && !f.volatiles?.transform) return null; // the viewer hasn't caught up with the log yet: don't guess
		const species = (f && f.speciesForme) || name;
		const fins = oppTeam.map(e => e.final).filter(Boolean);
		const drafted = fins.find(x => x.n === species || x.n === name) || fins.find(x => name.startsWith(x.n.split('-')[0]));
		let types = drafted ? drafted.t.slice(0, 2) : null;
		if (!types) try { types = w && w.Dex ? w.Dex.species.get(species).types.slice() : null; } catch (e) {}
		if (!types) return null;
		const tc = f && f.volatiles && f.volatiles.typechange;
		if (tc && tc[1]) types = String(tc[1]).split('/').filter(Boolean);
		if (f && f.terastallized && f.terastallized !== 'Stellar') types = [f.terastallized];
		return { name: species.split('-')[0] === name.split('-')[0] ? name : species, types, ability: f && (f.ability || ''), item: f && (f.item || ''),
			moves: f && f.moveTrack ? f.moveTrack.map(x => x[0]) : [], weather: vb && vb.weather };
	});
}

// our own active Pokémon
function myMon(seat, p) {
	const name = p.details.split(',')[0];
	const f = monFromDetails(seat, p.details);
	let types = f ? f.t.slice(0, 2) : [];
	if (p.terastallized && p.terastallized !== 'Stellar') types = [p.terastallized];
	return { name, types, ability: p.ability || p.baseAbility || '', tera: p.terastallized };
}

const ABSORB = { levitate: 'Ground', earthEater: 'Ground', eartheater: 'Ground', flashfire: 'Fire', wellbakedbody: 'Fire', waterabsorb: 'Water', stormdrain: 'Water', dryskin: 'Water',
	voltabsorb: 'Electric', lightningrod: 'Electric', motordrive: 'Electric', sapsipper: 'Grass' };
// how well a move of ours works on one foe: a multiplier, or null for "can't tell / not about types"
function moveEffect(move, me, foe, weather) {
	if (!move || !foe) return null;
	let type = move.t;
	const ab = TH_ID(me.ability);
	if (move.n === 'Tera Blast' && me.tera) type = me.tera;
	if (move.n === 'Weather Ball') type = ({ sunnyday: 'Fire', desolateland: 'Fire', raindance: 'Water', primordialsea: 'Water', sandstorm: 'Rock', snowscape: 'Ice', snow: 'Ice', hail: 'Ice' })[TH_ID(weather)] || 'Normal';
	if (move.f && move.f.includes('N')) type = ({ aerilate: 'Flying', pixilate: 'Fairy', refrigerate: 'Ice', galvanize: 'Electric' })[ab] || type;
	if (ab === 'normalize') type = 'Normal';
	if (move.c === 'Status') {
		// the few status moves whose typing decides whether they work at all
		const t = foe.types;
		const no = (move.n === 'Thunder Wave' && (t.includes('Ground') || t.includes('Electric')))
			|| (['Toxic', 'Poison Powder', 'Toxic Thread', 'Poison Gas'].includes(move.n) && (t.includes('Steel') || t.includes('Poison')) && ab !== 'corrosion')
			|| (move.n === 'Will-O-Wisp' && t.includes('Fire'))
			|| (['Spore', 'Sleep Powder', 'Stun Spore', 'Poison Powder', 'Rage Powder', 'Leech Seed', 'Cotton Spore', 'Magic Powder'].includes(move.n) && t.includes('Grass'))
			|| (move.n === 'Glare' && false);
		return no ? { mult: 0, type, why: `${foe.name} can't be affected` } : null;
	}
	if (['Seismic Toss', 'Night Shade', 'Super Fang', 'Ruination', "Nature's Madness", 'Final Gambit', 'Endeavor', 'Counter', 'Mirror Coat', 'Metal Burst', 'Psywave'].includes(move.n)) {
		const immune = (move.n === 'Seismic Toss' && foe.types.includes('Ghost')) || (move.n === 'Night Shade' && foe.types.includes('Normal'));
		return immune ? { mult: 0, type, why: '' } : null; // fixed damage: types don't change it
	}
	let mult = effOf(type, foe.types);
	if ((ab === 'scrappy' || ab === 'mindseye') && (type === 'Normal' || type === 'Fighting') && foe.types.includes('Ghost')) mult = effOf(type, foe.types.filter(t => t !== 'Ghost'));
	if (move.n === 'Freeze-Dry' && foe.types.includes('Water')) mult *= 4;
	if (move.n === 'Flying Press') mult *= effOf('Flying', foe.types);
	if (move.n === 'Thousand Arrows' && foe.types.includes('Flying')) mult = effOf('Ground', foe.types.filter(t => t !== 'Flying'));
	const breaker = ['moldbreaker', 'teravolt', 'turboblaze', 'myceliummight'].includes(ab);
	const fab = TH_ID(foe.ability);
	if (!breaker && ABSORB[fab] === type) return { mult: 0, type, why: `${foe.name}'s ${foe.ability}` };
	if (!breaker && fab === 'wonderguard' && mult < 2) return { mult: 0, type, why: `${foe.name}'s Wonder Guard` };
	if (type === 'Ground' && TH_ID(foe.item) === 'airballoon' && move.n !== 'Thousand Arrows') return { mult: 0, type, why: `${foe.name}'s Air Balloon` };
	return { mult, type, why: '' };
}
function effLabel(mult) {
	if (mult === 0) return ['eff0', 'No effect'];
	if (mult >= 4) return ['eff4', 'Super effective ×4'];
	if (mult >= 2) return ['eff2', 'Super effective'];
	if (mult <= 0.25) return ['effq', 'Barely effective ×¼'];
	if (mult <= 0.5) return ['effh', 'Not very effective'];
	return ['eff1', 'Normal damage'];
}
// the little tag on a move button
function moveHintHTML(seat, act, k, p) { // always shown (like Showdown's own move buttons), whatever the Hints switch says
	const foes = foeView(seat).filter(Boolean);
	const move = moveById(act.moves[k].id || act.moves[k].move);
	if (!foes.length || !move) return '';
	const me = myMon(seat, p);
	const tags = foes.map(f => { const e = moveEffect(move, me, f, f.weather); return e ? [f, e] : null; }).filter(Boolean);
	if (!tags.length) return '';
	return `<span class="effs">${tags.map(([f, e]) => { const [cls, txt] = effLabel(e.mult);
		return `<i class="eff ${cls}" title="${esc(e.why || `${e.type} vs ${f.types.join('/')}`)}">${foes.length > 1 ? `${esc(f.name)}: ` : ''}${txt}</i>`; }).join('')}</span>`;
}

// how one of our Pokémon matches up against the foes: { score, line, good, bad }
function matchup(seat, p, foes) {
	const me = myMon(seat, p);
	if (!me.types.length) return null;
	let worstIn = 0, worstType = '', bestOut = 0, bestMove = '';
	for (const f of foes) {
		// what it can hit us with: its own types, plus moves it has shown
		const attacks = new Set([...f.types, ...f.moves.map(n => (BD.moveByName.get(String(n).toLowerCase()) || {})).filter(m => m.c && m.c !== 'Status').map(m => m.t)]);
		for (const t of attacks) {
			let e = effOf(t, me.types);
			if (ABSORB[TH_ID(me.ability)] === t) e = 0;
			if (e > worstIn) { worstIn = e; worstType = t; }
		}
		for (const id of p.moves || []) {
			const m = moveById(id);
			if (!m || m.c === 'Status') continue;
			const e = moveEffect(m, me, f, f.weather);
			if (e && e.mult > bestOut) { bestOut = e.mult; bestMove = m.n; }
		}
	}
	const resists = worstIn <= 0.5;
	let line, good = false, bad = false;
	if (worstIn === 0 && foes.length) { line = 'Immune to its attacks'; good = true; }
	else if (resists && bestOut >= 2) { line = `Resists it, ${bestMove} is super effective`; good = true; }
	else if (resists) { line = 'Resists its attacks'; good = true; }
	else if (worstIn >= 2) { line = `Weak to ${worstType}${worstIn >= 4 ? ' ×4' : ''}`; bad = true; }
	else if (bestOut >= 2) { line = `${bestMove} is super effective`; good = true; }
	else line = 'Even matchup';
	const score = (bestOut || 1) * 1.2 / Math.max(worstIn, 0.25);
	return { score, line, good, bad };
}
// tags for the switch buttons; returns { [slotIndex]: html } and marks one ⭐ suggestion
function switchHints(seat, list) {
	if (!hintsOn()) return {};
	const foes = foeView(seat).filter(Boolean);
	if (!foes.length) return {};
	const res = {};
	let best = null;
	for (const x of list) {
		const m = matchup(seat, x.p, foes);
		if (!m) continue;
		res[x.i] = m;
		if (m.good && (!best || m.score > best.score)) best = { i: x.i, score: m.score };
	}
	const out = {};
	for (const [i, m] of Object.entries(res)) out[i] = `<span class="swhint ${m.bad ? 'bad' : m.good ? 'good' : ''}">${best && best.i === Number(i) ? '⭐ ' : ''}${esc(m.line)}</span>`;
	return out;
}
// a warning above the moves when the Pokémon in battle is in trouble and a better switch exists
function stayHint(seat, p, list) {
	if (!hintsOn() || !p) return '';
	const foes = foeView(seat).filter(Boolean);
	if (!foes.length) return '';
	const now = matchup(seat, p, foes);
	if (!now || !now.bad) return '';
	const alt = list.map(x => ({ x, m: matchup(seat, x.p, foes) })).filter(o => o.m && o.m.good).sort((a, b) => b.m.score - a.m.score)[0];
	return `<div class="stayhint">⚠ ${esc(p.details.split(',')[0])} is ${esc(now.line.toLowerCase())} against ${esc(foes.map(f => f.name).join(' & '))}.${alt ? ` ${esc(alt.x.p.details.split(',')[0])} would match up better (⭐ below).` : ''}</div>`;
}

// ---------- the type chart ----------
const TH_SHORT = { Normal: 'NOR', Fire: 'FIR', Water: 'WAT', Electric: 'ELE', Grass: 'GRA', Ice: 'ICE', Fighting: 'FIG', Poison: 'POI', Ground: 'GRO', Flying: 'FLY', Psychic: 'PSY', Bug: 'BUG', Rock: 'ROC', Ghost: 'GHO', Dragon: 'DRA', Dark: 'DAR', Steel: 'STE', Fairy: 'FAI' };
function typeChip(t) { return `<span class="type" style="background:${TYPE_COLORS[t] || '#777'}">${String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')}</span>`; }
function openTypeChart() {
	const seat = battleSeat();
	const foes = (BT.status && BT.status.phase === 'battle' && !watching()) ? foeView(seat).filter(Boolean) : [];
	const foeBlock = f => {
		const by = { 4: [], 2: [], 0.5: [], 0.25: [], 0: [] };
		for (const t of R_TYPES) { const e = effOf(t, f.types); if (by[e]) by[e].push(t); }
		const row = (label, list, cls) => list.length ? `<div class="tcrow"><b class="${cls}">${label}</b> ${list.map(typeChip).join(' ')}</div>` : '';
		return `<div class="tcfoe"><h3>Against ${esc(f.name)} ${f.types.map(typeChip).join(' ')}</h3>
			${row('Super effective ×4', by[4], 'eff4')}${row('Super effective ×2', by[2], 'eff2')}
			${row('Not very effective ×½', by[0.5], 'effh')}${row('Barely effective ×¼', by[0.25], 'effq')}${row('No effect', by[0], 'eff0')}</div>`;
	};
	const grid = `<div class="tcgridwrap"><table class="tcgrid"><tr><th class="corner">ATK ↓ / DEF →</th>${R_TYPES.map(t => `<th style="background:${TYPE_COLORS[t]}" title="${t}">${TH_SHORT[t]}</th>`).join('')}</tr>
		${R_TYPES.map(a => `<tr><th style="background:${TYPE_COLORS[a]}">${a}</th>${R_TYPES.map(d => { const e = effOf(a, [d]);
			return `<td class="${e === 2 ? 'c2' : e === 0.5 ? 'ch' : e === 0 ? 'c0' : ''}" title="${a} → ${d}: ×${e}">${e === 2 ? '2' : e === 0.5 ? '½' : e === 0 ? '0' : ''}</td>`; }).join('')}</tr>`).join('')}</table></div>`;
	const wrap = document.createElement('div');
	wrap.className = 'modal';
	wrap.innerHTML = `<div class="panel modal-card party typechart">
		<h3 class="display">Type chart</h3>
		${foes.map(foeBlock).join('')}
		<div class="note">Rows are the attack's type, columns the defending type. <b class="eff2">2</b> = super effective (double damage),
			<b class="effh">½</b> = not very effective, <b class="eff0">0</b> = no effect. A Pokémon with two types multiplies both: ×2 × ×2 = ×4.
			Attacks of the user's own type do 1.5× more (STAB).</div>
		${grid}
		<div class="center" style="padding-top:10px"><button class="primary" id="tcClose">Close</button></div></div>`;
	document.body.appendChild(wrap);
	const close = () => wrap.remove();
	wrap.onclick = e => { if (e.target === wrap) close(); };
	wrap.querySelector('#tcClose').onclick = close;
}
