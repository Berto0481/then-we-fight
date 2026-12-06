// And Then We Fight!: lets phones and computers install the site as an app.
// It caches nothing: every page and file still comes straight from the site, so updates show up right away.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
