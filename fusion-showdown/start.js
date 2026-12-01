#!/usr/bin/env node
// Fusion Showdown launcher. Run:  node start.js
//
// First run: downloads Pokémon Showdown (a tested version), adds the Fusion
// files from ./overlay, installs it. Every run: starts the server on port 8000
// and opens your browser. No .bat needed — works the same on Windows and Mac.
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync, spawn } = require('child_process');

const SHOWDOWN_COMMIT = '51d66c4096cbc62343fd76d075810e5bf269a8d1'; // version these fusions were tested with
const HERE = __dirname;
const PS = path.join(HERE, 'pokemon-showdown');
const PORT = 8000;

function copyDir(from, to) {
	for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
		const src = path.join(from, entry.name), dst = path.join(to, entry.name);
		if (entry.isDirectory()) { fs.mkdirSync(dst, { recursive: true }); copyDir(src, dst); }
		else fs.copyFileSync(src, dst);
	}
}

async function install() {
	console.log('First run: downloading Pokémon Showdown (about 20 MB)...');
	const url = `https://github.com/smogon/pokemon-showdown/archive/${SHOWDOWN_COMMIT}.tar.gz`;
	const res = await fetch(url);
	if (!res.ok) throw new Error(`Download failed (${res.status}). Check your internet connection.`);
	const zip = path.join(HERE, 'showdown-download.tar.gz');
	fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
	console.log('Unpacking...');
	execSync(`tar -xzf "${zip}"`, { cwd: HERE, stdio: 'inherit' }); // tar is built into Windows 10+ and macOS
	fs.unlinkSync(zip);
	fs.renameSync(path.join(HERE, `pokemon-showdown-${SHOWDOWN_COMMIT}`), PS);
	applyOverlay();
	console.log('Installing (this takes a minute or two)...');
	execSync('npm install --omit=optional', { cwd: PS, stdio: 'inherit' });
	console.log('Installed!');
}

function applyOverlay() {
	copyDir(path.join(HERE, 'overlay'), PS);
	// config: let anyone pick a name without a password (private server)
	const cfg = path.join(PS, 'config', 'config.js');
	if (!fs.existsSync(cfg)) fs.copyFileSync(path.join(PS, 'config', 'config-example.js'), cfg);
	const text = fs.readFileSync(cfg, 'utf8').replace('exports.noguestsecurity = false;', 'exports.noguestsecurity = true;');
	fs.writeFileSync(cfg, text);
}

function openBrowser(url) {
	const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
	try { execSync(cmd, { stdio: 'ignore' }); } catch {}
}

(async () => {
	if (!fs.existsSync(path.join(PS, 'pokemon-showdown'))) await install();
	else applyOverlay(); // pick up any updated fusion files from the repo
	console.log('Starting Fusion Showdown... your browser opens when it is ready.');
	const child = spawn(process.execPath, ['pokemon-showdown', 'start', String(PORT)], { cwd: PS, stdio: ['inherit', 'pipe', 'inherit'] });
	let opened = false;
	child.stdout.on('data', chunk => {
		process.stdout.write(chunk);
		if (!opened && String(chunk).includes('Test your server')) {
			opened = true;
			openBrowser(`https://play.pokemonshowdown.com/~~localhost:${PORT}`);
		}
	});
	child.on('exit', code => process.exit(code || 0));
})().catch(e => { console.error('\n' + e.message); process.exit(1); });
