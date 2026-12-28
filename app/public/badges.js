// And Then We Fight: badges and titles (just for bragging: no BP or packs).
// Each player's own page works out which badges they've earned from what's already saved (match history, Claudio
// records, group results, tournaments, the card collection, partner care) and shares the list on their profile.
// Earned is forever: a badge or tier never goes away.
//   players/{uid}.badges   { key: { t: tier, at } }   earned badges (key: a badge id, 'set:<setId>', 'series:<name>',
//                          'season:<2027-Q1>:<friends|claudio|tours>' with t = the place, 1–3)
//   players/{uid}.title    the title shown under your name ('' = none): a starter title or one a badge unlocked
//   players/{uid}.showcase up to 6 badge keys for your profile (empty: your rarest are shown)
//   players/{uid}.cpuS     { '2027-Q1': { w, l } }   Claudio matches by season, for the seasonal Claudio leaderboard
//   members/{uid}/badges/state  private: { careDays, careDay, bestStreak } (things nothing else keeps)
// Test mode and test games never count. On the preview the admin's test card collection doesn't count either.
'use strict';
const BADGES = {
	earned: {}, ready: false, busy: false, lastRun: 0, state: null, queue: [], cache: {},
	SHOW_MAX: 6,
	LEVELS: ['easy', 'normal', 'hard', 'expert'],
	MODES: ['innate', 'standard', 'legendary', 'mega', 'generations', 'fusion', 'megastone'],
	FIRST_SEASON: '2027-Q1',            // seasonal badges start with the Jan–Mar 2027 season
	SEASON_MIN: 5,                       // matches in a season to place on a seasonal leaderboard
	ORIGINAL_BEFORE: new Date(2027, 0, 1).getTime(),
};
BADGES.TIER3 = ['bronze', 'silver', 'gold'];
BADGES.TIER_NAMES = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold', platinum: 'Platinum', crystal: 'Crystal', prism: 'Prismatic', obsidian: 'Obsidian' };
BADGES.LEVEL_NAME = { easy: 'Easy', normal: 'Normal', hard: 'Hard', expert: 'Expert' };

