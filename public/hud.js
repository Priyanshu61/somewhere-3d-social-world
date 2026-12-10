import {customize,previewAvatar,setMood,leaveSeat} from './world-v3.js';
const $=s=>document.querySelector(s),storage='somewhere-hud-v1';const defaults={map:true,chat:false,player:false,travel:true,profile:true,hints:true,title:true};let saved={};try{saved=JSON.parse(localStorage.getItem(storage))||{}}catch{}const state={...defaults};for(const k of Object.keys(defaults))if(typeof saved[k]==='boolean')state[k]=saved[k];state.player=false;let focus=false;
const panels={map:$('.mapcard'),chat:$('.chatpanel'),player:$('.playerbar'),travel:$('.travel'),profile:$('.worldfoot'),hints:$('.scenehint'),title:$('.worldtitle')};
function persist(){localStorage.setItem(storage,JSON.stringify(state))}function render(){document.body.classList.remove('chat-hidden');document.body.classList.toggle('focus-world',focus);for(const[k,el]of Object.entries(panels)){el.hidden=focus||!state[k];const input=$('[data-panel-setting="'+k+'"]');if(input)input.checked=state[k]}$('#interaction').hidden=focus||!state.hints;for(const[id,k]of [['maptoggle','map'],['chattoggle','chat'],['playertoggle','player']])$('#'+id).setAttribute('aria-expanded',String(!focus&&state[k]));$('#focustoggle').textContent=focus?'Restore panels':'Focus mode';$('#focustoggle').setAttribute('aria-pressed',String(focus));$('#featuretoggle').textContent=focus?'☰ Show features':'◉ Hide features';$('#featuretoggle').setAttribute('aria-expanded',String(!focus))}
export function setPanel(k,v){if(!(k in state))return;state[k]=v;if(v)focus=false;render();persist()}export function togglePanel(k){setPanel(k,focus||!state[k])}function focusToggle(){focus=!focus;$('#activity').hidden=true;render()}export function showPlayer(){setPanel('player',true)}
document.querySelectorAll('[data-panel-setting]').forEach(i=>i.onchange=()=>setPanel(i.dataset.panelSetting,i.checked));document.querySelectorAll('[data-close-panel]').forEach(b=>b.onclick=()=>setPanel(b.dataset.closePanel,false));$('#featuretoggle').onclick=()=>{focusToggle();document.activeElement?.blur()};$('#leave-seat').onclick=()=>{$('#settings').close();leaveSeat()};$('#mood').onchange=e=>{setMood(e.target.value);localStorage.setItem('somewhere-mood',e.target.value)};const mood=localStorage.getItem('somewhere-mood')||'sunny';if(['sunny','golden','evening'].includes(mood)){$('#mood').value=mood;setMood(mood)};$('#focustoggle').onclick=()=>{focusToggle();$('#settings').close()};$('#mapexpand').onclick=()=>document.body.classList.toggle('map-expanded');$('#settingsbutton').onclick=()=>$('#settings').showModal();$('#closesettings').onclick=()=>$('#settings').close();$('#settings').addEventListener('cancel',e=>{e.preventDefault();$('#settings').close()});$('#resetlayout').onclick=()=>{for(const el of [panels.chat,panels.player]){el.style.left=el.style.top=el.style.right=el.style.bottom='';localStorage.removeItem('position-'+el.id)}Object.assign(state,defaults);focus=false;render();persist()};window.addEventListener('panel-toggle',e=>togglePanel(e.detail));window.addEventListener('media-selected',showPlayer);window.addEventListener('keydown',e=>{if(e.key==='Escape'){if(document.querySelector('dialog[open]'))return;if(document.body.classList.contains('cinema-expanded')){window.dispatchEvent(new Event('cinema-exit'));return;}if(!$('#activity').hidden){$('#activity').hidden=true;return}focusToggle();document.activeElement?.blur()}else if(e.key.toLowerCase()==='m'&&!e.repeat&&!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)&&!$('#settings').open){e.preventDefault();togglePanel('map')}});
function draggable(el,handle){let drag;function clamp(x,y){return{x:Math.min(Math.max(8,x),Math.max(8,innerWidth-el.offsetWidth-8)),y:Math.min(Math.max(8,y),Math.max(8,innerHeight-el.offsetHeight-8))}}function place(x,y){const p=clamp(x,y);Object.assign(el.style,{left:p.x+'px',top:p.y+'px',right:'auto',bottom:'auto'});return p}try{const p=JSON.parse(localStorage.getItem('position-'+el.id));if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y)){const was=el.hidden;el.hidden=false;place(p.x,p.y);el.hidden=was}}catch{}handle.onpointerdown=e=>{if(e.target.closest('button,input,a,select'))return;const r=el.getBoundingClientRect();drag={dx:e.clientX-r.left,dy:e.clientY-r.top};handle.setPointerCapture(e.pointerId);e.preventDefault()};handle.onpointermove=e=>{if(drag)place(e.clientX-drag.dx,e.clientY-drag.dy)};handle.onpointerup=handle.onpointercancel=()=>{if(!drag)return;drag=null;const r=el.getBoundingClientRect();localStorage.setItem('position-'+el.id,JSON.stringify({x:r.left,y:r.top}))};window.addEventListener('resize',()=>{if(el.style.left){const was=el.hidden;el.hidden=false;place(parseFloat(el.style.left),parseFloat(el.style.top));el.hidden=was}})}
render();
draggable(panels.chat,$('.chathead'));
draggable(panels.player,$('.playerhead'));

const defaultLook={
  preset:'man', body:'average', skin:'warm', hair:'swept', hairColor:'natural',
  top:'casual', outfit:'coral', pants:'denim', shoes:'sneakers'
};
const lookInputs=Object.fromEntries(Object.keys(defaultLook).map(key=>[key,$('#look-'+key)]));
const lookStatus=$('#look-status');
let appearance={...defaultLook}, lookChange=0;

function readLook(saved) {
  const look={...defaultLook};
  for (const [key,input] of Object.entries(lookInputs)) {
    if ([...input.options].some(option=>option.value===saved[key])) look[key]=saved[key];
  }
  if (!saved.preset && (saved.outfit || saved.skin || saved.hair)) look.preset='classic';
  return look;
}

function applyLook() {
  for (const [key,input] of Object.entries(lookInputs)) input.value=appearance[key];
  const applied=customize(appearance);
  if (!applied) return;
  const change=++lookChange;
  lookStatus.textContent='Loading character…';
  lookStatus.hidden=appearance.preset==='classic';
  Promise.resolve(applied).catch(()=>false).then(ready=>{
    if (change!==lookChange) return;
    lookStatus.hidden=ready;
    lookStatus.textContent=ready?'':'The model could not load. Choose Classic, then try again.';
  });
}

function storeLook() {
  try { localStorage.setItem('somewhere-look',JSON.stringify(appearance)); } catch {}
}

try {
  appearance=readLook(JSON.parse(localStorage.getItem('somewhere-look')) || {});
} catch {}
for (const [key,input] of Object.entries(lookInputs)) {
  input.onchange=()=>{
    appearance[key]=input.value;
    applyLook();
    storeLook();
    window.dispatchEvent(new CustomEvent('avatar-change',{detail:{...appearance}}));
  };
}
applyLook();
$('#previewavatar').onclick=()=>{$('#settings').close();previewAvatar()};
window.somewhereHUD=()=>({panels:{...state},focus,appearance:{...appearance}});
window.addEventListener('account-ready',e=>{
  const saved=e.detail.avatar;
  if (!saved || !Object.keys(saved).length) return;
  appearance=readLook(saved);
  storeLook();
  applyLook();
});
