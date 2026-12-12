// Backup of the whole database (every collection and sub-collection) to one JSON file.
//   node tools/backup.mjs <out.json>       needs GOOGLE_APPLICATION_CREDENTIALS (a service account key file)
// Run weekly by .github/workflows/backup.yml, which encrypts the file before keeping it.
// Prints only counts: the repository and its logs are public.
import fs from 'fs';
import admin from 'firebase-admin';

admin.initializeApp({ projectId: 'andthenwefight' });
const db = admin.firestore();

// Firestore values that JSON can't hold, written so restore.mjs can bring them back
function plain(v) {
	if (v === null || typeof v !== 'object') return v;
	if (v instanceof admin.firestore.Timestamp) return { __ts: v.toMillis() };
	if (v instanceof admin.firestore.DocumentReference) return { __ref: v.path };
	if (v instanceof admin.firestore.GeoPoint) return { __geo: [v.latitude, v.longitude] };
	if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { __bytes: Buffer.from(v).toString('base64') };
	if (Array.isArray(v)) return v.map(plain);
	return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
}

const out = { project: 'andthenwefight', at: new Date().toISOString(), docs: {} };
const counts = {};
async function walk(collections) {
	for (const col of collections) {
		const top = col.path.split('/')[0];
		const snap = await col.get();
		for (const d of snap.docs) {
			out.docs[d.ref.path] = plain(d.data());
			counts[top] = (counts[top] || 0) + 1;
		}
		// sub-collections, including under documents that only exist as parents
		for (const ref of await col.listDocuments()) await walk(await ref.listCollections());
	}
}
await walk(await db.listCollections());
fs.writeFileSync(process.argv[2] || 'backup.json', JSON.stringify(out));
console.log(`Backed up ${Object.keys(out.docs).length} documents:`, JSON.stringify(counts));