// ---------- the badges ----------
// { id, cat, name, how(n) (what it takes, n = the next goal), tiers: [goals], metals (one per tier), art(tier, parts),
//   prog(c) → a number (or a list of true/false for badges in parts), titles: { tier: 'Title' } }
const lvlArt = { easy: ['scallop', 'silver', 'green', 'wind'], normal: ['hex', 'silver', 'blue', 'target'], hard: ['shield', 'copper', 'red', 'hammer'], expert: ['crest', 'obsidian', 'purple', 'swords'] };
BADGES.DEFS = [
	// Claudio: every level counts
	{ id: 'first-win', cat: 'claudio', name: 'First Victory', how: () => 'Beat Claudio once, at any level.', tiers: [1], art: () => ({ shape: 'star5', metal: 'silver', enamel: 'sky', emblem: 'bolt', enR: 0.46, ribbon: 'sky', banner: 'First Victory' }), prog: c => c.cpuWins },
	{ id: 'rival', cat: 'claudio', name: "Claudio's Rival", how: n => `Beat Claudio ${n} times, at any level.`, tiers: [10, 50, 200], art: t => ({ shape: 'shield', metal: BADGES.TIER3[t - 1], enamel: 'red', emblem: 'versus', ribbon: 'red', banner: BADGES.TIER_NAMES[BADGES.TIER3[t - 1]] }), prog: c => c.cpuWins, titles: { 1: "Claudio's Rival", 3: "Claudio's Nemesis" } },
	...['easy', 'normal', 'hard', 'expert'].map(lv => ({ id: `lvl-${lv}`, cat: 'claudio', name: { easy: 'Easy Breezy', normal: 'Steady Hand', hard: 'Hard Hitter', expert: 'Expert Slayer' }[lv],
		how: () => `Win 25 matches against Claudio on ${BADGES.LEVEL_NAME[lv]}.`, tiers: [25],
		art: () => ({ shape: lvlArt[lv][0], metal: lvlArt[lv][1], enamel: lvlArt[lv][2], emblem: lvlArt[lv][3], ribbon: lvlArt[lv][2], banner: BADGES.LEVEL_NAME[lv], rivets: lv === 'normal' ? 6 : 0 }),
		prog: c => (c.cpu[lv] || {}).w || 0, titles: { 1: { easy: 'Easy Breezy', normal: 'Steady Hand', hard: 'Hard Hitter', expert: 'Expert Slayer' }[lv] } })),
	{ id: 'streak', cat: 'claudio', name: 'On a Roll', how: n => `Win ${n} matches against Claudio in a row, at any level.`, tiers: [5, 10, 20], art: t => ({ shape: 'star6', metal: BADGES.TIER3[t - 1], enamel: 'orange', emblem: 'flame', ribbon: 'orange', banner: `${[5, 10, 20][t - 1]} in a row` }), prog: c => c.bestStreak, titles: { 3: 'Unstoppable' } },
	{ id: 'doubles', cat: 'claudio', name: 'Double Trouble', how: () => 'Beat Claudio in a Doubles match.', tiers: [1], art: () => ({ shape: 'oct', metal: 'gold', enamel: 'teal', emblem: 'number', text: '2v2', ribbon: 'teal', banner: 'Doubles' }), prog: c => c.cpuDoublesWins },
	{ id: 'untouchable', cat: 'claudio', name: 'Untouchable', how: () => 'Beat Claudio 2–0 without losing a single Pokémon (counts from matches saved with that detail).', tiers: [1], art: () => ({ shape: 'sun', metal: 'platinum', enamel: 'sky', emblem: 'shieldcheck', ribbon: 'sky', banner: 'Untouchable' }), prog: c => c.untouchable, titles: { 1: 'Untouchable' } },
	{ id: 'climber', cat: 'claudio', name: 'Climber', how: () => 'Beat Claudio at Easy, Normal, Hard and Expert. Each level lights a flag.', parts: c => BADGES.LEVELS.map(lv => ((c.cpu[lv] || {}).w || 0) > 0), partNames: ['Easy', 'Normal', 'Hard', 'Expert'], tiers: [1], art: (t, parts) => ({ shape: 'circle', metal: 'bronze', enamel: 'teal', emblem: 'levels', parts, rivets: 12, ribbon: 'teal', banner: 'Climber' }), titles: { 1: 'Summit Reached' } },
	// tournaments
	{ id: 'tour-entrant', cat: 'tours', name: 'Entrant', how: () => 'Finish a tournament.', tiers: [1], art: () => ({ shape: 'oct', metal: 'silver', enamel: 'navy', emblem: 'ticket', ribbon: 'navy', banner: 'Entrant' }), prog: c => c.toursDone },
	...['easy', 'normal', 'hard', 'expert'].map(lv => ({ id: `champ-${lv}`, cat: 'tours', name: `Champion: ${BADGES.LEVEL_NAME[lv]}`, how: () => `Win a tournament with ${BADGES.LEVEL_NAME[lv]} bots.`, tiers: [1],
		art: () => ({ shape: 'star8', metal: { easy: 'bronze', normal: 'silver', hard: 'silver', expert: 'gold' }[lv], enamel: { easy: 'green', normal: 'blue', hard: 'navy', expert: 'purple' }[lv], emblem: 'trophy', ribbon: { easy: 'green', normal: 'blue', hard: 'red', expert: 'purple' }[lv], banner: `${BADGES.LEVEL_NAME[lv]} champion`, rays: lv === 'expert' }),
		prog: c => c.champ[lv] || 0, titles: { 1: 'Tournament Champion' } })),
	{ id: 'finalist', cat: 'tours', name: 'Finalist', how: n => `Reach ${n} tournament finals.`, tiers: [5, 15], metals: ['silver', 'gold'], art: t => ({ shape: 'circle', metal: ['silver', 'gold'][t - 1], enamel: 'crimson', emblem: 'star', laurel: ['silver', 'gold'][t - 1], ribbon: 'crimson', banner: 'Finalist' }), prog: c => c.finals },
	{ id: 'dynasty', cat: 'tours', name: 'Dynasty', how: () => 'Win two tournaments in a row.', tiers: [1], art: () => ({ shape: 'sun', metal: 'gold', enamel: 'crimson', emblem: 'crown', laurel: 'gold', ribbon: 'crimson', banner: 'Dynasty' }), prog: c => c.dynasty, titles: { 1: 'Dynasty' } },
	// friends
	{ id: 'friendly-fire', cat: 'friends', name: 'Friendly Fire', how: () => 'Win a match against a friend.', tiers: [1], art: () => ({ shape: 'circle', metal: 'copper', enamel: 'orange', emblem: 'pennant', ribbon: 'orange', banner: 'Friendly Fire', rivets: 10 }), prog: c => c.friendWins },
	{ id: 'friend-rival', cat: 'friends', name: 'Rival', how: n => `Win ${n} matches against friends.`, tiers: [10, 25, 50], art: t => ({ shape: 'hex', metal: BADGES.TIER3[t - 1], enamel: 'crimson', emblem: 'clash', ribbon: 'crimson', banner: BADGES.TIER_NAMES[BADGES.TIER3[t - 1]] }), prog: c => c.friendWins, titles: { 3: 'Friend Slayer' } },
	{ id: 'full-house', cat: 'friends', name: 'Full House', how: () => 'Beat every player who has played a match against a friend (at least 2 of them).', tiers: [1], art: () => ({ shape: 'star8', metal: 'gold', enamel: 'teal', emblem: 'people', ribbon: 'teal', banner: 'Full House' }), prog: c => c.fullHouse, titles: { 1: 'Group Conqueror' } },
	{ id: 'grudge', cat: 'friends', name: 'Grudge Match', how: () => 'Play 10 matches against the same friend.', tiers: [1], art: () => ({ shape: 'diamond', metal: 'silver', enamel: 'maroon', emblem: 'split', ribbon: 'maroon', banner: 'Grudge Match' }), prog: c => c.grudge >= 10 ? 1 : 0, progText: c => `${Math.min(10, c.grudge)} / 10` },
	// drafting
	{ id: 'mode-master', cat: 'draft', name: 'Mode Master', how: () => 'Win a match in every draft mode. Each mode lights a piece of the wheel.', parts: c => BADGES.MODES.map(m => c.modeWins.has(m)), partNames: BADGES.MODES.map(m => typeof GROUP !== 'undefined' ? GROUP.modeName(m) : m), tiers: [1], art: (t, parts) => ({ shape: 'oct', metal: 'prism', enamel: 'black', emblem: 'modes', parts, ribbon: 'violet', banner: 'Mode Master' }), titles: { 1: 'Mode Master' } },
	{ id: 'both-styles', cat: 'draft', name: 'Both Styles', how: () => 'Win a Singles match and a Doubles match.', tiers: [1], art: () => ({ shape: 'hex', metal: 'platinum', enamel: 'violet', emblem: 'twin', ribbon: 'violet', banner: 'Both Styles' }), prog: c => c.singlesWin && c.doublesWin ? 1 : 0 },
	{ id: 'flawless', cat: 'draft', name: 'Flawless', how: () => 'Win a match without losing a game (2–0, or 3–0).', tiers: [1], art: () => ({ shape: 'diamond', metal: 'crystal', enamel: 'sky', emblem: 'gem', ribbon: 'sky', banner: 'Flawless' }), prog: c => c.flawless },
	{ id: 'comeback', cat: 'draft', name: 'Comeback', how: n => `Win ${n} matches after losing game 1.`, tiers: [5, 15], metals: ['silver', 'gold'], art: t => ({ shape: 'shield', metal: ['silver', 'gold'][t - 1], enamel: 'lime', emblem: 'comeback', ribbon: 'lime', banner: 'Comeback' }), prog: c => c.comebacks, titles: { 2: 'Comeback Kid' } },
	// cards
	{ id: 'pack-rat', cat: 'cards', name: 'Pack Rat', how: n => `Open ${n.toLocaleString()} packs.`, tiers: [100, 500, 2000], art: t => ({ shape: 'oct', metal: BADGES.TIER3[t - 1], enamel: 'yellow', emblem: 'pack', ribbon: 'yellow', banner: `${[100, 500, 2000][t - 1].toLocaleString()} packs` }), prog: c => c.opened },
	{ id: 'sets-done', cat: 'cards', name: 'Set Complete', how: n => `Complete ${n} sets.`, tiers: null /* filled in from the set list */, metals: ['bronze', 'silver', 'gold', 'platinum', 'crystal', 'prism', 'obsidian'],
		art: t => ({ shape: 'star8', metal: ['bronze', 'silver', 'gold', 'platinum', 'crystal', 'prism', 'obsidian'][t - 1], enamel: t >= 7 ? 'black' : 'navy', emblem: 'binder', ribbon: t >= 7 ? 'purple' : 'navy', banner: t >= 7 ? 'Every set' : `${BADGES.setTiers()[t - 1]} sets`, laurel: t >= 6 ? 'gold' : null, rays: t >= 7 }),
		prog: c => c.setsDone, titles: { 4: 'Set Hunter', 6: 'Master Collector', 7: 'Living Pokédex of Cards' } },
	{ id: 'blessed', cat: 'cards', name: 'Blessed', how: () => 'Pull a god pack.', tiers: [1], art: () => ({ shape: 'sun', metal: 'prism', enamel: 'white', emblem: 'burst', rays: true, ribbon: 'violet', banner: 'Blessed' }), prog: c => c.godPacks, titles: { 1: 'Blessed by the Pack Gods' } },
	{ id: 'trader', cat: 'cards', name: 'Trader', how: () => 'Complete 5 trades.', tiers: [5], art: () => ({ shape: 'circle', metal: 'silver', enamel: 'green', emblem: 'swap', ribbon: 'green', banner: 'Trader', rivets: 8 }), prog: c => c.trades },
	{ id: 'one-of-one', cat: 'cards', name: 'One of One', how: n => n > 1 ? 'Hold both 1 of 1 cards at once.' : 'Own a 1 of 1 card: a card only one person can have.', tiers: [1, 2], metals: ['gold', 'prism'],
		art: t => ({ shape: 'sun', metal: t > 1 ? 'prism' : 'pearl', enamel: 'white', innerRays: true, emblem: 'number', text: '1/1', emMetal: 'gold', laurel: 'gold', rays: true, ribbon: 'yellow', banner: 'One of One', rivets: 0 }),
		prog: c => c.promoOwned, titles: { 1: 'One of One' } },
	{ id: 'hoarder', cat: 'cards', name: 'Hoarder', how: n => `Own ${n.toLocaleString()} cards.`, tiers: [1000, 5000], metals: ['silver', 'gold'], art: t => ({ shape: 'hex', metal: ['silver', 'gold'][t - 1], enamel: 'maroon', emblem: 'cards', ribbon: 'maroon', banner: `${[1000, 5000][t - 1].toLocaleString()} cards` }), prog: c => c.cardsTotal },
	// partner Pokémon
	{ id: 'best-friends', cat: 'pet', name: 'Best Friends', how: n => `Care for your partner Pokémon on ${n} days (they don't need to be in a row).`, tiers: [7, 30, 100], art: t => ({ shape: 'star6', metal: ['bronze', 'rose', 'gold'][t - 1], enamel: 'pink', emblem: 'heart', ribbon: 'pink', banner: `${[7, 30, 100][t - 1]} days` }), prog: c => c.careDays, titles: { 3: 'Best Buddies' } },
	{ id: 'popular', cat: 'pet', name: 'Popular', how: () => 'Friends pet your partner Pokémon 25 times.', tiers: [25], art: () => ({ shape: 'scallop', metal: 'rose', enamel: 'pink', emblem: 'hearts', ribbon: 'pink', banner: 'Popular' }), prog: c => c.hearts },
	// special
	{ id: 'original', cat: 'special', name: 'Original Trainer', how: () => 'Joined before January 1, 2027. Thank you for being here from the start.', tiers: [1], art: () => ({ shape: 'circle', metal: 'gold', enamel: 'navy', emblem: 'star', ribbon: 'red', banner: 'Original Trainer', laurel: 'gold' }), prog: c => c.original },
];
BADGES.CATS = [['claudio', 'Claudio'], ['tours', 'Tournaments'], ['friends', 'Friends'], ['draft', 'Drafting'], ['pet', 'Partner Pokémon'], ['season', 'Seasons'], ['special', 'Special'], ['cards', 'Cards']];
BADGES.def = id => BADGES.DEFS.find(d => d.id === id);
BADGES.setTiers = () => { const n = BADGES.realSets().length || 144; return [1, 5, 10, 25, 50, 100, n]; };
BADGES.tiersOf = d => d.id === 'sets-done' ? BADGES.setTiers() : d.tiers;

