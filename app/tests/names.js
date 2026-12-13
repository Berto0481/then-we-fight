// Changing your name: the rename dialog, names being unique (logins and other players' changed names), the 7-day wait,
// and old results, match history and trades showing players' current names. Uses a small stand-in database.
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8129, BASE = `http://localhost:${PORT}/`;
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };

// runs in the page: a tiny Firestore stand-in (doc get/set/update/delete and batches) and a signed-in player
const SETUP = () => {
	const docs = window.__docs = {
		'usernames/ash': { uid: 'u1' }, 'usernames/brock': { uid: 'u2' }, 'usernames/misty': { uid: 'u3' },
		'members/u1': { username: 'ash', name: 'Ash' }, 'players/u1': { name: 'Ash' },
		'displaynames/gymleader': { uid: 'u2' }, 'players/u2': { name: 'GymLeader' },
	};
	const snap = p => ({ exists: p in docs, data: () => docs[p] && JSON.parse(JSON.stringify(docs[p])) });
	const doc = p => ({ p, get: async () => snap(p) });
	const resolve = v => (v && v.__ts ? Date.now() : v);
	window.firebase = { firestore: { FieldValue: { serverTimestamp: () => ({ __ts: 1 }) } } };
	ACCOUNT.db = {
		doc,
		batch() {
			const ops = [];
			return {
				set: (d, v, o) => ops.push(() => { docs[d.p] = { ...(o && o.merge ? docs[d.p] : {}), ...v }; }),
				update: (d, v) => ops.push(() => { docs[d.p] = { ...docs[d.p], ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x)])) }; }),
				delete: d => ops.push(() => { delete docs[d.p]; }),
				commit: async () => ops.forEach(f => f()),
			};
		},
	};
	ACCOUNT.user = { providerData: [] };
	ACCOUNT.profile = { uid: 'u1', username: 'ash', name: 'Ash' };
	GROUP.players = [{ uid: 'u1', name: 'Ash' }, { uid: 'u2', name: 'GymLeader' }, { uid: 'u3', name: 'Misty' }];
	GROUP.results = [{ players: ['u1', 'u2'], names: ['Ash', 'Brock'], score: [2, 1], winner: 0 }];
};

(async () => {
	const PUB = path.join(__dirname, '../public');
	const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
	const server = http.createServer((req, res) => {
		const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
		const file = path.join(PUB, rel);
		if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
		res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
		fs.createReadStream(file).pipe(res);
	}).listen(PORT);
	const browser = await chromium.launch();
	const errors = [];
	try {
		const page = await browser.newPage();
		await page.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; });
		await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
		await page.route(/pages\.dev|pokemonshowdown\.com|pokestats|githubusercontent|pokemontcg\.io|scrydex/, r => r.fulfill({ status: 404, body: '' }));
		page.on('pageerror', e => { if (!/play\(\) request was interrupted/.test(String(e))) errors.push(String(e)); });
		await page.goto(BASE);
		await page.waitForFunction(() => typeof ACCOUNT !== 'undefined' && typeof GROUP !== 'undefined' && typeof TCG !== 'undefined');
		await page.evaluate(SETUP);

		const tryName = n => page.evaluate(async n => { try { return await ACCOUNT.rename(n); } catch (e) { return 'ERR ' + e.message; } }, n);
		ok((await tryName('ab')).startsWith('ERR Names are'), 'too short is refused');
		ok((await tryName('Bad name!')).startsWith('ERR Names are'), 'spaces and symbols are refused');
		ok(/taken/.test(await tryName('BROCK')), "another player's login name is taken (any capitals)");
		ok(/taken/.test(await tryName('gymleader')), "another player's changed name is taken");
		ok(/taken/.test(await tryName('MISTY')), 'a name someone in the group goes by is taken');

		// open the dialog from the account box and rename there
		await page.evaluate(() => { MODE = 'menu'; ACCOUNT.renameDialog(); });
		await page.fill('#renameForm input', 'PalletAsh');
		await page.click('#renameForm [type=submit]');
		await page.waitForFunction(() => ACCOUNT.profile.name === 'PalletAsh');
		const after = await page.evaluate(() => ({
			member: window.__docs['members/u1'], player: window.__docs['players/u1'], claim: window.__docs['displaynames/palletash'],
			chip: document.getElementById('acctBtn') && document.getElementById('acctBtn').textContent, stored: localStorage.getItem('dr-name'),
		}));
		ok(after.member.name === 'PalletAsh' && after.member.username === 'ash' && after.member.nameAt > 0, 'the account gets the new name; the login stays "ash"');
		ok(after.player.name === 'PalletAsh' && after.claim && after.claim.uid === 'u1', 'the group sees it, and the name is held for this player');
		ok(after.chip === '👤 PalletAsh' && after.stored === 'PalletAsh', 'the header button and this device show the new name');
		ok(/again in 7 days/.test(await tryName('AshKetchum')), 'a second change in the same week has to wait');
		const box = await page.evaluate(() => accountSectionHTML());
		ok(/disabled/.test(box) && /you log in as ash/.test(box), 'the account box shows the login name and the wait');

		// a week later: change again; the old changed name is released, and going back to the login name needs no claim
		await page.evaluate(() => { ACCOUNT.profile.nameAt = Date.now() - 8 * 864e5; });
		ok(await tryName('ash') === 'ash', 'after a week it can change again (back to the login name)');
		ok(await page.evaluate(() => !('displaynames/palletash' in window.__docs) && !('displaynames/ash' in window.__docs)), 'the old changed name is freed');
		ok(await page.evaluate(() => ACCOUNT.profile.pastNames.join() === 'PalletAsh'), 'past names are kept (for old history)');

		// current names everywhere
		await page.evaluate(() => { GROUP.players.find(p => p.uid === 'u2').name = 'Takeshi'; });
		const names = await page.evaluate(() => ({
			result: GROUP.rn(GROUP.results[0], 1), mine: GROUP.currentName('PalletAsh'), old: GROUP.currentName('Brock'),
			cpu: GROUP.currentName('Claudio', 'claudio'), unknown: GROUP.currentName('Gary'),
			trade: TCG.who('Brock', 'u2'),
		}));
		ok(names.result === 'Takeshi', 'group results show the current name (Brock is now Takeshi)');
		ok(names.mine === 'ash' && names.old === 'Takeshi', 'old names in your history map to the current ones');
		ok(names.cpu === 'Claudio' && names.unknown === 'Gary', 'Claudio and unknown players keep their names');
		ok(names.trade === 'Takeshi', 'trades show the current name');
		const hist = await page.evaluate(() => {
			localStorage.setItem('dr-history', JSON.stringify([{ id: 'h1', date: Date.now(), names: ['PalletAsh', 'Brock'], uids: ['u1', 'u2'], score: [2, 0], winner: 'Brock', games: [{ game: 1, winner: 'PalletAsh' }] }]));
			return historyHTML();
		});
		ok(/ash 2 – 0 Takeshi/.test(hist) && /🏆 Takeshi/.test(hist) && /<b>ash<\/b> won/.test(hist), 'match history shows current names');

		// no renaming in the middle of a room
		await page.evaluate(() => { ACCOUNT.profile.nameAt = 0; MODE = 'host'; });
		ok(/Leave your current room/.test(await tryName('Ashy')), "can't rename in the middle of a room or match");
		ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
	} catch (e) { ok(false, 'crashed: ' + e.message); }
	await browser.close(); server.close();
	console.log(failures ? `\n${failures} failed` : '\nall passed');
	process.exit(failures ? 1 : 0);
})();
