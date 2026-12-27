// Accounts and sync (Firebase): the whole site needs a login. Players sign up with a username, a password and the
// group's invite code (Firebase checks the code on its side; the site never sees it). Google sign-in is optional,
// and a username account can link Google to sign in with it if the password is forgotten.
// Once signed in, match history (with replays), builds, trainer and settings follow the player to any device.
'use strict';

const FIREBASE_CONFIG = { // not secret: it names the project; the security rules decide who can read or write what
	apiKey: 'AIzaSyDoDGPSUzzEvnSjKR8SPBhLmC5NNoC6b0I',
	authDomain: 'andthenwefight.firebaseapp.com',
	projectId: 'andthenwefight',
	storageBucket: 'andthenwefight.firebasestorage.app',
	messagingSenderId: '155530440464',
	appId: '1:155530440464:web:5d1563b337535c122dbf95',
};
const USER_DOMAIN = 'players.andthenwefight.app'; // usernames become username@this behind the scenes (never shown, never emailed)
const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;

const ACCOUNT = {
	user: null, profile: null, db: null, auth: null,
	// the automated tests run without Firebase: they set window.ATWF_NO_AUTH on a local test server
	bypass: () => !!window.ATWF_NO_AUTH && /^(localhost|127\.0\.0\.1)$/.test(location.hostname),
};

// ---------- the login screen ----------
function authEsc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
function authError(e) {
	const c = (e && e.code) || '';
	return ({
		'auth/invalid-credential': 'Wrong username or password.', 'auth/wrong-password': 'Wrong username or password.', 'auth/user-not-found': 'Wrong username or password.',
		'auth/invalid-email': 'Usernames are 3 to 16 letters, numbers or _.', 'auth/email-already-in-use': 'That username is taken.',
		'auth/weak-password': 'The password needs at least 6 characters.', 'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
		'auth/popup-closed-by-user': 'The Google window was closed before signing in.', 'auth/cancelled-popup-request': 'The Google window was closed before signing in.',
		'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this site and try again.',
		'auth/network-request-failed': "Couldn't reach the sign-in service. Check your connection.",
		'auth/credential-already-in-use': 'That Google account is already used by another player.', 'auth/provider-already-linked': 'Google is already linked to your account.',
		'auth/account-exists-with-different-credential': 'That Google account is already used by another player.',
	})[c] || (e && e.message) || 'Something went wrong. Try again.';
}
function gate(html) {
	let el = document.getElementById('authGate');
	if (!el) { el = document.createElement('div'); el.id = 'authGate'; document.body.appendChild(el); }
	el.innerHTML = `<div class="panel authcard"><h1 class="display authtitle">And Then We Fight!</h1>${html}</div>`;
	el.style.display = '';
	return el;
}
function closeGate() { const el = document.getElementById('authGate'); if (el) el.remove(); }
const authBusy = (form, on) => form.querySelectorAll('button, input').forEach(x => { x.disabled = on; });