// ---------- card series: each has its own frame for its set badges ----------
BADGES.SERIES = {
	'Base': { shape: 'circle', metal: 'silver', enamel: 'red', rivets: 10 },
	'Gym': { shape: 'shield', metal: 'bronze', enamel: 'maroon' },
	'Neo': { shape: 'hex', metal: 'gold', enamel: 'navy' },
	'E-Card': { shape: 'oct', metal: 'silver', enamel: 'teal' },
	'EX': { shape: 'star8', metal: 'gold', enamel: 'crimson' },
	'POP': { shape: 'scallop', metal: 'silver', enamel: 'yellow' },
	'Diamond & Pearl': { shape: 'diamond', metal: 'platinum', enamel: 'sky' },
	'Platinum': { shape: 'oct', metal: 'platinum', enamel: 'slate' },
	'HeartGold & SoulSilver': { shape: 'circle', metal: 'gold', enamel: 'black', rivets: 12 },
	'Black & White': { shape: 'hex', metal: 'obsidian', enamel: 'white' },
	'XY': { shape: 'star6', metal: 'silver', enamel: 'blue' },
	'Sun & Moon': { shape: 'sun', metal: 'gold', enamel: 'orange' },
	'Sword & Shield': { shape: 'crest', metal: 'silver', enamel: 'teal' },
	'Scarlet & Violet': { shape: 'hex', metal: 'gold', enamel: 'violet' },
	'Mega Evolution': { shape: 'star8', metal: 'prism', enamel: 'purple' },
	'Other': { shape: 'circle', metal: 'bronze', enamel: 'slate' },
};
BADGES.seriesOf = s => BADGES.SERIES[s.series] ? s.series : 'Other';
BADGES.setArt = s => ({ ...BADGES.SERIES[BADGES.seriesOf(s)], ...(s.logo ? {} : { enamel: 'cream' }), emblem: 'symbol', img: s.logo || s.symbol, logo: true, sym: !s.logo, label: s.name, sid: s.id, enR: 0.68 }); // the set's logo (as on its pack in the Packs tab)
BADGES.seriesArt = (name, sets) => ({ ...BADGES.SERIES[name], enR: 0.6, enamel: 'cream', imgs: sets.slice(-3).map(s => s.symbol), laurel: 'gold', ribbon: 'navy', banner: `${name}` });
// the real sets (not the 1-of-1 promos, which have their own badge)
BADGES.realSets = () => ((typeof TCG !== 'undefined' && TCG.sets) || []).filter(s => !s.promo);
BADGES.seriesSets = name => BADGES.realSets().filter(s => BADGES.seriesOf(s) === name);

// ---------- seasons ----------
BADGES.SEASON_BOARDS = { friends: ['Friends', 'swords', 'crimson'], claudio: ['Claudio', 'versus', 'teal'], tours: ['Tournaments', 'trophy', 'navy'] };
BADGES.seasonArt = (season, board, place) => ({ shape: 'sun', metal: ['gold', 'silver', 'bronze'][place - 1], enamel: BADGES.SEASON_BOARDS[board][2], emblem: BADGES.SEASON_BOARDS[board][1], laurel: place === 1 ? 'gold' : null, ribbon: BADGES.SEASON_BOARDS[board][2], banner: typeof GROUP !== 'undefined' ? GROUP.seasonName(season) : season });
BADGES.seasonName = (season, board, place) => `${['Season Champion', 'Season Runner-up', 'Season Third'][place - 1]}: ${BADGES.SEASON_BOARDS[board][0]}`;

// ---------- describing any badge key ----------
// → { key, name, how, art(tier), cat, tiers, metals, titleFor(tier) }
BADGES.info = key => {
	if (key.startsWith('set:')) {
		const sid = key.slice(4), s = ((typeof TCG !== 'undefined' && TCG.sets) || []).find(x => x.id === sid);
		if (!s) return null;
		return { key, cat: 'set', series: BADGES.seriesOf(s), set: s, name: s.name, how: () => `Complete ${s.name}: every card in the set.`, tiers: [1], art: () => BADGES.setArt(s) };
	}
	if (key.startsWith('series:')) {
		const name = key.slice(7), sets = BADGES.seriesSets(name);
		return { key, cat: 'series', series: name, name: `${name} Master`, how: () => `Complete all ${sets.length} ${name} sets.`, tiers: [1], art: () => BADGES.seriesArt(name, sets), titles: { 1: `${name} Master` } };
	}
	if (key.startsWith('season:')) {
		const [, season, board] = key.split(':');
		return { key, cat: 'season', season, board, name: BADGES.SEASON_BOARDS[board] ? `${BADGES.SEASON_BOARDS[board][0]}, ${typeof GROUP !== 'undefined' ? GROUP.seasonName(season) : season}` : key, how: t => `Finished ${['1st', '2nd', '3rd'][(t || 1) - 1]} on the ${(BADGES.SEASON_BOARDS[board] || ['?'])[0]} leaderboard in ${typeof GROUP !== 'undefined' ? GROUP.seasonName(season) : season} (at least ${BADGES.SEASON_MIN} matches). Only earnable that season.`,
			tiers: [1, 2, 3], placeTiers: true, art: t => BADGES.seasonArt(season, board, t || 1), titles: { 1: `${typeof GROUP !== 'undefined' ? GROUP.seasonName(season) : season} Champion` } };
	}
	const d = BADGES.def(key);
	return d ? { key, ...d, tiers: BADGES.tiersOf(d) } : null;
};
// the art for a key at a tier (parts: lit sections, for badges in parts)
BADGES.artOf = (key, tier, parts) => { const i = BADGES.info(key); if (!i) return null; const a = i.art(Math.max(1, tier || 1), parts); return a ? { engrave: i.name, ...a } : null; };

// ---------- titles ----------
BADGES.STARTER = ['Rookie Trainer', 'Drafter', 'Card Collector', 'Pokémon Fan', 'Battle Enthusiast', 'Just Here for the Packs'];
// every title someone with these badges may use: [{ text, from (badge name, or '' for starters) }]
BADGES.titlesFor = earned => {
	const out = BADGES.STARTER.map(text => ({ text, from: '' }));
	const add = (text, from) => { if (!out.some(x => x.text === text)) out.push({ text, from }); };
	for (const key in earned || {}) {
		const i = BADGES.info(key), t = (earned[key] || {}).t || 0;
		if (!i || !i.titles) continue;
		for (const k in i.titles) if (i.placeTiers ? t === +k : t >= +k) add(i.titles[k], i.name + (i.tiers && i.tiers.length > 1 && !i.placeTiers ? ` (${BADGES.tierName(i, +k)})` : ''));
	}
	if (BADGES.LEVELS.every(lv => (earned || {})[`champ-${lv}`])) add('Grand Champion', 'Champion at every level');
	if (Object.keys(earned || {}).filter(k => k.startsWith('set:')).length >= (BADGES.realSets().length || 999)) add('Living Pokédex of Cards', 'Every set complete');
	return out;
};
BADGES.titleOk = (title, earned) => !title || BADGES.titlesFor(earned).some(x => x.text === title);
BADGES.tierName = (info, t) => {
	if (!info || !info.tiers || info.tiers.length < 2) return '';
	if (info.placeTiers) return ['1st', '2nd', '3rd'][t - 1] || '';
	const metals = info.metals || (info.tiers.length === 3 ? BADGES.TIER3 : ['silver', 'gold']);
	return BADGES.TIER_NAMES[metals[t - 1]] || '';
};

