// Team builder — after the draft, set each Pokémon's item, moves, nature, EVs, IVs, Tera Type and
// level, and get a Showdown paste. Runs only in your browser: nothing is sent to your opponent.
// Uses helpers from index.html: $, esc, sprite, types, toast, TYPE_COLORS, S, MODE.
'use strict';

const B_STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const B_LABELS = ['HP', 'Atk', 'Def', 'SpA', 'SpD', 'Spe'];
const NATURES = {
	Hardy: [], Lonely: ['atk', 'def'], Brave: ['atk', 'spe'], Adamant: ['atk', 'spa'], Naughty: ['atk', 'spd'],
	Bold: ['def', 'atk'], Docile: [], Relaxed: ['def', 'spe'], Impish: ['def', 'spa'], Lax: ['def', 'spd'],
	Timid: ['spe', 'atk'], Hasty: ['spe', 'def'], Serious: [], Jolly: ['spe', 'spa'], Naive: ['spe', 'spd'],
	Modest: ['spa', 'atk'], Mild: ['spa', 'def'], Quiet: ['spa', 'spe'], Bashful: [], Rash: ['spa', 'spd'],
	Calm: ['spd', 'atk'], Gentle: ['spd', 'def'], Sassy: ['spd', 'spe'], Careful: ['spd', 'spa'], Quirky: [],
};
const TERA_TYPES = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying',
	'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy', 'Stellar'];
const EV_TOTAL = 510, EV_MAX = 252;

let BD = null; // builder data: { moves, moveByName, items, itemByName, learn }
let BUILD = null; // { seat, team, sets: [...] }
let learnableOnly = localStorage.getItem('dr-learnable') !== '0';

async function loadBuilderData() {
	if (BD) return BD;
	const v = '?v=__BUILD__';
	const [moves, items, learn] = await Promise.all(['moves', 'items', 'learnsets'].map(f => fetch(`data/${f}.json${v}`).then(r => r.json())));
	BD = {
		moves, items, learn,
		moveByName: new Map(moves.map(m => [m.n.toLowerCase(), m])),
		itemByName: new Map(items.map(i => [i.n.toLowerCase(), i])),
	};
	return BD;
}
function learnableMoves(spriteId) {
	const li = BD.learn.by[spriteId];
	if (li === undefined || !BD.learn.lists[li]) return null;
	return BD.learn.lists[li].split(',').map(x => BD.moves[parseInt(x, 36)]);
}

// ---------- saved sets ----------
const setKey = (seat, i, entry) => `${S.players[seat].name}|${i}|${entry.final.n}`;
function loadSets(seat, team) {
	let saved = {};
	try { saved = JSON.parse(localStorage.getItem('dr-builds') || '{}'); } catch {}
	return team.map((e, i) => {
		const d = saved[setKey(seat, i, e)];
		return {
			item: '', moves: ['', '', '', ''], nature: 'Serious', level: 100, tera: e.final.t[0],
			evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
			ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
			...(d || {}),
		};
	});
}
function saveSets() {
	let saved = {};
	try { saved = JSON.parse(localStorage.getItem('dr-builds') || '{}'); } catch {}
	BUILD.team.forEach((e, i) => { saved[setKey(BUILD.seat, i, e)] = BUILD.sets[i]; });
	try { localStorage.setItem('dr-builds', JSON.stringify(saved)); } catch {}
}