function loginScreen(tab = 'login', msg = '') {
	const g = gate(`
		<div class="authtabs"><button data-tab="login" class="${tab === 'login' ? 'on' : ''}">Log in</button><button data-tab="signup" class="${tab === 'signup' ? 'on' : ''}">Create account</button></div>
		${tab === 'login' ? `
		<form id="authForm" autocomplete="on">
			<label>Username <input name="username" autocomplete="username" maxlength="16" required></label>
			<label>Password <input name="password" type="password" autocomplete="current-password" required></label>
			<div class="autherr">${authEsc(msg)}</div>
			<button class="primary" type="submit">Log in</button>
		</form>
		<div class="author">or</div>
		<button id="googleBtn" class="googlebtn">Sign in with Google</button>
		<div class="sub authhelp">Forgot your password? If you linked Google to your account, use <b>Sign in with Google</b>. Otherwise ask the admin to reset it.</div>`
		: `
		<form id="authForm" autocomplete="on">
			<label>Username <input name="username" autocomplete="username" maxlength="16" required placeholder="3 to 16 letters, numbers or _"></label>
			<label>Password <input name="password" type="password" autocomplete="new-password" required placeholder="At least 6 characters"></label>
			<label>Repeat password <input name="password2" type="password" autocomplete="new-password" required></label>
			<label>Invite code <input name="invite" autocomplete="off" required placeholder="From whoever invited you"></label>
			<div class="autherr">${authEsc(msg)}</div>
			<button class="primary" type="submit">Create account</button>
		</form>
		<div class="author">or</div>
		<button id="googleBtn" class="googlebtn">Create it with Google</button>
		<div class="sub authhelp">Your username is your name in drafts and battles. No email needed.</div>`}`);
	g.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => loginScreen(b.dataset.tab));
	g.querySelector('#googleBtn').onclick = () => googleSignIn(tab);
	const form = g.querySelector('#authForm');
	form.querySelector('input').focus();
	form.onsubmit = async e => {
		e.preventDefault();
		const f = Object.fromEntries(new FormData(form)), err = form.querySelector('.autherr');
		const username = (f.username || '').trim();
		if (!USERNAME_RE.test(username)) { err.textContent = 'Usernames are 3 to 16 letters, numbers or _.'; return; }
		authBusy(form, true); err.textContent = '';
		try {
			if (tab === 'login') await ACCOUNT.auth.signInWithEmailAndPassword(`${username.toLowerCase()}@${USER_DOMAIN}`, f.password);
			else {
				if (f.password !== f.password2) throw { message: "The passwords don't match." };
				if (!f.invite.trim()) throw { message: 'Type the invite code.' };
				ACCOUNT.signingUp = true; // the account exists a moment before its profile: don't treat it as unfinished
				try {
					const cred = await ACCOUNT.auth.createUserWithEmailAndPassword(`${username.toLowerCase()}@${USER_DOMAIN}`, f.password);
					await claimAccount(cred.user, username, f.invite.trim());
					ACCOUNT.signingUp = false;
					await afterSignIn(cred.user);
				} finally { ACCOUNT.signingUp = false; }
			}
			// onAuthStateChanged takes it from here
		} catch (e2) { authBusy(form, false); err.textContent = authError(e2); }
	};
}
async function googleSignIn(tab) {
	try {
		const res = await ACCOUNT.auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
		if (res.additionalUserInfo && res.additionalUserInfo.isNewUser && tab === 'login') { /* new Google user: they finish the account next */ }
	} catch (e) { loginScreen(tab, authError(e)); }
}
// a Google sign-in without a player account yet: choose a username and type the invite code
function finishScreen(user, msg = '') {
	const suggestion = ((user.displayName || '').replace(/[^A-Za-z0-9_]/g, '') || 'Player').slice(0, 16);
	const g = gate(`
		<h2 class="center">Finish your account</h2>
		<div class="sub center">Signed in with Google as ${authEsc(user.email || '')}. Pick the username others will see.</div>
		<form id="authForm">
			<label>Username <input name="username" maxlength="16" required value="${authEsc(suggestion)}"></label>
			<label>Invite code <input name="invite" autocomplete="off" required></label>
			<div class="autherr">${authEsc(msg)}</div>
			<button class="primary" type="submit">Create account</button>
		</form>
		<button id="cancelBtn" class="ghost">Cancel</button>`);
	const form = g.querySelector('#authForm');
	g.querySelector('#cancelBtn').onclick = async () => { try { await user.delete(); } catch { await ACCOUNT.auth.signOut(); } };
	form.onsubmit = async e => {
		e.preventDefault();
		const f = Object.fromEntries(new FormData(form)), err = form.querySelector('.autherr');
		if (!USERNAME_RE.test(f.username.trim())) { err.textContent = 'Usernames are 3 to 16 letters, numbers or _.'; return; }
		authBusy(form, true);
		try { await claimAccount(user, f.username.trim(), f.invite.trim(), true); await afterSignIn(user); }
		catch (e2) { authBusy(form, false); err.textContent = authError(e2); }
	};
}
// create the player account (and claim the username) in one go; Firebase's rules check the invite code
async function claimAccount(user, username, invite, keepUserOnFail) {
	const db = ACCOUNT.db, lower = username.toLowerCase();
	const batch = db.batch();
	batch.set(db.doc(`members/${user.uid}`), { username: lower, name: username, invite, created: Date.now() });
	batch.set(db.doc(`usernames/${lower}`), { uid: user.uid });
	try { await batch.commit(); }
	catch (e) {
		let taken = false;
		try { taken = (await db.doc(`usernames/${lower}`).get()).exists || (await db.doc(`displaynames/${lower}`).get()).exists; } catch {}
		if (!keepUserOnFail) { try { await user.delete(); } catch { await ACCOUNT.auth.signOut(); } }
		throw { message: taken ? 'That username is taken.' : "That invite code isn't right." };
	}
}

