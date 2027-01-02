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

// Fusion Draft: move slots 1-3 come from one fused Pokémon each (body, type, ability), slot 4 from any of them
// Mega Stone Draft: slot 1 an attack of the type kept from the Pokémon (one it learns), slot 2 an attack of the type kept
// from the Mega (one the stone's Pokémon learns), slots 3-4 anything either of them learns
const fixedSlots = entry => entry.mega ? 2 : entry.fusion ? 3 : 0;
function slotSource(entry, k) {
	if (entry.mega) { const d = entry.mega.donors; return k < 2 ? [d[k]] : d; }
	if (!entry.fusion) return null;
	const d = entry.fusion.donors;
	return k < 3 ? [d[k]] : d;
}
function slotMoves(entry, k) { // the moves this slot may use (null = no data)
	const src = slotSource(entry, k);
	if (!src) return learnableMoves(entry.final.s);
	const lists = src.map(m => learnableMoves(m.s));
	if (lists.some(l => !l)) return null;
	let all = [...new Set(lists.flat())];
	// (a Pokémon with no attack of that type, like Magikarp and Water: any of its moves)
	return all.sort((a, b) => a.n.localeCompare(b.n));
}
const slotLabel = (entry, k) => {
	const s = slotSource(entry, k);
	if (entry.mega) return k === 0 ? `From ${s[0].n}` : k === 1 ? `From Mega ${s[0].n}` : `From ${entry.mega.donors[0].n} or Mega ${entry.mega.donors[1].n}`;
	return s ? (k < 3 ? `From ${s[0].n}` : 'From any of the 3') : `Move ${k + 1}`;
};
const fusionCmd = e => `/fusion ${e.final.n}, ${e.fusion.type}`;

