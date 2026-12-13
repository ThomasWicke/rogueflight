// The mods library drawer: every mod with its values per level, plus the tricks the score mods refer to.
import { MODS, RARITY, SKILL, modLevels, modSkill, modUnlocked } from '../sim.js';
import { $, DECAL, ICON, cb, cm, metaOf, save, tint, ui } from './core.js';

/* ================= mods library ================= */
// every mod with its values at each level and one plain line on how to trigger it, plus the tricks the score mods refer to
// value: "+0.5×" adds to the multiplier (teal), "+200 to +1,000" is landing bonus points (brass)
export const TRICKS=[['Loop','A full circle in the air (hold UP over the top). Repeats pay less.','+0.5×'],['Low pass','Fast below 4 m for a second, then up above 8 m. Repeats pay less.','+0.25×'],
  ['Thermal','Fly through a rising air column. Repeats pay less.','+0.1×'],['Coin','Fly through a gold coin.','+0.05×'],['Touchdown','Land and roll to a stop.','+0.5×'],
  ['Altitude','Reach 100, 250, 500, 750, 1,000 m … Land to keep it.','+200 to +1,000'],
  ['Distance','Pass 500, 1,250, 2,500, 3,750, 5,000 m … Land to keep it.','+200 to +1,000'],['Redline','Reach 500 km/h.','+1×'],['Cloud nine','Climb to 5 km.','+2×']];
export const lib=$('library');let libTag='All';
export function descAll(id){const M=MODS[id],j=a=>a.map(x=>String(Math.round(x*100)/100)).join(' / ');
  return M.d.replace('{v%}',M.v?M.v.map(x=>Math.round(x*100)).join(' / ')+'%':'').replace('{v}',M.v?j(M.v):'').replace('{w}',M.w?j(M.w):'')}
export function renderLibrary(focus){
  // a run judges locks by the skills it started with (sim.js runUnlocks), like its shop
  const r=save[ui.slot],lv=r?modLevels(r):{},meta=r?(r.skills?{skills:r.skills}:metaOf(r)):save.meta;
  const tags=['All',...new Set(Object.values(MODS).map(M=>M.tag))];
  const ids=Object.keys(MODS).filter(id=>libTag==='All'||MODS[id].tag===libTag);
  $('libBody').innerHTML=`<div class="libtags seg">${tags.map(t=>`<button type="button" data-t="${t}" aria-pressed="${t===libTag}">${t}</button>`).join('')}</div>
    <p class="hint libnote">Numbers show levels 1 / 2 / 3.</p>
    ${libTag==='All'||libTag==='Score'?`<details class="card tricks"><summary class="label">Tricks</summary><dl>${TRICKS.map(([n,d,v])=>`<dt>${n} ${v.endsWith('×')?cm(v):cb(v)}</dt><dd>${d}</dd>`).join('')}</dl></details>`:''}
    <div class="libmods">${ids.map(id=>{const M=MODS[id],L=lv[id],locked=!modUnlocked(id,meta);
      return `<div class="libmod ${M.r}${id===focus?' focus':''}" id="lib-${id}"><img class="decal" alt="" src="${DECAL?DECAL(id,96,L||1):ICON.wing}">
        <div><span class="rar r-${M.r}">${RARITY[M.r].name}, ${M.tag}${L?`, <b class="own">yours at Lv ${L}</b>`:''}</span><h3>${M.name}</h3>
        <p class="eff">${tint(descAll(id))}</p><p class="how">${M.how}</p>${locked?`<p class="lock">${(save.meta.skills||{})[modSkill(id)]?'From your next run':`Needs the skill ${SKILL[modSkill(id)].name}`}</p>`:''}</div></div>`}).join('')}</div>`;
  const box=$('libBody');box.scrollTop=0;requestAnimationFrame(moreCue);if(focus){const el=$('lib-'+focus);if(el)requestAnimationFrame(()=>{box.scrollTop=el.offsetTop-box.offsetTop-box.clientHeight/2+el.offsetHeight/2})}
}
export function openLibrary(focus){
  if(focus)libTag='All';renderLibrary(focus);
  lib.hidden=false;requestAnimationFrame(()=>{lib.classList.add('open');moreCue()});
}
// a bobbing arrow at the bottom while there is more below (0.20, Thomas); it goes once the end is in view, a tap scrolls a page
const moreCue=()=>{const b=$('libBody');$('libMore').hidden=b.scrollTop+b.clientHeight>=b.scrollHeight-8};
$('libBody').addEventListener('scroll',moreCue,{passive:true});
$('libMore').onclick=()=>{const b=$('libBody');b.scrollBy({top:b.clientHeight*.8,behavior:'smooth'})};
export function closeLibrary(){lib.classList.remove('open');setTimeout(()=>{lib.hidden=true},260)}
$('libX').onclick=$('libScrim').onclick=closeLibrary;
$('libBody').onclick=e=>{const b=e.target.closest('.libtags button');if(b){libTag=b.dataset.t;renderLibrary()}};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!lib.hidden)closeLibrary()});
