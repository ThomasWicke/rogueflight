// Gifts: the starting pick of a new run, the storm reward picker and the parts packs (shake, tear, reveal, fly to the tray).
import { drawPart } from '../art.js';
import { decalURL } from '../decals.js';
import { townOf } from '../fiction.js';
import { BOONS, boonDesc, openPack, partName, pickBoon, pickStart, rarePart } from '../sim.js';
import { $, ICON, R, buzz, persist, reduceMotion, sfx, sheet, tint, ui, veil } from './core.js';
import { renderHangar, setTab } from './hangar.js';
import { openLibrary } from './library.js';
import { modCard } from './shop.js';

/* ================= starting pick ================= */
// a new run starts with a free mod, one of three (rolled in sim.js rollStart and saved, so a reload shows the same three)
export function showStart(){
  const r=R();if(!r||!r.startOffer||!r.startOffer.length)return;
  // shown over the packs' backdrop, not the hangar, so the shop behind it stays a surprise (0.20, Thomas)
  $('pkLabel').textContent='Starting mod';$('pkDone').hidden=true;pkStage.className='pk-stage';pkStage.innerHTML='<div class="pk-rays"><i></i></div>';$('packs').classList.add('under');$('packs').hidden=false;
  sheet.className='sheet startsheet';
  sheet.innerHTML=`<span class="label">New run</span><h2>Starting mod</h2>
    <div class="offers">${r.startOffer.map((id,i)=>modCard(id,`<button class="buy take" type="button" data-i="${i}">Take</button>`,1)).join('')}</div>`;
  veil.hidden=false;
  sheet.onclick=e=>{const q=e.target.closest('[data-lib]');if(q){openLibrary(q.dataset.lib);return}
    const b=e.target.closest('.take');if(!b||!pickStart(r,+b.dataset.i))return;
    persist();sfx('gift');buzz(20);sheet.onclick=null;sheet.className='sheet';veil.hidden=true;$('packs').hidden=true;$('packs').classList.remove('under');setTab(ui.tab)};
}