// ---------- saved sets ----------
const setKey = (seat, i, entry) => `${S.players[seat].name}|${i}|${entry.final.n}`;
function loadSets(seat, team) {
	let saved = {};
	try { saved = JSON.parse(localStorage.getItem('dr-builds') || '{}'); } catch {}
	// a saved set can come from a pasted backup code someone else made: numbers must really be numbers, and text
	// can't carry quotes or tags into the builder's fields
	const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
	const txt = v => String(v == null ? '' : v).replace(/[<>"]/g, '').slice(0, 60);
	return team.map((e, i) => {
		const d = saved[setKey(seat, i, e)] || {}, ev = d.evs || {}, iv = d.ivs || {};
		return {
			item: '', moves: ['', '', '', ''], nature: 'Serious', tera: e.final.t[0],
			...d,
			item: txt(d.item), nature: d.nature ? txt(d.nature) : 'Serious', tera: d.tera ? txt(d.tera) : e.final.t[0],
			moves: [0, 1, 2, 3].map(k => txt((Array.isArray(d.moves) ? d.moves : [])[k])),
			level: int(d.level, 1, 100, 50),
			evs: Object.fromEntries(B_STATS.map(k => [k, int(ev[k], 0, EV_MAX, 0)])),
			ivs: Object.fromEntries(B_STATS.map(k => [k, int(iv[k], 0, 31, 31)])),
		};
	});
}
function saveSets() {
	let saved = {};
	try { saved = JSON.parse(localStorage.getItem('dr-builds') || '{}'); } catch {}
	BUILD.team.forEach((e, i) => { saved[setKey(BUILD.seat, i, e)] = BUILD.sets[i]; });
	saved[planKey(BUILD.seat, BUILD.team)] = BUILD.plan || null; // ✨ Recommend's team plan (game 1's six, the 7th)
	try { localStorage.setItem('dr-builds', JSON.stringify(saved)); } catch {}
}
function planKey(seat, team) { return 'plan|' + team.map((e, i) => setKey(seat, i, e)).join('~'); }
function loadPlan(seat, team) { try { return JSON.parse(localStorage.getItem('dr-builds') || '{}')[planKey(seat, team)] || null; } catch { return null; } }

// ---------- ✨ Recommend (see recommend.js) ----------
async function recommend(which) {
	closePicker();
	try { await loadRecommendData(); } catch (e) { return toast("Couldn't load the recommendation data. Check your connection and try again."); }
	const before = JSON.parse(JSON.stringify(BUILD.sets));
	let r;
	// the search tests sets in fights against their team: give the screen a moment to say so first
	const opp = typeof S !== 'undefined' && S.players && S.players[1 - BUILD.seat];
	if (opp && (opp.team || []).some(e => e.final) && typeof DraftCalc !== 'undefined') { toast('✨ Testing sets against their team…'); await new Promise(res => setTimeout(res, 60)); }
	try { r = recommendTeam(which); } catch (e) { console.error(e); return toast('Something went wrong building that. Your sets are unchanged.'); }
	const after = before.map((s, i) => r.sets[i] || s);
	const changed = JSON.stringify(after) !== JSON.stringify(before);
	// every recommend that changes something can be undone, one step at a time, back to your own sets
	if (changed) (BUILD.undo = BUILD.undo || []).push({ sets: before, why: BUILD.why || {} });
	BUILD.why = which ? { ...(BUILD.why || {}), ...r.why } : r.why;
	BUILD.sets = after;
	if (!which) BUILD.plan = r.plan ? { ...r.plan, fp: planFp(after) } : null; // the whole team rebuilt: its plan (a single rebuild keeps it if the sets still match)
	saveSets(); renderBuilder();
	toast(which ? `Recommended a build for ${BUILD.team[which[0]].final.n}. Undo is at the top.` : 'Recommended builds for the whole team. Undo is at the top.');
}

// ---------- spread presets (252 / 252 / 6) ----------
const SPREADS = {
	'Fast physical': [{ atk: 252, spe: 252, hp: 6 }, 'Jolly'],
	'Fast special': [{ spa: 252, spe: 252, hp: 6 }, 'Timid'],
	'Strong physical': [{ atk: 252, spe: 252, hp: 6 }, 'Adamant'],
	'Strong special': [{ spa: 252, spe: 252, hp: 6 }, 'Modest'],
	'Bulky physical': [{ hp: 252, atk: 252, def: 6 }, 'Adamant'],
	'Bulky special': [{ hp: 252, spa: 252, spd: 6 }, 'Modest'],
	'Physical wall': [{ hp: 252, def: 252, spd: 6 }, 'Impish'],
	'Special wall': [{ hp: 252, spd: 252, def: 6 }, 'Careful'],
	'Mixed wall': [{ hp: 252, def: 128, spd: 128 }, 'Bold'],
	'Trick Room physical': [{ hp: 252, atk: 252, def: 6 }, 'Brave'],
	'Trick Room special': [{ hp: 252, spa: 252, spd: 6 }, 'Quiet'],
};
function applySpread(set, name) {
	const sp = SPREADS[name];
	if (!sp) return;
	for (const s of B_STATS) set.evs[s] = sp[0][s] || 0;
	set.nature = sp[1];
	if (/Trick Room/.test(name)) set.ivs.spe = 0;
}

// ---------- import: a Showdown paste, or a builds backup code ----------
const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const normName = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function parseStatLine(txt, into) {
	for (const part of txt.split('/')) {
		const m = part.trim().match(/^(\d+)\s+(\w+)$/);
		if (!m) continue;
		const k = B_LABELS.findIndex(l => l.toLowerCase() === m[2].toLowerCase());
		if (k >= 0) into[B_STATS[k]] = Number(m[1]);
	}
}
function parsePaste(text) {
	const out = [];
	for (const block of String(text).replace(/\r/g, '').split(/\n\s*\n/)) {
		const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
		if (lines.length && /^===/.test(lines[0])) lines.shift();
		if (!lines.length) continue;
		let head = lines[0], item = '';
		const at = head.lastIndexOf(' @ ');
		if (at >= 0) { item = head.slice(at + 3).trim(); head = head.slice(0, at); }
		head = head.replace(/\s*\((M|F)\)\s*$/, '').trim();
		const nick = head.match(/\(([^()]+)\)\s*$/);
		const set = { species: nick ? nick[1].trim() : head, item, moves: [], evs: {}, ivs: {} };
		for (const l of lines.slice(1)) {
			let m;
			if (l.startsWith('-')) set.moves.push(l.replace(/^-\s*/, '').replace(/\s*\[.*\]$/, '').trim());
			else if ((m = l.match(/^EVs:\s*(.*)$/i))) parseStatLine(m[1], set.evs);
			else if ((m = l.match(/^IVs:\s*(.*)$/i))) parseStatLine(m[1], set.ivs);
			else if ((m = l.match(/^Level:\s*(\d+)/i))) set.level = clampInt(m[1], 1, 100);
			else if ((m = l.match(/^Tera Type:\s*(\w+)/i))) set.tera = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
			else if ((m = l.match(/^(\w+)\s+Nature$/i))) set.nature = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
		}
		out.push(set);
	}
	return out.filter(s => s.species);
}
// apply parsed sets to BUILD by species name; returns [applied, skipped names]
function applyPaste(parsed) {
	let applied = 0;
	const skipped = [], used = new Set();
	for (const p of parsed) {
		const i = BUILD.team.findIndex((e, k) => !used.has(k) && normName(e.final.n) === normName(p.species));
		if (i < 0) { skipped.push(p.species); continue; }
		used.add(i);
		const set = BUILD.sets[i], entry = BUILD.team[i];
		const it = p.item && BD.itemByName.get(p.item.toLowerCase());
		set.item = it ? it.n : '';
		set.moves = [0, 1, 2, 3].map(k => { const m = p.moves[k] && BD.moveByName.get(p.moves[k].toLowerCase()); return m ? m.n : (p.moves[k] || ''); });
		set.evs = Object.fromEntries(B_STATS.map(s => [s, Math.min(EV_MAX, p.evs[s] || 0)]));
		set.ivs = Object.fromEntries(B_STATS.map(s => [s, p.ivs[s] === undefined ? 31 : Math.min(31, p.ivs[s])]));
		if (evTotal(set) > EV_TOTAL) toast(`${entry.final.n} had more than ${EV_TOTAL} EVs: check the spread.`);
		if (p.nature && NATURES[p.nature]) set.nature = p.nature;
		if (p.level) set.level = p.level;
		if (p.tera && TERA_TYPES.includes(p.tera)) set.tera = p.tera;
		applied++;
	}
	return [applied, skipped];
}
// all saved builds on this device, as one code to paste on another device
function backupCode() {
	const raw = localStorage.getItem('dr-builds') || '{}';
	return 'ATWF1:' + btoa(unescape(encodeURIComponent(raw)));
}
function restoreCode(code) {
	const data = JSON.parse(decodeURIComponent(escape(atob(code.trim().slice(6)))));
	if (!data || typeof data !== 'object') throw new Error('bad code');
	let saved = {};
	try { saved = JSON.parse(localStorage.getItem('dr-builds') || '{}'); } catch {}
	Object.assign(saved, data);
	localStorage.setItem('dr-builds', JSON.stringify(saved));
	return Object.keys(data).length;
}
function openImport() {
	closePicker();
	const wrap = document.createElement('div');
	wrap.className = 'modal';
	wrap.innerHTML = `<div class="panel modal-card party">
		<h3 class="display">Import builds</h3>
		<div class="note">Paste a Showdown team (sets are matched to your Pokémon by name), or a backup code from <b>Back up all builds</b> on another device.</div>
		<textarea id="impText" style="min-height:220px;margin-top:8px" placeholder="Garchomp @ Choice Scarf&#10;Ability: Rough Skin&#10;EVs: 252 Atk / 6 HP / 252 Spe&#10;Jolly Nature&#10;- Earthquake"></textarea>
		<div class="center" style="padding-top:8px;display:flex;gap:8px;justify-content:center">
			<button class="primary" id="impGo">Import</button><button id="impClose">Cancel</button></div></div>`;
	document.body.appendChild(wrap);
	const close = () => wrap.remove();
	wrap.onclick = e => { if (e.target === wrap) close(); };
	wrap.querySelector('#impClose').onclick = close;
	wrap.querySelector('#impText').focus();
	wrap.querySelector('#impGo').onclick = () => {
		const text = wrap.querySelector('#impText').value.trim();
		if (!text) return;
		if (text.startsWith('ATWF1:')) {
			let n;
			try { n = restoreCode(text); } catch { return toast("That backup code didn't work. Copy the whole code."); }
			BUILD.sets = loadSets(BUILD.seat, BUILD.team);
			close(); renderBuilder();
			return toast(`Restored ${n} saved build${n === 1 ? '' : 's'}.`);
		}
		const [n, skipped] = applyPaste(parsePaste(text));
		if (!n) return toast(skipped.length ? `None of those Pokémon are on this team (${skipped.slice(0, 3).join(', ')}…).` : 'No sets found in that text.');
		close(); renderBuilder(); saveSets();
		toast(`Imported ${n} set${n === 1 ? '' : 's'}${skipped.length ? `. Not on this team: ${skipped.join(', ')}` : ''}.`);
	};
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
	if (entry.final.shiny) lines.push('Shiny: Yes');
	if (set.tera) lines.push(`Tera Type: ${set.tera}`);
	const evs = B_STATS.map((s, i) => set.evs[s] ? `${set.evs[s]} ${B_LABELS[i]}` : '').filter(Boolean);
	if (evs.length) lines.push(`EVs: ${evs.join(' / ')}`);
	lines.push(`${set.nature} Nature`);
	const ivs = B_STATS.map((s, i) => set.ivs[s] !== 31 ? `${set.ivs[s]} ${B_LABELS[i]}` : '').filter(Boolean);
	if (ivs.length) lines.push(`IVs: ${ivs.join(' / ')}`);
	for (const m of set.moves) if (m.trim()) lines.push(`- ${m.trim()}`);
	return lines.join('\n');
}
function problems(only) { // only: the team indices you're bringing (default: everyone)
	const out = [];
	BUILD.team.forEach((e, i) => {
		if (only && !only.includes(i)) return;
		const set = BUILD.sets[i], n = e.final.n;
		const moves = set.moves.filter(m => m.trim());
		if (!moves.length && !e.fusion && !e.mega) out.push(`${n} has no moves (Showdown needs at least one).`);
		for (const m of moves) if (!BD.moveByName.has(m.trim().toLowerCase())) out.push(`${n}: "${m}" isn't a move.`);
		if (e.mega) set.moves.forEach((m, k) => {
			const mv = BD.moveByName.get(m.trim().toLowerCase()), ok = slotMoves(e, k);
			const who = k === 0 ? e.mega.donors[0].n : k === 1 ? `Mega ${e.mega.donors[1].n}` : `${e.mega.donors[0].n} or Mega ${e.mega.donors[1].n}`;
			if (k < 2 && !m.trim()) out.push(`${n}: move ${k + 1} needs a move ${who} learns.`);
			else if (mv && ok && !ok.includes(mv)) out.push(`${n}: ${mv.n} isn't a move ${who} learns.`);
		});
		if (e.fusion) set.moves.forEach((m, k) => {
			const mv = BD.moveByName.get(m.trim().toLowerCase()), ok = slotMoves(e, k);
			if (k < 3 && !m.trim()) out.push(`${n}: move ${k + 1} needs one of ${slotSource(e, k)[0].n}'s moves.`);
			else if (mv && ok && !ok.includes(mv)) out.push(`${n}: ${mv.n} isn't ${k < 3 ? `a ${slotSource(e, k)[0].n} move` : 'from any of its 3 Pokémon'}.`);
		});
		if (new Set(moves.map(m => m.trim().toLowerCase())).size < moves.length) out.push(`${n} has the same move twice.`);
		if (set.item && !BD.itemByName.has(set.item.toLowerCase())) out.push(`${n}: "${set.item}" isn't an item.`);
		if (evTotal(set) > EV_TOTAL) out.push(`${n} has more than ${EV_TOTAL} EVs.`);
	});
		const items = BUILD.team.map((e, i) => (!only || only.includes(i)) && BUILD.sets[i].item.trim().toLowerCase()).filter(Boolean);
	const dup = items.find((it, k) => items.indexOf(it) !== k);
	if (dup) out.push(`Two Pokémon hold ${BD.itemByName.get(dup) ? BD.itemByName.get(dup).n : dup}: each item only once per team.`);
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
function moveInfo(name, learnable, fusionSlot) {
	if (!name.trim()) return '<span class="muted">—</span>';
	const m = BD.moveByName.get(name.trim().toLowerCase());
	if (!m) return '<span style="color:var(--accent2)">Unknown move</span>';
	const warn = learnable && !learnable.includes(m) ? (fusionSlot ? ' <span class="tag" style="background:var(--hi);color:#fff">wrong Pokémon</span>' : ' <span class="tag" title="This Pokémon can\'t normally learn it. Your Fusions format still allows it.">not learnable</span>') : '';
	// our Pokémon always have full friendship: Frustration is at its weakest (Return is at its strongest)
	const weak = m.n === 'Frustration' ? ' <span class="tag" style="background:var(--hi);color:#fff" title="Your Pokémon always have full friendship, so Frustration has only 1 power here. Return is the full-power version.">1 power here: use Return</span>' : '';
	return `<span class="type" style="background:${TYPE_COLORS[m.t] || '#777'}">${m.t}</span> ${m.c}` +
		`${m.p && !weak ? `, ${m.p} BP` : ''}${m.a ? `, ${m.a}%` : ''}${warn}${weak} <span class="muted" title="${esc(m.d)}">ⓘ</span>`;
}
function natureLabel(n) {
	const nat = NATURES[n];
	return nat.length ? `${n} (+${B_LABELS[B_STATS.indexOf(nat[0])]} −${B_LABELS[B_STATS.indexOf(nat[1])]})` : `${n} (neutral)`;
}
function cardHTML(entry, set, i) {
	const learnable = learnableMoves(entry.final.s);
	const stats = calcStats(entry, set), nat = NATURES[set.nature] || [];
	const left = EV_TOTAL - evTotal(set);
	const banned = typeof myBans === 'function' && myBans(BUILD.seat).includes(i);
	return `<div class="panel bcard ${banned ? 'banned' : ''}" data-i="${i}">
		${banned ? '<div class="banbadge">Banned this match</div>' : ''}
		<div class="bhead">${sprite(entry.final)}<div><h3>${esc(entry.final.n)}</h3>${types(entry.final.t)}
			<div class="ab">${esc(entry.ability.n)}</div></div>
			<button class="recbtn" data-rec="${i}" title="Fill in moves, item, nature, EVs, IVs and Tera for this Pokémon">✨ Recommend</button></div>
		${BUILD.why && BUILD.why[i] ? `<details class="bwhy" open><summary>Why this build</summary><ul>${BUILD.why[i].map(w => `<li>${esc(w)}</li>`).join('')}</ul></details>` : ''}
		<div class="bgrid">
			<label>Item</label><input data-f="item" value="${esc(set.item)}" placeholder="(none)" autocomplete="off">
			<label>Nature</label><select data-f="nature">${Object.keys(NATURES).map(n => `<option value="${n}" ${n === set.nature ? 'selected' : ''}>${natureLabel(n)}</option>`).join('')}</select>
			<label>Spread</label><select data-f="spread"><option value="">Preset spread…</option>${Object.keys(SPREADS).map(n => `<option>${n}</option>`).join('')}</select>
			<label>Tera Type</label><select data-f="tera">${TERA_TYPES.map(t => `<option ${t === set.tera ? 'selected' : ''}>${t}</option>`).join('')}</select>
			<label>Level</label><input data-f="level" type="number" min="1" max="100" value="${set.level}">
		</div>
		${entry.fusion ? `<div class="note">Fusion: ${esc(entry.fusion.body)}'s body, ${esc(entry.fusion.type)}'s types, ${esc(entry.fusion.ab)}'s ability.</div>` : ''}
		${entry.mega ? `<div class="note">With ${esc(entry.mega.stone)}: ${esc(entry.mega.mega)}'s stat gains. It can hold any item.</div>` : ''}
		${entry.mega ? `<div class="note">With ${esc(entry.mega.stone)}: ${esc(entry.mega.mega)}'s stat gains. It can hold any item.</div>` : ''}
		<div class="bmoves">${set.moves.map((m, k) => `<div class="bmove">${entry.fusion || entry.mega ? `<div class="mfrom">${esc(slotLabel(entry, k))}</div>` : ''}<input data-move="${k}" value="${esc(m)}" placeholder="${esc(slotLabel(entry, k))}" autocomplete="off">
			<div class="minfo" data-minfo="${k}">${moveInfo(m, slotMoves(entry, k), !!(entry.fusion || entry.mega))}</div></div>`).join('')}</div>
		<table class="bstats"><tr><th></th><th>Base</th><th>EVs</th><th>IVs</th><th>Stat</th></tr>
			${B_STATS.map((s, k) => `<tr><td>${B_LABELS[k]}</td><td class="muted">${entry.final.st[k]}</td>
				<td><input data-ev="${s}" type="number" min="0" max="252" step="4" value="${set.evs[s]}"></td>
				<td><input data-iv="${s}" type="number" min="0" max="31" value="${set.ivs[s]}"></td>
				<td data-stat="${s}" class="${nat[0] === s ? 'plus' : nat[1] === s ? 'minus' : ''}">${stats[k]}</td></tr>`).join('')}
		</table>
		<div class="evfoot"><span class="bstnote">BST ${entry.final.st.reduce((a, b) => a + b, 0)}</span><span class="evleft ${left < 0 ? 'over' : ''}" data-evleft>EVs left: ${left}</span></div>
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
	set.moves.forEach((m, k) => { card.querySelector(`[data-minfo="${k}"]`).innerHTML = moveInfo(m, slotMoves(entry, k), !!(entry.fusion || entry.mega)); });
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
	BUILD = { seat, team: p.team, sets: loadSets(seat, p.team), plan: loadPlan(seat, p.team) };
	renderBuilder();
	window.scrollTo(0, 0);
}
function closeBuilder() {
	closePicker();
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
			<button id="bTrainer" class="trainerbtn" title="Choose the trainer that stands for you in battle">${myTrainer(BUILD.seat) ? `<img src="${trainerImg(myTrainer(BUILD.seat))}" alt="">` : '🧑'} Trainer</button>
			<button id="bRecAll" title="Builds the whole team for you: moves, items, natures, EVs, IVs and Tera, with team synergy">✨ Recommend team</button>
			${BUILD.undo && BUILD.undo.length ? `<button id="bUndo" title="Go back one recommend">↶ Undo recommend${BUILD.undo.length > 1 ? ` (${BUILD.undo.length})` : ''}</button>` : ''}
			${typeof battleOK === 'function' && battleOK() ? (BT.status && BT.status.phase === 'battle' ? '<button class="primary" id="bBattle">⚔ Back to the battle</button>' : '<button class="primary" id="bBattle">⚔ Battle!</button>') : ''}
			<label class="note"><input type="checkbox" id="bLearn" ${learnableOnly ? 'checked' : ''}> Only list moves each Pokémon can learn</label>
		</div>
		${typeof teamPlanHTML === 'function' ? teamPlanHTML() : ''}
		<div class="bcards">${BUILD.team.map((e, i) => cardHTML(e, BUILD.sets[i], i)).join('')}</div>
		<div class="panel">
			<h3 class="display" style="margin-bottom:6px">Showdown paste</h3>
			<div class="note">To battle right here, press <b>⚔ Battle!</b> at the top. Or use your Fusion Showdown server: Teambuilder → New Team → format <b>[Gen 9] National Dex Hackmons Fusions</b> → Import from text → paste → Save. Then challenge your friend.</div>
			<div id="bproblems" style="margin-top:8px"></div>
			<textarea id="bpaste" readonly style="min-height:260px;margin-top:8px">${esc(exportTeam())}</textarea>
			<div class="center" style="padding:8px 0;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button class="primary" id="bCopy">Copy team</button><button id="bImport">Import paste or backup</button><button id="bBackup">Back up all builds</button></div>
		</div>
		${BUILD.team.some(e => e.fusion) ? `<div class="panel">
			<h3 class="display" style="margin-bottom:6px">Fusion commands</h3>
			<div class="note">Before battling, send these in any Showdown chat box (e.g. the Lobby), one at a time. The first one clears fusions from earlier drafts. Then check them with <code>/fusion list</code>.</div>
			<div class="fcmds">${['/fusion clear all', ...BUILD.team.filter(e => e.fusion).map(fusionCmd)].map(c => `<div class="fcmd"><code>${esc(c)}</code><button data-cmd="${esc(c)}">Copy</button></div>`).join('')}</div>
		</div>` : ''}`;
	bindBuilder();
	renderProblems();
	// the team plan panel needs the recommendation data: load it once, then draw the panel
	if (typeof REC !== 'undefined' && !REC && typeof loadRecommendData === 'function' && !renderBuilder.asked) { renderBuilder.asked = true; loadRecommendData().then(() => { if ($('builder') && BUILD) renderBuilder(); }).catch(() => {}); }
}
function bindBuilder() {
	$('bBack').onclick = closeBuilder;
	$('bRecAll').onclick = () => recommend(null);
	$('bTrainer').onclick = () => openTrainerPicker(BUILD.seat, () => renderBuilder());
	if ($('bUndo')) $('bUndo').onclick = () => {
		const prev = BUILD.undo.pop();
		BUILD.sets = prev.sets; BUILD.why = prev.why;
		saveSets(); renderBuilder(); toast(BUILD.undo.length ? `Went back one step (${BUILD.undo.length} more to undo).` : 'Back to your sets from before Recommend.');
	};
	document.querySelectorAll('[data-rec]').forEach(b => b.onclick = () => recommend([Number(b.dataset.rec)]));
	$('bImport').onclick = openImport;
	$('bBackup').onclick = () => {
		const code = backupCode();
		(navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject()).then(
			() => toast('Backup code copied. On the other device: Import paste or backup → paste it.'),
			() => prompt('Copy this backup code:', code));
	};
	if ($('bBattle')) $('bBattle').onclick = () => BT.status && BT.status.phase === 'battle' ? openBattle() : pressBattle();
	if ($('bOther')) $('bOther').onclick = () => openBuilder(1 - BUILD.seat);
	$('bLearn').onchange = e => {
		closePicker();
		learnableOnly = e.target.checked;
		localStorage.setItem('dr-learnable', learnableOnly ? '1' : '0');
		renderBuilder();
	};
	document.querySelectorAll('[data-cmd]').forEach(b => b.onclick = () => {
		const c = b.dataset.cmd;
		(navigator.clipboard ? navigator.clipboard.writeText(c) : Promise.reject()).then(() => { b.textContent = 'Copied ✓'; toast(`Copied: ${c}`); }, () => toast(c));
	});
	$('bCopy').onclick = () => {
		const ta = $('bpaste'); ta.select();
		(navigator.clipboard ? navigator.clipboard.writeText(ta.value) : Promise.reject()).then(() => toast('Team copied! Paste it into Showdown.'), () => { document.execCommand('copy'); toast('Team copied!'); });
	};
	document.querySelectorAll('.bcard').forEach(card => {
		const i = Number(card.dataset.i), set = BUILD.sets[i];
		card.addEventListener('focusin', e => { if (e.target.dataset.move !== undefined || e.target.dataset.f === 'item') openPicker(e.target); });
		card.addEventListener('focusout', e => { if (PICK && e.target === PICK.input) setTimeout(() => { if (PICK && document.activeElement !== PICK.input) closePicker(); }, 0); });
		card.addEventListener('keydown', e => { if (PICK && e.target === PICK.input) pickerKey(e); });
		card.oninput = e => {
			const t = e.target;
			if (PICK && t === PICK.input) { PICK.q = t.value; PICK.hi = 0; renderPicker(); }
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
			if (t.dataset.f === 'spread') {
				applySpread(set, t.value);
				for (const k of B_STATS) { card.querySelector(`[data-ev="${k}"]`).value = set.evs[k]; card.querySelector(`[data-iv="${k}"]`).value = set.ivs[k]; }
				card.querySelector('[data-f="nature"]').value = set.nature;
				t.value = '';
				return refreshCard(i);
			}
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

// ---------- Showdown-style picker: a table of moves / items under the box you're typing in ----------
let PICK = null; // { input, kind: 'move' | 'item', i, k, q, hi }
const POPULAR_ITEMS = ['Air Balloon', 'Assault Vest', 'Choice Band', 'Choice Scarf', 'Choice Specs', 'Eviolite', 'Expert Belt',
	'Focus Sash', 'Heavy-Duty Boots', 'Leftovers', 'Life Orb', 'Loaded Dice', 'Mental Herb', 'Power Herb', 'Rocky Helmet',
	'Sitrus Berry', 'Weakness Policy', 'Booster Energy', 'Covert Cloak', 'Clear Amulet', 'Black Sludge', 'Light Clay'];
const CAT = { Physical: ['Physical', 'cat-p'], Special: ['Special', 'cat-s'], Status: ['Status', 'cat-x'] };
const itemIcon = it => it && it.i ? `<span class="iicon" style="background-position:-${(it.i % 16) * 24}px -${Math.floor(it.i / 16) * 24}px"></span>` : '<span class="iicon"></span>';

function pickerEl() {
	let el = $('picker');
	if (!el) {
		el = document.createElement('div'); el.id = 'picker'; el.className = 'picker';
		el.addEventListener('mousedown', e => e.preventDefault()); // keep focus in the box
		el.addEventListener('click', e => { const r = e.target.closest('[data-pick]'); if (r) choosePick(r.dataset.pick); });
		el.addEventListener('mousemove', e => {
			const r = e.target.closest('[data-pick]');
			if (r && PICK && Number(r.dataset.idx) !== PICK.hi) { PICK.hi = Number(r.dataset.idx); markHi(false); }
		});
		document.body.appendChild(el);
		addEventListener('resize', placePicker);
		addEventListener('scroll', placePicker, { passive: true });
	}
	return el;
}
function openPicker(input) {
	const card = input.closest('.bcard');
	PICK = { input, kind: input.dataset.move !== undefined ? 'move' : 'item', i: Number(card.dataset.i), k: Number(input.dataset.move), q: '', hi: 0 };
	renderPicker();
	input.select();
}
function closePicker() { PICK = null; const el = $('picker'); if (el) el.style.display = 'none'; }
function placePicker() {
	const el = $('picker');
	if (!PICK || !el || el.style.display === 'none') return;
	const ui = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui')) || 1;
	const r = PICK.input.getBoundingClientRect(), card = PICK.input.closest('.bcard').getBoundingClientRect();
	const w = Math.min(820, innerWidth - 16);
	const left = Math.max(8, Math.min(card.left, innerWidth - w * ui - 8));
	el.style.width = w + 'px';
	el.style.left = (left + scrollX) / ui + 'px';
	el.style.top = (r.bottom + scrollY + 4) / ui + 'px';
	el.style.maxHeight = Math.max(240, Math.min(460, (innerHeight - r.bottom) / ui - 16)) + 'px';
}
function pickerItems() {
	const q = PICK.q.trim().toLowerCase();
	const match = (name, extra) => !q || name.toLowerCase().includes(q) || (extra && extra.toLowerCase() === q);
	const sections = [];
	if (PICK.kind === 'move') {
		const entry = BUILD.team[PICK.i], learnable = slotMoves(entry, PICK.k);
		const taken = new Set(BUILD.sets[PICK.i].moves.filter((m, k) => k !== PICK.k && m).map(m => m.toLowerCase()));
		const ok = m => match(m.n, m.t) && !taken.has(m.n.toLowerCase());
		const first = learnable || BD.moves;
		const who = entry.mega ? '' : entry.fusion ? (PICK.k < 3 ? slotSource(entry, PICK.k)[0].n : entry.fusion.donors.map(d => d.n).join(', ')) : entry.final.n;
		sections.push([entry.mega ? esc(slotLabel(entry, PICK.k)) : learnable ? `Moves ${esc(who)} can learn` : 'Moves', first.filter(ok)]);
		if (learnable && !learnableOnly && !entry.fusion && !entry.mega) sections.push(['Other moves (not learnable)', BD.moves.filter(m => ok(m) && !learnable.includes(m))]);
	} else {
		const held = new Set(BUILD.sets.filter((s, k) => k !== PICK.i && s.item).map(s => s.item.trim().toLowerCase())); // one of each item per team
		const ok = it => match(it.n) && !held.has(it.n.toLowerCase());
		const popular = POPULAR_ITEMS.map(n => BD.itemByName.get(n.toLowerCase())).filter(it => it && ok(it));
		sections.push(['Popular items', popular]);
		sections.push(['Items', BD.items.filter(it => ok(it) && !POPULAR_ITEMS.includes(it.n))]);
		if (!q) sections.unshift(['', [{ n: '', d: 'No item', none: true }]]);
	}
	return sections.filter(([, list]) => list.length);
}
function renderPicker() {
	if (!PICK) return;
	const el = pickerEl();
	const sections = pickerItems();
	let idx = 0;
	const head = PICK.kind === 'move'
		? '<div class="prow phead"><span>Name</span><span>Type</span><span>Cat</span><span class="num">Pow</span><span class="num">Acc</span><span class="num">PP</span><span class="pdesc"></span></div>' : '';
	const rows = sections.map(([title, list]) => (title ? `<div class="psec">${title}</div>` : '') + list.map(x => {
		const i = idx++;
		if (PICK.kind === 'move') {
			const [cat, cls] = CAT[x.c] || [x.c, ''];
			return `<div class="prow" data-pick="${esc(x.n)}" data-idx="${i}"><span class="pname">${esc(x.n)}</span>
				<span><span class="type" style="background:${TYPE_COLORS[x.t] || '#777'}">${x.t}</span></span>
				<span><span class="cat ${cls}">${cat}</span></span>
				<span class="num">${x.p || '—'}</span><span class="num">${x.a ? x.a + '%' : '—'}</span><span class="num">${Math.floor(x.pp * 8 / 5)}</span>
				<span class="pdesc">${esc(x.d)}</span></div>`;
		}
		return `<div class="prow irow" data-pick="${esc(x.n)}" data-idx="${i}">${x.none ? '<span class="iicon"></span>' : itemIcon(x)}<span class="pname">${x.none ? '<i>(none)</i>' : esc(x.n)}</span><span class="pdesc">${esc(x.none ? 'Hold nothing.' : x.d)}</span></div>`;
	}).join('')).join('');
	el.innerHTML = head + (rows || `<div class="psec">No ${PICK.kind === 'move' ? 'moves' : 'items'} match "${esc(PICK.q)}"</div>`);
	el.style.display = 'block';
	PICK.count = idx;
	placePicker();
	el.scrollTop = 0;
	markHi(false);
}
function markHi(scroll) {
	const el = $('picker');
	el.querySelectorAll('.prow.hi').forEach(r => r.classList.remove('hi'));
	const row = el.querySelector(`[data-idx="${PICK.hi}"]`);
	if (row) { row.classList.add('hi'); if (scroll) row.scrollIntoView({ block: 'nearest' }); }
}
function pickerKey(e) {
	if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
		e.preventDefault();
		PICK.hi = Math.max(0, Math.min(PICK.count - 1, PICK.hi + (e.key === 'ArrowDown' ? 1 : -1)));
		markHi(true);
	} else if (e.key === 'Enter') {
		e.preventDefault();
		const row = $('picker').querySelector(`[data-idx="${PICK.hi}"]`);
		if (row) choosePick(row.dataset.pick);
	} else if (e.key === 'Escape') closePicker();
}
function choosePick(name) {
	const { input, kind, i, k } = PICK, set = BUILD.sets[i];
	input.value = name;
	if (kind === 'move') set.moves[k] = name; else set.item = name;
	refreshCard(i);
	// like Showdown: jump to the next empty box
	const card = input.closest('.bcard');
	const next = kind === 'item' ? card.querySelector('[data-move="0"]') : k < 3 ? card.querySelector(`[data-move="${k + 1}"]`) : null;
	if (next) next.focus(); else { closePicker(); input.blur(); }
}
