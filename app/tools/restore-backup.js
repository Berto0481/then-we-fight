// Puts a monthly backup (functions/index.js → monthlyBackup) back into Firestore.
//   GOOGLE_APPLICATION_CREDENTIALS=sa.json node tools/restore-backup.js backups/2027-01-01.jsonl.gz [--only members/abc] [--write]
// The file can be a path in the project's storage bucket (backups/…) or a local .jsonl.gz.
// Without --write it only says what it would write. With --write it sets every document in the backup (under --only,
// if given) to its backed-up fields; documents made after the backup are left alone (nothing is deleted).
'use strict';
const fs = require('fs'), zlib = require('zlib');
const admin = require('../functions/node_modules/firebase-admin');
const args = process.argv.slice(2), file = args.find(a => !a.startsWith('--')), write = args.includes('--write');
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : '';
if (!file) { console.log('usage: node tools/restore-backup.js <backups/DATE.jsonl.gz | local file> [--only path/prefix] [--write]'); process.exit(1); }
admin.initializeApp({ projectId: 'andthenwefight', storageBucket: 'andthenwefight.firebasestorage.app' });
const db = admin.firestore();
const dec = v => {
	if (Array.isArray(v)) return v.map(dec);
	if (v && typeof v === 'object') {
		if (v.__ts) return new admin.firestore.Timestamp(v.__ts[0], v.__ts[1]);
		if (v.__ref) return db.doc(v.__ref);
		if (v.__geo) return new admin.firestore.GeoPoint(v.__geo[0], v.__geo[1]);
		if (v.__bytes) return Buffer.from(v.__bytes, 'base64');
		return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x)]));
	}
	return v;
};
(async () => {
	const raw = fs.existsSync(file) ? fs.readFileSync(file) : (await admin.storage().bucket().file(file).download())[0];
	const rows = zlib.gunzipSync(raw).toString().split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(r => !only || r.p === only || r.p.startsWith(only + '/'));
	const byTop = {};
	for (const r of rows) { const k = r.p.split('/')[0]; byTop[k] = (byTop[k] || 0) + 1; }
	console.log(`${rows.length} documents${only ? ` under ${only}` : ''}:`, JSON.stringify(byTop));
	if (!write) { console.log('Preview only. Add --write to put them back.'); return; }
	for (let i = 0; i < rows.length; i += 400) {
		const b = db.batch();
		for (const r of rows.slice(i, i + 400)) b.set(db.doc(r.p), dec(r.d));
		await b.commit();
		console.log(`written ${Math.min(i + 400, rows.length)} / ${rows.length}`);
	}
	console.log('Done.');
})().catch(e => { console.error(e); process.exit(1); });
