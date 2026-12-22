// The look-ahead battle AI ("Expert"). Every turn it tries each option it has (each move, with and without Tera, and
// each switch) against the opponent's likely replies, by playing that turn out on a copy of the battle in the real
// simulator, and scores where each one leaves it: HP and Pokémon left on both sides, boosts, status, hazards, and how
// the Pokémon now facing each other match up. It picks the option that does best against their good replies
// (cautious: their best reply counts more than their average one).
// env: { clone(battle), dmg(attacker, defender, moveName, field) → expected damage as a fraction of the defender's max HP,
//        field(battle), move(id) → { n, c (category), p (power) } | null, prio(moveName) → priority }
(function (root) {
	const STATUS_COST = { brn: 0.12, par: 0.12, tox: 0.15, psn: 0.06, slp: 0.22, frz: 0.25 };
	function makeExpertAI(env, opts = {}) {
		const K_REPLIES = opts.replies || 4, CAUTION = opts.caution ?? 0.1, SAMPLES = opts.samples || 2, BETA = opts.beta || 4;
		const foeOf = side => side === 'p1' ? 'p2' : 'p1';
		const alive = s => s.pokemon.filter(p => !p.fainted);
		const bestHit = (a, d, field) => {
			let best = 0;
			for (const s of a.moveSlots) { const m = env.move(s.id); if (m && m.c !== 'Status' && s.pp > 0) best = Math.max(best, env.dmg(a, d, m.n, field)); }
			return best;
		};
		const speed = p => p.getStat('spe', false, false) * (p.status === 'par' ? 0.5 : 1);
		// how good a battle position is for `side` (higher is better)
		function value(b, side) {
			const me = b[side], foe = b[foeOf(side)];
			if (b.ended) return b.winner === me.name ? 100 : b.winner === foe.name ? -100 : 0;
			const field = env.field(b);
			const sideVal = s => s.pokemon.reduce((a, p) => a + (p.fainted ? 0 : 0.3 + p.hp / p.maxhp - (STATUS_COST[p.status] || 0)), 0);
			let v = sideVal(me) - sideVal(foe);
			const boostVal = p => p && !p.fainted ? ['atk', 'spa', 'spe'].reduce((a, k) => a + Math.max(-2, Math.min(4, p.boosts[k])) * 0.08, 0) + ['def', 'spd'].reduce((a, k) => a + Math.max(-2, Math.min(4, p.boosts[k])) * 0.04, 0) : 0;
			const A = me.active[0], B = foe.active[0];
			v += boostVal(A) - boostVal(B);
			const haz = s => (s.sideConditions.stealthrock ? 0.06 : 0) + (s.sideConditions.spikes ? 0.04 * s.sideConditions.spikes.layers : 0) + (s.sideConditions.toxicspikes ? 0.04 : 0) + (s.sideConditions.stickyweb ? 0.05 : 0);
			v += (haz(foe) * alive(foe).length - haz(me) * alive(me).length) / 3;
			// the matchup on the field: who threatens whom, and who moves first
			if (A && B && !A.fainted && !B.fainted) {
				const ours = Math.min(1.2, bestHit(A, B, field) / Math.max(0.01, B.hp / B.maxhp)), theirs = Math.min(1.2, bestHit(B, A, field) / Math.max(0.01, A.hp / A.maxhp));
				const first = speed(A) > speed(B) ? 0.15 : speed(A) < speed(B) ? -0.15 : 0;
				v += 0.35 * (ours - theirs) + (ours >= 1 && theirs >= 1 ? first * 2 : first * 0.5);
			}
			return v;
		}
		// a quick switch choice (forced switches inside a look-ahead, and the opponent's switch replies)
		function quickSwitch(b, side, req) {
			const foe = b[foeOf(side)].active[0], field = env.field(b);
			let best = null, bestV = -Infinity;
			(req.side.pokemon || []).forEach((p, k) => {
				if (p.active || p.condition.endsWith(' fnt')) return;
				const mon = b[side].pokemon[k];
				if (!mon || mon.fainted) return;
				const taken = foe && !foe.fainted ? bestHit(foe, mon, field) : 0, dealt = foe && !foe.fainted ? bestHit(mon, foe, field) : 0;
				const v = dealt - 1.2 * taken + 0.3 * mon.hp / mon.maxhp + (foe && speed(mon) > speed(foe) ? 0.1 : 0);
				if (v > bestV) { bestV = v; best = `switch ${k + 1}`; }
			});
			return best;
		}
		function options(b, side) {
			const req = b[side].activeRequest;
			if (!req || req.wait) return [];
			if (req.teamPreview) return [];
			if (req.forceSwitch) { const out = []; (req.side.pokemon || []).forEach((p, k) => { if (!p.active && !p.condition.endsWith(' fnt')) out.push(`switch ${k + 1}`); }); return out; }
			const a = req.active && req.active[0];
			if (!a) return [];
			const out = [];
			a.moves.forEach((m, k) => {
				if (m.disabled) return;
				out.push(`move ${k + 1}`);
				if (a.canTerastallize) out.push(`move ${k + 1} terastallize`);
			});
			if (!a.trapped && !a.maybeTrapped) (req.side.pokemon || []).forEach((p, k) => { if (!p.active && !p.condition.endsWith(' fnt')) out.push(`switch ${k + 1}`); });
			return out.length ? out : ['default'];
		}
		// the opponent's likely replies: its strongest attacks, its best switch, and a boosting/status move if it has one
		function replies(b, side) {
			const all = options(b, side);
			if (all.length <= K_REPLIES) return all.length ? all : [''];
			if (!b[side].activeRequest.active) return all.slice(0, K_REPLIES); // a forced switch: a few of its switches
			const me = b[side].active[0], foe = b[foeOf(side)].active[0], field = env.field(b), req = b[side].activeRequest;
			if (!me || !foe) return all.slice(0, K_REPLIES);
			const scored = [];
			req.active[0].moves.forEach((m, k) => {
				if (m.disabled) return;
				const mv = env.move(m.id); if (!mv) return;
				const d = mv.c === 'Status' ? 0.25 : env.dmg(me, foe, mv.n, field);
				scored.push([d, `move ${k + 1}`]);
				if (req.active[0].canTerastallize && mv.c !== 'Status') scored.push([d * 1.1 - 0.05, `move ${k + 1} terastallize`]);
			});
			scored.sort((x, y) => y[0] - x[0]);
			const out = scored.slice(0, K_REPLIES - 1).map(x => x[1]);
			const sw = !req.active[0].trapped && quickSwitch(b, side, req);
			if (sw) out.push(sw); else if (scored[K_REPLIES - 1]) out.push(scored[K_REPLIES - 1][1]);
			return out;
		}
		function settle(c) { // forced switches after a faint inside the look-ahead
			for (let k = 0; k < 4 && !c.ended; k++) {
				let any = false;
				for (const s of ['p1', 'p2']) {
					const req = c[s].activeRequest;
					if (req && req.forceSwitch && !req.wait) { any = true; const sw = quickSwitch(c, s, req); if (!sw || !c.choose(s, sw)) c.choose(s, 'default'); }
				}
				if (!any) break;
			}
		}
		// both sides choose at once: a table of our options × their likely replies (each played on copies, with
		// SAMPLES different random seeds), their reply guessed from their own point of view, our best on average
		function choose(b, side) {
			const req = b[side].activeRequest;
			if (!req || req.wait) return null;
			if (req.teamPreview) return 'default';
			const mine = options(b, side);
			if (mine.length <= 1) return mine[0] || 'default';
			const foeSide = foeOf(side), foeReq = b[foeSide].activeRequest;
			const theirs = foeReq && !foeReq.wait ? replies(b, foeSide) : [null];
			const M = [];
			for (const o of mine) {
				const row = [];
				for (const r of theirs) {
					let sum = 0, n = 0;
					for (let k = 0; k < SAMPLES; k++) {
						const c = env.clone(b);
						if (k) for (let j = 0; j < k * 17; j++) c.prng.random(); // another roll of the dice: same battle, later random numbers
						if (!c.choose(side, o)) { sum = null; break; }
						if (r && !c.choose(foeSide, r)) c.choose(foeSide, 'default');
						settle(c);
						sum += value(c, side); n++;
					}
					row.push(sum == null ? null : sum / n);
				}
				M.push(row);
			}
			// their reply: what looks best for them against our options on average (softly: they're not sure either)
			const valid = M.map(row => row.every(v => v != null));
			const avgFor = j => { let a = 0, n = 0; M.forEach((row, i) => { if (valid[i]) { a += row[j]; n++; } }); return n ? a / n : 0; };
			const theirScore = theirs.map((r, j) => -avgFor(j));
			const top = Math.max(...theirScore);
			let q = theirScore.map(v => Math.exp(BETA * (v - top)));
			const qs = q.reduce((a, x) => a + x, 0); q = q.map(x => x / qs);
			let best = mine[0], bestScore = -Infinity;
			M.forEach((row, i) => {
				if (!valid[i]) return;
				const exp = row.reduce((a, v, j) => a + q[j] * v, 0), worst = Math.min(...row);
				const score = (1 - CAUTION) * exp + CAUTION * worst;
				if (score > bestScore) { bestScore = score; best = mine[i]; }
			});
			return best;
		}
		return { choose, value };
	}
	root.makeExpertAI = makeExpertAI;
	if (typeof module !== 'undefined') module.exports = makeExpertAI;
})(typeof globalThis !== 'undefined' ? globalThis : this);
