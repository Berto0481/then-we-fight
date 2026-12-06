// Lists every Pokémon Showdown file our site and battle screen can ask for, by running Showdown's own
// viewer code in a headless browser and asking it (sprite URLs for every Pokémon, front/back, shiny,
// female; cries; move effects; backgrounds). Writes urls.txt for mirror.py, which adds what it finds
// in the scripts and styles themselves (music, icons, fonts) and our own lists (trainers, main-page sprites).
// Run: node collect.mjs   (needs: npm i playwright && npx playwright install chromium)
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VIEW = fs.readFileSync(path.join(HERE, '../app/public/battle-view.html'), 'utf8');
const SD = 'https://play.pokemonshowdown.com/';
// the viewer's scripts, straight from our battle screen (whichever host it points at now)
const scripts = [...VIEW.matchAll(/<script src="(?:https:\/\/[^/"]+\/|\{\{SD\}\})([^"?]+)"><\/script>/g)].map(m => m[1]).filter(p => /^(js|config|data)\//.test(p));
if (scripts.length < 10) throw new Error('could not find the viewer scripts in battle-view.html: ' + scripts.join(', '));

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(`<!doctype html><html><head>${scripts.map(s => `<script src="${SD}${s}"></script>`).join('')}</head><body></body></html>`, { waitUntil: 'load', timeout: 120000 });
const urls = await page.evaluate(() => {
	const out = new Set();
	const add = u => { if (u && typeof u === 'string') out.add(u); };
	const names = new Set();
	for (const s of Object.values(BattlePokedex)) {
		if (!s || !(s.num > 0)) continue; // no CAP / fakemon
		names.add(s.name);
		for (const f of s.cosmeticFormes || []) names.add(f);
		for (const f of s.otherFormes || []) names.add(f);
	}
	for (const name of names) {
		for (const isFront of [true, false]) for (const shiny of [false, true]) for (const gender of ['M', 'F']) {
			try {
				const sd = Dex.getSpriteData(name, isFront, { gen: 9, shiny, gender });
				add(sd.url);
				if (sd.cryurl) add(Dex.resourcePrefix + sd.cryurl);
			} catch (e) { /* not a battle sprite */ }
		}
	}
	for (const e of Object.values(window.BattleEffects || {})) add(e && e.url);
	// battle backgrounds live in sprites/gen6bgs (and gen3/4/5 ones for older-gen battles)
	for (const [k, dir] of [['BattleBackdrops', 'gen6bgs'], ['BattleBackdropsThree', 'gen3bgs'], ['BattleBackdropsFour', 'gen4bgs'], ['BattleBackdropsFive', 'gen5bgs']])
		for (const b of window[k] || []) add(Dex.resourcePrefix + 'sprites/' + dir + '/' + b);
	for (const t of ['Bug', 'Dark', 'Dragon', 'Electric', 'Fairy', 'Fighting', 'Fire', 'Flying', 'Ghost', 'Grass', 'Ground', 'Ice', 'Normal',
		'Poison', 'Psychic', 'Rock', 'Steel', 'Stellar', 'Water', '???']) add(Dex.resourcePrefix + 'sprites/types/' + encodeURIComponent(t) + '.png');
	for (const c of ['Physical', 'Special', 'Status']) add(Dex.resourcePrefix + 'sprites/categories/' + c + '.png');
	for (const t of ['Bug', 'Dark', 'Dragon', 'Electric', 'Fairy', 'Fighting', 'Fire', 'Flying', 'Ghost', 'Grass', 'Ground', 'Ice', 'Normal',
		'Poison', 'Psychic', 'Rock', 'Steel', 'Stellar', 'Water']) add(Dex.resourcePrefix + 'sprites/types/Tera' + t + '.png'); // Terastal icon
	for (const m of ['mega', 'alpha', 'omega']) add(Dex.resourcePrefix + 'sprites/misc/' + m + '.png'); // Mega / Primal mark by the name
	for (const g of ['m', 'f']) add(Dex.fxPrefix + 'gender-' + g + '.png');
	for (const f of ['mail.png', 'item.png']) add(Dex.fxPrefix + f);
	add(Dex.resourcePrefix + 'data/text/en.js');
	add(Dex.resourcePrefix + 'sprites/trainers/unknown.png');
	return [...out];
});
await browser.close();
const keep = urls.filter(u => u.startsWith(SD)).map(u => u.slice(SD.length)).sort();
fs.writeFileSync(path.join(HERE, 'urls.txt'), [...new Set([...scripts, ...keep])].join('\n') + '\n');
console.log(`${scripts.length} scripts, ${keep.length} files from the viewer`);
