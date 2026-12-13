// The hangar: opening it, the shop/mods drawer (docked on wide screens), the show poster and route, the storms ahead,
// the build grid (tap to place, hold to drag) and the launch button.
import { drawPart } from '../art.js';
import { townOf } from '../fiction.js';
import { initGuide, openGuide } from '../guide.js';
import {
  COLS, CONTRACTS, DIRS, FLIGHTS, G0, GIMBAL, PALETTE, PARTS, RARE, ROWS, SOCK, WEATHER,
  balanceOf, baseOf, isOnline, isRare, linkage, rarePart, makeCraft, modSlots, partName, quotaFor, severity, waitingEngines, weatherOf,
} from '../sim.js';
import { preloadLayers } from '../world.js';
import {
  $, ICON, R, bench, clientId, curStats, curWx, fmt, keyOf, kinIcon, mul, persist,
  plural, reduceMotion, save, sfx, sheet, show, ui, veil, wxIcon,
} from './core.js';
import { startFlight } from './flight.js';
import { showRunOver, showVictory } from './results.js';
import { showBoons, showPacks, showStart } from './rewards.js';
import { ROOM, kinOf, me, readyLabel, roomStrip, showRoomOver, toggleReady } from './rooms.js';
import { renderMods, renderShop, shopTip } from './shop.js';
import { renderTitle } from './title.js';
import { TIPS, tipDone, tipLeft } from './tips.js';

/* ================= hangar ================= */
// a bench cell's icon: in a live room the cockpit shows this player's animal
export const cellIcon=p=>p.type==='cockpit'&&ui.slot==='online'&&ROOM?kinIcon(kinOf(clientId())):ICON[keyOf(p)];
export let armClear=false, clearTimer=0;
// phones show the craft numbers behind a Stats button (0.21.6, Thomas: the hangar was crowded); desktops keep the card
let statsOpen=false;
document.addEventListener('pointerdown',e=>{if(!statsOpen||e.target.closest('.stwrap'))return;statsOpen=false;const w=document.querySelector('.stwrap');if(w)w.classList.remove('open')});
let armLaunch=false, launchTimer=0;
export const owned=t=>R().inv[t]||0, usedN=t=>R().cells.filter(x=>keyOf(x)===t).length, left=t=>Math.max(0,owned(t)-usedN(t));
// the palette: the six parts, then any rare variants you own
// the base parts, then the rare ones you have: rare variants, then the rare parts of their own (parts branch)
export const palette=()=>[...PALETTE.filter(t=>!PARTS[t].rareOnly),...[...Object.keys(RARE).map(k=>k+'+'),...PALETTE.filter(t=>PARTS[t].rareOnly)].filter(k=>owned(k)||usedN(k))];
export function openHangar(){
  const r=R();if(!r){show('title');renderTitle();return}
  show('hangar');
  if(isOnline(r)){setTab(ui.tab);if(ROOM&&ROOM.phase==='over')showRoomOver();return}
  if(r.phase==='won'){renderHangar();showVictory();return}
  if(r.phase==='over'){renderHangar();showRunOver();return}
  setTab(ui.tab);
}
// tab: 'build' is the barn itself; 'shop' and 'mods' open the dealer drawer over it
export const dealer=$('dealer'), dbody=$('dealerBody');
// WIDE (landscape screens, same query as the CSS): the hangar stays the phone layout on the left and the dealer is
// docked on the right, always showing the shop or the mods (side), switched by tabs
export const WIDE=matchMedia('(min-width:640px) and (orientation:landscape)');
export let side='shop';
// docked, the drawer lives inside the hangar as its right column (CSS grid); otherwise it goes back to overlay the page
export function dock(){const wide=WIDE.matches,h=$('hangar');dealer.classList.toggle('docked',wide);
  if(wide&&dealer.parentNode!==h)h.insertBefore(dealer,h.querySelector('.hbar'));else if(!wide&&dealer.parentNode===h)document.body.insertBefore(dealer,h.nextSibling);
  return wide}
