// Put documents from a backup (made by backup.mjs, decrypted) back into the database.
//   node tools/restore.mjs backup.json                      shows what it would write, changes nothing
//   node tools/restore.mjs backup.json --only members/abc   only paths starting with this
//   node tools/restore.mjs backup.json --write              writes (overwrites those documents)
// Needs GOOGLE_APPLICATION_CREDENTIALS. Documents not in the backup are left alone.
import fs from 'fs';
import admin from 'firebase-admin';

const [file, ...flags] = process.argv.slice(2);
if (!file) { console.log('usage: node tools/restore.mjs backup.json [--only path/prefix] [--write]'); process.exit(1); }
const write = flags.includes('--write');
const only = flags.includes('--only') ? flags[flags.indexOf('--only') + 1] : '';
admin.initializeApp({ projectId: 'andthenwefight' });
const db = admin.firestore();

function back(v) {
	if (v === null || typeof v !== 'object') return v;
	if (Array.isArray(v)) return v.map(back);
	if ('__ts' in v) return admin.firestore.Timestamp.fromMillis(v.__ts);
	if ('__ref' in v) return db.doc(v.__ref);
	if ('__geo' in v) return new admin.firestore.GeoPoint(...v.__geo);
	if ('__bytes' in v) return Buffer.from(v.__bytes, 'base64');
	return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, back(x)]));
}

const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const paths = Object.keys(data.docs).filter(p => p.startsWith(only));
console.log(`Backup from ${data.at}: ${paths.length} document(s)${only ? ` under ${only}` : ''}.`);
if (!write) { paths.slice(0, 30).forEach(p => console.log('  would write', p)); if (paths.length > 30) console.log(`  …and ${paths.length - 30} more`); console.log('Nothing changed. Add --write to restore.'); process.exit(0); }
let batch = db.batch(), n = 0;
for (const p of paths) {
	batch.set(db.doc(p), back(data.docs[p]));
	if (++n % 400 === 0) { await batch.commit(); batch = db.batch(); }
}
await batch.commit();
console.log(`Restored ${n} document(s).`);