// a player's title (checked against their badges, so a stale or made-up one doesn't show)
BADGES.titleOf = uid => {
	if (typeof GROUP === 'undefined') return '';
	const p = GROUP.lookOf(uid);
	return p && p.title && BADGES.titleOk(p.title, p.badges) ? p.title : '';
};
BADGES.titleHTML = (uid, cls = 'btitle') => { const t = BADGES.titleOf(uid); return t ? `<span class="${cls}">${BADGES.esc(t)}</span>` : ''; };
BADGES.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------- working out what you've earned ----------
BADGES.on = () => typeof GROUP !== 'undefined' && GROUP.on() && !(typeof MODE !== 'undefined' && MODE === 'test');
BADGES.me = () => (typeof ACCOUNT !== 'undefined' && ACCOUNT.profile ? ACCOUNT.profile.uid : null);
const day = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
BADGES.stateRef = () => ACCOUNT.db.doc(`members/${BADGES.me()}/badges/state`);
BADGES.loadState = async () => {
	if (BADGES.state) return BADGES.state;
	try { const s = await BADGES.stateRef().get(); BADGES.state = s.exists ? s.data() : {}; } catch (e) { console.warn('badges state', e.code || e); BADGES.state = {}; }
	return BADGES.state;
};
BADGES.saveState = patch => { Object.assign(BADGES.state || (BADGES.state = {}), patch); return BADGES.stateRef().set(patch, { merge: true }).catch(e => console.warn('badges state', e.code || e)); };
// your partner was cared for today (pet.js calls this when it gives bond points)
BADGES.care = async () => {
	if (!BADGES.on()) return;
	const st = await BADGES.loadState(), today = day();
	if (st.careDay === today) return;
	await BADGES.saveState({ careDay: today, careDays: (st.careDays || 0) + 1 });
	BADGES.soon();
};

// who won a history match (history keeps the winner by name)
BADGES.seatOf = m => { const k = m.uids ? m.uids.indexOf(BADGES.me()) : -1; return k >= 0 ? k : 0; };
BADGES.wonHist = m => m.winner != null && m.names && m.winner === m.names[BADGES.seatOf(m)];
BADGES.fmtOf = m => m.format || ((m.games || []).some(g => g.log && g.log.some && g.log.some(l => l === '|gametype|doubles')) ? 'doubles' : 'singles');
// Pokémon you lost in a saved game: from the game's note, or its log when it still has one (null: unknown)
BADGES.lostIn = (m, g) => {
	if (typeof g.lost === 'number') return g.lost;
	if (!g.log || !g.log.length) return null;
	const side = `p${BADGES.seatOf(m) + 1}`;
	return g.log.filter(l => l.startsWith(`|faint|${side}`)).length;
};

// everything the badges look at, in one place
BADGES.context = async () => {
	const me = BADGES.me(), db = ACCOUNT.db;
	if (!GROUP.loaded || Date.now() - (GROUP.loadedAt || 0) > 60000) { await GROUP.load(); GROUP.loadedAt = Date.now(); }
	const look = GROUP.lookOf(me), st = await BADGES.loadState();
	const c = { cpu: look.cpu || {}, hearts: look.hearts || 0 };
	c.cpuWins = BADGES.LEVELS.reduce((a, lv) => a + ((c.cpu[lv] || {}).w || 0), 0);
	// match history (your own matches, newest first): Claudio streaks, Doubles, comebacks, 2–0s, modes
	const hist = (typeof loadHistory === 'function' ? loadHistory() : []).filter(m => m.winner != null);
	const cpuHist = hist.filter(m => m.vs === 'claudio' && !m.tour).sort((a, b) => a.date - b.date);
	let run = 0, best = 0;
	for (const m of cpuHist) { run = BADGES.wonHist(m) ? run + 1 : 0; best = Math.max(best, run); }
	c.bestStreak = Math.max(best, st.bestStreak || 0);
	if (best > (st.bestStreak || 0)) BADGES.saveState({ bestStreak: best });
	c.cpuDoublesWins = cpuHist.filter(m => BADGES.wonHist(m) && BADGES.fmtOf(m) === 'doubles').length;
	c.untouchable = cpuHist.filter(m => {
		const k = BADGES.seatOf(m);
		if (!BADGES.wonHist(m) || !m.score || m.score[1 - k] !== 0) return false;
		const games = (m.games || []).filter(g => g.winner === m.names[k]);
		return games.length >= 2 && games.every(g => BADGES.lostIn(m, g) === 0);
	}).length;
	c.modeWins = new Set(); c.flawless = 0; c.comebacks = 0; c.singlesWin = false; c.doublesWin = false;
	for (const m of hist) {
		if (!BADGES.wonHist(m)) continue;
		const k = BADGES.seatOf(m), my = m.names[k];
		if (m.mode) c.modeWins.add(m.mode);
		if (m.score && m.score[1 - k] === 0) c.flawless++;
		const g = (m.games || []).slice().sort((a, b) => a.game - b.game);
		if (g.length && g[0].winner !== my) c.comebacks++;
		if (BADGES.fmtOf(m) === 'doubles') c.doublesWin = true; else c.singlesWin = true;
	}
	// friend matches (everyone's results are shared)
	const done = GROUP.results.filter(r => GROUP.state(r) === 'done' && r.players && r.players.length === 2);
	const mine = done.filter(r => r.players.includes(me)), beaten = new Set(), vs = {};
	c.friendWins = 0;
	for (const r of mine) {
		const k = r.players.indexOf(me), o = r.players[1 - k];
		vs[o] = (vs[o] || 0) + 1;
		if (r.winner === k) { c.friendWins++; beaten.add(o); if (r.mode) c.modeWins.add(r.mode); if (r.score && r.score[1 - k] === 0) c.flawless++; }
	}
	c.grudge = Math.max(0, ...Object.values(vs));
	const played = new Set(); for (const r of done) r.players.forEach(u => played.add(u)); played.delete(me);
	c.fullHouse = played.size >= 2 && [...played].every(u => beaten.has(u)) ? 1 : 0;
	c.fullHouseText = `${[...played].filter(u => beaten.has(u)).length} / ${Math.max(2, played.size)}`;
	// tournaments
	c.toursDone = 0; c.finals = 0; c.dynasty = 0; c.champ = {};
	try {
		const ts = (await TOUR.col().where('status', '==', 'done').get()).docs.map(d => ({ id: d.id, ...d.data() }));
		const myT = ts.filter(t => (t.slots || []).some(s => s.h && s.uid === me) && t.places).sort((a, b) => (a.ended || 0) - (b.ended || 0));
		let prev = false;
		for (const t of myT) {
			const p = t.places[me];
			c.toursDone++;
			if (p <= 2) c.finals++;
			if (p === 1) { c.champ[t.level] = (c.champ[t.level] || 0) + 1; if (prev) c.dynasty = 1; }
			prev = p === 1;
		}
		BADGES.tours = ts;
	} catch (e) { console.warn('badges tours', e.code || e); BADGES.tours = BADGES.tours || []; }
	// cards: your real collection (on the preview the admin plays with a test one, which doesn't count)
	c.opened = 0; c.godPacks = 0; c.cardsTotal = 0; c.setsDone = 0; c.sets = {}; c.trades = 0; c.promoOwned = 0;
	try {
		await TCG.loadSets();
		let tc = !TCG.test() && TCG.st && TCG.uid && TCG.uid() ? TCG.st : null;
		if (!tc) { const s = await db.doc(`members/${me}/tcg/state`).get(); tc = s.exists ? s.data() : {}; }
		c.opened = tc.opened || 0; c.godPacks = tc.godPacks || 0;
		const per = {};
		for (const id in tc.cards || {}) { c.cardsTotal += tc.cards[id] || 0; if (tc.cards[id] > 0) { const sid = TCG.setIdOf(id); per[sid] = (per[sid] || 0) + 1; } }
		for (const s of BADGES.realSets()) { c.sets[s.id] = per[s.id] || 0; if (s.cards && per[s.id] >= s.cards) c.setsDone++; }
		c.promoOwned = Object.keys(tc.cards || {}).filter(id => id.startsWith('atwf-') && tc.cards[id] > 0).length;
	} catch (e) { console.warn('badges cards', e.code || e); }
	try {
		const [a, b] = await Promise.all([db.collection('trades').where('from', '==', me).get(), db.collection('trades').where('to', '==', me).get()]);
		c.trades = [...a.docs, ...b.docs].filter(d => ['accepted', 'done'].includes(d.data().status)).length;
	} catch (e) { console.warn('badges trades', e.code || e); }
	// partner care: days counted since badges came, or at least what the bond shows (at most PET.BOND_DAY bond points a day)
	let bondDays = 0;
	try { (await db.collection(`members/${me}/pets`).get()).docs.forEach(d => { bondDays = Math.max(bondDays, Math.ceil((d.data().bond || 0) / (typeof PET !== 'undefined' ? PET.BOND_DAY : 50))); }); } catch (e) { console.warn('badges pets', e.code || e); }
	c.careDays = Math.max(st.careDays || 0, bondDays);
	if (bondDays > (st.careDays || 0)) BADGES.saveState({ careDays: bondDays });
	c.original = (ACCOUNT.profile.created || Date.now()) < BADGES.ORIGINAL_BEFORE ? 1 : 0;
	return c;
};