// ---------- start: resolves once someone is signed in with a player account ----------
let readyResolve = null;
ACCOUNT.ready = () => new Promise(resolve => {
	if (ACCOUNT.bypass()) return resolve(true);
	if (typeof firebase === 'undefined') { gate(`<div class="autherr">Couldn't load the sign-in service. Check your connection and refresh the page.</div>`); return; }
	readyResolve = resolve;
	firebase.initializeApp(FIREBASE_CONFIG);
	ACCOUNT.auth = firebase.auth();
	ACCOUNT.db = firebase.firestore();
	gate('<div class="sub center" style="padding:30px">Loading…</div>');
	ACCOUNT.auth.onAuthStateChanged(user => afterSignIn(user));
});
async function afterSignIn(user) {
	if (ACCOUNT.signingUp) return;
	ACCOUNT.user = user;
	if (!user) { ACCOUNT.profile = null; return loginScreen('login'); }
	let snap = null;
	try { snap = await ACCOUNT.db.doc(`members/${user.uid}`).get(); } catch (e) { console.error(e); }
	if (!snap || !snap.exists) {
		// a username account always has its profile (made at sign-up); a Google account may still need one
		if ((user.providerData || []).some(p => p.providerId === 'google.com')) return finishScreen(user);
		await ACCOUNT.auth.signOut(); return loginScreen('login', "This account isn't in the group (it was removed, or sign-up didn't finish). Ask the admin for help.");
	}
	if (ACCOUNT.profile && ACCOUNT.profile.uid === user.uid) return; // already in
	ACCOUNT.profile = { uid: user.uid, ...snap.data() };
	localStorage.setItem('dr-name', ACCOUNT.profile.name);
	if (typeof myName !== 'undefined') myName = ACCOUNT.profile.name; // eslint-disable-line no-global-assign
	loadRelay();
	closeGate();
	showAccountChip();
	await SYNC.pull().catch(e => console.error('sync', e));
	SYNC.start();
	if (typeof VOL !== 'undefined' && VOL.resetOnce) VOL.resetOnce();
	if (typeof GROUP !== 'undefined') GROUP.start();
	if (typeof CARE !== 'undefined') CARE.afterSignIn();
	if (readyResolve) { const r = readyResolve; readyResolve = null; r(true); }
}

// ---------- relay (TURN) for players whose networks block direct connections ----------
// The relay's username/password live in Firestore config/turn, readable only by members.
const RELAY_URLS = ['turn:global.relay.metered.ca:80', 'turn:global.relay.metered.ca:80?transport=tcp',
	'turn:global.relay.metered.ca:443', 'turns:global.relay.metered.ca:443?transport=tcp'];
