// And Then We Fight server — lets two players on different PCs share one draft.
// No packages needed: `node server.js`, then open http://localhost:8080
// (The same page also works without this server, as a one-screen test mode.)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const DraftEngine = require('./public/engine.js');

const PORT = Number(process.env.PORT) || 8080;
const PUBLIC = path.join(__dirname, 'public');
const POKEMON = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data/pokemon.json'), 'utf8'));
const ABILITIES = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data/abilities.json'), 'utf8'));

const MOVEDATA = { moves: JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data/moves.json'), 'utf8')), learn: JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data/learnsets.json'), 'utf8')) };
const draft = DraftEngine.create(POKEMON, ABILITIES, n => crypto.randomInt(n), MOVEDATA);
const tokens = {}; // seat -> secret token, so only you can act for your seat
let version = 1;
const waiters = [];

const seatOf = token => [0, 1].find(i => tokens[i] && tokens[i] === token);
const viewFor = token => ({ version, server: true, ...draft.view(seatOf(token) ?? null) });

function send(res, code, body, type = 'application/json') {
	if (res.writableEnded) return;
	res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
	// API replies are objects; static files arrive as Buffers and are sent as-is
	res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function bump() {
	version++;
	for (const w of waiters.splice(0)) send(w.res, 200, viewFor(w.token)); // each player gets their own view
}

function handleAction(msg) {
	const me = seatOf(msg.token);
	if (msg.type === 'whoami') return { seat: me === undefined ? null : me };
	// a seat that already has a key can only be taken again with that key (shared through the tunnel, anyone with the
	// link sees the players' names). Lost your key (another device, cleared storage)? Restart the server.
	if (msg.type === 'join' && me === undefined && tokens[Number(msg.seat)]) throw 'That seat is taken.';
	const result = draft.act(msg.type, msg, me);
	if (msg.type === 'join') {
		result.token = crypto.randomBytes(16).toString('hex');
		tokens[result.seat] = result.token;
	}
	if (msg.type === 'leave') delete tokens[result.left];
	bump();
	return result;
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

const server = http.createServer((req, res) => {
	// a malformed address ("//[", "/%", a null byte) must never take the server and the draft in memory down with it
	try { handle(req, res); } catch (e) { try { send(res, 400, 'Bad request', 'text/plain'); } catch { /* already answered */ } }
});
function handle(req, res) {
	const url = new URL(req.url, 'http://x');
	if (url.pathname === '/api/state') {
		const since = Number(url.searchParams.get('since') || 0);
		const token = url.searchParams.get('token') || '';
		if (since < version) return send(res, 200, viewFor(token));
		const w = { res, token }; // long-poll: answer as soon as something changes, or after 25s
		waiters.push(w);
		const drop = () => { const i = waiters.indexOf(w); if (i >= 0) waiters.splice(i, 1); };
		const t = setTimeout(() => { drop(); send(res, 200, viewFor(token)); }, 25000);
		res.on('close', () => { clearTimeout(t); drop(); });
		return;
	}
	if (url.pathname === '/api/action' && req.method === 'POST') {
		let body = '';
		req.on('data', c => { body += c; if (body.length > 1e5) req.destroy(); });
		req.on('end', () => {
			let msg;
			try { msg = JSON.parse(body || '{}'); } catch { return send(res, 400, { error: 'Bad request' }); }
			try {
				send(res, 200, { ok: true, ...handleAction(msg) });
			} catch (e) {
				if (typeof e !== 'string') console.error(e);
				send(res, 200, { error: typeof e === 'string' ? e : 'Something went wrong.' });
			}
		});
		return;
	}
	const file = path.normalize(url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname));
	if (file.includes('\0')) return send(res, 400, 'Bad request', 'text/plain');
	const full = path.join(PUBLIC, file);
	if (!full.startsWith(PUBLIC)) return send(res, 403, 'Forbidden', 'text/plain');
	fs.readFile(full, (err, data) => {
		if (err) return send(res, 404, 'Not found', 'text/plain');
		send(res, 200, data, MIME[path.extname(full)] || 'application/octet-stream');
	});
}

server.listen(PORT, () => {
	console.log(`And Then We Fight running: open http://localhost:${PORT}`);
	console.log(`${POKEMON.length} Pokémon/forms and ${ABILITIES.length} abilities loaded.`);
});