// tier reached for a badge (0 = not yet), and how far along: { t, n (count), next (goal) or parts }
BADGES.measure = (d, c) => {
	const tiers = BADGES.tiersOf(d);
	if (d.parts) { const parts = d.parts(c); return { t: parts.every(Boolean) ? 1 : 0, parts, n: parts.filter(Boolean).length, next: parts.length }; }
	const n = d.prog(c) || 0, t = tiers.filter(x => n >= x).length;
	return { t, n, next: tiers[t] ?? null, text: d.progText ? d.progText(c) : d.id === 'full-house' ? c.fullHouseText : null };
};
// all badges you've earned now, from the context: { key: tier }
BADGES.compute = c => {
	const out = {}, prog = {};
	for (const d of BADGES.DEFS) { const m = BADGES.measure(d, c); prog[d.id] = m; if (m.t) out[d.id] = m.t; }
	for (const s of BADGES.realSets()) {
		const have = c.sets[s.id] || 0;
		prog[`set:${s.id}`] = { t: s.cards && have >= s.cards ? 1 : 0, n: have, next: s.cards };
		if (prog[`set:${s.id}`].t) out[`set:${s.id}`] = 1;
	}
	for (const name of Object.keys(BADGES.SERIES)) {
		const sets = BADGES.seriesSets(name); if (!sets.length) continue;
		const n = sets.filter(s => out[`set:${s.id}`]).length;
		prog[`series:${name}`] = { t: n === sets.length ? 1 : 0, n, next: sets.length };
		if (n === sets.length) out[`series:${name}`] = 1;
	}
	return { out, prog };
};

// seasonal badges: after a season ends (from Jan–Mar 2027), the top 3 of each leaderboard with enough matches
BADGES.seasonPlaces = (season, now = Date.now()) => {
	const me = BADGES.me(), out = {};
	const place = (rows, key) => { const i = rows.findIndex(r => r.uid === me); if (i >= 0 && i < 3) out[`season:${season}:${key}`] = i + 1; };
	// friends: the group leaderboard (by wins)
	const fr = GROUP.rank(GROUP.stats(GROUP.results, season, now), 'wins').ranked.filter(p => p.mw + p.ml >= BADGES.SEASON_MIN);
	place(fr, 'friends');
	// Claudio: wins that season, any level
	const cl = GROUP.players.map(p => ({ uid: p.uid, ...((p.cpuS || {})[season] || { w: 0, l: 0 }) })).filter(p => p.w + p.l >= BADGES.SEASON_MIN).sort((a, b) => b.w - a.w || a.l - b.l);
	place(cl, 'claudio');
	// tournaments: what they won, net of buy-ins (like the tournament leaderboard)
	const rows = {};
	for (const t of BADGES.tours || []) {
		if (!t.ended || GROUP.seasonOf(t.ended) !== season) continue;
		(t.slots || []).forEach((s, i) => {
			if (!s.h) return;
			const r = rows[s.uid] = rows[s.uid] || { uid: s.uid, net: 0, played: 0 };
			r.played += Object.values(t.m || {}).filter(m => m && m.st === 'done' && (m.a === i || m.b === i) && ((m.sc || [0, 0])[0] + (m.sc || [0, 0])[1]) > 0).length;
			const p = (t.places || {})[s.uid]; if (p && typeof TOUR !== 'undefined') r.net += TOUR.prize(t, p)[0] - TOUR.buyin(t);
		});
	}
	place(Object.values(rows).filter(r => r.played >= BADGES.SEASON_MIN).sort((a, b) => b.net - a.net), 'tours');
	return out;
};
BADGES.endedSeasons = (now = Date.now()) => {
	const cur = GROUP.seasonOf(now), out = [];
	let [y, q] = BADGES.FIRST_SEASON.split('-Q').map(Number);
	for (;;) { const s = `${y}-Q${q}`; if (s >= cur) break; out.push(s); q++; if (q > 4) { q = 1; y++; } }
	return out;
};

// check everything, save anything new, and show it
BADGES.check = async (quiet) => {
	if (!BADGES.on() || BADGES.busy) return;
	BADGES.busy = true;
	try {
		const c = await BADGES.context(), { out, prog } = BADGES.compute(c);
		for (const s of BADGES.endedSeasons()) Object.assign(out, BADGES.seasonPlaces(s));
		BADGES.prog = prog; BADGES.ctx = c;
		const look = GROUP.lookOf(BADGES.me()), saved = look.badges || {}, first = !look.badges, now = Date.now(), fresh = [];
		const next = { ...saved };
		for (const key in out) {
			const was = (saved[key] || {}).t || 0, isPlace = key.startsWith('season:');
			if (!was || (!isPlace && out[key] > was) || (isPlace && out[key] < was)) { next[key] = { t: out[key], at: now }; fresh.push(key); }
		}
		BADGES.earned = next; BADGES.ready = true;
		if (fresh.length) {
			await GROUP.saveLook({ badges: next });
			if (!quiet) { if (first || fresh.length > 4) BADGES.showSummary(fresh, first); else fresh.forEach(k => BADGES.toast(k)); }
		}
	} catch (e) { console.warn('badges', e); }
	finally { BADGES.busy = false; BADGES.lastRun = Date.now(); }
};
// check again in a moment (after a match, a pack, a trade, caring for your partner)
BADGES.soon = (ms = 4000) => { clearTimeout(BADGES.soonT); BADGES.soonT = setTimeout(() => BADGES.check(), ms); };
// the Claudio record by season (CPU.recordMatch adds to it)
BADGES.cpuSeason = (look, won) => {
	const s = GROUP.seasonOf(Date.now()), cpuS = JSON.parse(JSON.stringify(look.cpuS || {}));
	const r = cpuS[s] = cpuS[s] || { w: 0, l: 0 };
	if (won) r.w++; else r.l++;
	return cpuS;
};

// ---------- drawing ----------
// a badge picture: key + tier (0 = locked: drawn at its first tier, greyed out)
BADGES.pic = (key, tier, size = 96, parts) => {
	const art = BADGES.artOf(key, tier || 1, parts);
	return art ? BART.svg(art, { size, locked: !tier }) : '';
};
// how many players have a badge, and who
BADGES.owners = key => (GROUP.players || []).filter(p => p.badges && p.badges[key]).map(p => ({ uid: p.uid, name: p.name, t: p.badges[key].t }));
// a player's earned badges (yours: the freshest)
BADGES.of = uid => uid === BADGES.me() && BADGES.ready ? BADGES.earned : ((GROUP.lookOf(uid) || {}).badges || {});
// rarest first: fewest owners, then highest tier
BADGES.rarest = (earned, n = 6) => Object.keys(earned).sort((a, b) => BADGES.owners(a).length - BADGES.owners(b).length || (earned[b].t || 0) - (earned[a].t || 0) || (earned[b].at || 0) - (earned[a].at || 0)).slice(0, n);
BADGES.showcaseOf = uid => {
	const p = GROUP.lookOf(uid) || {}, earned = BADGES.of(uid), pick = (p.showcase || []).filter(k => earned[k]);
	return pick.length ? pick.slice(0, BADGES.SHOW_MAX) : BADGES.rarest(earned, BADGES.SHOW_MAX);
};

// the profile's badge section
BADGES.profileHTML = (uid, mine) => {
	const earned = BADGES.of(uid), keys = BADGES.showcaseOf(uid), n = Object.keys(earned).length, e = BADGES.esc;
	const title = BADGES.titleOf(uid);
	return `<div class="psection pbadges"><h3>Badges <span class="note">${n} earned</span></h3>
		${keys.length ? `<div class="bshow">${keys.map(k => `<button class="bshowb" data-bkey="${e(k)}" title="${e((BADGES.info(k) || {}).name || '')}">${BADGES.pic(k, earned[k].t, 74)}</button>`).join('')}</div>` : `<div class="note">${mine ? 'No badges yet. Win matches, open packs and care for your partner to earn them.' : 'No badges yet.'}</div>`}
		<div class="brow"><button id="bAll">🏅 All badges</button>${mine ? `<span class="note">Title</span><select id="bTitle"><option value="">No title</option>${BADGES.titlesFor(earned).map(x => `<option value="${e(x.text)}" ${x.text === title ? 'selected' : ''}>${e(x.text)}${x.from && x.from !== x.text ? ` (${e(x.from)})` : ''}</option>`).join('')}</select>` : ''}</div>
	</div>`;
};
BADGES.bindProfile = (box, uid, mine, redraw) => {
	box.querySelectorAll('.pbadges [data-bkey]').forEach(b => b.onclick = () => BADGES.openBadge(b.dataset.bkey, uid));
	const all = box.querySelector('#bAll'); if (all) all.onclick = () => BADGES.openCollection(uid);
	const sel = box.querySelector('#bTitle');
	if (sel) sel.onchange = () => GROUP.saveLook({ title: sel.value }).then(() => { toast(sel.value ? `Title: ${sel.value}` : 'Title removed.'); redraw && redraw(); }, () => toast("Couldn't save. Check your connection."));
};

