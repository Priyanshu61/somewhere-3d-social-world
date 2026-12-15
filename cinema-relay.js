// The browser encrypts each block. Only the room host may supply data and
// only viewers explicitly waiting for that block receive a copy.
const blockSize = 256 * 1024;
const maxMovieSize = 10_000_000_000;
const headerSize = 4 + 12 + 16; // index, IV, authentication tag
const cacheBlocks = 64; // ~16 MiB across the entire hub
const maxPending = 8;
const movieId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const tag = room => 'cinema:' + room;
const control = (op,index) => JSON.stringify({op,index});
const fail = (status,message) => { throw Object.assign(Error(message),{status}); };

function sockets(ctx,key) {
  return ctx.getWebSockets(key).filter(ws=>ws.readyState===1)
    .map(ws=>({ws,state:ws.deserializeAttachment()}));
}

function send(ws,message) {
  try { ws.send(message); }
  catch { ws.close(1011,'Connection interrupted'); }
}

// Guests can burst ahead on fast links. A host response to a pending request
// or a viewer cancellation doesn't spend a token.
function allow(state) {
  const now = Date.now();
  state.tokens = Math.min(512,state.tokens+(now-state.at)*.128);
  state.at = now;
  return --state.tokens>=0;
}

export class CinemaRelay {
  constructor(ctx) {
    this.ctx = ctx;
    this.cache = new Map();
  }

  open(room,uid,movie) {
    if (!movieId.test(movie)) fail(400,'Invalid movie');
    const main = sockets(this.ctx,room.id).find(({state})=>state.uid===uid);
    if (!main || main.state.expires<=Date.now()) fail(403,'Join the room first');
    const host = uid===room.hostId;
    const peers = sockets(this.ctx,tag(room.id));
    const sender = peers.find(({state})=>state.host && state.movie===movie && state.expires>Date.now());
    if (!host && !sender) fail(409,'This movie is unavailable');
    for (const peer of peers) {
      if (peer.state.uid===uid) this.close(peer.ws,4001,'Movie connection replaced');
    }
    const pair = new WebSocketPair();
    const ws = pair[1];
    this.ctx.acceptWebSocket(ws,[tag(room.id)]);
    ws.serializeAttachment({
      room:room.id,uid,movie,host,expires:main.state.expires,link:main.state.link,
      stream:host ? crypto.randomUUID() : sender.state.stream,
      pending:[],tokens:512,at:Date.now()
    });
    return pair[0];
  }

  // A delayed close from a previous tab must not tear down a new connection.
  close(ws,code,reason) {
    const state = ws.deserializeAttachment();
    try {
      if (code>=1000 && code<5000 && ![1004,1005,1006,1015].includes(code)) ws.close(code,reason);
      else ws.close();
    } catch {}
    if (!state) return;
    const peers = sockets(this.ctx,tag(state.room));
    if (!state.movie) {
      for (const peer of peers) {
        if (peer.state.uid===state.uid && peer.state.link===state.link) {
          this.close(peer.ws,4001,'Room connection ended');
        }
      }
      return;
    }
    const group = peers.filter(peer=>peer.state.stream===state.stream && peer.ws!==ws);
    if (state.host) {
      for (const peer of group) peer.ws.close(4004,'The host ended the movie');
      for (const key of this.cache.keys()) if (key.startsWith(state.stream+':')) this.cache.delete(key);
    } else {
      const sender = group.find(peer=>peer.state.host);
      if (!sender) return;
      for (const index of state.pending) {
        if (!group.some(peer=>peer.state.pending.includes(index))) send(sender.ws,control('cancel',index));
      }
    }
  }

  message(ws,state,data) {
    const now = Date.now();
    if (state.expires<=now) return this.close(ws,4001,'Guest session expired');
    const binary = data instanceof ArrayBuffer;
    let op,index;
    if (binary) {
      if (!state.host || data.byteLength<=headerSize || data.byteLength>blockSize+headerSize) {
        return this.close(ws,1008,'Invalid movie block');
      }
      index = new DataView(data).getUint32(0);
    } else {
      if (typeof data!=='string' || data.length>128) return this.close(ws,1008,'Invalid movie request');
      try { ({op,index}=JSON.parse(data)); } catch {}
    }
    if (!Number.isInteger(index) || index<0 || index*blockSize>=maxMovieSize ||
        (binary && index*blockSize+data.byteLength-headerSize>maxMovieSize)) {
      return this.close(ws,1008,'Invalid movie range');
    }

    // Keep at most eight pending indices per viewer in socket attachments.
    // This reconstructs outstanding reads even when the object has hibernated.
    const peers = sockets(this.ctx,tag(state.room)).filter(peer=>
      peer.state.stream===state.stream && peer.state.expires>now && peer.ws!==ws);
    const readers = peers.filter(peer=>peer.state.pending.includes(index));
    const key = state.stream+':'+index;
    if (state.host) {
      if (!binary && op!=='error') return this.close(ws,1008,'Invalid movie response');
      if (!readers.length) {
        // A late block can arrive after a seek or a viewer disconnect.
        if (!allow(state)) return this.close(ws,4008,'Too many unsolicited blocks');
        ws.serializeAttachment(state);
        return;
      }
      if (binary) {
        this.cache.set(key,data);
        if (this.cache.size>cacheBlocks) this.cache.delete(this.cache.keys().next().value);
      }
      for (const peer of readers) {
        peer.state.pending = peer.state.pending.filter(n=>n!==index);
        peer.ws.serializeAttachment(peer.state);
        send(peer.ws,binary ? data : control('error',index));
      }
      return;
    }

    const sender = peers.find(peer=>peer.state.host);
    if (!sender) return this.close(ws,4004,'Movie unavailable');
    if (op==='cancel' && state.pending.includes(index)) {
      state.pending = state.pending.filter(n=>n!==index);
      ws.serializeAttachment(state);
      if (!readers.length) send(sender.ws,control('cancel',index));
      return;
    }
    if (!allow(state)) return this.close(ws,4008,'Too many reads');
    if (op!=='read' && op!=='cancel') return this.close(ws,1008,'Invalid movie request');
    if (op==='read' && !state.pending.includes(index)) {
      const cached = this.cache.get(key);
      if (cached) send(ws,cached);
      else if (state.pending.length>=maxPending) send(ws,control('error',index));
      else {
        state.pending.push(index);
        if (!readers.length) send(sender.ws,control('read',index));
      }
    }
    ws.serializeAttachment(state);
  }
}