/* ================= storm rewards ================= */
// after a cleared storm contract: pick 1 of 2 (rolled in sim and saved, so a reload shows the same pair)
export const BOON_ICON={slot:'+',coins:'¢',upgrade:'↑',drag:'≋',grav:'↥',fuel:'▮',thermal:'≈',pass:'_',loop:'∞',coin:'●',land:'⌒'};
export function showBoons(){
  const r=R();if(!r||!r.boonOffer)return;
  sheet.innerHTML=`<span class="label">Storm cleared</span><h2>Storm reward</h2>
    <div class="boons">${r.boonOffer.map((o,i)=>`<button class="boon" type="button" data-i="${i}" style="--i:${i}"><span class="bow" aria-hidden="true"></span><span class="bi" aria-hidden="true">${o.mod?`<img alt="" src="${decalURL(o.mod,64)}">`:BOON_ICON[o.id]||'★'}</span><b>${BOONS[o.id].name}</b><small>${tint(boonDesc(o))}</small></button>`).join('')}</div>`;
  veil.hidden=false;
  sheet.querySelectorAll('.boon').forEach(b=>b.onclick=()=>{
    if(!pickBoon(r,+b.dataset.i))return;persist();sfx('gift');buzz(20);
    b.classList.add('picked');sheet.querySelectorAll('.boon').forEach(x=>{if(x!==b)x.classList.add('gone')});
    setTimeout(()=>{veil.hidden=true;setTab(ui.tab)},reduceMotion()?0:420)});
}
/* ================= parts packs ================= */
// every contract starts with packs to open: the packets lie in a fanned bundle (up to four show); one tap shakes it, tears
// the top packet open and bursts the lot, and everything inside pops up at once; Continue goes to the hangar. 0.18: one
// packet at a time, each part flying down to a row of slots, with an Open all button; Thomas found it slow
export const BIG={};
export function bigIcon(t){if(!BIG[t]){const c=document.createElement('canvas');c.width=c.height=240;const g=c.getContext('2d');g.translate(120,120);g.scale(210,210);drawPart(g,t,.33,{frac:1,lw:.035});BIG[t]=c.toDataURL()}return BIG[t]}
export const isEngine=t=>t==='prop'||t==='rocket'||rarePart(t); // gold rays for engines and every rare part
// the packet is two copies of one face: the cap above a jagged tear line and the body below it, so it looks whole until torn
export const PW=178,PH=164,CAP=34,TEAR=3;
export const zig=(n,y0,y1)=>Array.from({length:n+1},(_,i)=>`${PW*i/n}px ${i%2?y1:y0}px`);
export const CLIP_CAP=`polygon(${[...zig(2,0,0),...zig(10,CAP,CAP+TEAR).reverse()].join(',')})`;
export const CLIP_BODY=`polygon(${[...zig(10,CAP,CAP+TEAR),...zig(2,PH,PH).reverse()].join(',')})`;
// a parcel in kraft paper tied with string, closed with a red wax seal stamped with the goat; a rare part comes in
// purple paper with brass corners (packs are rolled when granted, so the wrapping can show it)
export const SEAL='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 7.5C6.5 5 6.8 2.6 8.6 2.4c1 0 1.2 1.6 1.1 3.6M15.8 7.5c1.7-2.5 1.4-4.9-.4-5.1-1 0-1.2 1.6-1.1 3.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M4.6 9.6l3.5.7M19.4 9.6l-3.5.7" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/><path d="M7.8 8.3h8.4l-1 7.6c-.5 3.1-5.9 3.1-6.4 0z" fill="currentColor"/><path d="M10.4 18.6l1.6 3 1.6-3z" fill="currentColor"/></svg>';
export const FACE=rare=>`<div class="pk-face${rare?' rare':''}"><i class="pk-str v"></i><i class="pk-str h"></i><div class="pk-seal">${SEAL}</div><div class="pk-sheen"></div></div>`;
export const packLayers=rare=>`<div class="pk-layer pk-cap" style="clip-path:${CLIP_CAP};-webkit-clip-path:${CLIP_CAP}">${FACE(rare)}</div><div class="pk-layer pk-body" style="clip-path:${CLIP_BODY};-webkit-clip-path:${CLIP_BODY}">${FACE(rare)}</div>`;
export let PK=null;
export const pkStage=$('pkStage');
export const ms=t=>reduceMotion()?1:t;
export const anim=(el,kf,o)=>el.animate(kf,{fill:'both',...o,duration:ms(o.duration),delay:ms(o.delay||0)});
export function showPacks(){
  const r=R();if(PK||!r||!r.packs||!r.packs.length)return;
  PK={got:[],busy:false,state:'pack'};
  $('pkLabel').textContent=r.stage===0&&!r.log.length&&!r.endless?'Starting parts':`${r.packs.length>1?r.packs.length+' packs':'Pack'}, ${townOf(r.seed,r.stage).town}`;
  $('pkDone').hidden=true;$('packs').hidden=false;
  dealPack();
}
export function dealPack(){
  const P=R().packs;
  pkStage.className='pk-stage';
  pkStage.innerHTML=`<div class="pk-rays"><i></i></div><div class="pk-glow"></div>
    <div class="pk-pile">${P.slice(1,4).map(t=>`<div class="pk-back">${packLayers(rarePart(t))}</div>`).join('')}<button class="pack" type="button" aria-label="${P.length>1?'Open packs':rarePart(P[0])?'Open rare pack':'Open pack'}">${packLayers(rarePart(P[0]))}</button></div>
    <span class="pk-hint">TAP</span><div class="pk-flash"></div>`;
  anim(pkStage.querySelector('.pk-pile'),[{transform:'translateY(-40px) scale(.85)',opacity:0},{transform:'none',opacity:1}],{duration:300,easing:'cubic-bezier(.2,1.5,.4,1)'});
  PK.state='pack';
}
export function sparks(gold){
  const cols=gold?['#ffb020','#ffc23d','#fff1c2','#ff8a2a']:['#7fd3ff','#e9f1f7','#ffb020','#8fdcff'];
  for(let i=0;i<26;i++){const s=document.createElement('i');s.className='pk-spark';s.style.background=cols[i%cols.length];if(i%3===0)s.style.borderRadius='50%';
    pkStage.appendChild(s);const a=Math.random()*Math.PI*2,d=90+Math.random()*150,sz=.6+Math.random()*1.2;
    s.animate([{transform:`translate(0,0) scale(${sz})`,opacity:1},{transform:`translate(${Math.cos(a)*d}px,${Math.sin(a)*d+40}px) scale(0) rotate(${Math.random()*540}deg)`,opacity:0}],
      {duration:700+Math.random()*400,easing:'cubic-bezier(.1,.8,.3,1)',fill:'forwards'}).finished.then(()=>s.remove())}
}
export async function tearPack(){
  if(PK.busy)return;PK.busy=true;
  const q=s=>pkStage.querySelector(s), pack=q('.pack');
  pack.style.animation='none';q('.pk-hint').hidden=true;sfx('crateShake');
  if(!reduceMotion())await q('.pk-pile').animate([{transform:'none'},{transform:'rotate(-4deg) translateX(-4px)'},{transform:'rotate(5deg) translateX(4px)'},{transform:'rotate(-7deg) translateX(-5px) scale(1.04)'},
    {transform:'rotate(7deg) translateX(5px) scale(1.06)'},{transform:'scale(1.08)'}],{duration:340,easing:'ease-in'}).finished;
  // open everything in the bundle at once
  const r=R();while(r.packs.length)PK.got.push(openPack(r));persist();sfx('crateOpen');setTimeout(()=>sfx('reveal'),ms(200));
  const gold=PK.got.some(isEngine);pkStage.classList.toggle('gold',gold);
  try{navigator.vibrate&&navigator.vibrate([20,40,30])}catch(_){}
  anim(pack.querySelector('.pk-cap'),[{transform:'scale(1.08)',opacity:1},{transform:'translate(70px,-190px) rotate(42deg)',opacity:0}],{duration:520,easing:'cubic-bezier(.2,.7,.3,1)'});
  anim(pack.querySelector('.pk-body'),[{transform:'scale(1.08)',opacity:1},{transform:'translateY(230px) rotate(-8deg)',opacity:0}],{duration:460,delay:100,easing:'cubic-bezier(.5,0,.8,.4)'});
  pkStage.querySelectorAll('.pk-back').forEach((b,i)=>anim(b,[{opacity:1},{opacity:0,transform:`translate(${(i%2?1:-1)*(50+i*20)}px,${40+i*15}px) rotate(${(i%2?1:-1)*(16+i*6)}deg)`}],{duration:320}));
  q('.pk-flash').animate([{opacity:0},{opacity:.9,offset:.15},{opacity:0}],{duration:ms(480)});
  anim(q('.pk-rays'),[{opacity:0,transform:'scale(.3)'},{opacity:1,transform:'scale(1)'}],{duration:500,easing:'cubic-bezier(.2,1.2,.4,1)'});
  anim(q('.pk-glow'),[{opacity:0,transform:'scale(.4)'},{opacity:1,transform:'scale(1)'}],{duration:420});
  if(!reduceMotion())sparks(gold);
  await new Promise(res=>setTimeout(res,ms(220)));
  showHaul();PK.busy=false;
}
// what came out: one card per part (two tanks show two cards, side by side), popping up one after another, gold for
// engines and rare parts; then Continue
export function showHaul(){
  PK.state='done';
  const got=[...new Set(PK.got)].flatMap(t=>PK.got.filter(x=>x===t));
  const sum=document.createElement('div');sum.className='pk-sum'+(got.length===1?' one':'');
  sum.innerHTML=got.map(t=>`<div class="${isEngine(t)?'gold':''}"><img alt="" src="${bigIcon(t)}"><b>${partName(t)}</b></div>`).join('');
  pkStage.querySelector('.pk-pile')?.remove();pkStage.appendChild(sum);
  sum.querySelectorAll(':scope>div').forEach((el,i)=>anim(el,[{opacity:0,transform:'scale(.4) translateY(30px)'},{opacity:1,transform:'scale(1.12)',offset:.7},{opacity:1,transform:'none'}],{duration:360,delay:i*80,easing:'ease-out'}));
  $('pkDone').hidden=false;
}
pkStage.onclick=()=>{if(PK&&PK.state==='pack')tearPack()};
// after the packs, a new run's starting mod (it keeps the packs' backdrop), otherwise the hangar
$('pkDone').onclick=()=>{PK=null;const r=R();if(r&&r.startOffer&&r.startOffer.length){showStart();return}$('packs').hidden=true;renderHangar()};
