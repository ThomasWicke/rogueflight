// Skills (0.21): the skill tree sheet, opened from the home screen. The tree, the points and what every skill does live in
// sim.js (SKILL_BRANCHES, skillPoints, buySkill); this only draws it. Four columns, each bought top down; tap a skill to see
// it, buy it with the price tag. A run keeps the skills it started with, so buying mid-run counts from the next run.
import { SKILL, SKILL_BRANCHES, buySkill, canSkill, resetSkills, skillLeft, skillPoints } from '../sim.js';
import { $, DECAL, ICON, buzz, persist, save, sfx, sheet, veil } from './core.js';
import { renderTitle } from './title.js';

// what each skill shows: a mod's decal, a part's icon or a short sign
const ART={mods1:'d:afterburner',mods2:'d:solar',mods3:'d:logbook',slot6:'6',nose:'p:nose',joint:'p:joint',banner:'p:banner',packs2:'×2',
  pick4:'4',pickU:'U',pickR:'R',pack5:'+1',coins3:'c',reroll1:'↻',rare2:'p:wing+',mods4:'4'};
const art=id=>{const a=ART[id]||'?';
  if(a.startsWith('d:'))return DECAL?`<img alt="" src="${DECAL(a.slice(2),64,1)}">`:'<b class="skg">★</b>';
  if(a.startsWith('p:'))return `<img alt="" src="${ICON[a.slice(2)]}">`;
  if(a==='c')return '<b class="skg skcoin"><i class="cn"></i>+3</b>'; // stacked: side by side it is wider than the tile
  return `<b class="skg">${a}</b>`};
const pts=n=>`${n} point${n===1?'':'s'}`;
const state=(m,id)=>{const sk=m.skills||{},n=SKILL[id];return sk[id]?'owned':canSkill(m,id)?'ready':!n.prev||sk[n.prev]?'next':'locked'};
// the Skills card's small picture of the tree: each branch's name over one square per skill, filled when owned
export const skillMini=m=>`<div class="skmini" aria-hidden="true">${SKILL_BRANCHES.map(b=>`<span><b>${b.name}</b><span>${b.nodes.map(n=>`<i${(m.skills||{})[n.id]?' class="on"':''}></i>`).join('')}</span></span>`).join('')}</div>`;
export const skillsSpendable=()=>Object.keys(SKILL).some(id=>canSkill(save.meta,id));
// the points a finished run earned (run over and run won sheets): pts0 is what the profile had when it started
export const runPoints=r=>r&&r.pts0!=null?Math.max(0,skillPoints(save.meta)-r.pts0):0;

let sel=null,armReset=0;
export function showSkills(){
  const m=save.meta,sk=m.skills||{},ids=Object.keys(SKILL);
  // opens on something worth looking at: what you can buy now, else the next thing to save for
  if(!sel||!SKILL[sel])sel=ids.find(id=>state(m,id)==='ready')||ids.find(id=>state(m,id)==='next')||ids[0];
  const cols=SKILL_BRANCHES.map(b=>`<div class="skcol"><span class="skbr">${b.name}</span>${b.nodes.map(n=>{const st=state(m,n.id);
    return `<button type="button" class="sknode ${st}${sel===n.id?' sel':''}" data-id="${n.id}" aria-label="${n.name}">${art(n.id)}<i class="skcost">${st==='owned'?'✓':n.cost}</i></button>`}).join('')}</div>`).join('');
  const n=SKILL[sel],st=state(m,sel),run=!!save.run;
  const act=st==='owned'?`<span class="skown">✓ Owned</span>`
    :st==='ready'?`<button class="buy" id="skBuy" type="button"><i class="skstar">★</i>${n.cost}</button>${run?'<span class="hint">From the next run</span>':''}`
    :st==='next'?`<span class="hint">Needs ${pts(n.cost)}${skillPoints(m)?'':'. Points come from the first clears of contracts 2, 4 and 6, and from wins'}</span>`:`<span class="hint">After ${SKILL[n.prev].name}</span>`;
  const bought=Object.values(sk).some(v=>v===1);
  sheet.className='sheet skillsheet';
  sheet.innerHTML=`<div class="hhead"><span class="label">Skills</span><span class="skpts"><i class="skstar">★</i>${pts(skillLeft(m))}</span>
      ${bought?`<button class="textlink${armReset>Date.now()?' armed':''}" id="skReset" type="button">${armReset>Date.now()?'Tap again':'Reset'}</button>`:''}<button class="big ui" id="skDone" type="button">Done</button></div>
    <div class="skbody"><div class="sktree">${cols}</div>
      <div class="skinfo"><b class="skname">${n.name}</b><span class="skd">${n.d}</span><div class="skact">${act}</div></div></div>`;
  veil.hidden=false;
  sheet.querySelectorAll('.sknode').forEach(b=>b.onclick=()=>{sel=b.dataset.id;armReset=0;sfx('tap');showSkills()});
  // handlers read save.meta when tapped: a cloud save arriving while the sheet is open replaces it
  const buy=$('skBuy');if(buy)buy.onclick=()=>{if(buySkill(save.meta,sel)){sfx('stamp');buzz(15);persist();const was=n.id,col=SKILL_BRANCHES.find(b=>b.id===n.branch).nodes;
    sel=(col[col.findIndex(c=>c.id===was)+1]||{}).id||null;showSkills(); // then shows the next one down the same column
    const el=sheet.querySelector(`.sknode[data-id="${was}"]`);if(el)el.classList.add('just')}else sfx('error')};
  // a reset gives every point back; it takes a second tap so a stray one costs nothing
  const rs=$('skReset');if(rs)rs.onclick=()=>{if(armReset>Date.now()){resetSkills(save.meta);armReset=0;sel=null;persist();sfx('reroll')}else armReset=Date.now()+3000;showSkills()};
  $('skDone').onclick=()=>{sheet.className='sheet';veil.hidden=true;sel=null;armReset=0;renderTitle()};
}