export function setTab(t){const wide=dock();
  if(wide&&t==='build')t=side;if(t!=='build')side=t;
  ui.tab=t;ui.armSell=null;ui.armAbandon=false;
  const open=t!=='build';
  if(wide){dealer.hidden=$('hangar').hidden;dealer.classList.add('open')}
  else if(open&&dealer.hidden){dealer.hidden=false;requestAnimationFrame(()=>dealer.classList.add('open'))}
  else if(!open&&!dealer.hidden){dealer.classList.remove('open');setTimeout(()=>{if(ui.tab==='build')dealer.hidden=true},260)}
  $('dtShop').setAttribute('aria-pressed',t==='shop');$('dtMods').setAttribute('aria-pressed',t==='mods');
  renderHangar();const r=R();if(!r||r.phase==='won'||r.phase==='over')return;// a new run opens its packs first, then the starting mod, so the pick can fit the parts (0.20, Thomas)
  const packs=r.packs&&r.packs.length;if(r.startOffer&&r.startOffer.length&&!packs)showStart();else if(r.boonOffer)showBoons();else if(packs)showPacks()}
$('tShop').onclick=()=>setTab('shop');$('tMods').onclick=()=>setTab('mods');
$('dealerX').onclick=$('dealerScrim').onclick=()=>setTab('build');
$('dtShop').onclick=()=>setTab('shop');$('dtMods').onclick=()=>setTab('mods');
// turning a tablet or resizing the window: re-dock (going narrow closes the drawer)
WIDE.addEventListener('change',()=>{if($('hangar').hidden)return;if(!WIDE.matches){ui.tab='build';dealer.classList.remove('open');dealer.hidden=true}setTab(ui.tab)});
// the season's route: eight towns along a dashed road, storm clouds over stormy towns (all forecast from the start, so
// builds can plan for them), done towns ticked, the plane over the current one
export function routeStrip(r){
  if(r.endless)return forecast(r);
  const n=CONTRACTS,W=300,x=i=>14+i*(W-28)/(n-1),y=i=>24+Math.sin(i*1.3)*4;
  let road='';for(let i=0;i<n;i++)road+=(i?'L':'M')+x(i).toFixed(1)+' '+y(i).toFixed(1);
  let h=`<path d="${road}" class="rroad"/>`;
  for(let i=0;i<n;i++){const w=weatherOf(r,i),done=i<r.stage,cur=i===r.stage;
    h+=`<circle cx="${x(i)}" cy="${y(i)}" r="${cur?8:6}" class="rtown${done?' done':''}${cur?' cur':''}${w?' storm':''}"/>`;
    if(done)h+=`<path d="M${x(i)-3} ${y(i)}l2.4 2.6 4.4-5" class="rtick"/>`;
    if(w)h+=`<g class="rcloud" transform="translate(${x(i)} ${y(i)-15})"><title>${WEATHER[w].name}: ${WEATHER[w].d(severity(r,i))}</title><path d="M-8 3a4 4 0 0 1 2-7a5 5 0 0 1 9-1a4 4 0 0 1 5 5a3 3 0 0 1-1 3z"/><path d="M-1 4l-2 5 3-1-1 4" class="rbolt"/></g>`;}
  // tap the route to see what the storms are (phones have no hover)
  const names=[];for(let i=r.stage;i<n;i++){const w=weatherOf(r,i);if(w)names.push(`<b>${i+1}</b> ${wxIcon(w)}${WEATHER[w].name}: ${WEATHER[w].d(severity(r,i))}`)}
  return `<svg class="route" viewBox="0 0 ${W} 40" role="button" tabindex="0" aria-label="Route: contract ${r.stage+1} of ${n}. Tap for the storms ahead">${h}</svg>`;
}
// the storms ahead, from the route strip on the poster (0.18: the painted tour map was removed; Thomas found it looked
// too obviously generated and it added little to the story). Sideways the poster shows only the storm's pictogram, so
// this is where the details are.
export function showStorms(r){
  const storms=[];for(let i=r.stage;i<CONTRACTS;i++){const w=weatherOf(r,i);if(w)storms.push(`<span><b>${i+1}</b>${wxIcon(w)}${WEATHER[w].name}: ${WEATHER[w].d(severity(r,i))}</span>`)}
  sheet.className='sheet';
  sheet.innerHTML=`<span class="label">Storms ahead</span><div class="tstorms">${storms.join('')||'<span>None</span>'}</div><button class="big ui" type="button" id="stormsOk">Done</button>`;
  veil.hidden=false;$('stormsOk').onclick=()=>{veil.hidden=true};
}
export function forecast(r){const out=[];for(let i=r.stage+1;i<CONTRACTS;i++){const w=weatherOf(r,i);if(w)out.push(`<span title="${WEATHER[w].d(severity(r,i))}"><b>${i+1}</b>${wxIcon(w)}${WEATHER[w].name}</span>`)}
  return out.length?`<div class="fcast">${out.join('')}</div>`:''}