// ---------- math + export ----------
function calcStats(entry, set) {
	const base = entry.final.st, L = set.level, nat = NATURES[set.nature] || [];
	return B_STATS.map((s, i) => {
		const core = Math.floor((2 * base[i] + set.ivs[s] + Math.floor(set.evs[s] / 4)) * L / 100);
		if (s === 'hp') return entry.final.n === 'Shedinja' ? 1 : core + L + 10;
		const mod = nat[0] === s ? 1.1 : nat[1] === s ? 0.9 : 1;
		return Math.floor((core + 5) * mod);
	});
}
const evTotal = set => B_STATS.reduce((a, s) => a + set.evs[s], 0);
function exportSet(entry, set) {
	const lines = [`${entry.final.n}${set.item ? ` @ ${set.item}` : ''}`, `Ability: ${entry.ability.n}`];
	if (set.level !== 100) lines.push(`Level: ${set.level}`);
	if (set.tera) lines.push(`Tera Type: ${set.tera}`);
	const evs = B_STATS.map((s, i) => set.evs[s] ? `${set.evs[s]} ${B_LABELS[i]}` : '').filter(Boolean);
	if (evs.length) lines.push(`EVs: ${evs.join(' / ')}`);
	lines.push(`${set.nature} Nature`);
	const ivs = B_STATS.map((s, i) => set.ivs[s] !== 31 ? `${set.ivs[s]} ${B_LABELS[i]}` : '').filter(Boolean);
	if (ivs.length) lines.push(`IVs: ${ivs.join(' / ')}`);
	for (const m of set.moves) if (m.trim()) lines.push(`- ${m.trim()}`);
	return lines.join('\n');
}
function problems() {
	const out = [];
	BUILD.team.forEach((e, i) => {
		const set = BUILD.sets[i], n = e.final.n;
		const moves = set.moves.filter(m => m.trim());
		if (!moves.length) out.push(`${n} has no moves (Showdown needs at least one).`);
		for (const m of moves) if (!BD.moveByName.has(m.trim().toLowerCase())) out.push(`${n}: "${m}" isn't a move.`);
		if (new Set(moves.map(m => m.trim().toLowerCase())).size < moves.length) out.push(`${n} has the same move twice.`);
		if (set.item && !BD.itemByName.has(set.item.toLowerCase())) out.push(`${n}: "${set.item}" isn't an item.`);
		if (evTotal(set) > EV_TOTAL) out.push(`${n} has more than ${EV_TOTAL} EVs.`);
	});
	return out;
}
function renderProblems() {
	const list = problems();
	$('bproblems').innerHTML = list.length
		? `<div style="color:var(--accent2);font-size:13px">Fix before pasting:<br>${list.map(esc).join('<br>')}</div>`
		: '<div style="color:var(--good);font-size:13px">✓ Team is ready to paste.</div>';
}
const exportTeam = () => BUILD.team.map((e, i) => exportSet(e, BUILD.sets[i])).join('\n\n') + '\n';

