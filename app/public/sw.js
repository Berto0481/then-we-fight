// And Then We Fight!: lets phones and computers install the site as an app, and shows its notifications.
// It caches nothing: every page and file still comes straight from the site, so updates show up right away.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

// ---------- notifications (Firebase Cloud Messaging; sent by app/functions, see notify.js) ----------
try {
	importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js', 'https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');
	firebase.initializeApp({ apiKey: 'AIzaSyDoDGPSUzzEvnSjKR8SPBhLmC5NNoC6b0I', authDomain: 'andthenwefight.firebaseapp.com', projectId: 'andthenwefight',
		storageBucket: 'andthenwefight.firebasestorage.app', messagingSenderId: '155530440464', appId: '1:155530440464:web:5d1563b337535c122dbf95' });
	// data-only messages: the site decides how they look (title, text, icon, which screen a tap opens)
	firebase.messaging().onBackgroundMessage(m => {
		const d = m.data || {};
		return self.registration.showNotification(d.title || 'And Then We Fight!', {
			body: d.body || '', icon: d.icon || 'icons/icon-192-v3.png', tag: d.tag || d.kind || 'atwf', renotify: true,
			data: { url: d.url || './' },
		});
	});
} catch (e) { /* no notifications in this browser */ }
self.addEventListener('notificationclick', e => {
	e.notification.close();
	const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
	e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
		for (const c of list) if (c.url.startsWith(self.registration.scope)) { c.focus(); if ('navigate' in c && url !== c.url) c.navigate(url); return; }
		return self.clients.openWindow(url);
	}));
});