// the show poster: town, which show of the season, the crowd target with a thermometer, ticket stubs for flights left
export function renderStrip(){
  const r=R(),q=quotaFor(r.stage,r.level),w=curWx(),t=townOf(r.seed,r.stage);
  if(isOnline(r)){$('cstrip').innerHTML=roomStrip(r);const rt=$('cstrip').querySelector('.route'),pn=$('cstrip').querySelector('.pnext');if(rt&&pn)rt.onclick=()=>{pn.hidden=!pn.hidden};return}
  if(r.mode==='daily'){const stubs=`<span class="fpips" aria-label="${FLIGHTS-r.flight} flights left">${Array.from({length:FLIGHTS},(_,i)=>`<i class="${i<r.flight?'used':''}"></i>`).join('')}</span>`;
    $('cstrip').innerHTML=`<div class="prow"><div class="ptown"><small>${r.ranked?'Daily #'+r.day:'Random puzzle'}</small>${t.town}</div>${stubs}</div><div class="cbar"><i style="transform:scaleX(0)"></i><span>Score ${fmt(r.score)}</span></div>`;return}
  const sub=`Contract ${r.stage+1}${r.endless?', Endless':' of '+CONTRACTS}`;
  const stubs=`<span class="fpips" aria-label="${FLIGHTS-r.flight} flights left">${Array.from({length:FLIGHTS},(_,i)=>`<i class="${i<r.flight?'used':''}"></i>`).join('')}</span>`;
  const storm=w?`<div class="pstorm"><b>${wxIcon(w)}${WEATHER[w].name}</b>${WEATHER[w].d(severity(r,r.stage))}</div>`:'';
  const p=r.phase==='shop'?0:Math.min(1,r.score/q);
  if(r.stage>0||r.flight>0)tipDone('flights');
  const tip=r.phase!=='shop'&&r.stage===0&&r.flight===0&&tipLeft('flights')?`<button class="ptip" id="ptip" type="button">${TIPS.flights.t}</button>`:'';
  $('cstrip').innerHTML=`<div class="prow"><div class="ptown">${r.phase==='shop'?'<small>Next</small>':''}${t.town}</div>${r.phase==='shop'?'':`<span class="fpw">${stubs}${tip}</span>`}</div>
    <div class="cbar"><i style="transform:scaleX(${p})"></i><span>Score ${r.phase==='shop'?'target '+fmt(q):fmt(r.score)+' / '+fmt(q)}</span></div>${storm}${routeStrip(r)}`;
  if($('ptip'))$('ptip').onclick=()=>{tipDone('flights');renderStrip()};
  {const rt=$('cstrip').querySelector('.route');if(rt){rt.onclick=()=>showStorms(r);rt.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();showStorms(r)}}}}
}
export function renderHangar(){
  const r=R();if(!r)return;
  preloadLayers(r.stage); // this town's painted backdrop, so it is ready by launch
  $('hCeil').textContent='Difficulty '+r.level;$('hCeil').hidden=!r.level;
  $('hCoins').textContent=fmt(r.coins);
  $('tShop').classList.toggle('fresh',r.phase==='shop');
  {const tip=shopTip(r);for(const id of ['tShop','dtShop']){const b=$(id);b.querySelector('.btip')?.remove();b.classList.toggle('coach',tip);
    if(tip)b.insertAdjacentHTML('beforeend',`<span class="btip ${id==='tShop'?'up':'down'}" aria-hidden="true">${TIPS.shop.t}</span>`)}}
  $('tModsL').textContent=`Mods ${r.mods.length}/${modSlots(r)}`;
  $('dtMods').textContent=`Mods ${r.mods.length}/${modSlots(r)}`;$('dtShop').classList.toggle('fresh',r.phase==='shop');
  renderStrip();
  renderBuild();
  dbody.onclick=null;
  if(ui.tab==='shop')renderShop();else if(ui.tab==='mods')renderMods();
  $('launch').textContent=isOnline(r)?readyLabel():r.phase==='shop'?`START CONTRACT ${r.stage+1}`:'LAUNCH!';
  $('launch').classList.toggle('long',$('launch').textContent.length>10); // a smaller size keeps long labels on one line
  $('launch').disabled=isOnline(r)&&(!me()||!me().alive);
}

