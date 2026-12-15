import {DurableObject} from 'cloudflare:workers';
import {CinemaRelay} from './cinema-relay.js';
const random=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const fail=(status,message)=>{throw Object.assign(Error(message),{status})};
const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',...headers}});
const avatarChoices={
 preset:['man','woman','classic'],body:['slim','average','broad'],
 skin:['light','warm','deep'],hair:['swept','curly','bun'],hairColor:['natural','black','brown','blond','auburn'],
 top:['casual','jacket','formal'],outfit:['coral','teal','violet','gold'],
 pants:['denim','tailored','light'],shoes:['sneakers','boots','dress']
};
export default {async fetch(request,env){const url=new URL(request.url);if(url.pathname==='/health')return json({ok:true});if(url.pathname.startsWith('/api/')||url.pathname==='/socket')return env.HUB.get(env.HUB.idFromName('guest-world-v1')).fetch(request);return env.ASSETS.fetch(request)}};
export class GuestHub extends DurableObject {
 constructor(ctx,env){super(ctx,env);this.ctx=ctx;this.sql=ctx.storage.sql;this.cinema=new CinemaRelay(ctx);this.sql.exec('CREATE TABLE IF NOT EXISTS guests(session TEXT PRIMARY KEY,id TEXT UNIQUE,data TEXT,expires INTEGER); CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,data TEXT,updated INTEGER); CREATE TABLE IF NOT EXISTS limits(key TEXT PRIMARY KEY,n INTEGER,until INTEGER);');}
 get(sql,...args){return this.sql.exec(sql,...args).toArray()[0]}
 limit(key,max,ms){const now=Date.now();let v=this.get('SELECT n,until FROM limits WHERE key=?',key);if(!v||v.until<now)v={n:0,until:now+ms};if(v.n>=max)fail(429,'Please slow down and try again shortly');this.sql.exec('INSERT OR REPLACE INTO limits VALUES(?,?,?)',key,v.n+1,v.until)}
 room(id){const row=this.get('SELECT data FROM rooms WHERE id=?',id);if(!row)fail(404,'Room unavailable');return JSON.parse(row.data)}
 save(room){this.sql.exec('INSERT OR REPLACE INTO rooms VALUES(?,?,?)',room.id,JSON.stringify(room),Date.now())}
 state(room){const online=new Set(this.ctx.getWebSockets(room.id).filter(s=>s.readyState===1).map(s=>s.deserializeAttachment().uid));const{invite,...safe}=room;return {...safe,serverTime:Date.now(),members:room.members.map(m=>({...m,online:online.has(m.id)}))}}
 notify(room){const text=JSON.stringify({type:'roster',room:this.state(room)});for(const ws of this.ctx.getWebSockets(room.id))try{ws.send(text)}catch{}}
 async fetch(req){try{
  const url=new URL(req.url),path=url.pathname,ip=req.headers.get('CF-Connecting-IP')||'local';this.limit('api:'+ip,500,60000);
  if((req.method!=='GET'||path==='/socket'||path==='/api/cinema')&&req.headers.get('Origin')!==url.origin)fail(403,'Origin not allowed');
  let b={};if(req.method!=='GET'){if(!req.headers.get('Content-Type')?.startsWith('application/json'))fail(415,'JSON required');const reader=req.body?.getReader();if(reader){let size=0,parts=[];while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>16384){await reader.cancel();fail(413,'Request too large')}parts.push(value)}const bytes=new Uint8Array(size);let pos=0;for(const part of parts){bytes.set(part,pos);pos+=part.length}try{b=JSON.parse(new TextDecoder().decode(bytes))}catch{fail(400,'Invalid JSON')}}if(!b||typeof b!=='object'||Array.isArray(b))fail(400,'Invalid request')}
  const raw=req.headers.get('Cookie')?.match(/(?:^|;\s*)somewhere_guest=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1],session=raw?await hash(raw):'',g=session?this.get('SELECT * FROM guests WHERE session=? AND expires>?',session,Date.now()):null;
  const secure=url.protocol==='https:'?'; Secure':'';
  if(path==='/api/auth/guest'&&req.method==='POST'){
   if(g)return json({user:JSON.parse(g.data)});this.limit('new:'+ip,20,3600000);const name=String(b.name||'').trim();if(!name||name.length>30)fail(400,'Choose a nickname of 1–30 characters');const token=random(),id=crypto.randomUUID(),user={id,name,username:'guest_'+id.slice(0,8),avatar:{}};this.sql.exec('INSERT INTO guests VALUES(?,?,?,?)',await hash(token),id,JSON.stringify(user),Date.now()+7*86400000);if(!await this.ctx.storage.getAlarm())await this.ctx.storage.setAlarm(Date.now()+86400000);return json({user},201,{'Set-Cookie':`somewhere_guest=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure}`});
  }
  if(!g)fail(401,'Choose a nickname to enter');const user=JSON.parse(g.data);
  if(path==='/api/me'&&req.method==='GET'){const rooms=this.sql.exec('SELECT data FROM rooms ORDER BY updated DESC LIMIT 1000').toArray().map(r=>JSON.parse(r.data)).filter(r=>r.members.some(m=>m.id===user.id&&m.state==='approved')).slice(0,10).map(r=>({id:r.id,name:r.name,locked:r.locked}));return json({user,rooms})}
  if(path==='/api/me'&&req.method==='PUT'){
   const avatar={};
   for(const [key,choices] of Object.entries(avatarChoices)){
    const value=b.avatar?.[key];
    if(choices.includes(value)) avatar[key]=value;
    else if(choices.includes(user.avatar?.[key])) avatar[key]=user.avatar[key];
   }
   user.avatar=avatar;
   this.sql.exec('UPDATE guests SET data=? WHERE session=?',JSON.stringify(user),session);
   return json({ok:true});
  }
  if(path==='/api/auth/logout'&&req.method==='POST'){this.sql.exec('DELETE FROM guests WHERE session=?',session);for(const ws of this.ctx.getWebSockets())if(ws.deserializeAttachment().uid===user.id)this.cinema.close(ws,4001,'Guest session ended');return json({ok:true},200,{'Set-Cookie':`somewhere_guest=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`})}
  if(path==='/api/rooms'&&req.method==='POST'){this.limit('rooms:'+user.id,10,3600000);const invite=random(),digest=await hash(invite),room={id:crypto.randomUUID(),hostId:user.id,name:String(b.name||'Our little world').slice(0,60),invite:digest,inviteExpiresAt:Date.now()+600000,locked:false,closed:false,capacity:10,members:[{id:user.id,name:user.name,username:user.username,state:'approved'}]};this.save(room);return json({room:this.state(room),invite},201)}
  if(path==='/socket'||path==='/api/cinema'){
   if(req.method!=='GET'||req.headers.get('Upgrade')?.toLowerCase()!=='websocket')fail(426,'WebSocket required');const room=this.room(url.searchParams.get('room'));if(!room.members.some(m=>m.id===user.id&&m.state==='approved'))fail(403,'Host approval required');
   if(path==='/api/cinema'){
    const webSocket=this.cinema.open(room,user.id,url.searchParams.get('movie'));
    return new Response(null,{status:101,webSocket});
   }
   for(const old of this.ctx.getWebSockets(room.id))if(old.deserializeAttachment().uid===user.id)this.cinema.close(old,4001,'Opened in another tab');const pair=new WebSocketPair();this.ctx.acceptWebSocket(pair[1],[room.id]);pair[1].serializeAttachment({uid:user.id,room:room.id,link:crypto.randomUUID(),expires:g.expires,count:0,window:Date.now()});this.notify(room);return new Response(null,{status:101,webSocket:pair[0]});
  }
  const match=path.match(/^\/api\/rooms\/([a-z0-9-]{36})(?:\/(join|approve|reject|lock|close))?$/);if(!match)fail(404,'Not found');const[,id,action]=match;
  // Hash before reading the room: admission mutations below do not yield.
  const digest=action==='join'?await hash(String(b.invite||'')):null,room=this.room(id);let member=room.members.find(m=>m.id===user.id);
  if(action==='join'&&req.method==='POST'){
   if(member?.state==='approved')return json({room:this.state(room),state:'approved'});if(room.locked||room.inviteExpiresAt<=Date.now())fail(410,'Invitation expired or room locked');if(digest!==room.invite)fail(403,'Invalid invitation');if(member?.state==='rejected')fail(403,'Request declined');if(room.members.filter(m=>m.state==='approved').length>=10)fail(409,'Room is full');if(!member){if(room.members.length>=30)fail(429,'Too many requests');member={id:user.id,name:user.name,username:user.username,state:'pending'};room.members.push(member);this.save(room);this.notify(room)}return json({room:this.state(room),state:member.state});
  }
  if(!member)fail(403,'Not a member');if(!action&&req.method==='GET')return json({room:this.state(room),state:member.state});if(req.method!=='POST')fail(405,'Method not allowed');if(room.hostId!==user.id)fail(403,'Only the host can do that');
  if(action==='lock'){room.locked=true;room.invite='';room.members.forEach(m=>{if(m.state==='pending')m.state='rejected'})}
  else if(action==='approve'||action==='reject'){if(room.locked||room.inviteExpiresAt<=Date.now())fail(410,'Joining is closed');const target=room.members.find(m=>m.id===b.userId&&m.state==='pending');if(!target)fail(409,'Request no longer pending');if(action==='approve'&&room.members.filter(m=>m.state==='approved').length>=10)fail(409,'Room is full');target.state=action==='approve'?'approved':'rejected'}
  else if(action==='close'){room.closed=true;for(const ws of this.ctx.getWebSockets(id))this.cinema.close(ws,4004,'Room closed');this.sql.exec('DELETE FROM rooms WHERE id=?',id);return json({room:this.state(room)})}else fail(404,'Not found');this.save(room);this.notify(room);return json({room:this.state(room)});
 }catch(e){return json({error:e.status?e.message:'Service unavailable; try again shortly'},e.status||503)}}
 webSocketMessage(ws,message){
  try {
   if(ws.readyState!==1)return;
   const a=ws.deserializeAttachment();
   if(a.movie)return this.cinema.message(ws,a,message);
   if(a.expires<=Date.now())return this.cinema.close(ws,4001,'Guest session expired');
   if(typeof message!=='string'||message.length>32768)return this.cinema.close(ws,1009,'Packet too large');
   if(Date.now()-a.window>1000){a.count=0;a.window=Date.now()}
   if(++a.count>45)return this.cinema.close(ws,4008,'Too many updates');
   ws.serializeAttachment(a);
   let d;
   try{d=JSON.parse(message)}catch{return}
   if(!d||d.type!=='sealed'||!(/^[A-Za-z0-9_-]{16}$/).test(d.iv)||typeof d.cipher!=='string'||d.cipher.length>24000||!(/^[A-Za-z0-9_-]+$/).test(d.cipher))return;
   const packet=JSON.stringify({type:'sealed',from:a.uid,iv:d.iv,cipher:d.cipher});
   for(const other of this.ctx.getWebSockets(a.room))if(other!==ws&&other.readyState===1)try{
    if(other.deserializeAttachment().expires<=Date.now())this.cinema.close(other,4001,'Guest session expired');
    else other.send(packet);
   }catch{this.cinema.close(other,1011,'Connection interrupted')}
  }catch{this.cinema.close(ws,1011,'Connection interrupted')}
 }
 webSocketClose(ws,code,reason){
  const state=ws.deserializeAttachment();
  this.cinema.close(ws,code,reason);
  if(state && !state.movie)try{this.notify(this.room(state.room))}catch{}
 }
 webSocketError(ws){this.cinema.close(ws,1011,'Connection interrupted')}
 async alarm(){this.sql.exec('DELETE FROM limits WHERE until<?',Date.now());this.sql.exec('DELETE FROM guests WHERE expires<?',Date.now());for(const row of this.sql.exec('SELECT id FROM rooms WHERE updated<?',Date.now()-7*86400000).toArray())if(!this.ctx.getWebSockets(row.id).length)this.sql.exec('DELETE FROM rooms WHERE id=?',row.id);await this.ctx.storage.setAlarm(Date.now()+86400000)}
}
