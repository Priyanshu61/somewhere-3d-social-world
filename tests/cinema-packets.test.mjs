import test from 'node:test';
import assert from 'node:assert/strict';
import {newRoomKey} from '../public/room-crypto.js';
import {movieCipher,blockBytes} from '../public/cinema-packets.js';

test('movie packets retain original bytes and reject tampering or reuse across rooms and movies',async()=>{
  const key=newRoomKey();
  const movie={id:crypto.randomUUID(),size:2*blockBytes+17};
  const host=await movieCipher(key,'room',movie);
  const guest=await movieCipher(key,'room',movie);
  const block=new Uint8Array(blockBytes).fill(13);
  const frame=await host.seal(1,block);
  assert.equal(new DataView(frame).getUint32(0),1);
  assert.equal(frame.byteLength,blockBytes+32);
  assert.deepEqual(await guest.open(frame),block);
  assert.notDeepEqual(new Uint8Array(frame,4,12),new Uint8Array(await host.seal(1,block),4,12));
  for(const [secret,room,file] of [[newRoomKey(),'room',movie],[key,'other',movie],
    [key,'room',{...movie,id:crypto.randomUUID()}],[key,'room',{...movie,size:movie.size+1}]]) {
    const other=await movieCipher(secret,room,file);
    await assert.rejects(other.open(frame));
  }
  const changed=frame.slice(0);
  new DataView(changed).setUint32(0,0);
  await assert.rejects(guest.open(changed));
  new Uint8Array(frame)[20]^=1;
  await assert.rejects(guest.open(frame));
  await assert.rejects(guest.open(frame.slice(0,-1)));
  await assert.rejects(host.seal(3,block));
  await assert.rejects(host.seal(2,block));
});

test('10 GB boundary uses the last partial movie block without wrapping offsets',async()=>{
  const movie={id:crypto.randomUUID(),size:10_000_000_000};
  const cipher=await movieCipher(newRoomKey(),'cinema',movie);
  const index=Math.floor(movie.size/blockBytes);
  const tail=new Uint8Array(movie.size%blockBytes).fill(53);
  assert.equal(index,38146);
  const packet=await cipher.seal(index,tail);
  assert.equal(new DataView(packet).getUint32(0),index);
  assert.deepEqual(await cipher.open(packet),tail);
  await assert.rejects(cipher.seal(index+1,tail));
});
