// Packages the animated background sprites from PMD SpriteCollab (CC BY-NC 4.0).
//   git clone --depth 1 --filter=blob:none --sparse https://github.com/PMDCollab/SpriteCollab.git sc
//   (sparse-checkout the sprite folders listed in CAST below), then:
//   node tools/build-scene.js /path/to/sc
// Writes public/scene/<dex>-<Anim>.png, public/scene/scene.json and public/scene/CREDITS.md
'use strict';
const fs = require('fs');
const path = require('path');

const SRC = path.resolve(process.argv[2] || '/tmp/sc');
const OUT = path.join(__dirname, '../public/scene');
const ANIMS = ['Walk', 'Idle', 'Sleep', 'Eat', 'Hop'];

// who lives in the meadow, and what they do
// role: ground (wanders, eats, sleeps at night), water (likes the pond), flyer (crosses the sky by day),
//       night-flyer, ghost (only out at night), sleepy (naps a lot even by day),
//       night-ground (sleeps by day, prowls the meadow at night)
const CAST = [
	['0025', 'Pikachu', 'ground'], ['0001', 'Bulbasaur', 'ground'], ['0039', 'Jigglypuff', 'ground'],
	['0043', 'Oddish', 'ground'], ['0050', 'Diglett', 'ground'], ['0010', 'Caterpie', 'ground'],
	['0133', 'Eevee', 'ground'], ['0135', 'Jolteon', 'ground'], ['0136', 'Flareon', 'ground'],
	['0252', 'Treecko', 'ground'], ['0255', 'Torchic', 'ground'],
	['0054', 'Psyduck', 'water'], ['0079', 'Slowpoke', 'water'], ['0134', 'Vaporeon', 'water'], ['0258', 'Mudkip', 'water'],
	['0143', 'Snorlax', 'sleepy'],
	['0004', 'Charmander', 'ground'], ['0007', 'Squirtle', 'water'], ['0037', 'Vulpix', 'ground'], ['0058', 'Growlithe', 'ground'],
	['0035', 'Clefairy', 'ground'], ['0175', 'Togepi', 'ground'], ['0172', 'Pichu', 'ground'], ['0300', 'Skitty', 'ground'],
	['0403', 'Shinx', 'ground'], ['0427', 'Buneary', 'ground'], ['0650', 'Chespin', 'ground'], ['0653', 'Fennekin', 'ground'],
	['0906', 'Sprigatito', 'ground'], ['0909', 'Fuecoco', 'ground'],
	['0183', 'Marill', 'water'], ['0194', 'Wooper', 'water'], ['0270', 'Lotad', 'water'], ['0656', 'Froakie', 'water'], ['0912', 'Quaxly', 'water'],
	['0197', 'Umbreon', 'night-ground'],
	['0016', 'Pidgey', 'flyer'], ['0012', 'Butterfree', 'flyer'], ['0187', 'Hoppip', 'flyer'],
	['0333', 'Swablu', 'flyer'], ['0276', 'Taillow', 'flyer'],
	['0041', 'Zubat', 'night-flyer'], ['0163', 'Hoothoot', 'night-flyer'], ['0164', 'Noctowl', 'night-flyer'], ['0198', 'Murkrow', 'night-flyer'],
	['0092', 'Gastly', 'ghost'], ['0093', 'Haunter', 'ghost'], ['0094', 'Gengar', 'ghost'], ['0200', 'Misdreavus', 'ghost'],
	['0302', 'Sableye', 'ghost'], ['0354', 'Banette', 'ghost'], ['0708', 'Phantump', 'ghost'],
	['0353', 'Shuppet', 'ghost'], ['0355', 'Duskull', 'ghost'], ['0425', 'Drifloon', 'ghost'], ['0607', 'Litwick', 'ghost'],
];

function pngSize(file) {
	const b = fs.readFileSync(file);
	return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
function parseAnimData(xml) {
	const anims = {};
	for (const block of xml.split('<Anim>').slice(1)) {
		const tag = t => (block.match(new RegExp(`<${t}>([^<]*)</${t}>`)) || [])[1];
		const name = tag('Name');
		anims[name] = {
			copyOf: tag('CopyOf'),
			fw: Number(tag('FrameWidth')), fh: Number(tag('FrameHeight')),
			d: [...block.matchAll(/<Duration>(\d+)<\/Duration>/g)].map(m => Number(m[1])),
		};
	}
	return anims;
}

fs.mkdirSync(OUT, { recursive: true });
const names = {};
try {
	for (const line of fs.readFileSync(path.join(SRC, 'credit_names.txt'), 'utf8').split('\n').slice(1)) {
		const [name, id] = line.split('\t');
		if (id) names[id.trim()] = name.trim();
	}
} catch {}

const scene = { license: 'CC BY-NC 4.0, PMD SpriteCollab (sprites.pmdcollab.org)', cast: [] };
const credits = [];
for (const [dex, name, role] of CAST) {
	const dir = path.join(SRC, 'sprite', dex);
	const data = parseAnimData(fs.readFileSync(path.join(dir, 'AnimData.xml'), 'utf8'));
	const entry = { dex, name, role, anims: {} };
	for (const a of ANIMS) {
		let meta = data[a];
		if (!meta) continue;
		const sheetName = meta.copyOf || a;
		if (meta.copyOf) meta = data[meta.copyOf] || meta;
		const file = path.join(dir, `${sheetName}-Anim.png`);
		if (!fs.existsSync(file)) continue;
		const { w, h } = pngSize(file);
		fs.copyFileSync(file, path.join(OUT, `${dex}-${a}.png`));
		entry.anims[a] = { fw: meta.fw, fh: meta.fh, d: meta.d, frames: Math.round(w / meta.fw), rows: Math.round(h / meta.fh) };
	}
	scene.cast.push(entry);
	// credits.txt: date, author id, ...
	const authors = new Set();
	try {
		for (const line of fs.readFileSync(path.join(dir, 'credits.txt'), 'utf8').split('\n')) {
			const id = (line.split('\t')[1] || '').trim();
			if (id) authors.add(names[id] || id);
		}
	} catch {}
	credits.push(`- **${name}** (#${dex}): ${[...authors].join(', ') || 'unknown'}`);
}
fs.writeFileSync(path.join(OUT, 'scene.json'), JSON.stringify(scene));
fs.writeFileSync(path.join(OUT, 'CREDITS.md'), `# Background sprite credits

Animated sprites from the **PMD SpriteCollab** project (https://sprites.pmdcollab.org),
used under **CC BY-NC 4.0** (non-commercial, attribution): https://creativecommons.org/licenses/by-nc/4.0/

Pokémon is © Nintendo / Creatures / GAME FREAK. This is a non-commercial fan project.

${credits.join('\n')}
`);
console.log(`${scene.cast.length} Pokémon packaged into public/scene (${fs.readdirSync(OUT).length} files).`);
