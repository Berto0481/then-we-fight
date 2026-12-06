// A stand-in for PeerJS: two pages in one browser talk over a BroadcastChannel.
(function () {
	const bc = new BroadcastChannel('fakepeer');
	const peers = new Set();
	class Emitter { constructor() { this.h = {}; } on(e, f) { (this.h[e] = this.h[e] || []).push(f); return this; } emit(e, ...a) { (this.h[e] || []).forEach(f => { try { f(...a); } catch (err) { console.error(err); } }); } }
	class Conn extends Emitter {
		constructor(peer, cid, remote) { super(); this.peer = peer; this.cid = cid; this.remote = remote; this.open = false; this.metadata = {}; }
		send(data) { if (this.open) bc.postMessage({ t: 'data', cid: this.cid, to: this.remote, data: JSON.parse(JSON.stringify(data)) }); }
		close() { if (!this.open) return; this.open = false; bc.postMessage({ t: 'close', cid: this.cid, to: this.remote }); this.emit('close'); }
	}
	class Peer extends Emitter {
		constructor(id, opts) {
			super();
			if (typeof id !== 'string') id = 'anon-' + Math.random().toString(36).slice(2);
			this.id = id; this.conns = new Map(); this.destroyed = false;
			peers.add(this);
			setTimeout(() => this.emit('open', id), 50);
		}
		connect(to) { const cid = Math.random().toString(36).slice(2); const c = new Conn(this, cid, to); this.conns.set(cid, c); bc.postMessage({ t: 'connect', cid, from: this.id, to }); setTimeout(() => { if (!c.open) { this.conns.delete(cid); this.emit('error', { type: 'peer-unavailable' }); } }, 1500); return c; }
		reconnect() {}
		destroy() { this.destroyed = true; for (const c of this.conns.values()) c.close(); peers.delete(this); }
	}
	bc.onmessage = ({ data: m }) => {
		for (const p of peers) {
			if (m.t === 'connect' && m.to === p.id) { const c = new Conn(p, m.cid, m.from); c.open = true; p.conns.set(m.cid, c); bc.postMessage({ t: 'accept', cid: m.cid, to: m.from }); p.emit('connection', c); setTimeout(() => c.emit('open'), 10); }
			const c = p.conns.get(m.cid);
			if (!c || m.to !== p.id) continue;
			if (m.t === 'accept') { c.open = true; c.emit('open'); }
			if (m.t === 'data') c.emit('data', m.data);
			if (m.t === 'close' && c.open) { c.open = false; c.emit('close'); }
		}
	};
	addEventListener('pagehide', () => { for (const p of peers) for (const c of p.conns.values()) c.close(); });
	window.Peer = Peer;
})();