// ---------- UI ----------
function moveInfo(name, learnable) {
	if (!name.trim()) return '<span class="muted">—</span>';
	const m = BD.moveByName.get(name.trim().toLowerCase());
	if (!m) return '<span style="color:var(--accent2)">Unknown move</span>';
	const warn = learnable && !learnable.includes(m) ? ' <span class="tag" title="This Pokémon can\'t normally learn it. Your Fusions format still allows it.">not learnable</span>' : '';
	return `<span class="type" style="background:${TYPE_COLORS[m.t] || '#777'}">${m.t}</span> ${m.c}` +
		`${m.p ? ` · ${m.p} BP` : ''}${m.a ? ` · ${m.a}%` : ''}${warn} <span class="muted" title="${esc(m.d)}">ⓘ</span>`;
}
function natureLabel(n) {
	const nat = NATURES[n];
	return nat.length ? `${n} (+${B_LABELS[B_STATS.indexOf(nat[0])]} −${B_LABELS[B_STATS.indexOf(nat[1])]})` : `${n} (neutral)`;
}
function cardHTML(entry, set, i) {
	const learnable = learnableMoves(entry.final.s);
	const listId = learnableOnly && learnable ? `dl-moves-${i}` : 'dl-allmoves';
	const stats = calcStats(entry, set), nat = NATURES[set.nature] || [];
	const left = EV_TOTAL - evTotal(set);
	return `<div class="panel bcard" data-i="${i}">
		<div class="bhead">${sprite(entry.final.s)}<div><h3>${esc(entry.final.n)}</h3>${types(entry.final.t)}
			<div class="ab">${esc(entry.ability.n)}</div></div></div>
		${learnable ? `<datalist id="dl-moves-${i}">${learnable.map(m => `<option value="${esc(m.n)}">`).join('')}</datalist>` : ''}
		<div class="bgrid">
			<label>Item</label><input data-f="item" list="dl-items" value="${esc(set.item)}" placeholder="(none)">
			<label>Nature</label><select data-f="nature">${Object.keys(NATURES).map(n => `<option value="${n}" ${n === set.nature ? 'selected' : ''}>${natureLabel(n)}</option>`).join('')}</select>
			<label>Tera Type</label><select data-f="tera">${TERA_TYPES.map(t => `<option ${t === set.tera ? 'selected' : ''}>${t}</option>`).join('')}</select>
			<label>Level</label><input data-f="level" type="number" min="1" max="100" value="${set.level}">
		</div>
		<div class="bmoves">${set.moves.map((m, k) => `<div class="bmove"><input data-move="${k}" list="${listId}" value="${esc(m)}" placeholder="Move ${k + 1}">
			<div class="minfo" data-minfo="${k}">${moveInfo(m, learnable)}</div></div>`).join('')}</div>
		<table class="bstats"><tr><th></th><th>Base</th><th>EVs</th><th>IVs</th><th>Stat</th></tr>
			${B_STATS.map((s, k) => `<tr><td>${B_LABELS[k]}</td><td class="muted">${entry.final.st[k]}</td>
				<td><input data-ev="${s}" type="number" min="0" max="252" step="4" value="${set.evs[s]}"></td>
				<td><input data-iv="${s}" type="number" min="0" max="31" value="${set.ivs[s]}"></td>
				<td data-stat="${s}" class="${nat[0] === s ? 'plus' : nat[1] === s ? 'minus' : ''}">${stats[k]}</td></tr>`).join('')}
		</table>
		<div class="evleft ${left < 0 ? 'over' : ''}" data-evleft>EVs left: ${left}</div>
	</div>`;
}
function refreshCard(i) {
	const card = document.querySelector(`.bcard[data-i="${i}"]`);
	const entry = BUILD.team[i], set = BUILD.sets[i];
	const stats = calcStats(entry, set), nat = NATURES[set.nature] || [], learnable = learnableMoves(entry.final.s);
	B_STATS.forEach((s, k) => {
		const td = card.querySelector(`[data-stat="${s}"]`);
		td.textContent = stats[k];
		td.className = nat[0] === s ? 'plus' : nat[1] === s ? 'minus' : '';
	});
	const left = EV_TOTAL - evTotal(set);
	const el = card.querySelector('[data-evleft]');
	el.textContent = `EVs left: ${left}`;
	el.classList.toggle('over', left < 0);
	set.moves.forEach((m, k) => { card.querySelector(`[data-minfo="${k}"]`).innerHTML = moveInfo(m, learnable); });
	$('bpaste').value = exportTeam();
	renderProblems();
	saveSets();
}

