// The time and pet rules the notification senders use (kept apart from index.js so the tests can load them without Firebase).
'use strict';
const local = (tz, now) => {
	try {
		const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(p => [p.type, p.value]));
		return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
	} catch { return null; }
};
// the pet's needs over time (the same rules as the site's pet.js PET.step and PET.mood)
const PET = { FLOOR: 30, DRAIN: { food: 5, joy: 4, energy: 3, hyg: 3 }, SLEEP_GAIN: 120, POOP_EVERY: 4 * 3600e3 };
function petStep(src, now) {
	const st = { ...src }, h = Math.max(0, (now - st.t) / 3600e3);
	if (!h) return st;
	const f = st.sleeping ? 0.25 : 1, drop = (k, d) => { const v = st[k]; st[k] = Math.max(v - d, Math.min(v, PET.FLOOR)); };
	if (!st.sleeping) {
		const n = Math.floor((now - (st.poopT || st.t)) / PET.POOP_EVERY);
		if (n > 0 && st.food > 40) st.poops = Math.min(3, (st.poops || 0) + n);
		drop('energy', (PET.DRAIN.energy + (st.weight > 50 ? 1.5 : 0)) * h);
	} else st.energy = Math.min(100, st.energy + PET.SLEEP_GAIN * h);
	drop('food', PET.DRAIN.food * h * f);
	drop('hyg', (PET.DRAIN.hyg + 1.5 * (st.poops || 0)) * h * f);
	drop('joy', (PET.DRAIN.joy + (st.food < 40 ? 2 : 0) + (st.hyg < 40 ? 2 : 0)) * h * f);
	return st;
}
function petNeed(st) {
	if (st.sleeping) return null;
	if (st.food < 45) return 'is hungry 🍽️';
	if (st.hyg < 45 || st.poops >= 2) return 'needs a bath 🫧';
	if (st.energy < 35) return 'is sleepy 🥱';
	if (st.joy < 45) return 'is bored and wants to play 🎾';
	return null;
}
module.exports = { local, petStep, petNeed, PET };