// a tile in the collection
BADGES.tile = (key, uid) => {
	const info = BADGES.info(key); if (!info) return '';
	const earned = BADGES.of(uid), have = earned[key], mine = uid === BADGES.me(), p = mine && BADGES.prog ? BADGES.prog[key] : null, e = BADGES.esc;
	const tiers = info.tiers || [1], t = have ? have.t : 0, owners = BADGES.owners(key).length;
	let line = '';
	if (info.placeTiers) line = have ? ['1st place', '2nd place', '3rd place'][t - 1] : '';
	else if (tiers.length > 1) line = t ? `${BADGES.tierName(info, t)}${t < tiers.length ? ' · next: ' + BADGES.tierName(info, t + 1) : ''}` : `${tiers.length} tiers`;
	let bar = '';
	if (p && (!have || t < tiers.length) && !info.placeTiers) {
		const n = p.parts ? p.n : p.n, goal = p.parts ? p.next : (p.next ?? tiers[0]);
		if (goal > 1) bar = `<div class="bgbar"><i style="width:${Math.min(100, n / goal * 100).toFixed(0)}%"></i></div><div class="bnum">${p.text || `${Math.min(n, goal).toLocaleString()} / ${goal.toLocaleString()}`}</div>`;
	}
	const parts = p && p.parts ? p.parts : null;
	return `<button class="btile ${have ? 'got' : 'lock'}" data-bkey="${e(key)}">${BADGES.pic(key, t, 92, parts)}
		<b>${e(info.name)}</b>${line ? `<span class="bline">${e(line)}</span>` : ''}${bar}<span class="bown">${owners ? `${owners} of ${(GROUP.players || []).length} players` : 'Nobody yet'}</span></button>`;
};