export function renderBuild(){
  const r=R(), st=curStats(), K=makeCraft(r.cells,st);
  const link=linkage(r.cells), conn=link.seen;
  // engines a DROP will clear wait (brass) instead of counting as blocked (red)
  const waitE=waitingEngines(r.cells), blockedSet=new Set(K.parts.filter(p=>p.blocked&&!waitE.has(p.gc+','+p.gr)).map(p=>p.gc+','+p.gr));
  const map=new Map(r.cells.map(x=>[x.c+','+x.r,x]));
  let cells='';
  for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){const k=x+','+y,p=map.get(k);
    const cls='cell'+(p?' on':'')+(p&&!conn.has(k)?' loose':'')+(p&&p.type==='cockpit'?' cock':'')+(blockedSet.has(k)?' blocked':'')+(waitE.has(k)?' waiting':'')+(ui.pick&&ui.pick.c===x&&ui.pick.r===y&&p?' picked':'');
    cells+=`<button class="${cls}" data-c="${x}" data-r="${y}" type="button" aria-label="${p?partName(keyOf(p)):'Empty'} at column ${x+1}, row ${y+1}">${p?`<img alt="" src="${cellIcon(p)}">`:''}</button>`}
  const W=K.m*G0*st.grav, n=K.counts;
  const propT=(K.propPow??n.prop)*st.prop*st.rhoMul/W, rockT=n.rocket*st.rocket/W;
  const burn=n.prop*st.propUse;
  const off=K.lift, balF=off==null?0:balanceOf(off);
  const lift=(K.wingLift??n.wing)*st.wing*st.rhoMul*2500*.56*balF/W;
  const bal=(K.balLift??n.balloon)*st.balloon*st.rhoMul/W;
  const ratio=x=>x>0?mul(x)+'×<span class="wt"> weight</span>':'none';
  const lineOf=x=>x==null?null:Math.abs(x)<=GIMBAL?'in line':`${Math.abs(x).toFixed(2)} m ${x<0?'below':'above'} center`;
  let balTxt='',balCls='';
  if(off!=null){if(off>.1){balTxt='unstable';balCls='warn'}else if(off>=-.7){balTxt='good';balCls='ok'}else{balTxt='nose-heavy';balCls=off<-1.4?'warn':''}}
  const offLine=x=>x!=null&&Math.abs(x)>GIMBAL;
  const jointKey=new Set();for(const j of link.joints){const [dx,dy]=DIRS[j.e];jointKey.add(j.c+','+j.r+','+j.e);jointKey.add((j.c+dx)+','+(j.r+dy)+','+((j.e+2)%4))}
  const EM=[[1,.5],[.5,0],[0,.5],[.5,1]];
  let ov='';
  for(const p of r.cells){const live=conn.has(p.c+','+p.r);for(let e=0;e<4;e++){if(!SOCK[p.type][e])continue;const [ex,ey]=EM[e];const x=p.c+ex,y=p.r+ey;
    if(jointKey.has(p.c+','+p.r+','+e)&&live)ov+=`<ellipse cx="${x}" cy="${y}" rx=".09" ry=".09" class="bolt"/>`;
    else{const hz=e%2===0;ov+=`<rect x="${hz?x-(e===0?.07:0):x-.16}" y="${hz?y-.16:y-(e===3?.07:0)}" width="${hz?.07:.32}" height="${hz?.32:.07}" class="sock"/>`}}}
  // where the pushes act (0.18.3, a player's wish): a right arrow at the thrust centre of the propellers and one of the
  // rockets (they fire apart), an up arrow at the balloons' lift centre. Through the mass marker they turn nothing; a
  // thrust arrow above it pitches the nose down, balloons behind it lift the tail. Red: too far off for the gimbal.
  if(K.parts.length){const cx=K.com.x,cy=K.com.y;
    // short arrows like the lift one (Thomas: full-width lines were too noisy): the propellers' just right of the mass
    // marker, the rockets' just left of it (both push forward), the balloons' above the marker's height
    const thrA=(y,x0,cls)=>`<g class="${cls}"><line x1="${x0}" y1="${y}" x2="${x0+.55}" y2="${y}"/><path d="M${x0+.5} ${y-.14}L${x0+.72} ${y}L${x0+.5} ${y+.14}Z"/></g>`;
    if(K.propLine!=null)ov+=thrA(cy-K.propLine,cx+.24,'thr'+(offLine(K.propLine)?' bad':''));
    if(K.rocketLine!=null)ov+=thrA(cy-K.rocketLine,cx-.96,'thr rk'+(offLine(K.rocketLine)?' bad':''));
    if(K.balLine!=null){const x=cx+K.balLine;ov+=`<g class="bln"><line x1="${x}" y1="${cy-.25}" x2="${x}" y2="${cy-.9}"/><path d="M${x-.14} ${cy-.75}L${x} ${cy-.97}L${x+.14} ${cy-.75}Z"/></g>`}
    if(off!=null)ov+=`<g class="col"><line x1="${cx+off}" y1="${cy-.55}" x2="${cx+off}" y2="${cy+.1}"/><path d="M${cx+off-.14} ${cy-.4}L${cx+off} ${cy-.62}L${cx+off+.14} ${cy-.4}Z"/></g>`;
    ov+=`<g class="com"><ellipse cx="${cx}" cy="${cy}" rx=".17" ry=".17" class="c0"/><path d="M${cx} ${cy}L${cx+.17} ${cy}A.17 .17 0 0 1 ${cx} ${cy+.17}Z M${cx} ${cy}L${cx-.17} ${cy}A.17 .17 0 0 1 ${cx} ${cy-.17}Z" class="c1"/></g>`}
  const w=curWx();
  const bEng=K.parts.filter(p=>blockedSet.has(p.gc+','+p.gr)&&p.type!=='nose').length,bNose=K.parts.filter(p=>blockedSet.has(p.gc+','+p.gr)&&p.type==='nose').length;
  const warns=[];if(K.loose)warns.push(plural(K.loose,'loose part'));if(bEng)warns.push(bEng+' blocked engine'+(bEng>1?'s':''));if(bNose)warns.push('nose cone blocked');
  if(offLine(K.propLine))warns.push('propeller off-center');if(offLine(K.rocketLine))warns.push('rocket off-center');
  const rows=[['Mass',mul(K.m)+' t','']];
  if(off!=null)rows.push(['Balance',balTxt,balCls]);
  if(n.prop)rows.push(['Thrust',ratio(propT),propT>.25?'ok':'']);
  if(n.rocket)rows.push(['Boost',ratio(rockT),'']);
  rows.push(['Fuel',mul(K.fuelMax)+(burn?`, ${mul(K.fuelMax/burn)} s`:''),'']);
  if(n.wing)rows.push(['Lift',ratio(lift),lift>=1?'ok':'']);
  if(n.balloon)rows.push(['Balloons',ratio(bal),'']);
  if(n.nose)rows.push(['Drag','×0.85','ok']);
  if(n.joint)rows.push(['Stages',String(n.joint),'']);
  if(waitE.size){const names=[...new Set(r.cells.filter(c=>waitE.has(c.c+','+c.r)).map(c=>partName(keyOf(c))))];rows.push(['After DROP',names.join(', ')+(waitE.size>1?' start':' starts'),'ok'])}
  if(n.banner)rows.push(['Banner','+1 coin / 500 m','']);
  const statDl=`<dl class="stats">${rows.map(([a,b,c])=>`<dt>${a}</dt><dd class="${c}">${b}</dd>`).join('')}</dl>`, statBad=rows.some(x=>x[2]==='warn');
  bench.innerHTML=`
  <div class="card">
    <div class="row"><span class="label">Build</span><span class="shift" id="shift" aria-label="Move the whole plane">${SHIFTS.map(([dx,dy,lbl,path])=>`<button type="button" data-dx="${dx}" data-dy="${dy}" aria-label="${lbl}" ${canShift(r.cells,dx,dy)?'':'disabled'}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg></button>`).join('')}</span><span class="stwrap${statsOpen?' open':''}"><button class="ghost stbtn${statBad?' warn':''}" id="stBtn" type="button" aria-expanded="${statsOpen}">Stats</button><div class="stpop">${statDl}</div></span><button class="ghost${armClear?' armed':''}" id="clear" type="button" ${r.cells.length<=1?'disabled':''}>${armClear?'Tap again':'Clear'}</button></div>
    <div class="grid" id="grid">${cells}<svg class="ov" viewBox="0 0 7 5" preserveAspectRatio="none" aria-hidden="true">${ov}</svg></div>
    <div class="legend"><span><i class="lg-com"></i>Mass</span><span><i class="lg-col"></i>Lift</span>${K.propLine!=null||K.rocketLine!=null?`<span>${K.propLine!=null?'<i class="lg-thr"></i>':''}${K.rocketLine!=null?'<i class="lg-thr rk"></i>':''}Thrust</span>`:''}${K.balLine!=null?'<span><i class="lg-bln"></i>Balloons</span>':''}<span style="margin-left:auto">Nose \u2192</span></div>
    <div class="pal" id="pal">${palette().map(t=>`<button type="button" data-t="${t}" title="${partName(t)}" aria-pressed="${t===ui.sel}"${rarePart(t)?' class="rare"':''}><img alt="" src="${ICON[t]}"><span>${partName(t)}</span><small class="${left(t)?'':'none'}">${left(t)}/${owned(t)}</small></button>`).join('')}</div>
    <div class="blurb" id="blurb">${warns.length?`<span class="warn">${warns.join(', ')}</span>`:''}${blurbPart(r)}</div>
  </div>
  <div class="card craft">
    <span class="label">Craft</span>
    ${statDl}
  </div>`;
  $('grid').onclick=e=>{if(skipClick){skipClick=false;return}const b=e.target.closest('.cell');if(b)tapCell(+b.dataset.c,+b.dataset.r)};
  bindDrag($('grid'),$('pal'));
  $('pal').onclick=e=>{if(skipClick){skipClick=false;return}const b=e.target.closest('button');if(b){ui.sel=ui.sel===b.dataset.t?null:b.dataset.t;ui.pick=null;armClear=false;renderBuild()}};
  $('stBtn').onclick=()=>{statsOpen=!statsOpen;$('stBtn').closest('.stwrap').classList.toggle('open',statsOpen);$('stBtn').setAttribute('aria-expanded',statsOpen)};
  $('shift').onclick=e=>{const b=e.target.closest('button');if(b&&!b.disabled)shiftAll(+b.dataset.dx,+b.dataset.dy)};
  if($('pickDel'))$('pickDel').onclick=()=>{if(ui.pick)removeCell(ui.pick.c,ui.pick.r)};
  // first-time tips: the tray pulses on an empty bench, LAUNCH once something on the plane flies (tips.js)
  // the tray tip: the parts with copies left pulse, and the pilot's note hangs from the wing (first in the tray, in every run)
  if(r.cells.length<=1&&tipLeft('tray')){$('pal').querySelectorAll('button').forEach(b=>{if(left(b.dataset.t)>0)b.classList.add('coach')});
    const w=$('pal').querySelector('button[data-t="wing"]')||$('pal').querySelector('button');if(w)w.insertAdjacentHTML('beforeend','<em class="btip down traytip" aria-hidden="true">Drag parts onto the grid</em>')}
  $('launch').classList.toggle('coach',r.phase==='contract'&&!!(n.wing||n.balloon||n.prop||n.rocket)&&!K.loose&&tipLeft('launch'));
  $('clear').onclick=()=>{if(!armClear){armClear=true;renderBuild();clearTimeout(clearTimer);clearTimer=setTimeout(()=>{armClear=false;if(R())renderBuild()},3000);return}
    armClear=false;r.cells=r.cells.filter(x=>x.type==='cockpit');persist();renderBuild()};
}
// building (0.20; players never found the old press and hold, and every tap on the grid placed a part). Nothing is
// selected at first. A part goes on by dragging it from the tray onto a square, or by tapping it in the tray and then a
// square; the selection clears after placing. A placed part is dragged right away to move it (swapping with whatever is
// there) and dragged off the grid to put it back; a tap shows what it is, with Remove. The cockpit moves but stays.
export let drag=null,skipClick=false;
export const cellAt=(x,y)=>{const el=document.elementFromPoint(x,y);return el&&el.closest?el.closest('#grid .cell'):null};
const inGrid=(x,y)=>{const g=$('grid');if(!g)return false;const b=g.getBoundingClientRect();return x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom};
const SHIFTS=[[0,-1,'Move the plane up','M5 15l7-7 7 7'],[0,1,'Move the plane down','M5 9l7 7 7-7'],[-1,0,'Move the plane left','M15 5l-7 7 7 7'],[1,0,'Move the plane right','M9 5l7 7-7 7']];
const canShift=(cells,dx,dy)=>cells.length>1&&cells.every(x=>x.c+dx>=0&&x.c+dx<COLS&&x.r+dy>=0&&x.r+dy<ROWS);
function shiftAll(dx,dy){const r=R();if(!canShift(r.cells,dx,dy))return;for(const x of r.cells){x.c+=dx;x.r+=dy}
  if(ui.pick){ui.pick.c+=dx;ui.pick.r+=dy}sfx('tap');persist();renderBuild()}