ACCOUNT.iceServers = null;
async function loadRelay() {
	try {
		const t = (await ACCOUNT.db.doc('config/turn').get()).data();
		if (!t || !t.username || !t.password) return;
		ACCOUNT.iceServers = [
			{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.relay.metered.ca:80' },
			{ urls: RELAY_URLS, username: String(t.username).trim(), credential: String(t.password).trim() }];
	} catch (e) { console.warn('relay not available', e.code || e); }
}

// ---------- the account button in the header ----------
function showAccountChip() {
	let chip = document.getElementById('acctBtn');
	if (!chip) {
		chip = document.createElement('button');
		chip.id = 'acctBtn'; chip.className = 'acctbtn';
		const theme = document.getElementById('themeBtn');
		theme.after(chip); // the account sits at the far right
	}
	chip.textContent = `👤 ${ACCOUNT.profile.name}`;
	chip.onclick = openAccountMenu;
}
// the account part of your profile page: sync state, Google link, sign out
function accountSectionHTML() {
	const user = ACCOUNT.user, google = (user.providerData || []).some(p => p.providerId === 'google.com');
	const wait = ACCOUNT.renameWait();
	return `<div class="acctname"><div><span class="note">Name</span> <b>${authEsc(ACCOUNT.profile.name)}</b>${ACCOUNT.profile.name.toLowerCase() !== ACCOUNT.profile.username ? ` <span class="note">· you log in as ${authEsc(ACCOUNT.profile.username)}</span>` : ''}</div>
			<button id="renameBtn" ${wait ? 'disabled' : ''}>Change name</button>${wait ? `<div class="note">You can change it again in ${wait}.</div>` : ''}</div>
		<div class="sub">Your history, replays, builds, trainer and settings are saved to your account and follow you to any device.</div>
		<div class="sub" id="syncState">${authEsc(SYNC.state)}</div>
		<div class="center" style="display:flex;flex-direction:column;gap:8px;padding-top:10px">
			${google ? '<div class="sub">✓ Google is linked: you can also sign in with Google.</div>' : '<button id="linkGoogle">Link a Google account</button><div class="sub" style="margin-top:-4px">Then you can sign in with Google if you forget your password.</div>'}
			${typeof NOTIFY !== 'undefined' ? '<button id="notifyBtn">🔔 Notifications</button>' : ''}
			<button id="syncNow">Sync now</button>
			<button id="reportBtn">Report a problem</button>
			<button id="newsBtn">What's new</button>
			<button id="signOut" class="danger">Sign out</button></div>`;
}
function bindAccountSection(box, close) {
	const user = ACCOUNT.user;
	box.querySelector('#reportBtn').onclick = () => { close(); CARE.reportDialog(); };
	box.querySelector('#newsBtn').onclick = () => { close(); CARE.newsDialog(true); };
	const nb = box.querySelector('#notifyBtn');
	if (nb) nb.onclick = () => { close(); NOTIFY.dialog(); };
	const rn = box.querySelector('#renameBtn');
	if (rn) rn.onclick = () => { close(); ACCOUNT.renameDialog(); };
	box.querySelector('#syncNow').onclick = async () => { box.querySelector('#syncState').textContent = 'Syncing…'; await SYNC.pushAll().catch(() => {}); await SYNC.pull().catch(() => {}); box.querySelector('#syncState').textContent = SYNC.state; };
	box.querySelector('#signOut').onclick = async () => {
		await SYNC.pushAll().catch(() => {});
		await ACCOUNT.auth.signOut();
		location.reload();
	};
	const link = box.querySelector('#linkGoogle');
	if (link) link.onclick = async () => {
		try { await user.linkWithPopup(new firebase.auth.GoogleAuthProvider()); close(); toast('Google linked. You can now sign in with Google too.'); }
		catch (e) { toast(authError(e)); }
	};
}
function openAccountMenu() {
	if (typeof GROUP !== 'undefined' && GROUP.on()) return GROUP.openProfile(ACCOUNT.profile.uid);
	const box = document.createElement('div');
	box.className = 'modal';
	box.innerHTML = `<div class="panel modal-card"><h2 style="margin:0 0 4px">${authEsc(ACCOUNT.profile.name)}</h2>${accountSectionHTML()}
		<div class="center" style="padding-top:8px"><button id="acctClose">Close</button></div></div>`;
	document.body.appendChild(box);
	const close = () => box.remove();
	box.onclick = e => { if (e.target === box) close(); };
	box.querySelector('#acctClose').onclick = close;
	bindAccountSection(box, close);
}

// ---------- changing your name ----------
// The name others see can change (once every 7 days); the login stays the username picked at sign-up (it's tied to the
// sign-in itself, which the free Firebase plan can't change). Names are unique: displaynames/{lowercase} records who
// has a changed name, and nobody can take another player's login name. The database rules check all of this.
ACCOUNT.RENAME_DAYS = 7;
ACCOUNT.nameAtMs = () => { const t = ACCOUNT.profile && ACCOUNT.profile.nameAt; return !t ? 0 : typeof t === 'number' ? t : t.toMillis ? t.toMillis() : t.seconds ? t.seconds * 1000 : 0; };
ACCOUNT.renameWait = () => { // '' when allowed, otherwise e.g. "3 days"
	const left = ACCOUNT.nameAtMs() + ACCOUNT.RENAME_DAYS * 864e5 - Date.now();
	if (left <= 0) return '';
	const d = Math.ceil(left / 864e5), h = Math.ceil(left / 36e5);
	return d > 1 ? `${d} days` : `${h} hour${h > 1 ? 's' : ''}`;
};
// is a name free for me? (another player's login or changed name blocks it)
ACCOUNT.nameFree = async name => {
	const lower = name.toLowerCase(), me = ACCOUNT.profile.uid, db = ACCOUNT.db;
	const [u, d] = await Promise.all([db.doc(`usernames/${lower}`).get(), db.doc(`displaynames/${lower}`).get()]);
	if (u.exists && u.data().uid !== me) return false;
	if (d.exists && d.data().uid !== me) return false;
	if (typeof GROUP !== 'undefined') for (const p of GROUP.players || []) if (p.uid !== me && (p.name || '').toLowerCase() === lower) return false;
	return true;
};
ACCOUNT.rename = async name => {
	name = String(name || '').trim();
	const prof = ACCOUNT.profile, old = prof.name, lower = name.toLowerCase(), oldLower = old.toLowerCase();
	if (!USERNAME_RE.test(name)) throw new Error('Names are 3 to 16 letters, numbers or _.');
	if (name === old) throw new Error("That's already your name.");
	if (ACCOUNT.renameWait()) throw new Error(`You can change your name again in ${ACCOUNT.renameWait()}.`);
	if (typeof MODE !== 'undefined' && MODE && MODE !== 'menu') throw new Error('Leave your current room or match first, then change your name.');
	if (!(await ACCOUNT.nameFree(name))) throw new Error('That name is taken.');
	const db = ACCOUNT.db, FV = firebase.firestore.FieldValue, b = db.batch();
	const past = [old, ...(prof.pastNames || []).filter(n => n.toLowerCase() !== lower && n !== old)].slice(0, 10);
	b.update(db.doc(`members/${prof.uid}`), { name, nameAt: FV.serverTimestamp(), pastNames: past });
	if (lower !== oldLower) {
		if (lower !== prof.username) b.set(db.doc(`displaynames/${lower}`), { uid: prof.uid });
		if (oldLower !== prof.username) b.delete(db.doc(`displaynames/${oldLower}`));
	}
	b.set(db.doc(`players/${prof.uid}`), { name, lastSeen: Date.now() }, { merge: true });
	await b.commit();
	Object.assign(prof, { name, nameAt: Date.now(), pastNames: past });
	localStorage.setItem('dr-name', name);
	if (typeof myName !== 'undefined') myName = name; // eslint-disable-line no-global-assign
	showAccountChip();
	if (typeof GROUP !== 'undefined' && GROUP.players) { const p = GROUP.players.find(x => x.uid === prof.uid); if (p) p.name = name; }
	return name;
};
ACCOUNT.renameDialog = () => {
	const box = document.createElement('div');
	box.className = 'modal';
	box.innerHTML = `<div class="panel modal-card" role="dialog" aria-label="Change your name"><h2 style="margin:0 0 4px">Change name</h2>
		<div class="sub">The name everyone sees in drafts, battles, the group and trades. You'll still log in as <b>${authEsc(ACCOUNT.profile.username)}</b>.</div>
		<form id="renameForm" class="authform"><label>New name <input name="name" maxlength="16" required value="${authEsc(ACCOUNT.profile.name)}" autocomplete="off"></label>
		<div class="note">3 to 16 letters, numbers or _. You can change it once every ${ACCOUNT.RENAME_DAYS} days.</div>
		<div class="autherr" id="renameErr"></div>
		<div class="center" style="display:flex;gap:8px;justify-content:center;padding-top:6px"><button class="primary" type="submit">Save name</button><button type="button" id="renameCancel">Cancel</button></div></form></div>`;
	document.body.appendChild(box);
	const close = () => box.remove(), input = box.querySelector('input'), err = box.querySelector('#renameErr');
	box.onclick = e => { if (e.target === box) close(); };
	box.querySelector('#renameCancel').onclick = close;
	input.focus(); input.select();
	box.querySelector('#renameForm').onsubmit = async ev => {
		ev.preventDefault();
		const btn = box.querySelector('[type=submit]'); btn.disabled = true; err.textContent = '';
		try { const n = await ACCOUNT.rename(input.value); close(); toast(`You're now ${n}.`); }
		catch (e) { err.textContent = (e && e.code === 'permission-denied') ? 'That name is taken, or you changed it too recently.' : (e && e.message) || String(e); btn.disabled = false; }
	};
};

// ---------- sync: localStorage <-> the player's account ----------
// Each kind of data merges so nothing is lost when two devices change things:
//   builds: per Pokémon, the newest change wins; history: per match, games are combined (replays kept);
//   settings: the newest change wins.
const SYNC_PREFS = ['dr-news-seen', 'dr-guide-seen', 'dr-vol-v2', 'dr-trainer', 'dr-trainer-gifts', 'dr-vol-music', 'dr-vol-fx', 'dr-hints', 'dr-theme', 'dr-sprites', 'dr-saved-teams'];
const SYNC = {
	state: 'Not synced yet.', started: false, quiet: false, timers: {}, pushed: new Map(),
	ref(path) { return ACCOUNT.db.doc(`members/${ACCOUNT.profile.uid}/${path}`); },
	col(path) { return ACCOUNT.db.collection(`members/${ACCOUNT.profile.uid}/${path}`); },
	get(k, dflt) { try { const v = localStorage.getItem(k); return v === null ? dflt : JSON.parse(v); } catch { return dflt; } },
	setRaw(k, v) { SYNC.quiet = true; try { localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } finally { SYNC.quiet = false; } },
	stamp() { SYNC.state = `Synced ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`; },

	// ---- builds
	mergeBuilds(a, b) { // { sets: {key: set}, at: {key: ms} }
		const sets = { ...a.sets }, at = { ...a.at };
		for (const k of Object.keys(b.sets || {})) if ((b.at[k] || 0) >= (at[k] || 0) || !(k in sets)) { sets[k] = b.sets[k]; at[k] = b.at[k] || 0; }
		return { sets, at };
	},
	localBuilds() { return { sets: SYNC.get('dr-builds', {}), at: SYNC.get('dr-builds-at', {}) }; },
	async pullBuilds() {
		const snap = await SYNC.ref('data/builds').get();
		if (!snap.exists) return;
		const remote = JSON.parse(snap.data().json || '{}');
		const m = SYNC.mergeBuilds(SYNC.localBuilds(), { sets: remote.sets || {}, at: remote.at || {} });
		SYNC.setRaw('dr-builds', m.sets); SYNC.setRaw('dr-builds-at', m.at);
	},
	async pushBuilds() {
		const snap = await SYNC.ref('data/builds').get();
		let m = SYNC.localBuilds();
		if (snap.exists) { const r = JSON.parse(snap.data().json || '{}'); m = SYNC.mergeBuilds(m, { sets: r.sets || {}, at: r.at || {} }); }
		await SYNC.ref('data/builds').set({ json: JSON.stringify(m), updated: Date.now() });
	},
	// ---- settings
	// each setting keeps when it was last changed (dr-prefs-keyat here, `at` in the account's copy), so the newest
	// change to each one wins: a device with old settings (open since before you changed something elsewhere) can't
	// put an old value back when it saves another setting. (An account copy from before this has no `at`: its
	// values count as changed when it was saved.)
	keyAt() { return SYNC.get('dr-prefs-keyat', {}); },
	remoteAt(d, k) { return (d.at && d.at[k]) || (d.at ? 0 : d.updated || 0); },
	applyRemotePrefs(d) {
		const mine = SYNC.keyAt();
		let trainer = false;
		for (const [k, v] of Object.entries(d.values || {})) {
			if (!SYNC_PREFS.includes(k) || v === null || SYNC.remoteAt(d, k) <= (mine[k] || 0)) continue;
			if (localStorage.getItem(k) !== String(v)) { SYNC.setRaw(k, String(v)); if (k === 'dr-trainer') trainer = true; }
			mine[k] = SYNC.remoteAt(d, k);
		}
		if (trainer) { SYNC.quiet = true; localStorage.removeItem('dr-trainer-0'); localStorage.removeItem('dr-trainer-1'); SYNC.quiet = false; }
		SYNC.setRaw('dr-prefs-keyat', mine);
		return mine;
	},
	async pullPrefs() {
		const snap = await SYNC.ref('data/prefs').get();
		if (!snap.exists) return;
		const d = snap.data();
		SYNC.applyRemotePrefs(d);
		SYNC.setRaw('dr-prefs-at', d.updated || 0);
	},
	async pushPrefs() {
		const snap = await SYNC.ref('data/prefs').get();
		const at = snap.exists ? SYNC.applyRemotePrefs(snap.data()) : SYNC.keyAt(); // newer changes from other devices first
		const values = {};
		for (const k of SYNC_PREFS) values[k] = localStorage.getItem(k);
		const updated = Date.now();
		SYNC.setRaw('dr-prefs-at', updated);
		await SYNC.ref('data/prefs').set({ values, at, updated });
	},
	// ---- match history (one document per match, so replays have room)
	mergeMatch(a, b) {
		if (!a) return b; if (!b) return a;
		const games = new Map();
		for (const g of [...(b.games || []), ...(a.games || [])]) {
			const had = games.get(g.game);
			games.set(g.game, had ? { ...had, ...g, log: g.log || had.log } : g);
		}
		const pick = (a.games || []).length >= (b.games || []).length ? a : b;
		return { ...b, ...a, score: pick.score, winner: a.winner || b.winner, games: [...games.values()].sort((x, y) => x.game - y.game) };
	},
	async pullHistory() {
		const q = await SYNC.col('matches').orderBy('updated', 'desc').limit(150).get();
		const local = SYNC.get('dr-history', []).filter(m => !String(m.id || '').startsWith('test-'));
		const byId = new Map(local.map(m => [m.id, m]));
		q.forEach(doc => { const remote = JSON.parse(doc.data().json);
			if (String(remote.id || '').startsWith('test-')) { doc.ref.delete().catch(() => {}); return; } // test-mode games don't belong in history
			byId.set(remote.id, SYNC.mergeMatch(byId.get(remote.id), remote)); SYNC.pushed.set(remote.id, doc.data().json); });
		const list = [...byId.values()].sort((x, y) => y.date - x.date);
		SYNC.quiet = true;
		try { if (typeof saveHistory === 'function') saveHistory(list); else localStorage.setItem('dr-history', JSON.stringify(list)); } finally { SYNC.quiet = false; }
	},
	async pushHistory() {
		for (const m of SYNC.get('dr-history', [])) {
			if (String(m.id || '').startsWith('test-')) continue;
			const json = JSON.stringify(m);
			if (SYNC.pushed.get(m.id) === json) continue;
			const ref = SYNC.col('matches').doc(String(m.id).replace(/\//g, '_'));
			const snap = await ref.get();
			const merged = snap.exists ? SYNC.mergeMatch(m, JSON.parse(snap.data().json)) : m;
			const out = JSON.stringify(merged);
			await ref.set({ json: out, updated: Date.now() });
			SYNC.pushed.set(m.id, json);
		}
	},

	async pull() {
		if (!ACCOUNT.profile) return;
		await Promise.all([SYNC.pullBuilds(), SYNC.pullPrefs(), SYNC.pullHistory()]);
		if (typeof giftTrainers === 'function') try { giftTrainers(); } catch (e) { console.warn('gift trainer', e); } // after their settings arrive: given once, on any device
		if (typeof GUIDE !== 'undefined' && !SYNC.guideChecked) { SYNC.guideChecked = true; setTimeout(() => GUIDE.maybeAuto(), 1200); } // a new player: the guide once
		const theme = localStorage.getItem('dr-theme');
		if (theme && window.setTheme) window.setTheme(theme === 'night'); // show a day/night choice made on another device right away
		SYNC.stamp();
		SYNC.lastPull = Date.now();
	},
	async pushAll() { if (!ACCOUNT.profile) return; await Promise.all([SYNC.pushBuilds(), SYNC.pushPrefs(), SYNC.pushHistory()]); SYNC.stamp(); },
	schedule(kind) {
		clearTimeout(SYNC.timers[kind]);
		SYNC.timers[kind] = setTimeout(() => {
			const f = { builds: SYNC.pushBuilds, prefs: SYNC.pushPrefs, history: SYNC.pushHistory }[kind];
			f().then(SYNC.stamp, e => { console.error('sync', e); SYNC.state = "Couldn't sync. It retries on the next change."; });
		}, 2000);
	},
	// every save to this browser's storage also goes to the account (a couple of seconds later, batched)
	start() {
		if (SYNC.started) return;
		SYNC.started = true;
		const origSet = Storage.prototype.setItem;
		Storage.prototype.setItem = function (k, v) {
			const before = this === localStorage && (k === 'dr-builds' || SYNC_PREFS.includes(k)) && !SYNC.quiet ? this.getItem(k) : null;
			origSet.call(this, k, v);
			if (this !== localStorage || SYNC.quiet || !ACCOUNT.profile) return;
			if (k === 'dr-builds') {
				// note which builds changed, for merging with other devices
				let a = {}, b = {}; try { a = JSON.parse(before || '{}'); b = JSON.parse(v || '{}'); } catch {}
				const at = SYNC.get('dr-builds-at', {}), now = Date.now();
				for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) at[key] = now;
				SYNC.quiet = true; try { origSet.call(this, 'dr-builds-at', JSON.stringify(at)); } finally { SYNC.quiet = false; }
				SYNC.schedule('builds');
			} else if (k === 'dr-history') SYNC.schedule('history');
			else if (SYNC_PREFS.includes(k)) {
				if (before !== String(v)) { const at = SYNC.keyAt(); at[k] = Date.now(); SYNC.quiet = true; try { origSet.call(this, 'dr-prefs-keyat', JSON.stringify(at)); } finally { SYNC.quiet = false; } } // changed now
				SYNC.schedule('prefs');
			}
		};
		// coming back to the tab (e.g. after playing on another device): get the latest
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible' && Date.now() - (SYNC.lastPull || 0) > 20000) SYNC.pull().catch(() => {});
		});
		addEventListener('pagehide', () => { for (const k of Object.keys(SYNC.timers)) clearTimeout(SYNC.timers[k]); });
	},
};