BADGES.openCollection = async (uid = BADGES.me(), tab = 'battles') => {
	document.querySelectorAll('.modal.bcoll').forEach(m => m.remove());
	const box = document.createElement('div'), e = BADGES.esc, mine = uid === BADGES.me();
	box.className = 'modal bcoll';
	box.onclick = ev => { if (ev.target === box) box.remove(); };
	box.innerHTML = '<div class="panel modal-card bcollcard"><div class="sub center" style="padding:30px">Loading badges…</div></div>';
	document.body.appendChild(box);
	await TCG.loadSets().catch(() => {});
	if (mine && !BADGES.prog) await BADGES.check(true);
	const name = mine ? ACCOUNT.profile.name : (GROUP.lookOf(uid).name || 'Player'), earned = BADGES.of(uid);
	const draw = () => {
		const cats = BADGES.CATS.filter(([k]) => tab === 'cards' ? k === 'cards' : k !== 'cards');
		let body = '';
		if (tab === 'battles') for (const [k, label] of cats) {
			let keys = BADGES.DEFS.filter(d => d.cat === k).map(d => d.id);
			if (k === 'season') keys = Object.keys(earned).filter(x => x.startsWith('season:')).sort().reverse();
			if (k === 'season' && !keys.length) { body += `<h3 class="bcat">${label}</h3><div class="note bseasonnote">Seasonal badges start with the Jan–Mar 2027 season: finish in the top 3 of the Friends, Claudio or Tournaments leaderboard (at least ${BADGES.SEASON_MIN} matches) to earn one. They can only be earned that season.</div>`; continue; }
			body += `<h3 class="bcat">${label}</h3><div class="bggrid">${keys.map(x => BADGES.tile(x, uid)).join('')}</div>`;
		}
		else {
			body += `<h3 class="bcat">Milestones</h3><div class="bggrid">${BADGES.DEFS.filter(d => d.cat === 'cards').map(d => BADGES.tile(d.id, uid)).join('')}</div>`;
			for (const name of Object.keys(BADGES.SERIES)) {
				const sets = BADGES.seriesSets(name); if (!sets.length) continue;
				const n = sets.filter(s => earned[`set:${s.id}`]).length;
				body += `<details class="bseries" data-series="${e(name)}"><summary><span class="bsmini">${BADGES.pic(`series:${name}`, earned[`series:${name}`] ? 1 : 0, 40)}</span><b>${e(name)}</b><span class="note">${n} / ${sets.length} sets</span></summary><div class="bggrid"></div></details>`;
			}
		}
		const got = Object.keys(earned).length;
		box.querySelector('.bcollcard').innerHTML = `<div class="bghead"><h2>${mine ? 'Your badges' : `${e(name)}'s badges`}</h2><span class="note">${got} earned</span><button class="bgx" id="bClose" aria-label="Close">✕</button></div>
			<div class="btabs"><button class="chip ${tab === 'battles' ? 'on' : ''}" data-btab="battles">Battles</button><button class="chip ${tab === 'cards' ? 'on' : ''}" data-btab="cards">Cards</button></div>
			<div class="bbody">${body}</div>`;
		box.querySelector('#bClose').onclick = () => box.remove();
		box.querySelectorAll('[data-btab]').forEach(b => b.onclick = () => { tab = b.dataset.btab; draw(); });
		const bindTiles = root => root.querySelectorAll('.btile').forEach(b => b.onclick = () => BADGES.openBadge(b.dataset.bkey, uid));
		bindTiles(box);
		// the set badges are drawn when a series is opened (there are a lot of them)
		box.querySelectorAll('.bseries').forEach(d => d.addEventListener('toggle', () => {
			const g = d.querySelector('.bggrid'); if (!d.open || g.childElementCount) return;
			const sets = BADGES.seriesSets(d.dataset.series);
			g.innerHTML = BADGES.tile(`series:${d.dataset.series}`, uid) + sets.map(s => BADGES.tile(`set:${s.id}`, uid)).join('');
			bindTiles(g);
		}));
	};
	draw();
};

// one badge, big: drag to turn it (the light moves across the metal), tiers, who has it, the title it gives
BADGES.openBadge = (key, uid = BADGES.me()) => {
	const info = BADGES.info(key); if (!info) return;
	document.querySelectorAll('.modal.bzoom').forEach(m => m.remove());
	const e = BADGES.esc, earned = BADGES.of(uid), have = earned[key], mine = uid === BADGES.me(), t = have ? have.t : 0;
	const p = mine && BADGES.prog ? BADGES.prog[key] : null, parts = p && p.parts ? p.parts : null;
	const art = BADGES.artOf(key, t || 1, parts), tiers = info.tiers || [1];
	const owners = BADGES.owners(key), look = GROUP.lookOf(BADGES.me()), shown = (look.showcase || []);
	const layers = ['back', 'body', 'emblem', 'front'];
	const stack = Array.from({ length: 7 }, (_, i) => `<div class="b3l bthick" style="transform:translateZ(${-(i + 1) * 1.4}px)">${BART.svg(art, { size: 300, layer: 'back', locked: !t })}</div>`).join('')
		+ `<div class="b3l bbody" style="transform:translateZ(0)">${BART.svg(art, { size: 300, layer: 'body', locked: !t })}</div>`
		+ `<div class="b3l bemb" style="transform:translateZ(9px)">${BART.svg(art, { size: 300, layer: 'emblem', locked: !t })}</div>`
		+ (art.banner != null ? `<div class="b3l bfront" style="transform:translateZ(14px)">${BART.svg(art, { size: 300, layer: 'front', locked: !t })}</div>` : '')
		+ `<div class="b3l bglare" style="transform:translateZ(15px)"></div>`;
	const tierRows = tiers.length > 1 && !info.placeTiers ? `<div class="btiers">${tiers.map((g, i) => `<div class="${t > i ? 'ok' : ''}">${t > i ? '✓' : '○'} <b>${e(BADGES.tierName(info, i + 1))}</b> <span class="note">${e(info.how(g))}</span></div>`).join('')}</div>` : `<div class="bhow">${e(info.how(t || tiers[0]))}</div>`;
	const partRows = info.partNames && parts ? `<div class="bparts">${info.partNames.map((n, i) => `<span class="${parts[i] ? 'ok' : ''}">${parts[i] ? '✓' : '○'} ${e(n)}</span>`).join('')}</div>` : '';
	const titles = info.titles ? Object.entries(info.titles).map(([k, v]) => `<div class="note">Title${tiers.length > 1 && !info.placeTiers ? ` (${e(BADGES.tierName(info, +k))})` : ''}: <b>${e(v)}</b></div>`).join('') : '';
	const box = document.createElement('div');
	box.className = 'modal bzoom';
	box.onclick = ev => { if (ev.target === box) box.remove(); };
	box.innerHTML = `<div class="bzin">
		<div class="b3wrap"><div class="b3d ${t ? '' : 'lockd'}">${stack}</div></div>
		<div class="bzinfo panel">
			<h2>${e(info.name)}</h2>
			${t ? `<div class="bgot">${tiers.length > 1 || info.placeTiers ? e(BADGES.tierName(info, t) || '') + ' · ' : ''}Earned ${have.at ? new Date(have.at).toLocaleDateString() : ''}</div>` : `<div class="note">${mine ? 'Not earned yet' : 'Not earned'}</div>`}
			${tierRows}${partRows}
			${p && !info.placeTiers && (!t || t < tiers.length) && (p.next || p.parts) ? `<div class="bgbar big"><i style="width:${Math.min(100, (p.n / (p.next || 1)) * 100).toFixed(0)}%"></i></div><div class="note">${p.text || `${Math.min(p.n, p.next || p.n).toLocaleString()} / ${(p.next || 0).toLocaleString()}`}</div>` : ''}
			${titles}
			<div class="bwho"><b>${owners.length ? `${owners.length} of ${(GROUP.players || []).length} players have it` : 'Nobody has it yet'}</b>${owners.length ? `<div>${owners.map(o => `<span class="chip">${e(o.name || 'Player')}${o.t > 1 || info.placeTiers ? ` · ${e(BADGES.tierName(info, o.t))}` : ''}</span>`).join('')}</div>` : ''}</div>
			${mine && have ? `<button id="bPin">${shown.includes(key) ? '★ On your profile' : '☆ Show on my profile'}</button>` : ''}
			<button id="bZClose">Close</button>
			<div class="note bdrag">Drag the badge to turn it.</div>
		</div></div>`;
	document.body.appendChild(box);
	box.querySelector('#bZClose').onclick = () => box.remove();
	const pin = box.querySelector('#bPin');
	if (pin) pin.onclick = async () => {
		let list = (GROUP.lookOf(BADGES.me()).showcase || []).filter(k => BADGES.earned[k]);
		if (list.includes(key)) list = list.filter(k => k !== key);
		else { if (list.length >= BADGES.SHOW_MAX) { toast(`Your profile shows ${BADGES.SHOW_MAX} badges. Remove one first.`); return; } list.push(key); }
		try { await GROUP.saveLook({ showcase: list }); pin.textContent = list.includes(key) ? '★ On your profile' : '☆ Show on my profile'; BADGES.refreshProfile(); }
		catch { toast("Couldn't save. Check your connection."); }
	};
	// a set's smoke keeps pouring out of its logo in the big view (an earned badge: a locked one stays grey and still)
	const sid = key.startsWith('set:') ? key.slice(4) : '';
	if (sid && t && typeof SMOKE !== 'undefined' && SMOKE.setup()) {
		const im = box.querySelector('.b3l.bbody image[data-smoke]');
		if (im) {
			const ns = 'http://www.w3.org/2000/svg', fo = document.createElementNS(ns, 'foreignObject');
			['x', 'y', 'width', 'height'].forEach(a => fo.setAttribute(a, im.getAttribute(a)));
			const cv = document.createElement('canvas'); cv.width = cv.height = 480; cv.style.cssText = 'width:100%;height:100%;display:block;border-radius:50%';
			fo.appendChild(cv); im.replaceWith(fo);
			SMOKE.live(cv, sid);
		}
	}
	BADGES.tilt(box.querySelector('.b3d'), box.querySelector('.b3wrap'));
};
BADGES.refreshProfile = () => { const m = document.querySelector('.modal.profilem'); if (m && GROUP.drawProfile && m.dataset.uid) GROUP.drawProfile(m, m.dataset.uid); };

// turning the badge: drag (or move the mouse over it); the facets are relit for where the light now falls
BADGES.tilt = (el, area) => {
	const svgs = [...el.querySelectorAll('svg')], glare = el.querySelector('.bglare');
	let rx = 0, ry = 0, tx = 0, ty = 0, raf = 0, drag = null, idle = true, t0 = performance.now();
	const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
	const apply = () => {
		el.style.transform = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
		const L = BART.LIGHT + ry * 0.035 - rx * 0.02;
		svgs.forEach(s => BART.relight(s, L));
		if (glare) glare.style.background = `radial-gradient(circle at ${(50 - ry * 1.6).toFixed(0)}% ${(40 + rx * 1.6).toFixed(0)}%, rgba(255,255,255,.55), rgba(255,255,255,0) 42%)`;
	};
	const loop = now => {
		if (!el.isConnected) return;
		if (idle && !drag && !reduce) { const k = (now - t0) / 1000; tx = Math.sin(k * 0.9) * 14; ty = Math.cos(k * 0.7) * 6; }
		rx += (ty - rx) * 0.14; ry += (tx - ry) * 0.14;
		apply();
		raf = requestAnimationFrame(loop);
	};
	const at = ev => { const r = area.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width - 0.5, (ev.clientY - r.top) / r.height - 0.5]; };
	area.addEventListener('pointerdown', ev => { drag = { x: ev.clientX, y: ev.clientY, rx: ty, ry: tx }; idle = false; area.setPointerCapture(ev.pointerId); });
	area.addEventListener('pointermove', ev => {
		if (drag) { tx = Math.max(-55, Math.min(55, drag.ry + (ev.clientX - drag.x) * 0.45)); ty = Math.max(-45, Math.min(45, drag.rx - (ev.clientY - drag.y) * 0.45)); }
		else if (ev.pointerType === 'mouse') { const [x, y] = at(ev); idle = false; tx = x * 40; ty = -y * 34; }
	});
	const up = () => { drag = null; setTimeout(() => { if (!drag) { tx = 0; ty = 0; } }, 600); };
	area.addEventListener('pointerup', up); area.addEventListener('pointercancel', up);
	area.addEventListener('pointerleave', () => { if (!drag) { tx = 0; ty = 0; setTimeout(() => { if (!drag) { idle = true; t0 = performance.now(); } }, 1500); } });
	area.addEventListener('dblclick', () => { if (reduce) return; el.classList.add('bspin'); setTimeout(() => el.classList.remove('bspin'), 1100); });
	raf = requestAnimationFrame(loop);
};

// ---------- unlocks ----------
BADGES.toast = key => {
	const info = BADGES.info(key); if (!info) return;
	const t = (BADGES.earned[key] || {}).t || 1, d = document.createElement('div');
	d.className = 'btoast';
	d.innerHTML = `<div class="btpic">${BADGES.pic(key, t, 64)}</div><div><div class="note">Badge earned</div><b>${BADGES.esc(info.name)}</b>${info.tiers && info.tiers.length > 1 && !info.placeTiers ? `<div class="note">${BADGES.esc(BADGES.tierName(info, t))}</div>` : ''}</div>`;
	d.onclick = () => { d.remove(); BADGES.openBadge(key); };
	const stackN = document.querySelectorAll('.btoast').length;
	d.style.bottom = `${18 + stackN * 92}px`;
	document.body.appendChild(d);
	setTimeout(() => d.classList.add('out'), 5200); setTimeout(() => d.remove(), 5800);
};
BADGES.showSummary = (keys, first) => {
	document.querySelectorAll('.modal.bsum').forEach(m => m.remove());
	const box = document.createElement('div'), e = BADGES.esc;
	box.className = 'modal bsum';
	box.innerHTML = `<div class="panel modal-card bsumcard"><h2>${first ? `You've earned ${keys.length} badge${keys.length > 1 ? 's' : ''}!` : `${keys.length} new badges!`}</h2>
		<div class="sub">${first ? 'Badges are here. Everything you already did counts.' : ''} Tap one for a closer look, or pick a title on your profile.</div>
		<div class="bsumgrid">${keys.map((k, i) => { const info = BADGES.info(k); return info ? `<button class="bsumb" data-bkey="${e(k)}" style="animation-delay:${Math.min(i, 30) * 70}ms">${BADGES.pic(k, BADGES.earned[k].t, 84)}<span>${e(info.name)}</span></button>` : ''; }).join('')}</div>
		<div class="center"><button id="bSumAll">See all badges</button> <button id="bSumClose">Nice!</button></div></div>`;
	box.onclick = ev => { if (ev.target === box) box.remove(); };
	document.body.appendChild(box);
	box.querySelectorAll('[data-bkey]').forEach(b => b.onclick = () => BADGES.openBadge(b.dataset.bkey));
	box.querySelector('#bSumClose').onclick = () => box.remove();
	box.querySelector('#bSumAll').onclick = () => { box.remove(); BADGES.openCollection(); };
};

// the set's badge on its binder page
BADGES.setHTML = setId => {
	if (typeof GROUP === 'undefined' || !GROUP.on()) return '';
	if (((TCG.sets || []).find(s => s.id === setId) || {}).promo) return '';
	const key = `set:${setId}`, t = BADGES.earned[key] ? 1 : 0;
	return `<button class="bsetbadge ${t ? 'got' : ''}" data-bkey="${key}" title="${t ? 'Set badge: earned' : 'Complete this set to earn its badge'}">${BADGES.pic(key, t, 54)}</button>`;
};
BADGES.bindSet = root => root.querySelectorAll('.bsetbadge').forEach(b => b.onclick = ev => { ev.stopPropagation(); BADGES.openBadge(b.dataset.bkey); });

// ---------- start ----------
BADGES.start = () => {
	if (BADGES.started) return;
	BADGES.started = true;
	setTimeout(() => BADGES.check(), 6000);
	setInterval(() => { if (!document.hidden && Date.now() - BADGES.lastRun > 5 * 60e3) BADGES.check(); }, 60e3);
};

BADGES.css = `
:root { --bgold: #94600a; --bgreen: #1d7a3e; } html[data-theme="night"] { --bgold: #ffe39a; --bgreen: #8ee6a8; }
.modal.bcoll, .modal.bzoom, .modal.bsum { z-index: 30; }
.bart.locked { filter: grayscale(1) brightness(.55) contrast(.9); opacity: .55; }
.pbadges .bshow { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 8px; }
.bshowb { background: none; border: 0; box-shadow: none; padding: 2px; cursor: pointer; transition: transform .2s; }
.bshowb:hover { transform: translateY(-3px) scale(1.05); }
.brow { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.brow select { max-width: 100%; }
.btitle { display: inline-block; font-size: 12px; font-weight: 800; color: var(--bgold); letter-spacing: .2px; padding: 1px 8px; border-radius: 999px; background: linear-gradient(180deg, rgba(246,210,122,.22), rgba(246,210,122,.08)); border: 1px solid rgba(214,160,40,.55); white-space: nowrap; }
.btitle.small { font-size: 11px; padding: 0 6px; }
.bcollcard { width: min(980px, 96vw); max-height: 92dvh; display: flex; flex-direction: column; }
.bghead { display: flex; align-items: baseline; gap: 10px; } .bghead h2 { margin: 0; } .bgx { margin-left: auto; }
.btabs { display: flex; gap: 6px; margin: 8px 0; }
.bbody { overflow-y: auto; padding-right: 4px; }
.bcat { margin: 14px 0 6px; }
.bggrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 8px; }
.btile { height: 100%; justify-content: flex-start; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 8px 6px; border-radius: 12px; background: var(--box2); border: 2px solid transparent; cursor: pointer; text-align: center; color: inherit; font: inherit; }
.btile:hover { border-color: var(--frame-in); }
.btile b { font-size: 13px; line-height: 1.2; } .btile .bline, .btile .bown, .btile .bnum { font-size: 11px; opacity: .7; }
.btile.got b { color: var(--bgold); }
.bgbar { width: 86%; height: 5px; border-radius: 3px; background: var(--frame-in); overflow: hidden; margin-top: 3px; }
.bgbar i { display: block; height: 100%; background: linear-gradient(90deg, #e0a92e, #ffe08a); }
.bgbar.big { width: 100%; height: 8px; margin: 8px 0 2px; }
.bseries { margin: 6px 0; border-radius: 10px; background: var(--box2); }
.bseries summary { display: flex; align-items: center; gap: 8px; padding: 4px 8px; cursor: pointer; }
.bseries .bggrid { padding: 6px; }
.bsmini svg { display: block; }
.bzoom { display: grid; place-items: center; }
.bzin { display: flex; gap: 22px; align-items: center; justify-content: center; flex-wrap: wrap; max-height: 96dvh; overflow-y: auto; padding: 10px; }
.b3wrap { width: min(320px, 80vw); height: min(340px, 86vw); perspective: 900px; display: grid; place-items: center; touch-action: none; cursor: grab; user-select: none; }
.b3wrap:active { cursor: grabbing; }
.b3d { position: relative; width: 300px; height: 315px; transform-style: preserve-3d; max-width: 78vw; }
.b3d.bspin { animation: bspin 1.1s cubic-bezier(.3,.8,.3,1); }
@keyframes bspin { to { transform: rotateY(360deg); } }
.b3l { position: absolute; inset: 0; display: grid; place-items: start center; pointer-events: none; }
.b3l svg { width: 100%; height: auto; }
.bglare { border-radius: 50%; mix-blend-mode: soft-light; inset: 8% 10% 22% 10%; }
.b3d.lockd .bglare { display: none; }
.bzinfo { max-width: 360px; padding: 16px 18px; }
.bzinfo h2 { margin: 0 0 4px; }
.bgot { color: var(--bgold); font-weight: 700; margin-bottom: 6px; }
.btiers div { margin: 3px 0; } .btiers .ok b, .bparts .ok { color: var(--bgreen); }
.bparts { display: flex; flex-wrap: wrap; gap: 4px 10px; margin: 6px 0; font-size: 13px; }
.bwho { margin: 10px 0; } .bwho .chip { margin: 3px 3px 0 0; display: inline-block; }
.bdrag { margin-top: 8px; }
.btoast { position: fixed; right: 18px; z-index: 9999; display: flex; gap: 10px; align-items: center; padding: 8px 14px 8px 8px; border-radius: 14px; background: linear-gradient(135deg, #2a2440, #1a1a2c); border: 1px solid rgba(255,224,138,.5); box-shadow: 0 10px 30px rgba(0,0,0,.5); color: #fff; cursor: pointer; animation: btin .5s cubic-bezier(.2,.9,.3,1.3); transition: opacity .5s, transform .5s; }
.btoast.out { opacity: 0; transform: translateX(30px); }
.btoast .btpic { animation: btshine 1.2s ease-out; }
@keyframes btin { from { opacity: 0; transform: translateY(30px) scale(.9); } }
@keyframes btshine { 0% { filter: brightness(2.2) drop-shadow(0 0 10px #ffe08a); transform: scale(.6) rotate(-20deg); } 100% { filter: none; transform: none; } }
.bsumcard { width: min(760px, 94vw); max-height: 92dvh; overflow-y: auto; text-align: center; }
.bsumgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 10px; margin: 14px 0; }
.bsumb { box-shadow: none; display: flex; flex-direction: column; align-items: center; gap: 4px; background: none; border: 0; color: inherit; font: inherit; cursor: pointer; animation: bpop .6s cubic-bezier(.2,.9,.3,1.4) both; }
.bsumb span { font-size: 12px; font-weight: 700; }
@keyframes bpop { from { opacity: 0; transform: scale(.3) rotate(-25deg); filter: brightness(2.5); } }
.bttitles { display: flex; justify-content: center; gap: 70px; margin: 2px 0; }
.tslottitle { display: block; margin-top: 1px; width: fit-content; }
.bsetbadge { box-shadow: none; background: none; border: 0; padding: 0; cursor: pointer; vertical-align: middle; }
@media (prefers-reduced-motion: reduce) { .btoast, .btoast .btpic, .bsumb { animation: none; } }
`;
if (typeof document !== 'undefined') { const st = document.createElement('style'); st.textContent = BADGES.css; document.head.appendChild(st); }
if (typeof module !== 'undefined') module.exports = BADGES;
