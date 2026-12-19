// Music for opening packs: an original looping groove and rarity fanfares, made in the browser (no files).
// Written in the style of a mobile card game's pack opening (studied from recordings for tempo, key, chord
// colours and the shape of each fanfare; no melodies copied):
//  - the groove: 112 BPM, C major with borrowed minor chords (F minor, B flat) for warmth; calm on the pack screen
//    (pad, bells, light hats), the full band after the cut (kick, clap, hats, bouncing bass, chord stabs, a bell
//    melody); it steps back (quieter, darker) while a fanfare plays;
//  - fanfares that grow with the rarity: a sparkle arpeggio for ex/V; a held chord, a swell and a sideways jump into
//    a big chord for ultra rares; the same, bigger, with a melody for secret rares; stepping chords, a huge hit and
//    a second boom for the chase cards. Each returns when its hit lands, so the animation can flash right on it.
// 🎵 turns the music off (it's separate from the 🔊 sound effects).
'use strict';

TCG.music = (() => {
	const on = () => VOL.get('music') > 0;
	let wanted = 'off', api = null;
	let ctx = null, out = null, musicBus = null, duckF = null, verb = null, verbIn = null, timer = null, state = 'off', step = 0, nextT = 0;
	const BPM = 112, S16 = 60 / BPM / 4, N = n => 440 * Math.pow(2, (n - 69) / 12);
	// set up the mixer: music bus (with a filter for ducking) and a shared reverb
	const init = () => {
		if (ctx) return ctx;
		TCG.sfx.unlock();
		const t = TCG.sfx._tap(); ctx = t.ctx;
		if (!ctx) return null;
		// a compressor glues it together and brings it up to the loudness of game music
		const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -20; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.006; comp.release.value = 0.25;
		const make = ctx.createGain(); make.gain.value = 1.25; comp.connect(make);
		const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.1; // never clips
		make.connect(lim); lim.connect(ctx.destination);
		out = ctx.createGain(); out.gain.value = 0.55 * VOL.rel('music'); out.connect(comp);
		window.addEventListener('atwf-volume', () => {
			out.gain.setTargetAtTime(0.55 * VOL.rel('music'), ctx.currentTime, 0.05);
			if (on() && wanted !== 'off' && !timer) api.start(wanted); // turned back up: carry on
		});
		// reverb: a generated 2.4 s room
		verb = ctx.createConvolver();
		const len = Math.floor(ctx.sampleRate * 2.4), ir = ctx.createBuffer(2, len, ctx.sampleRate);
		for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 300 ? i / 300 : 1); }
		verb.buffer = ir;
		const verbOut = ctx.createGain(); verbOut.gain.value = 0.55; verb.connect(verbOut); verbOut.connect(out);
		verbIn = ctx.createBiquadFilter(); verbIn.type = 'lowpass'; verbIn.frequency.value = 7000; verbIn.connect(verb);
		musicBus = ctx.createGain(); musicBus.gain.value = 0;
		duckF = ctx.createBiquadFilter(); duckF.type = 'lowpass'; duckF.frequency.value = 18000;
		musicBus.connect(duckF); duckF.connect(out);
		return ctx;
	};
	const ok = () => on() && init() && ctx.state === 'running';
	// ---- instruments (dest: where the dry sound goes; wet: how much goes to the reverb)
	const voice = (dest, wet) => { const g = ctx.createGain(); g.connect(dest); if (wet) { const s = ctx.createGain(); s.gain.value = wet; g.connect(s); s.connect(verbIn); } return g; };
	const envA = (g, t, a, peak, d, sus = 0.0001, rel = 0) => { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(Math.max(sus, 0.0001), t + a + d); if (rel) g.gain.exponentialRampToValueAtTime(0.0001, t + a + d + rel); };
	const osc = (type, f, t, end, g, detune = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = detune; o.connect(g); o.start(t); o.stop(end); return o; };
	const noiseBuf = () => { if (noiseBuf.b) return noiseBuf.b; const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return (noiseBuf.b = b); };
	const noise = (t, dur, dest, filt, f0, f1, q = 1) => { const s = ctx.createBufferSource(); s.buffer = noiseBuf(); s.loop = true; const f = ctx.createBiquadFilter(); f.type = filt; f.Q.value = q; f.frequency.setValueAtTime(f0, t); if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur); s.connect(f); f.connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05); };
	const I = {
		bell(dest, n, t, v = 0.2, dur = 1.2, wet = 0.45) { const g = voice(dest, wet); envA(g, t, 0.003, v, dur); osc('sine', N(n), t, t + dur + 0.1, g); const g2 = voice(dest, wet); envA(g2, t, 0.002, v * 0.3, dur * 0.35); osc('sine', N(n) * 3.01, t, t + dur, g2); const g3 = voice(dest, wet); envA(g3, t, 0.001, v * 0.12, dur * 0.15); osc('sine', N(n) * 5.4, t, t + dur, g3); },
		pluck(dest, n, t, v = 0.12, dur = 0.35, wet = 0.25) { const g = voice(dest, wet), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(4200, t); f.frequency.exponentialRampToValueAtTime(700, t + dur); f.connect(g); envA(g, t, 0.004, v, dur); osc('triangle', N(n), t, t + dur + 0.05, f, -6); osc('sawtooth', N(n), t, t + dur + 0.05, f, 7).frequency; },
		bass(dest, n, t, v = 0.3, dur = 0.22) { const g = voice(dest, 0), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(220, t + dur); f.connect(g); envA(g, t, 0.006, v, dur); osc('sawtooth', N(n), t, t + dur + 0.05, f); osc('sine', N(n - 12), t, t + dur + 0.05, g); },
		pad(dest, notes, t, dur, v = 0.05, wet = 0.6, bright = 2200) { notes.forEach(n => { const g = voice(dest, wet), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = bright; f.connect(g); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + Math.min(0.4, dur / 3)); g.gain.setValueAtTime(v, t + dur * 0.75); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.4); [-4, 0, 4].forEach(dt => osc('sawtooth', N(n), t, t + dur + 0.5, f, dt)); }); },
		brass(dest, notes, t, dur, v = 0.06, wet = 0.5) { v *= 1.4; notes.forEach(n => { const g = voice(dest, wet), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(600, t); f.frequency.linearRampToValueAtTime(3800, t + 0.08); f.frequency.exponentialRampToValueAtTime(1200, t + dur); f.connect(g); envA(g, t, 0.03, v, dur); [-6, 6].forEach(dt => osc('sawtooth', N(n), t, t + dur + 0.05, f, dt)); }); },
		kick(dest, t, v = 0.7) { const g = voice(dest, 0); envA(g, t, 0.002, v, 0.28); const o = osc('sine', 140, t, t + 0.35, g); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); const c = voice(dest, 0); envA(c, t, 0.001, v * 0.25, 0.02); noise(t, 0.03, c, 'highpass', 3000); },
		clap(dest, t, v = 0.28) { const g = voice(dest, 0.3); [0, 0.012, 0.024].forEach(d => { const h = ctx.createGain(); h.connect(g); envA(h, t + d, 0.001, v, 0.09); noise(t + d, 0.12, h, 'bandpass', 1500, 2400, 1.2); }); },
		hat(dest, t, v = 0.06, open = false) { const g = voice(dest, 0.08); envA(g, t, 0.001, v, open ? 0.2 : 0.04); noise(t, open ? 0.25 : 0.06, g, 'highpass', 7500); },
		crash(dest, t, v = 0.18, dur = 2.5) { const g = voice(dest, 0.4), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9000; lp.connect(g); envA(g, t, 0.003, v * 0.55, dur); noise(t, dur, lp, 'highpass', 4000, 2500); },
		swell(dest, t, dur, v = 0.22) { const g = voice(dest, 0.5); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + dur); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.04); noise(t, dur + 0.05, g, 'bandpass', 700, 5200, 0.8); },
		timp(dest, n, t, v = 0.6) { const g = voice(dest, 0.35); envA(g, t, 0.004, v, 1.4); const o = osc('sine', N(n) * 1.06, t, t + 1.5, g); o.frequency.exponentialRampToValueAtTime(N(n), t + 0.08); noise(t, 0.08, g, 'lowpass', 400); },
	};
	// ---- the groove (8 bars, original): chords and a bell melody (MIDI notes on an eighth-note grid; null = rest)
	const CH = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [53, 56, 60], [55, 60, 64], [58, 62, 65], [53, 57, 60], [55, 59, 62]]; // C Am F Fm C/G B♭ F G
	const BASS = [36, 33, 41, 41, 43, 34, 41, 43];
	const MEL = [[76, null, 79, null, 84, null, 83, 79], [81, null, null, 79, 76, null, 72, null], [77, null, 81, null, 84, null, 81, null], [80, null, null, 79, 77, null, 72, null],
		[79, null, 76, 79, 84, null, 86, null], [86, null, 84, 82, null, 77, null, null], [81, null, 84, null, 89, null, 88, 86], [86, null, 83, null, 79, null, null, null]];
	// ---- the god pack theme (original): up a step to D major, four on the floor, a choir of pads, a running bell
	// arpeggio over everything, brass on the beats and a melody that climbs. D A Bm G | D G A Asus-A
	const GCH = [[62, 66, 69], [61, 64, 69], [59, 62, 66], [59, 62, 67], [62, 66, 69], [59, 62, 67], [61, 64, 69], [62, 64, 69]];
	const GBASS = [38, 33, 35, 31, 38, 31, 33, 33];
	const GMEL = [[78, null, 81, null, 86, null, 85, 81], [85, null, null, 81, 88, null, 85, null], [83, null, 86, null, 90, null, 88, 86], [86, null, null, 83, 91, null, 90, null],
		[90, null, 88, 86, 93, null, 90, null], [91, null, 90, 88, null, 86, null, 83], [85, null, 88, null, 93, null, 92, 90], [93, null, null, 90, 97, null, null, null]];
	const godStep = (t, s) => {
		const bar = Math.floor(s / 16) % 8, b16 = s % 16, chord = GCH[bar];
		if (b16 === 0) { I.pad(musicBus, chord.map(n => n + 12), t, S16 * 16, 0.03, 0.7, 3200); I.pad(musicBus, [chord[0] + 24, chord[2] + 12], t, S16 * 16, 0.016, 0.8, 5200); I.pad(musicBus, [chord[0] - 12], t, S16 * 16, 0.03, 0.2, 700); }
		if (b16 % 4 === 0) I.kick(musicBus, t, 0.7);
		if (b16 === 4 || b16 === 12) I.clap(musicBus, t, 0.3);
		I.hat(musicBus, t, b16 % 4 === 2 ? 0.04 : 0.018, b16 === 14);
		if (b16 % 2 === 0) I.bass(musicBus, GBASS[bar] + (b16 % 4 === 2 ? 12 : 0), t, 0.26, S16 * 1.8);
		I.bell(musicBus, chord[b16 % 3] + 24 + (b16 >= 8 ? 12 : 0), t, 0.035, 0.5, 0.5); // the running sparkle
		if (b16 === 0 || b16 === 6 || b16 === 10) I.brass(musicBus, chord.map(n => n), t, S16 * (b16 === 0 ? 3 : 1.6), 0.03);
		if (b16 % 2 === 0) { const m = GMEL[bar][b16 / 2]; if (m) { I.bell(musicBus, m, t, 0.09, 1.1, 0.5); I.brass(musicBus, [m - 12], t, S16 * 1.8, 0.022); } }
		if (s % 128 === 0) I.crash(musicBus, t, 0.12, 2.5);
	};
	const schedule = () => {
		if (state === 'off' || !ctx) return;
		while (nextT < ctx.currentTime + 0.18) {
			if (state === 'god') { godStep(nextT, step); nextT += S16; step++; continue; }
			const t = nextT, s = step % 128, bar = Math.floor(s / 16), b16 = s % 16, full = state === 'full';
			const chord = CH[bar];
			// calm and full: pad at each bar, bell arpeggio
			if (b16 === 0) { I.pad(musicBus, chord.map(n => n + 12), t, S16 * 16, full ? 0.026 : 0.032, 0.6, full ? 2000 : 1500); I.pad(musicBus, [chord[0]], t, S16 * 16, full ? 0.03 : 0.022, 0.3, 900); }
			if (!full && b16 % 4 === 2) I.bell(musicBus, chord[(b16 / 4 | 0) % 3] + 24, t, 0.07, 1.1, 0.6);
			if (b16 % 2 === 0) I.hat(musicBus, t, full ? (b16 % 4 === 2 ? 0.032 : 0.02) : 0.01);
			if (full) {
				if (b16 === 0 || b16 === 8 || b16 === 11) I.kick(musicBus, t, b16 === 11 ? 0.45 : 0.65);
				if (b16 === 4 || b16 === 12) I.clap(musicBus, t);
				if (b16 % 2 === 1) I.hat(musicBus, t, 0.012);
				if (b16 === 14) I.hat(musicBus, t, 0.04, true);
				if (b16 % 2 === 0) I.bass(musicBus, BASS[bar] + (b16 % 4 === 2 ? 12 : 0), t, 0.24, S16 * 1.9);
				if ([2, 6, 7, 10, 14].includes(b16)) chord.forEach(n => I.pluck(musicBus, n + 12, t, 0.05, S16 * 1.7));
				if (b16 % 2 === 0) { const m = MEL[bar][b16 / 2]; if (m) { I.bell(musicBus, m, t, 0.075, 0.9, 0.4); I.pluck(musicBus, m - 12, t, 0.03, S16 * 1.8, 0.3); } }
			}
			nextT += S16; step++;
		}
	};
	const fade = (to, secs = 0.6) => { const t = ctx.currentTime; musicBus.gain.cancelScheduledValues(t); musicBus.gain.setValueAtTime(Math.max(musicBus.gain.value, 0.0001), t); musicBus.gain.linearRampToValueAtTime(to, t + secs); };
	// ---- fanfares (original, shaped by rarity); dest is straight to the mix (not ducked)
	const FAN = {
		// ex / V: an open sparkle chord, a quick arpeggio up, bouncing echoes
		4: t => {
			const g = voice(out, 0);
			I.pad(g, [60, 67, 74, 76], t, 2.6, 0.05, 0.7, 2600); I.pad(g, [36, 43, 48], t, 2.8, 0.06, 0.4, 700);
			[60, 62, 64, 67, 72, 74, 76, 79, 84, 86, 88, 91].forEach((n, i) => { I.bell(g, n, t + i * 0.035, 0.13, 0.9, 0.5); I.pluck(g, n - 12, t + i * 0.035, 0.05, 0.4); });
			[91, 88, 86, 84, 88, 84, 79, 84].forEach((n, i) => I.bell(g, n, t + 0.55 + i * 0.26, 0.17 * Math.pow(0.82, i), 1.2, 0.7));
			return 0.62;
		},
		// ultra rare: a held E major, a swell, then the hit on C major (the sideways jump), ringing out
		5: t => {
			const g = voice(out, 0), hit = t + 1.55;
			I.pad(g, [64, 68, 71, 76], t, 1.45, 0.04, 0.7, 2400);
			[76, 80, 83, 88].forEach((n, i) => I.bell(g, n, t + 0.15 + i * 0.3, 0.07, 1.0, 0.7));
			I.swell(g, t + 0.6, 0.95, 0.2);
			I.brass(g, [48, 55, 60, 64, 67, 72], hit, 3.2, 0.05); I.timp(g, 36, hit); I.crash(g, hit, 0.16, 3);
			[84, 88, 91, 96].forEach((n, i) => I.bell(g, n, hit + 0.05 + i * 0.07, 0.11, 1.6, 0.6));
			I.pad(g, [72, 76, 79], hit, 3.0, 0.03, 0.8, 4000);
			return 1.55;
		},
		// secret rare: shimmer in A flat, an earlier swell, a bigger hit with a melody on top
		6: t => {
			const g = voice(out, 0), hit = t + 1.45;
			I.pad(g, [56, 63, 70, 72], t, 1.4, 0.04, 0.7, 2600);
			[68, 70, 75, 80, 82, 87].forEach((n, i) => I.bell(g, n, t + i * 0.12, 0.07, 0.9, 0.6));
			I.swell(g, t + 0.45, 1.0, 0.24);
			I.brass(g, [48, 55, 60, 64, 67, 72, 76], hit, 3.6, 0.055); I.timp(g, 36, hit, 0.7); I.timp(g, 31, hit + 0.18, 0.4); I.crash(g, hit, 0.2, 3.4);
			I.brass(g, [79], hit + 0.5, 0.5, 0.07); I.brass(g, [84], hit + 1.0, 0.5, 0.07); I.brass(g, [88], hit + 1.5, 1.8, 0.07);
			for (let i = 0; i < 10; i++) I.bell(g, [84, 88, 91, 96, 100][i % 5], hit + 0.05 + i * 0.09, 0.09, 1.4, 0.6);
			return 1.45;
		},
		// chase card: stepping chords, a huge suspended hit that resolves, and a second boom
		7: t => {
			const g = voice(out, 0), hit = t + 2.35;
			I.brass(g, [44, 51, 56, 60, 63], t, 0.75, 0.04); I.timp(g, 32, t, 0.4);
			I.brass(g, [46, 53, 58, 62, 65], t + 0.78, 0.75, 0.045); I.timp(g, 34, t + 0.78, 0.45);
			I.swell(g, t + 1.35, 1.0, 0.28);
			[70, 74, 77, 82, 86, 89].forEach((n, i) => I.bell(g, n, t + 1.4 + i * 0.15, 0.07, 0.8, 0.6));
			I.brass(g, [48, 55, 60, 65, 67, 72, 77], hit, 0.85, 0.06); I.timp(g, 36, hit, 0.8); I.crash(g, hit, 0.24, 4);
			I.brass(g, [48, 55, 60, 64, 67, 72, 76, 79], hit + 0.85, 3.4, 0.06);
			for (let i = 0; i < 16; i++) I.bell(g, [84, 88, 91, 96, 100, 103][i % 6], hit + 0.05 + i * 0.08, 0.065, 1.5, 0.6);
			I.timp(g, 24, hit + 2.9, 0.9); I.swell(g, hit + 2.3, 0.6, 0.15); I.crash(g, hit + 2.9, 0.12, 3);
			return 2.35;
		},
	};
	return (api = {
		on,
		// the pack screen: calm; after the cut: full
		start(mode = 'calm') {
			wanted = mode;
			if (!ok()) { state = mode; return; }
			const was = state; state = mode;
			if (!timer) { step = 0; nextT = ctx.currentTime + 0.05; timer = setInterval(schedule, 40); schedule(); }
			if (was === 'off' || !timer) fade(1, 0.8); else fade(1, 0.3);
		},
		stop(secs = 0.8) {
			state = 'off'; wanted = 'off';
			if (!ctx || !musicBus) return;
			fade(0, secs);
			clearInterval(timer); timer = null;
		},
		// a short "here we go" when the packs come out (G to C)
		jingle() {
			if (!ok()) return;
			const t = ctx.currentTime + 0.02, g = voice(out, 0);
			[55, 59, 62, 67, 71, 74, 79].forEach((n, i) => I.bell(g, n, t + i * 0.03, 0.07, 0.6, 0.5));
			I.brass(g, [55, 59, 62, 67], t + 0.22, 0.22, 0.04); I.brass(g, [48, 55, 60, 64, 72], t + 0.48, 1.2, 0.045);
			I.bell(g, 84, t + 0.5, 0.1, 1.2); I.bell(g, 88, t + 0.58, 0.08, 1.2); I.bell(g, 91, t + 0.66, 0.08, 1.4);
		},
		// a rarity fanfare: the music steps back, and it returns when the hit lands (seconds from now)
		fanfare(rank) {
			const r = Math.max(4, Math.min(7, rank)), lead = { 4: 0.62, 5: 1.55, 6: 1.45, 7: 2.35 }[r];
			if (!ok()) return lead;
			const t = ctx.currentTime + 0.03, tc = ctx.currentTime;
			musicBus.gain.cancelScheduledValues(tc); musicBus.gain.setValueAtTime(Math.max(musicBus.gain.value, 0.0001), tc); musicBus.gain.linearRampToValueAtTime(state === 'off' ? 0 : 0.18, tc + 0.4);
			duckF.frequency.cancelScheduledValues(tc); duckF.frequency.setValueAtTime(duckF.frequency.value, tc); duckF.frequency.exponentialRampToValueAtTime(900, tc + 0.4);
			const back = lead + (r >= 6 ? 3.4 : r === 5 ? 3 : 2);
			duckF.frequency.setValueAtTime(900, tc + back); duckF.frequency.exponentialRampToValueAtTime(18000, tc + back + 1);
			if (state !== 'off') { musicBus.gain.setValueAtTime(0.18, tc + back); musicBus.gain.linearRampToValueAtTime(1, tc + back + 1); }
			return FAN[r](t);
		},
		// ✨ the god pack's entrance: a heartbeat in the dark, a long rise, GOD (boom), PACK (boom), then the biggest chord
		// there is, a choir and a cascade of bells. Returns when each part lands (seconds from now) so the screen can
		// slam on them; the god theme starts on the last one.
		godIntro(demi) {
			const at = { god: 1.25, pack: 1.95, hit: 2.7 };
			if (!ok()) return at;
			const t = ctx.currentTime + 0.03, tc = ctx.currentTime, g = voice(out, 0);
			musicBus.gain.cancelScheduledValues(tc); musicBus.gain.setValueAtTime(Math.max(musicBus.gain.value, 0.0001), tc); musicBus.gain.linearRampToValueAtTime(0.0001, tc + 0.25);
			// the heartbeat and the rise
			[0, 0.28, 0.72, 0.98].forEach((d, i) => I.timp(g, 26, t + d, i % 2 ? 0.45 : 0.7));
			I.pad(g, [38, 45, 50], t, 2.6, 0.05, 0.6, 500);
			I.swell(g, t + 0.15, 2.5, 0.3);
			[62, 66, 69, 74, 78, 81, 86, 90, 93, 98].forEach((n, i) => I.bell(g, n, t + 0.3 + i * 0.09, 0.05 + i * 0.006, 0.7, 0.7));
			// GOD / PACK
			const slam = (tt, notes) => { I.brass(g, notes, tt, 0.5, 0.07); I.timp(g, 33, tt, 0.9); I.timp(g, 26, tt + 0.02, 0.7); I.crash(g, tt, 0.14, 1.2); I.kick(g, tt, 0.9); };
			slam(t + at.god, [45, 52, 57, 61, 64]); slam(t + at.pack, [47, 54, 59, 62, 66]);
			I.swell(g, t + at.pack + 0.1, at.hit - at.pack - 0.1, 0.32);
			// the hit: D major as wide as it goes, choir, bells, a second boom
			const h = t + at.hit;
			I.brass(g, [38, 45, 50, 54, 57, 62, 66, 69, 74], h, 4.2, 0.075); I.timp(g, 26, h, 1); I.timp(g, 38, h + 0.04, 0.7); I.crash(g, h, 0.28, 5); I.kick(g, h, 1);
			I.pad(g, [74, 78, 81, 86, 90], h, 4.5, 0.05, 0.9, 6000); I.pad(g, [62, 69, 74], h, 4.5, 0.05, 0.8, 3000);
			for (let i = 0; i < 24; i++) I.bell(g, [86, 90, 93, 98, 102, 105][i % 6], h + 0.04 + i * 0.07, 0.07, 1.6, 0.7);
			I.brass(g, [81], h + 0.6, 0.4, 0.08); I.brass(g, [86], h + 1.0, 0.4, 0.08); I.brass(g, [90], h + 1.4, 2.4, 0.08);
			setTimeout(() => { if (state !== 'off') { state = 'god'; wanted = 'god'; step = 0; nextT = ctx.currentTime + 0.05; if (!timer) timer = setInterval(schedule, 40); fade(1, 1.2); } }, (at.hit + 2.2) * 1000);
			return at;
		},
		// the results after a god pack: one last triumphant chord over the theme
		godFinale() {
			if (!ok()) return;
			const t = ctx.currentTime + 0.05, g = voice(out, 0);
			I.brass(g, [50, 57, 62, 66, 69, 74], t, 2.6, 0.06); I.timp(g, 38, t, 0.8); I.crash(g, t, 0.18, 3);
			for (let i = 0; i < 12; i++) I.bell(g, [86, 90, 93, 98][i % 4], t + i * 0.08, 0.07, 1.4, 0.7);
		},
		state: () => state,
		_tap: () => ({ ctx, out }),
	});
})();
