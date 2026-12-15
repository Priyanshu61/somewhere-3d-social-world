import test from 'node:test';
import assert from 'node:assert/strict';
import {openMovieRoute,warmRelay} from '../public/cinema-route.js';

const deferred=()=>Promise.withResolvers();
const tick=()=>new Promise(resolve=>setImmediate(resolve));

function harness(t) {
  t.mock.timers.enable({apis:['setTimeout']});
  const stop=new AbortController();
  const reads=new Map(), requests=[], routes=[];
  const directReady=deferred();
  const direct={
    read:async (a,b)=>{requests.push([a,b]);return 'direct';},
    close:t.mock.fn()
  };
  const relay=warmRelay(async()=>({
    read:(a,b,cancel)=>{
      const job=deferred();
      reads.set(a,job);
      cancel.addEventListener('abort',()=>job.reject(cancel.reason),{once:true});
      return job.promise;
    },
    close:()=>{for (const job of reads.values()) job.reject(Error('closed')); }
  }));
  const connectDirect=t.mock.fn(()=>directReady.promise);
  const opts={relay,connectDirect,signal:stop.signal,slowMs:1500,onRoute:r=>routes.push(r)};
  return {stop,reads,requests,routes,directReady,direct,opts};
}

test('a busy relay stays in use when queued reads exceed the idle timeout',async t=>{
  const {stop,reads,routes,opts}=harness(t);
  const read=await openMovieRoute(opts);
  const jobs=Array.from({length:8},(_,i)=>read(i,i+1,stop.signal));
  for (let i=0;i<jobs.length;i++) {
    t.mock.timers.tick(1000);
    reads.get(i).resolve(i);
    assert.equal(await jobs[i],i);
  }
  t.mock.timers.tick(10_000);
  assert.equal(opts.connectDirect.mock.callCount(),0);
  assert.deepEqual(routes,['Room relay']);
  stop.abort();
});

test('stalled reads switch together, preserving offsets and skipping cancelled blocks',async t=>{
  const {stop,requests,routes,directReady,direct,opts}=harness(t);
  const read=await openMovieRoute(opts);
  const cancel=new AbortController();
  const obsolete=read(0,10,cancel.signal);
  cancel.abort();
  await assert.rejects(obsolete,{name:'AbortError'});
  const jobs=[read(10,20,stop.signal),read(20,30,stop.signal)];
  t.mock.timers.tick(1500);
  directReady.resolve(direct);
  assert.deepEqual(await Promise.all(jobs),['direct','direct']);
  assert.deepEqual(requests,[[10,20],[20,30]]);
  assert.deepEqual(routes,['Room relay','Direct']);
  assert.equal(opts.connectDirect.mock.callCount(),1);
  stop.abort();
});

test('a slow relay handshake can finish via a direct connection without waiting for a timeout',async t=>{
  const {stop,directReady,direct,opts,routes}=harness(t);
  const relay=warmRelay(signal=>new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  }));
  const starting=openMovieRoute({...opts,relay});
  t.mock.timers.tick(1500);
  directReady.resolve(direct);
  const read=await starting;
  assert.equal(await read(12,14,stop.signal),'direct');
  assert.deepEqual(routes,['Direct']);
  stop.abort();
});

test('an unavailable direct path does not interrupt the original relay',async t=>{
  const {stop,reads,routes,directReady,opts}=harness(t);
  const read=await openMovieRoute(opts);
  const slow=read(0,1,stop.signal);
  t.mock.timers.tick(1500);
  directReady.reject(Error('direct connection unavailable'));
  await tick();
  reads.get(0).resolve('relay');
  assert.equal(await slow,'relay');
  assert.deepEqual(routes,['Room relay']);
  stop.abort();
});

test('the relay can recover while the alternate route is still negotiating',async t=>{
  const {stop,reads,routes,directReady,direct,opts}=harness(t);
  const read=await openMovieRoute(opts);
  const jobs=[0,1,2,3].map(i=>read(i,i+1,stop.signal));
  t.mock.timers.tick(1500);
  for (const i of [0,1,2]) reads.get(i).resolve(i);
  await Promise.all(jobs.slice(0,3));
  directReady.resolve(direct);
  await tick();
  assert.equal(direct.close.mock.callCount(),1);
  reads.get(3).resolve(3);
  assert.equal(await jobs[3],3);
  assert.deepEqual(routes,['Room relay']);
  stop.abort();
});