// the line under the tray: what the selected (or tapped) part does; on an empty bench, how to start
function blurbPart(r){
  const p=ui.pick&&r.cells.find(x=>x.c===ui.pick.c&&x.r===ui.pick.r),t=ui.sel||(p&&keyOf(p));
  if(!t)return r.cells.length<=1&&!tipLeft('tray')?'<span class="phint">Drag parts onto the grid</span>':''; // with the tip on, the note hangs from the wing instead
  const b=baseOf(t);
  return `<span class="pdesc"><b>${partName(t)}</b> ${isRare(t)?RARE[b].d:PARTS[b].d}</span>${p&&p.type!=='cockpit'&&!ui.sel?'<button class="ghost tiny" id="pickDel" type="button">Remove</button>':''}`}
export function bindDrag(G,P){
  const begin=(e,info,src)=>{if(e.button>0)return;drag={...info,src,x0:e.clientX,y0:e.clientY,on:false};try{e.target.setPointerCapture(e.pointerId)}catch(_){}};
  G.onpointerdown=e=>{const b=e.target.closest('.cell');if(!b)return;const c=+b.dataset.c,r=+b.dataset.r;
    const p=R().cells.find(x=>x.c===c&&x.r===r);if(!p)return;begin(e,{from:'grid',c,r},cellIcon(p))};
  P.onpointerdown=e=>{const b=e.target.closest('button');if(!b||left(b.dataset.t)<=0)return;begin(e,{from:'tray',t:b.dataset.t},ICON[b.dataset.t])};
  const move=e=>{if(!drag)return;
    if(!drag.on){if(Math.hypot(e.clientX-drag.x0,e.clientY-drag.y0)<8)return;drag.on=true;
      const g=document.createElement('img');g.className='ghost-part';g.src=drag.src;document.body.appendChild(g);drag.ghost=g;
      if(drag.from==='grid'){const b=G.querySelector(`.cell[data-c="${drag.c}"][data-r="${drag.r}"]`);if(b)b.classList.add('lift')}
      try{navigator.vibrate&&navigator.vibrate(10)}catch(_){}}
    drag.ghost.style.left=e.clientX+'px';drag.ghost.style.top=e.clientY+'px';
    // off the grid, a placed part goes back to the tray (the cockpit snaps back): the ghost fades to say so
    drag.ghost.classList.toggle('off',drag.from==='grid'&&!inGrid(e.clientX,e.clientY));
    G.querySelectorAll('.cell.drop').forEach(x=>x.classList.remove('drop'));const t=cellAt(e.clientX,e.clientY);if(t)t.classList.add('drop')};
  const end=e=>{if(!drag)return;const d=drag;drag=null;if(!d.on)return;
    skipClick=true;setTimeout(()=>{skipClick=false},400);d.ghost&&d.ghost.remove();
    const up=e.type==='pointerup',t=up?cellAt(e.clientX,e.clientY):null;
    if(d.from==='tray'){if(t)placePart(d.t,+t.dataset.c,+t.dataset.r);else renderBuild()}
    else if(t)moveCell(d.c,d.r,+t.dataset.c,+t.dataset.r);
    else if(up&&!inGrid(e.clientX,e.clientY))removeCell(d.c,d.r);
    else renderBuild()};
  for(const el of [G,P]){el.onpointermove=move;el.onpointerup=end;el.onpointercancel=end;
    el.addEventListener('touchmove',e=>{if(drag&&drag.on)e.preventDefault()},{passive:false});el.addEventListener('contextmenu',e=>e.preventDefault());el.addEventListener('dragstart',e=>e.preventDefault())}
}
export function moveCell(c1,r1,c2,r2){const r=R();
  if(c1===c2&&r1===r2){renderBuild();return}
  const a=r.cells.find(x=>x.c===c1&&x.r===r1),b=r.cells.find(x=>x.c===c2&&x.r===r2);if(!a){renderBuild();return}
  a.c=c2;a.r=r2;if(b){b.c=c1;b.r=r1}ui.pick={c:c2,r:r2};sfx('tap');persist();renderBuild()}
