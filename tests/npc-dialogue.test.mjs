import test from 'node:test';
import assert from 'node:assert/strict';
import {stat} from 'node:fs/promises';
import {diningMenus} from '../public/cafe-menu.js';
import {npcLines,npcNames,npcTopics,speakerFor} from '../public/npc-lines.js';
import {createNpcDialogue} from '../public/npc-dialogue.js';

test('each menu item, greeting and conversation topic has a caption, a speaker and an audio clip',async()=>{
  for (const [venue,questions] of Object.entries(npcTopics)) {
    const lines = npcLines[venue];
    const required = ['hello','back','talk',...Object.keys(questions)];
    if (diningMenus[venue]) {
      required.push('waiting','ready','finished');
      for (const item of Object.keys(diningMenus[venue])) required.push('order-'+item,'serve-'+item);
    }
    for (const key of required) {
      assert.ok(lines[key]?.trim(),venue+' '+key);
      assert.ok(npcNames[speakerFor(venue,key)]);
      const file = new URL('../public/assets/npc/'+venue+'-'+key+'.mp3',import.meta.url);
      assert.ok((await stat(file)).size>1000,file.pathname);
    }
  }
});

test('leaving a venue discards even a clip already being decoded, and mute preserves captions',async t=>{
  const caption = {hidden:true,replaceChildren(label,words){ this.textContent=words; }};
  globalThis.document = {hidden:false,createElement:()=>({}),createTextNode:words=>words};
  globalThis.window = {};
  t.after(()=>{ delete globalThis.document; delete globalThis.window; });
  const request = t.mock.method(globalThis,'fetch',async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(1)}));
  const decoding = Promise.withResolvers();
  const ready = Promise.withResolvers();
  let starts = 0, speaker;
  const context = {
    state:'running',
    decodeAudioData(){ decoding.resolve(); return ready.promise; },
    createBufferSource(){ starts++; }
  };
  const voice = createNpcDialogue({caption,getContext:()=>context,animate:id=>{speaker=id;}});
  t.after(()=>voice.stop());
  voice.speak('cafe','hello');
  await decoding.promise;
  assert.equal(speaker,'cafe');
  voice.stop();
  ready.resolve({});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(starts,0);
  assert.equal(speaker,null);
  assert.ok(caption.hidden);

  voice.setEnabled(false);
  voice.speak('park','drums');
  assert.equal(caption.textContent,npcLines.park.drums);
  assert.equal(speaker,'drums');
  voice.setEnabled(true);
  voice.setVolume(0);
  voice.speak('restaurant','order-alfredo');
  assert.equal(caption.textContent,npcLines.restaurant['order-alfredo']);
  voice.setVolume(.3);
  voice.speak('restaurant','unknown');
  voice.speak('park','constructor');
  assert.equal(request.mock.callCount(),1);
});
