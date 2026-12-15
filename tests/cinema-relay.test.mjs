import test from 'node:test';
import assert from 'node:assert/strict';
import {CinemaRelay} from '../cinema-relay.js';

class Socket {
  readyState=1;
  sent=[];
  send(data){this.sent.push(typeof data==='string'?JSON.parse(data):data)}
  close(code){this.readyState=3;this.code=code}
  serializeAttachment(value){this.data=structuredClone(value)}
  deserializeAttachment(){return structuredClone(this.data)}
}
// The Worker returns the client endpoint. Use the server handle here so
// tests can check all pending requests, including after a simulated wake-up.
globalThis.WebSocketPair=class {
  constructor(){this[0]=this[1]=new Socket()}
};

function fixture() {
  const sockets=new Map();
  const ctx={
    getWebSockets:tag=>[...sockets.keys()].filter(ws=>sockets.get(ws)===tag),
    acceptWebSocket:(ws,[tag])=>sockets.set(ws,tag)
  };
  const relay=new CinemaRelay(ctx);
  const room={id:crypto.randomUUID(),hostId:'host'};
  const movie=crypto.randomUUID();
  const main={};
  for(const uid of ['host','one','two','three']){
    const socket=main[uid]=new Socket();
    socket.serializeAttachment({uid,room:room.id,expires:Date.now()+60000,link:crypto.randomUUID()});
    ctx.acceptWebSocket(socket,[room.id]);
  }
  const open=(uid,id=movie)=>relay.open(room,uid,id);
  return {ctx,relay,main,open};
}
function request(relay,ws,index,op='read') {
  relay.message(ws,ws.deserializeAttachment(),JSON.stringify({op,index}));
}
function respond(relay,ws,index,size=256*1024) {
  const packet=new ArrayBuffer(32+size);
  new DataView(packet).setUint32(0,index);
  relay.message(ws,ws.deserializeAttachment(),packet);
  return packet;
}

test('one host upload serves current and recent readers, isolated from room messages',()=>{
  const {ctx,main,relay,open}=fixture();
  assert.throws(()=>open('missing'),{status:403});
  assert.throws(()=>open('one'),{status:409});
  const host=open('host'), one=open('one'), two=open('two'), three=open('three');
  assert.throws(()=>open('one',crypto.randomUUID()),{status:409});
  request(relay,one,0);
  request(relay,two,0);
  assert.deepEqual(host.sent,[{op:'read',index:0}]);
  const resumed=new CinemaRelay(ctx);
  const packet=respond(resumed,host,0);
  assert.deepEqual(one.sent,[packet]);
  assert.deepEqual(two.sent,[packet]);
  assert.deepEqual(three.sent,[]);
  request(resumed,three,0);
  assert.equal(host.sent.length,1);
  assert.deepEqual(three.sent,[packet]);
  for (const socket of Object.values(main)) assert.equal(socket.sent.length,0);
  resumed.close(main.host,1000);
  assert.equal(resumed.cache.size,0);
  for (const socket of [host,one,two,three]) assert.equal(socket.readyState,3);
});

test('a seek cancels only unneeded reads and ignores late or unsolicited blocks',()=>{
  const {relay,open}=fixture();
  const host=open('host'), one=open('one'), two=open('two');
  request(relay,one,4);
  request(relay,two,4);
  request(relay,one,4,'cancel');
  assert.equal(host.sent.length,1);
  request(relay,two,4,'cancel');
  assert.deepEqual(host.sent.at(-1),{op:'cancel',index:4});
  respond(relay,host,4);
  assert.equal(relay.cache.size,0);
  assert.equal(two.sent.length,0);
  for(let i=0;i<9;i++) request(relay,one,i);
  assert.deepEqual(one.sent,[{op:'error',index:8}]);
  request(relay,host,0,'error');
  assert.deepEqual(one.sent.at(-1),{op:'error',index:0});
  request(relay,one,38146);
  const last=respond(relay,host,38146,254976);
  assert.deepEqual(one.sent.at(-1),last);
  respond(relay,two,1);
  assert.equal(two.code,1008);
  assert.equal(one.sent.length,3);
  request(relay,one,38147);
  assert.equal(one.code,1008);
});

test('cache stays bounded and replacing the host ends only that screening',()=>{
  const {relay,open}=fixture();
  const host=open('host'),one=open('one');
  for(let i=0;i<70;i++){
    request(relay,one,i);
    respond(relay,host,i,1);
  }
  assert.equal(relay.cache.size,64);
  request(relay,one,0);
  assert.equal(host.sent.length,71);
  const next=open('host');
  assert.equal(relay.cache.size,0);
  assert.equal(one.readyState,3);
  const guest=open('one');
  relay.close(host,1000);
  request(relay,guest,10);
  assert.deepEqual(next.sent,[{op:'read',index:10}]);
  guest.data.expires=Date.now()-1;
  request(relay,guest,11);
  assert.equal(guest.code,4001);
  assert.deepEqual(next.sent.at(-1),{op:'cancel',index:10});
});