function removeCell(c,y){const r=R(),i=r.cells.findIndex(x=>x.c===c&&x.r===y);
  if(i<0||r.cells[i].type==='cockpit'){renderBuild();return}r.cells.splice(i,1);ui.pick=null;sfx('tap');persist();renderBuild()}
// put part t on a square (replacing what is there, never the cockpit); the tray selection clears afterwards
export function placePart(t,c,y){
  const r=R(),i=r.cells.findIndex(x=>x.c===c&&x.r===y);
  if(i>=0&&r.cells[i].type==='cockpit'){ui.sel=null;renderBuild();return}
  if(i>=0&&keyOf(r.cells[i])===t){ui.sel=null;ui.pick={c,r:y};renderBuild();return}
  if(left(t)<=0){$('blurb').innerHTML=`<span class="warn">No ${partName(t)}${/s$/.test(partName(t))?'':'s'} left</span>`;return}
  const type=baseOf(t),rare=isRare(t);
  if(i>=0){r.cells[i].type=type;if(rare)r.cells[i].rare=1;else delete r.cells[i].rare}
  else r.cells.push(rare?{c,r:y,type,rare:1}:{c,r:y,type});
  ui.sel=null;ui.pick={c,r:y};tipDone('tray');sfx('tap');persist();renderBuild();
}
function tapCell(c,y){const r=R(),p=r.cells.find(x=>x.c===c&&x.r===y);
  if(ui.sel){placePart(ui.sel,c,y);return}
  ui.pick=p?{c,r:y}:null;renderBuild()}
$('launch').onclick=()=>{const r=R();if(!r)return;
  if(isOnline(r)){toggleReady();return}
  if(r.phase==='shop'){r.phase='contract';persist();setTab('build');return}
  if(r.phase==='contract'){
    // nothing on the plane flies (no wing, balloon or engine): the first tap only warns, so a flight is not lost by accident
    const n=makeCraft(r.cells,curStats()).counts;
    if(!(n.wing||n.balloon||n.prop||n.rocket)&&!armLaunch){armLaunch=true;$('launch').textContent='TAP AGAIN';if($('blurb'))$('blurb').innerHTML='<span class="warn">Nothing on it flies</span>';
      clearTimeout(launchTimer);launchTimer=setTimeout(()=>{armLaunch=false;if(R()&&!$('hangar').hidden)renderHangar()},3000);return}
    armLaunch=false;startFlight()}};

initGuide(ICON,()=>{if(!save.meta.guideSeen){save.meta.guideSeen=true;persist();if(!$('title').hidden)renderTitle()}});
$('hHelp').onclick=openGuide;