async function openBuilder(seat) {
	const p = S.players[seat];
	if (!p || p.hidden || !p.team.every(e => e.final && e.ability)) return toast('That team is not ready yet.');
	$('builder').innerHTML = '<div class="panel center"><span class="spin">◐</span> Loading moves and items…</div>';
	$('builder').style.display = '';
	document.querySelector('main').style.display = 'none';
	await loadBuilderData();
	BUILD = { seat, team: p.team, sets: loadSets(seat, p.team) };
	renderBuilder();
	window.scrollTo(0, 0);
}
function closeBuilder() {
	$('builder').style.display = 'none';
	document.querySelector('main').style.display = '';
}
function renderBuilder() {
	const p = S.players[BUILD.seat];
	const other = MODE === 'test' && S.players[1 - BUILD.seat] ? `<button id="bOther">Build ${esc(S.players[1 - BUILD.seat].name)}'s team</button>` : '';
	$('builder').innerHTML = `
		<div class="panel bbar">
			<button id="bBack">← Back to draft</button>
			<h2 style="flex:1;text-align:center">${esc(p.name)}'s team</h2>
			${other}
			<label class="note"><input type="checkbox" id="bLearn" ${learnableOnly ? 'checked' : ''}> Only suggest moves each Pokémon can learn</label>
		</div>
		<datalist id="dl-items">${BD.items.map(i => `<option value="${esc(i.n)}">`).join('')}</datalist>
		<datalist id="dl-allmoves">${BD.moves.map(m => `<option value="${esc(m.n)}">`).join('')}</datalist>
		<div class="bcards">${BUILD.team.map((e, i) => cardHTML(e, BUILD.sets[i], i)).join('')}</div>
		<div class="panel">
			<h3 class="display" style="margin-bottom:6px">Showdown paste</h3>
			<div class="note">In your Fusion Showdown: Teambuilder → New Team → format <b>[Gen 9] National Dex Hackmons Fusions</b> → Import from text → paste → Save. Then challenge your friend.</div>
			<div id="bproblems" style="margin-top:8px"></div>
			<textarea id="bpaste" readonly style="min-height:260px;margin-top:8px">${esc(exportTeam())}</textarea>
			<div class="center" style="padding:8px 0"><button class="primary" id="bCopy">COPY TEAM</button></div>
		</div>`;
	bindBuilder();
	renderProblems();
}
function bindBuilder() {
	$('bBack').onclick = closeBuilder;
	if ($('bOther')) $('bOther').onclick = () => openBuilder(1 - BUILD.seat);
	$('bLearn').onchange = e => {
		learnableOnly = e.target.checked;
		localStorage.setItem('dr-learnable', learnableOnly ? '1' : '0');
		renderBuilder();
	};
	$('bCopy').onclick = () => {
		const ta = $('bpaste'); ta.select();
		(navigator.clipboard ? navigator.clipboard.writeText(ta.value) : Promise.reject()).then(() => toast('Team copied! Paste it into Showdown.'), () => { document.execCommand('copy'); toast('Team copied!'); });
	};
	document.querySelectorAll('.bcard').forEach(card => {
		const i = Number(card.dataset.i), set = BUILD.sets[i];
		const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
		card.oninput = e => {
			const t = e.target;
			if (t.dataset.f === 'item') set.item = t.value.trim();
			else if (t.dataset.f === 'level') set.level = clampInt(t.value, 1, 100);
			else if (t.dataset.move !== undefined) set.moves[Number(t.dataset.move)] = t.value;
			else if (t.dataset.ev) {
				// never go over 252 in a stat or 510 in total
				const room = EV_TOTAL - (evTotal(set) - set.evs[t.dataset.ev]);
				set.evs[t.dataset.ev] = Math.min(clampInt(t.value, 0, EV_MAX), Math.max(0, room));
			}
			else if (t.dataset.iv) set.ivs[t.dataset.iv] = clampInt(t.value, 0, 31);
			else return;
			refreshCard(i);
		};
		card.onchange = e => {
			const t = e.target;
			if (t.dataset.f === 'nature') set.nature = t.value;
			else if (t.dataset.f === 'tera') set.tera = t.value;
			else if (t.dataset.ev || t.dataset.iv || t.dataset.f === 'level') {
				// tidy the box after typing (e.g. 300 -> 252)
				t.value = t.dataset.ev ? set.evs[t.dataset.ev] : t.dataset.iv ? set.ivs[t.dataset.iv] : set.level;
			} else if (t.dataset.f === 'item' && t.value) {
				const it = BD.itemByName.get(t.value.trim().toLowerCase());
				if (it) { t.value = it.n; set.item = it.n; } else toast(`"${t.value}" isn't an item.`);
			} else if (t.dataset.move !== undefined) {
				// fix capitalisation to the real move name
				const m = BD.moveByName.get(t.value.trim().toLowerCase());
				if (m) { t.value = m.n; set.moves[Number(t.dataset.move)] = m.n; }
			}
			refreshCard(i);
		};
	});
}
