const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const PUB = path.join(__dirname, '../public'), PORT = 8197;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.gif': 'image/gif', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => { const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html'; const file = path.join(PUB, rel);
 if (!file.startsWith(PUB + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res); }).listen(PORT, '127.0.0.1');
(async () => {
	const b = await chromium.launch();
	for (const [w, h, theme, tag] of [[1600, 950, 'night', 'dash-night'], [1600, 950, 'day', 'dash-day'], [400, 860, 'night', 'dash-phone'], [1100, 860, 'night', 'dash-mid']]) {
		const page = await b.newPage({ viewport: { width: w, height: h } });
		await page.addInitScript(t => { window.ATWF_NO_AUTH = true; localStorage.setItem('dr-theme', t); localStorage.setItem('dr-name', 'Berto');
			localStorage.setItem('dr-pet-fav:u1', JSON.stringify({ s: 'pikachu', n: 'Pikachu' }));
			localStorage.setItem('dr-pet:pikachu', JSON.stringify({ s: 'pikachu', food: 70, joy: 40, energy: 85, hyg: 90, poops: 0, weight: 0, sleeping: false, t: Date.now(), poopT: Date.now(), bond: 260, hi: {} }));
		}, theme);
		await page.route(/gstatic\.com\/firebasejs|pages\.dev|pokemonshowdown|pokemontcg|scrydex|githubusercontent/, r => r.fulfill({ status: 404, body: '' }));
		page.on('pageerror', e => console.log('ERR', String(e)));
		await page.goto(`http://localhost:${PORT}/`);
		await page.waitForFunction(() => typeof MODE !== 'undefined' && MODE === 'menu' && document.querySelector('.homegrid'), null, { timeout: 20000 });
		await page.evaluate(async () => {
			ACCOUNT.profile = { uid: 'u1', name: 'Berto' }; ACCOUNT.db = {}; ACCOUNT.bypass = () => false;
			GROUP.load = async () => {}; GROUP.loaded = true; GROUP.rooms = [];
			GROUP.players = [{ uid: 'u1', name: 'Berto', fav: { s: 'pikachu' } }, { uid: 'u2', name: 'Blasthero', lastSeen: Date.now() - 60000, fav: { s: 'charizard' } }, { uid: 'u3', name: 'Mei', lastSeen: Date.now() - 200000, fav: { s: 'eevee' } }];
			const t = Date.now();
			GROUP.results = [{ players: ['u1', 'u2'], names: ['Berto', 'Blasthero'], score: [2, 1], winner: 0, status: 'done', updated: t - 3600e3 }, { players: ['u3', 'u1'], names: ['Mei', 'Berto'], score: [2, 0], winner: 0, status: 'done', updated: t - 26 * 3600e3 }, { players: ['u2', 'u3'], names: ['Blasthero', 'Mei'], score: [1, 2], winner: 1, status: 'done', updated: t - 50 * 3600e3 }];
			const c = i => ({ i: 'mee-' + i, n: 'Energy ' + i, img: 'tcg/img/mee-' + i + '.jpg', t: '3' });
			TCG.test = () => false; TCG.freeCount = () => 3; TCG.incoming = [];
			TCG.st = { ...TCG.fresh(), bp: 1240, opened: 37, cards: { 'mee-1': 1, 'mee-2': 1, 'mee-3': 2 }, best: [c(1), c(2), c(3)], showcaseCards: [], streak: { hard: 3, online: 1 } };
			render();
		});
		await page.waitForTimeout(1500);
		await page.screenshot({ path: `/tmp/shots/${tag}.png`, fullPage: tag === 'dash-phone' });
		await page.close();
	}
	await b.close(); server.close();
})();
