// 🔒 Security checks (from Orion's inspection, Jan 2027):
//  1. the backup server (node server.js) survives malformed addresses ("//[", "/%", a null byte) and still serves
//     the site, with no way out of the public folder;
//  2. the battle viewer's plain-text mode shows battle text as text (a nickname can't add tags or scripts), and only
//     the battle page that holds it can drive it: another site that frames it is ignored.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const http = require('http'), net = require('net'), fs = require('fs'), path = require('path');

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const APP = path.join(__dirname, '..'), PUB = path.join(APP, 'public');

// a raw request line, exactly as sent (curl and browsers would fix up a bad address first)
const raw = (port, p) => new Promise(res => {
	const s = net.connect(port, '127.0.0.1', () => s.write(`GET ${p} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
	let out = ''; s.on('data', d => { out += d; }); s.on('close', () => res(out.split('\r\n')[0])); s.on('error', () => res('error'));
	setTimeout(() => s.destroy(), 3000);
});
const get = (port, p) => new Promise(res => http.get({ host: '127.0.0.1', port, path: p }, r => { r.resume(); res(r.statusCode); }).on('error', () => res(0)));

(async () => {
	// ---- 1. the backup server ----
	const PORT = 8400 + Math.floor(Math.random() * 400);
	const srv = spawn(process.execPath, ['server.js'], { cwd: APP, env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'] });
	let exited = false; srv.on('exit', () => { exited = true; });
	for (let i = 0; i < 60 && await get(PORT, '/') !== 200; i++) await sleep(100);
	const bad = {};
	for (const p of ['//[', '/%', '/%00', '/x%E0%A4%A', '/%2e%2e/server.js']) bad[p] = await raw(PORT, p);
	ok(!exited, `the backup server survives malformed addresses (${JSON.stringify(bad)})`);
	ok(Object.entries(bad).every(([p, r]) => /\b(400|404)\b/.test(r)), 'each gets "Bad request" or "Not found", never a page from outside the site');
	ok(await get(PORT, '/') === 200 && await get(PORT, '/engine.js') === 200, 'and it still serves the site afterwards');
	srv.kill();

	// ---- 2. the battle viewer, with the Showdown files failing to load (its plain-text mode) ----
	const type = f => f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream';
	const site = http.createServer((q, r) => { const f = path.join(PUB, q.url.split('?')[0]); if (!f.startsWith(PUB) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': type(f) }); fs.createReadStream(f).pipe(r); }).listen(0);
	const SP = site.address().port;
	const evil = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(`<iframe id=f src="http://127.0.0.1:${SP}/battle-view.html"></iframe><script>
		f.onload = () => setTimeout(() => f.contentWindow.postMessage({ cmd: 'add', lines: ['|move|p1a: <img src=x onerror="document.title=\\'PWNED\\'">|Tackle|p2a: y', '|turn|99'] }, '*'), 400);</script>`); }).listen(0);
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, r => r.abort());
		// another site frames the viewer and sends it lines: ignored
		await page.goto(`http://localhost:${evil.address().port}/`); await sleep(1500);
		const fr = page.frames().find(f => f.url().includes('battle-view'));
		ok(fr && await fr.title() !== 'PWNED' && !/Turn 99|Tackle/.test(await fr.evaluate(() => document.getElementById('plain').innerText)), 'a battle viewer framed by another site ignores its messages');
		// the site's own lines, with a nickname made of HTML: shown as text
		await page.goto(`http://127.0.0.1:${SP}/battle-view.html`); await sleep(500);
		await page.evaluate(() => plainAdd(['|switch|p1a: <img src=x onerror="document.title=1">|Pikachu, L50|100/100', '|move|p1a: Pika & "Chu"|Thunderbolt|p2a: y', '|raw|<b>hi</b> & bye']));
		const txt = await page.evaluate(() => document.getElementById('plain').innerText), imgs = await page.evaluate(() => document.querySelectorAll('#plain img, #plain b b').length);
		ok(await page.title() !== '1' && !imgs && txt.includes('<img src=x') && txt.includes('Pika & "Chu" used Thunderbolt!') && txt.includes('<b>hi</b> & bye'), `battle text is shown as text, never as HTML (${JSON.stringify(txt.slice(0, 120))})`);
		// the firebase.json header that stops other sites framing it at all
		const fj = JSON.parse(fs.readFileSync(path.join(APP, 'firebase.json'), 'utf8'));
		const h = (fj.hosting.headers.find(x => x.source === '/battle-view.html') || { headers: [] }).headers;
		ok(h.some(x => x.key === 'Content-Security-Policy' && /frame-ancestors 'self'/.test(x.value)) && h.some(x => x.key === 'X-Frame-Options' && x.value === 'SAMEORIGIN'), 'the live site tells browsers only it may frame the battle viewer');
	} finally { await browser.close(); site.close(); evil.close(); }
	console.log(failures ? `\n${failures} failed` : '\nall passed');
	process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
