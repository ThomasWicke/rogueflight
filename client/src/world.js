// The flight backdrop for the Flying Circus: one biome per show (a season moves from a dawn meadow to a night finale),
// parallax silhouettes, props along the ground (cows, windmills, trees...), the launch site with grandstand and crowd,
// wooden distance signposts, thermals and storm weather. Draws only; the physics live in sim.js.
import { clamp, hs, thermalSeg } from './sim.js';

const INK='#22283a', PAPER='#f3e7ce', RED='#d2402f', BRASS='#e9a93b', WOOD='#b7793f', WOOD2='#8a5428', CANVAS='#fbf5e8';

// sky top/bottom, sun (x,y as screen fractions, color; moon at night), far and near silhouette colors and shapes,
// ground, and which props grow there (weights)
const BIOMES=[
  {name:'meadow',body:'dawn',sky:['#f6c597','#fde8c8'],sun:[.24,.33,'#fff1c9'],far:['#b5c98a','hills'],near:['#93b866','hills'],ground:'#86b25c',ground2:'#6f9a4b',
    props:{hay:3,cow:3,tree:2,windmill:1,fence:3,barn:1}},
  {name:'river',body:'day',sky:['#8fcbe9','#dff1f7'],sun:[.8,.33,'#fff6d8'],far:['#9cc184','hills'],near:['#7aa95e','hills'],ground:'#78a957',ground2:'#5e8f43',
    props:{tree:4,cow:2,barn:2,fence:2,hay:1}},
  {name:'coast',body:'day',sky:['#86c3db','#e6f3f2'],sun:[.72,.34,'#fff6d8'],far:['#3b9aa6','sea'],near:['#d9c48f','dunes'],ground:'#a8c26a',ground2:'#87a352',
    props:{grass:4,hut:2,lighthouse:1,fence:1}},
  {name:'canyon',body:'day',sky:['#4fa6dc','#c6e6f4'],sun:[.5,.31,'#fffbe6'],far:['#d39a5c','mesa'],near:['#b8743f','mesa'],ground:'#d4a064',ground2:'#b9834b',
    props:{cactus:4,rock:3,skull:1}},
  {name:'orchard',body:'day',sky:['#73b3dd','#f3dfb2'],sun:[.3,.34,'#ffe9b8'],far:['#a9bf62','hills'],near:['#8eae4f','hills'],ground:'#8fb04f',ground2:'#739236',
    props:{apple:5,barn:1,hay:2,fence:2}},
  {name:'mountains',body:'day',sky:['#7aa4c9','#e1e9f0'],sun:[.75,.33,'#fff8e6'],far:['#8a9bb0','peaks'],near:['#6f8a6a','hills'],ground:'#7c9a63',ground2:'#62804c',
    props:{pine:6,rock:2,cabin:1}},
  {name:'city',body:'sunset',sky:['#df774e','#f7c77c'],sun:[.82,.42,'#ffd9a0'],far:['#8a5f73','city'],near:['#4f5a73','city'],ground:'#6f8456',ground2:'#56693f',
    props:{lamp:3,billboard:1,tree:2,house:2}},
  {name:'night',body:'moon',sky:['#0c1a2c','#2a3a62'],sun:[.8,.31,'#f3ecd2',true],far:['#26365a','city'],near:['#1b2740','city'],ground:'#2a3d3a',ground2:'#1f2f2c',
    props:{lamp:4,house:2,tree:1,billboard:1}},
];
const biomeOf=stage=>BIOMES[Math.min(stage,BIOMES.length-1)];

const lerp=(a,b,t)=>a+(b-a)*t;
function mix(a,b,t){const p=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));const A=p(a),B=p(b);return '#'+A.map((v,i)=>Math.round(v+(B[i]-v)*t).toString(16).padStart(2,'0')).join('')}

// a dot pattern laid over the whole scene for the printed-poster feel
let halftone=null;
function halftonePattern(ctx){
  if(halftone)return halftone;
  const c=document.createElement('canvas');c.width=c.height=6;const g=c.getContext('2d');
  g.fillStyle='rgba(34,40,58,.07)';g.beginPath();g.arc(3,3,1.1,0,7);g.fill();
  halftone=ctx.createPattern(c,'repeat');return halftone;
}

/* ---------- silhouettes (screen space, parallax) ---------- */
// Parallax offsets in screen pixels, advanced by how far the camera moved this frame at the current zoom. Computing them
// as camX*sc*par directly made the layers slide backwards whenever the camera zoomed out faster than it moved forward
// (a fast dive into a landing: the zoom follows the speed). A jump of more than a few screens (a new flight) resets them.
const PAR={cam:null,off:{}};
function parStep(v){
  const dx=PAR.cam==null?Infinity:v.camX-PAR.cam;PAR.cam=v.camX;
  if(!isFinite(dx)||Math.abs(dx*v.sc)>v.vw*4){PAR.off={};return}
  for(const k in PAR.off)PAR.off[k]+=dx*v.sc*k;
}
const parOff=(v,par)=>PAR.off[par]??(PAR.off[par]=v.camX*v.sc*par);
function silhouette(ctx,v,shape,color,base,height,par,seed){
  const {vw}=v, gy=v.Y(0), off=parOff(v,par);
  ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(-10,gy+2);
  const H=height;
  if(shape==='hills'||shape==='dunes'){
    for(let x=-10;x<=vw+20;x+=16){const u=(x+off)*(shape==='dunes'?.02:.008);ctx.lineTo(x,gy-base-Math.sin(u+seed)*H*.5-Math.sin(u*2.3+seed*2)*H*.25)}
  }else if(shape==='mesa'){
    // flat-topped buttes: blocky steps
    for(let x=-10;x<=vw+30;x+=8){const k=Math.floor((x+off)/90),h=hs(k*3.7+seed);const top=h>.45?H*(.6+h*.5):H*.15;ctx.lineTo(x,gy-base-top)}
  }else if(shape==='peaks'){
    for(let x=-10;x<=vw+40;x+=10){const u=(x+off)/70,k=Math.floor(u),f=u-k,h1=hs(k*1.9+seed),h2=hs((k+1)*1.9+seed);
      const tri=1-Math.abs(f-.5)*2;ctx.lineTo(x,gy-base-H*(.3+.7*lerp(h1,h2,f))*(.55+.45*tri))}
  }else if(shape==='city'){
    for(let x=-10;x<=vw+40;x+=6){const k=Math.floor((x+off)/26),h=hs(k*5.1+seed);ctx.lineTo(x,gy-base-H*(.25+h*.95)*(h>.92?1.35:1))}
  }else if(shape==='sea'){
    ctx.lineTo(-10,gy-base-H*.35);for(let x=-10;x<=vw+20;x+=12)ctx.lineTo(x,gy-base-H*.35+Math.sin((x+off)*.05+v.now/600)*2)
  }
  ctx.lineTo(vw+20,gy+2);ctx.closePath();ctx.fill();
  if(shape==='sea'){ // whitecaps
    ctx.strokeStyle='rgba(251,245,232,.6)';ctx.lineWidth=2;ctx.beginPath();
    for(let i=0;i<14;i++){const x=((hs(i*3.3)*vw*1.4-off*.6)%(vw+60)+vw+60)%(vw+60)-30,y=gy-base-H*.3+hs(i*7.1)*H*.25;ctx.moveTo(x,y);ctx.lineTo(x+8,y-2);ctx.lineTo(x+16,y)}
    ctx.stroke();
  }
}

/* ---------- painted layers (every town since 0.10) ----------
   A biome may swap its two code-drawn hill silhouettes for painted sprite layers (generated concept art, cut out with
   tools/art/key_layer.py --tile, which makes each strip repeat seamlessly). They are anchored to the ground line in screen
   pixels like the silhouettes, scroll at the same parallax speeds and repeat side by side. Until an image has loaded, the
   silhouette is drawn. */
// URLs written out literally so Vite bundles the files (it only rewrites static new URL('...', import.meta.url) calls).
// Images load per town on first use (preloadLayers when the hangar opens), not all at start.
const LAYERS={
  meadow:{far:new URL('./assets/meadow-far.webp',import.meta.url).href,near:new URL('./assets/meadow-near.webp',import.meta.url).href},
  river:{far:new URL('./assets/river-far.webp',import.meta.url).href,near:new URL('./assets/river-near.webp',import.meta.url).href},
  coast:{far:new URL('./assets/coast-far.webp',import.meta.url).href,near:new URL('./assets/coast-near.webp',import.meta.url).href},
  canyon:{far:new URL('./assets/canyon-far.webp',import.meta.url).href,near:new URL('./assets/canyon-near.webp',import.meta.url).href},
  orchard:{far:new URL('./assets/orchard-far.webp',import.meta.url).href,near:new URL('./assets/orchard-near.webp',import.meta.url).href},
  mountains:{far:new URL('./assets/mountains-far.webp',import.meta.url).href,near:new URL('./assets/mountains-near.webp',import.meta.url).href},
  city:{far:new URL('./assets/city-far.webp',import.meta.url).href,near:new URL('./assets/city-near.webp',import.meta.url).href},
  night:{far:new URL('./assets/night-far.webp',import.meta.url).href,near:new URL('./assets/night-near.webp',import.meta.url).href},
};
const SPR={};
function layersOf(name){
  if(SPR[name]!==undefined)return SPR[name];
  if(!LAYERS[name]||typeof Image==='undefined')return SPR[name]=null;
  const o={};for(const l in LAYERS[name]){const im=new Image();im.decoding='async';im.src=LAYERS[name][l];o[l]=im}
  return SPR[name]=o;
}
const preloadLayers=stage=>{layersOf(biomeOf(stage).name);for(const k in SKYART)skyImg(k)};
/* ---------- painted sky (0.16): sun and moon, clouds, the sea of cloud tops, the planet's curve far up ----------
   Generated with the backdrops' style (tools/art/cut_sheet.py cuts them out); each draws the old code shape until its
   image has loaded. */
const SKYART={
  dawn:new URL('./assets/sky-dawn.webp',import.meta.url).href,day:new URL('./assets/sky-day.webp',import.meta.url).href,
  sunset:new URL('./assets/sky-sunset.webp',import.meta.url).href,moon:new URL('./assets/sky-moon.webp',import.meta.url).href,
  cloud1:new URL('./assets/cloud-1.webp',import.meta.url).href,cloud2:new URL('./assets/cloud-2.webp',import.meta.url).href,
  cloud3:new URL('./assets/cloud-3.webp',import.meta.url).href,cloud4:new URL('./assets/cloud-4.webp',import.meta.url).href,
  cloud5:new URL('./assets/cloud-5.webp',import.meta.url).href,cloud6:new URL('./assets/cloud-6.webp',import.meta.url).href,
  cloudSea:new URL('./assets/cloud-sea.webp',import.meta.url).href,earth:new URL('./assets/earth.webp',import.meta.url).href,
  bluff:new URL('./assets/launch-bluff.webp',import.meta.url).href,stand:new URL('./assets/launch-stand.webp',import.meta.url).href,
  ramp:new URL('./assets/launch-ramp.webp',import.meta.url).href,crowd:new URL('./assets/crowd.webp',import.meta.url).href,
};
const SKYIMG={};
function skyImg(k){let im=SKYIMG[k];if(!im&&typeof Image!=='undefined'){im=SKYIMG[k]=new Image();im.decoding='async';im.src=SKYART[k]}return ready(im)?im:null}
const ready=im=>im&&im.complete&&im.naturalWidth>0;
// storm weather greys the sky and the code-drawn hills; painted layers get the same wash, baked once per image and colour
const TINT=new Map();
function tinted(im,col,a){
  if(!a)return im;const key=im.src+col+a;let c=TINT.get(key);
  if(!c){c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;const g=c.getContext('2d');
    g.drawImage(im,0,0);g.globalCompositeOperation='source-atop';g.globalAlpha=a;g.fillStyle=col;g.fillRect(0,0,c.width,c.height);TINT.set(key,c)}
  return c;
}
function paintedLayer(ctx,v,src,h,par,col,a){
  const im=tinted(src,col,a),gy=v.Y(0),w=h*src.naturalWidth/src.naturalHeight,off=parOff(v,par),k=Math.floor(off/w);
  // +.5 px overlap so subpixel scaling never opens a hairline between tiles
  for(let x=-(off-k*w);x<v.vw;x+=w)ctx.drawImage(im,x,gy-h+3,w+.5,h);
}

/* ---------- props (world space, meters; y up from the ground) ---------- */
// each prop is drawn in local meters with y down and the ground at y=0; lw keeps the ink line constant on screen
function cow(g,lw,t,k){
  g.fillStyle=CANVAS;g.strokeStyle=INK;g.lineWidth=lw;
  for(const lx of [-.7,-.45,.45,.7]){g.beginPath();g.moveTo(lx,-.55);g.lineTo(lx,0);g.stroke()}
  g.beginPath();g.ellipse(0,-.85,1,.45,0,0,7);g.fill();g.stroke();
  g.fillStyle=INK;g.beginPath();g.ellipse(-.3,-.95,.25,.18,.4,0,7);g.fill();g.beginPath();g.ellipse(.35,-.75,.2,.13,-.3,0,7);g.fill();
  const nod=Math.sin(t*1.3+k)*.06;g.fillStyle=CANVAS;g.beginPath();g.ellipse(1.05,-1+nod,.35,.28,.3,0,7);g.fill();g.stroke();
  g.fillStyle='#e8a0a0';g.beginPath();g.ellipse(1.28,-.9+nod,.14,.11,0,0,7);g.fill();
}
function hay(g,lw){g.fillStyle='#e3c065';g.strokeStyle=INK;g.lineWidth=lw;g.beginPath();g.arc(0,-.7,.7,0,7);g.fill();g.stroke();
  g.strokeStyle='rgba(34,40,58,.45)';g.beginPath();g.arc(0,-.7,.42,0,5.2);g.moveTo(.18,-.7);g.arc(0,-.7,.18,0,4.5);g.stroke()}
function tree(g,lw,k,c1,c2){const h=4+hs(k)*3;g.strokeStyle=INK;g.lineWidth=lw;g.fillStyle=WOOD2;g.fillRect(-.25,-h*.45,.5,h*.45);g.strokeRect(-.25,-h*.45,.5,h*.45);
  g.fillStyle=c1||'#5e9a4a';g.beginPath();g.arc(0,-h*.62,h*.3,0,7);g.arc(-h*.2,-h*.5,h*.22,0,7);g.arc(h*.2,-h*.52,h*.22,0,7);g.fill();
  g.beginPath();g.arc(0,-h*.62,h*.3,Math.PI*1.05,Math.PI*1.95);g.stroke();
  if(c2){g.fillStyle=c2;for(let i=0;i<5;i++){g.beginPath();g.arc(Math.sin(k*9+i*2.1)*h*.25,-h*.55-Math.cos(k*5+i*1.7)*h*.18,.18,0,7);g.fill()}}}
function pine(g,lw,k){const h=6+hs(k)*5;g.strokeStyle=INK;g.lineWidth=lw;g.fillStyle=WOOD2;g.fillRect(-.2,-h*.2,.4,h*.2);
  g.fillStyle='#3f6e4a';for(let i=0;i<3;i++){const y0=-h*(.2+i*.25),w=h*(.28-i*.06);g.beginPath();g.moveTo(-w,y0);g.lineTo(0,y0-h*.38);g.lineTo(w,y0);g.closePath();g.fill();g.stroke()}}
function windmill(g,lw,t,k){g.strokeStyle=INK;g.lineWidth=lw;g.fillStyle=WOOD;g.beginPath();g.moveTo(-1.6,0);g.lineTo(-.7,-9);g.lineTo(.7,-9);g.lineTo(1.6,0);g.closePath();g.fill();g.stroke();
  g.fillStyle=RED;g.beginPath();g.moveTo(-1.1,-9);g.lineTo(0,-10.6);g.lineTo(1.1,-9);g.closePath();g.fill();g.stroke();
  g.save();g.translate(0,-9.6);g.rotate(t*.8+k);g.fillStyle=CANVAS;for(let i=0;i<4;i++){g.rotate(Math.PI/2);g.fillRect(.3,-.45,4.4,.9);g.strokeRect(.3,-.45,4.4,.9)}
  g.fillStyle=BRASS;g.beginPath();g.arc(0,0,.45,0,7);g.fill();g.stroke();g.restore()}
function fence(g,lw){g.strokeStyle=INK;g.lineWidth=lw;g.fillStyle=CANVAS;for(const x of [-2,0,2]){g.fillRect(x-.15,-1.3,.3,1.3);g.strokeRect(x-.15,-1.3,.3,1.3)}
  g.fillRect(-2.2,-1.1,4.4,.22);g.strokeRect(-2.2,-1.1,4.4,.22);g.fillRect(-2.2,-.6,4.4,.22);g.strokeRect(-2.2,-.6,4.4,.22)}
function barn(g,lw){g.strokeStyle=INK;g.lineWidth=lw;g.fillStyle=RED;g.beginPath();g.moveTo(-4,0);g.lineTo(-4,-4.5);g.lineTo(-2.4,-6.6);g.lineTo(2.4,-6.6);g.lineTo(4,-4.5);g.lineTo(4,0);g.closePath();g.fill();g.stroke();
  g.strokeStyle=CANVAS;g.lineWidth=lw*1.4;g.strokeRect(-1.4,-3.4,2.8,3.4);g.beginPath();g.moveTo(-1.4,-3.4);g.lineTo(1.4,0);g.moveTo(1.4,-3.4);g.lineTo(-1.4,0);g.stroke();
  g.strokeStyle=INK;g.lineWidth=lw;g.strokeRect(-1.4,-3.4,2.8,3.4)}
function house(g,lw,k,night){const w=3+hs(k)*2,h=3+hs(k*2)*2;const cols=['#e6d4ae','#c9d6d9','#e8b9a0','#d6c58f'];g.strokeStyle=INK;g.lineWidth=lw;
  g.fillStyle=night?'#3a4a6a':cols[Math.floor(hs(k*3)*4)];g.fillRect(-w/2,-h,w,h);g.strokeRect(-w/2,-h,w,h);
  g.fillStyle=night?'#22304d':RED;g.beginPath();g.moveTo(-w/2-.4,-h);g.lineTo(0,-h-w*.45);g.lineTo(w/2+.4,-h);g.closePath();g.fill();g.stroke();
  g.fillStyle=night?'#ffd77a':'#8fcbe9';g.fillRect(-.5,-h*.7,1,1);g.strokeRect(-.5,-h*.7,1,1)}
function cactus(g,lw,k){const h=3+hs(k)*2.5;g.strokeStyle=INK;g.lineWidth=lw;g.fillStyle='#5f9a54';const r=.45;
  const cap=(x,y0,y1)=>{g.beginPath();g.moveTo(x-r,y0);g.lineTo(x-r,y1+r);g.arc(x,y1+r,r,Math.PI,0);g.lineTo(x+r,y0);g.closePath();g.fill();g.stroke()};
  cap(0,0,-h);cap(-1.1,-h*.45,-h*.75);cap(1.1,-h*.35,-h*.62);g.fillRect(-1.1,-h*.5,1,.5);g.fillRect(.2,-h*.4,1,.5)}
function rock(g,lw,k){const s=.8+hs(k)*1.2;g.fillStyle='#a08a72';g.strokeStyle=INK;g.lineWidth=lw;g.beginPath();g.moveTo(-1.2*s,0);g.lineTo(-.9*s,-.9*s);g.lineTo(.1*s,-1.2*s);g.lineTo(1*s,-.6*s);g.lineTo(1.3*s,0);g.closePath();g.fill();g.stroke()}
function skull(g,lw){g.fillStyle=CANVAS;g.strokeStyle=INK;g.lineWidth=lw;g.beginPath();g.ellipse(0,-.45,.6,.4,0,0,7);g.fill();g.stroke();
  g.beginPath();g.moveTo(-.5,-.75);g.quadraticCurveTo(-1.3,-1.4,-1.5,-.9);g.moveTo(.5,-.75);g.quadraticCurveTo(1.3,-1.4,1.5,-.9);g.stroke()}
function grass(g,lw,k){g.strokeStyle='#5e8f43';g.lineWidth=lw*1.2;g.beginPath();for(let i=0;i<5;i++){const x=(i-2)*.25;g.moveTo(x,0);g.quadraticCurveTo(x+.2,-.6,x+(hs(k+i)-.5)*.8,-1.2-hs(k*i)*.6)}g.stroke()}
function hut(g,lw,k){g.strokeStyle=INK;g.lineWidth=lw;g.fillStyle=hs(k)>.5?'#3b9aa6':'#e9a93b';g.fillRect(-1.2,-2.4,2.4,2.4);g.strokeRect(-1.2,-2.4,2.4,2.4);
  g.fillStyle=CANVAS;g.beginPath();g.moveTo(-1.6,-2.4);g.lineTo(0,-3.6);g.lineTo(1.6,-2.4);g.closePath();g.fill();g.stroke()}
function lighthouse(g,lw,t){g.strokeStyle=INK;g.lineWidth=lw;for(let i=0;i<5;i++){g.fillStyle=i%2?RED:CANVAS;const y0=-i*3.2,w0=2-i*.22,w1=2-(i+1)*.22;
  g.beginPath();g.moveTo(-w0,y0);g.lineTo(-w1,y0-3.2);g.lineTo(w1,y0-3.2);g.lineTo(w0,y0);g.closePath();g.fill();g.stroke()}
  g.fillStyle='#ffe08a';g.fillRect(-1,-18.4,2,2.4);g.strokeRect(-1,-18.4,2,2.4);g.fillStyle=RED;g.beginPath();g.moveTo(-1.4,-18.4);g.lineTo(0,-20);g.lineTo(1.4,-18.4);g.closePath();g.fill();g.stroke();
  const a=.25+.2*Math.sin(t*2);g.fillStyle=`rgba(255,224,138,${a})`;g.beginPath();g.moveTo(0,-17.2);g.lineTo(14,-19.5);g.lineTo(14,-15);g.closePath();g.fill()}
function lamp(g,lw,night){g.strokeStyle=INK;g.lineWidth=lw;g.fillStyle='#3b4152';g.fillRect(-.12,-4.2,.24,4.2);g.strokeRect(-.12,-4.2,.24,4.2);
  g.fillStyle=night?'#ffe08a':'#e6d4ae';g.beginPath();g.arc(0,-4.4,.4,0,7);g.fill();g.stroke();
  if(night){g.fillStyle='rgba(255,224,138,.18)';g.beginPath();g.moveTo(0,-4.4);g.lineTo(-1.8,0);g.lineTo(1.8,0);g.closePath();g.fill()}}
function billboard(g,lw,k){g.strokeStyle=INK;g.lineWidth=lw;g.fillStyle=WOOD2;g.fillRect(-1.8,-3,.3,3);g.fillRect(1.5,-3,.3,3);
  g.fillStyle=PAPER;g.fillRect(-2.6,-5.6,5.2,2.8);g.strokeRect(-2.6,-5.6,5.2,2.8);g.fillStyle=k%2?RED:'#3b9aa6';g.fillRect(-2.2,-5.2,4.4,.7);g.fillStyle=BRASS;g.beginPath();g.arc(1.5,-3.8,.5,0,7);g.fill()}
function cabin(g,lw){g.strokeStyle=INK;g.lineWidth=lw;g.fillStyle=WOOD;g.fillRect(-2.2,-2.6,4.4,2.6);g.strokeRect(-2.2,-2.6,4.4,2.6);
  g.strokeStyle=WOOD2;for(let i=1;i<4;i++){g.beginPath();g.moveTo(-2.2,-i*.65);g.lineTo(2.2,-i*.65);g.stroke()}
  g.strokeStyle=INK;g.fillStyle='#5a3a24';g.beginPath();g.moveTo(-2.7,-2.6);g.lineTo(0,-4.4);g.lineTo(2.7,-2.6);g.closePath();g.fill();g.stroke()}
const PROP_SIZE={cow:2.6,hay:1.5,tree:7,apple:6,pine:11,windmill:15,fence:4.4,barn:8,house:6,cactus:5,rock:2,skull:3,grass:1.5,hut:3.6,lighthouse:20,lamp:4.8,billboard:5.6,cabin:5};

const SMALL_PROPS=new Set(['grass','rock']);
function drawProp(g,type,lw,t,k,night){
  switch(type){
    case 'cow':return cow(g,lw,t,k);case 'hay':return hay(g,lw);case 'tree':return tree(g,lw,k,night?'#2c4a3a':null);
    case 'apple':return tree(g,lw,k,'#6c9d3e','#d2402f');case 'pine':return pine(g,lw,k);case 'windmill':return windmill(g,lw,t,k);
    case 'fence':return fence(g,lw);case 'barn':return barn(g,lw);case 'house':return house(g,lw,k,night);case 'cactus':return cactus(g,lw,k);
    case 'rock':return rock(g,lw,k);case 'skull':return skull(g,lw);case 'grass':return grass(g,lw,k);case 'hut':return hut(g,lw,k);
    case 'lighthouse':return lighthouse(g,lw,t);case 'lamp':return lamp(g,lw,night);case 'billboard':return billboard(g,lw,k);case 'cabin':return cabin(g,lw);
  }
}
function pickProp(props,h){let s=0;for(const k in props)s+=props[k];let r=h*s;for(const k in props){r-=props[k];if(r<=0)return k}return null}

/* ---------- the launch site: grassy plateau, grandstand with crowd, bunting, wooden ramp ---------- */
// Painted since 0.16 (generated pieces cut with tools/art/cut_sheet.py); the code-drawn site below stays as the fallback
// while the images load. Placement in world metres, measured on the images:
// - bluff (900 x 457): the grass surface (y 20, the physics plateau: groundY) is row 22, the bottom row is the ground
//   (y 0), the cliff face (x 0) is column 879; farther left the left 600 columns repeat, mirrored every other time
// - stand (760 x 465): 15 m wide, its right edge at x -8.5, standing on the plateau; PLANKS are what each crowd row
//   stands behind (x0, x1, y0, y1 in its pixels: the two bench rails and the front fence), drawn again on top of the row
// - ramp (700 x 379): rail top from (25, 278) to (605, 77) in its pixels, stretched 5% upright to the launch's 20°, set so
//   the rail runs 0.45 m under the line the plane and the spring ride on (through -4, 21.2); its lower part (the
//   wheels) stands behind the plateau's edge and is clipped at the grass
const LA={bluff:{k:20/435,edge:879,tile:600},stand:{w:15,x1:-8.5,base:19.85},
  ramp:{x:-9.43,y:17.35,w:10.22,h:5.82},crowd:{cells:10,h:1.1,sink:.24,bob:.2}};
const PLANKS=[[127,580,287,308],[115,592,336,360],[115,600,385,462]];
function paintedLaunch(ctx,v,b,A,lw){
  const {X,Y,sc,now}=v, night=b.name==='night', grey=v.wx==='headwind'||v.wx==='gusts'||v.wx==='ceiling'?.42:v.wx==='thin'?.28:0;
  const T=im=>tinted(im,...(night?['#1f2c52',.55]:grey?['#7a8696',+(grey*.5).toFixed(2)]:b.name==='city'?['#f0a070',.12]:['#000',0]));
  // the grandstand and its crowd: back row first, each row behind its bench rail
  const S=LA.stand, k=S.w/A.stand.naturalWidth, sh=A.stand.naturalHeight*k, sx0=S.x1-S.w, stop=S.base+sh, stand=T(A.stand), crowd=T(A.crowd);
  ctx.drawImage(stand,X(sx0),Y(stop),S.w*sc,sh*sc);
  const cw=A.crowd.naturalWidth/LA.crowd.cells, ch=A.crowd.naturalHeight, ph=LA.crowd.h, pw=ph*cw/ch;
  PLANKS.forEach(([px0,px1,py0,py1],row)=>{
    const yt=stop-py0*k, n=Math.max(1,Math.floor((px1-px0)*k/(pw*.88)));
    for(let i=0;i<n;i++){const h=hs(i*7.7+row*3.1), x=sx0+(px0+(px1-px0)*(i+.5)/n)*k;
      const bob=Math.min(LA.crowd.bob,Math.abs(Math.sin(now/180*(1+v.hype)+h*9))*(.05+v.hype*.1+v.cheer*.14));
      ctx.drawImage(crowd,Math.floor(h*LA.crowd.cells)*cw,0,cw,ch,X(x-pw/2),Y(yt-LA.crowd.sink+bob+ph),pw*sc,ph*sc)}
    ctx.drawImage(stand,px0,py0,px1-px0,py1-py0,X(sx0+px0*k),Y(stop-py0*k),(px1-px0)*k*sc,(py1-py0)*k*sc)});
  // the catapult ramp, clipped at the grass line
  const R=LA.ramp;ctx.save();ctx.beginPath();ctx.rect(X(R.x)-2,Y(R.y+R.h)-2,R.w*sc+4,Y(20)-Y(R.y+R.h)+2);ctx.clip();
  ctx.drawImage(T(A.ramp),X(R.x),Y(R.y+R.h),R.w*sc,R.h*sc);ctx.restore();
  // the plateau in front: the picture with the cliff, then mirrored copies of its left part to the left
  const B=LA.bluff, bm=A.bluff.naturalWidth*B.k, bh=A.bluff.naturalHeight*B.k, bx0=-B.edge*B.k, bluff=T(A.bluff), tw=B.tile*B.k;
  ctx.drawImage(bluff,X(bx0),Y(bh),bm*sc,bh*sc);
  for(let i=1;bx0-tw*(i-1)>-400&&X(bx0-tw*(i-1))>-4;i++){const xa=bx0-tw*i;ctx.save();
    // each copy reaches 1 px into its right-hand neighbour, so no hairline of sky shows at the joins
    if(i%2){ctx.translate(X(xa+tw)+1,0);ctx.scale(-1,1);ctx.drawImage(bluff,0,0,B.tile,A.bluff.naturalHeight,0,Y(bh),tw*sc+1,bh*sc)}
    else ctx.drawImage(bluff,0,0,B.tile,A.bluff.naturalHeight,X(xa),Y(bh),tw*sc+1,bh*sc);
    ctx.restore()}
  welcome(ctx,v,lw);spring(ctx,v,lw);
}
// a painted banner hung on the bluff: the town welcomes the circus
function welcome(ctx,v,lw){
  const {X,Y,sc,now}=v;
  if(!v.town||sc<=4)return;const bx0=X(-24),bx1=X(-3),by0=Y(15.5),by1=Y(8.5),wv=Math.sin(now/900)*sc*.15;
  ctx.fillStyle=PAPER;ctx.strokeStyle=INK;ctx.lineWidth=lw;ctx.beginPath();ctx.moveTo(bx0,by0);ctx.quadraticCurveTo((bx0+bx1)/2,by0+sc*.6+wv,bx1,by0);ctx.lineTo(bx1,by1);ctx.quadraticCurveTo((bx0+bx1)/2,by1+sc*.6+wv,bx0,by1);ctx.closePath();ctx.fill();ctx.stroke();
  ctx.fillStyle=RED;ctx.fillRect(bx0+lw,by0+sc*.35,bx1-bx0-lw*2,Math.max(2,sc*.35));ctx.fillRect(bx0+lw,by1-sc*.7,bx1-bx0-lw*2,Math.max(2,sc*.35));
  ctx.fillStyle=INK;ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.font=`400 ${Math.round(sc*1.1)}px "Nunito", sans-serif`;ctx.fillText('Welcome to',(bx0+bx1)/2,by0+sc*1.9+wv*.5);
  ctx.font=`400 ${Math.round(sc*2.3)}px "Bowlby One", Impact, sans-serif`;ctx.fillStyle=RED;ctx.fillText(v.town,(bx0+bx1)/2,by0+sc*4.3+wv*.5);
}
function launchSite(ctx,v,b){
  const {X,Y,sc,now}=v, lw=Math.max(1,2.5), gy=Y(0);
  const x0=X(-400),x1=X(0),top=Y(20);
  if(x1<-40||x0>v.vw+40)return;
  const A={bluff:skyImg('bluff'),stand:skyImg('stand'),ramp:skyImg('ramp'),crowd:skyImg('crowd')};
  if(A.bluff&&A.stand&&A.ramp&&A.crowd){paintedLaunch(ctx,v,b,A,lw);return}
  // plateau with an earth face
  // an earth bluff: strata bands and a few stones, grass lip on top
  ctx.fillStyle=b.name==='night'?'#3a3230':'#b98a5a';ctx.fillRect(x0,top,x1-x0,gy-top);
  ctx.fillStyle=b.name==='night'?'rgba(0,0,0,.22)':'rgba(138,84,40,.45)';for(let i=0;i<5;i++){const yy=top+(gy-top)*(i+.6)/5.4;ctx.fillRect(x0,yy,x1-x0,Math.max(2,.45*sc))}
  ctx.fillStyle='rgba(34,40,58,.18)';for(let i=0;i<14;i++){const xx=X(-hs(i*3.1)*40),yy=top+(gy-top)*hs(i*5.3);if(xx>x0&&xx<x1){ctx.beginPath();ctx.ellipse(xx,yy,Math.max(2,.5*sc),Math.max(1.5,.3*sc),0,0,7);ctx.fill()}}
  ctx.fillStyle=b.ground;ctx.fillRect(x0,top-Math.max(2,.6*sc),x1-x0,Math.max(3,.8*sc));
  ctx.strokeStyle=INK;ctx.lineWidth=lw;ctx.beginPath();ctx.moveTo(x1,top);ctx.lineTo(x1,gy);ctx.stroke();
  welcome(ctx,v,lw);
  const W=(fn,x,y,s)=>{ctx.save();ctx.translate(X(x),Y(y));ctx.scale(sc*s,sc*s);fn(lw/(sc*s));ctx.restore()};
  // grandstand: three wooden tiers with a striped awning, the crowd bobbing (more when hyped)
  W(l=>{
    const g=ctx;g.lineWidth=l;g.strokeStyle=INK;
    for(let i=0;i<3;i++){g.fillStyle=i%2?WOOD:'#c98d52';g.fillRect(-10+i*1.2,-1.4-i*1.4,20-i*2.4,1.4);g.strokeRect(-10+i*1.2,-1.4-i*1.4,20-i*2.4,1.4)}
    for(let i=0;i<3;i++){const n=14-i*2;for(let j=0;j<n;j++){const x=-9+i*1.2+(j+.5)*(18-i*2.4)/n,h=hs(j*7.7+i*3.1);
      const bob=Math.abs(Math.sin(now/180*(1+v.hype)+h*9))*(.15+v.hype*.55+v.cheer*.8);const y=-1.4-i*1.4-.55-bob;
      g.fillStyle=['#d2402f','#3b9aa6','#e9a93b','#7a4fa0','#fbf5e8','#4fa35b'][Math.floor(h*6)];g.fillRect(x-.32,y,.64,.6);
      g.fillStyle=['#f0c08a','#c98d62','#8a5a3c','#f6d3b0'][Math.floor(hs(h*40)*4)];g.beginPath();g.arc(x,y-.3,.3,0,7);g.fill();
      if(v.cheer>.2&&h>.5){g.strokeStyle=INK;g.beginPath();g.moveTo(x-.2,y);g.lineTo(x-.45,y-.8-bob);g.moveTo(x+.2,y);g.lineTo(x+.45,y-.8-bob);g.stroke()}}}
    g.strokeStyle=INK;g.fillStyle=WOOD2;g.fillRect(-10.2,-7.2,.4,7.2);g.fillRect(9.8,-7.2,.4,7.2);
    for(let i=0;i<10;i++){g.fillStyle=i%2?CANVAS:RED;g.beginPath();g.moveTo(-10.5+i*2.1,-7.4);g.lineTo(-8.4+i*2.1,-7.4);g.lineTo(-9.45+i*2.1,-6.3);g.closePath();g.fill();g.stroke()}
    g.fillStyle=RED;g.fillRect(-10.6,-8.2,21.2,.9);g.strokeRect(-10.6,-8.2,21.2,.9);
  },-17,20,1);
  // bunting from the stand to the ramp
  ctx.strokeStyle=INK;ctx.lineWidth=Math.max(1,lw*.6);ctx.beginPath();const bx0=X(-6.6),by=Y(28),bx1=X(-3),by1=Y(25.5);ctx.moveTo(bx0,by);ctx.quadraticCurveTo((bx0+bx1)/2,Y(25),bx1,by1);ctx.stroke();
  for(let i=1;i<9;i++){const t=i/9,x=lerp(bx0,bx1,t),y=lerp(by,by1,t)+Math.sin(t*Math.PI)*(Y(25)-by)*.9,s=Math.max(3,.6*sc);
    ctx.fillStyle=[RED,BRASS,'#3b9aa6',CANVAS][i%4];ctx.beginPath();ctx.moveTo(x-s*.6,y);ctx.lineTo(x+s*.6,y);ctx.lineTo(x,y+s*1.2+Math.sin(now/300+i)*s*.15);ctx.closePath();ctx.fill();ctx.lineWidth=Math.max(1,lw*.6);ctx.stroke()}
  // the wooden launch ramp with a coiled spring
  W(l=>{const g=ctx;g.lineWidth=l;g.strokeStyle=INK;g.fillStyle=WOOD;
    g.beginPath();g.moveTo(-5,0);g.lineTo(2,0);g.lineTo(2,-1);g.lineTo(-5,-.2);g.closePath();g.fill();g.stroke();
    g.fillStyle=WOOD2;g.fillRect(-4.6,-.1,.4,.1);g.beginPath();g.moveTo(-6,-.1);g.lineTo(1.6,-2.9);g.lineTo(2.2,-2.4);g.lineTo(-5.6,.3);g.closePath();g.fill();g.stroke();
    g.strokeStyle=INK;g.lineWidth=l;g.fillStyle=RED;g.fillRect(.9,-4.4,.25,2);g.beginPath();g.moveTo(1.15,-4.4);g.lineTo(2.6,-4);g.lineTo(1.15,-3.6);g.closePath();g.fill();g.stroke();
  },-2,20,1);
  spring(ctx,v,lw);
}
// the catapult spring along the rail, behind the craft (which starts at -4, 21.2, nose up 20°): squeezed while the
// plane is pulled back (v.pull 0..1), then it fires and wobbles out to its rest length (v.launchT = seconds since launch)
function spring(ctx,v,lw){
  const {X,Y,sc}=v, c=Math.cos(.349), s=Math.sin(.349), cx=-4, cy=21.2;
  let L=2.8;
  if(v.pull>0)L-=v.pull*1.4;
  else if(v.launchT>=0&&v.launchT<1.5)L*=1+.22*Math.exp(-v.launchT*5)*Math.sin(v.launchT*34);
  const ax=cx-c*3.4, ay=cy-s*3.4, ex=ax+c*L, ey=ay+s*L, n=8, r=.34;
  // the coil: a zigzag across the rail line, ink under tin
  const pts=[[ax,ay]];
  for(let i=0;i<n;i++){const k=(i+.5)/n,sg=i%2?-1:1;pts.push([ax+c*L*k-s*r*sg,ay+s*L*k+c*r*sg])}
  pts.push([ex,ey]);
  const path=()=>{ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(X(x),Y(y)):ctx.moveTo(X(x),Y(y)))};
  const w=Math.max(1.5,.14*sc);ctx.lineJoin='round';ctx.lineCap='round';
  path();ctx.strokeStyle=INK;ctx.lineWidth=w+lw*1.6;ctx.stroke();
  path();ctx.strokeStyle='#b9c3c9';ctx.lineWidth=w;ctx.stroke();
  // the back stop and the pusher plate
  const plate=(x,y,h,col)=>{ctx.beginPath();ctx.moveTo(X(x+s*h),Y(y-c*h));ctx.lineTo(X(x-s*h),Y(y+c*h));ctx.strokeStyle=INK;ctx.lineWidth=Math.max(3,.32*sc)+lw*1.6;ctx.stroke();ctx.strokeStyle=col;ctx.lineWidth=Math.max(3,.32*sc);ctx.stroke()};
  plate(ax,ay,.55,WOOD2);plate(ex,ey,.5,RED);
}

/* ---------- wooden distance signposts and the BEST pennant ---------- */
function signposts(ctx,v,best){
  const {X,Y,sc,left,right}=v, gy=Y(0);
  const steps=[10,50,100,500,1000,5000,1e4,5e4,1e5,5e5,1e6,5e6,1e7];
  const sp=steps.find(s=>s*sc>=110)||steps[steps.length-1];
  ctx.font='400 11px "Bowlby One", Impact, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
  for(let k=Math.max(1,Math.floor(left/sp));k<=Math.ceil(right/sp);k++){const d=k*sp,px=X(d);
    const label=d>=1000?(d/1000)+' km':d+' m',w=ctx.measureText(label).width+12;
    ctx.fillStyle=WOOD2;ctx.fillRect(px-1.5,gy-18,3,18);
    ctx.fillStyle=PAPER;ctx.strokeStyle=INK;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(px-w/2,gy-31);ctx.lineTo(px+w/2,gy-31);ctx.lineTo(px+w/2+6,gy-24);ctx.lineTo(px+w/2,gy-17);ctx.lineTo(px-w/2,gy-17);ctx.closePath();ctx.fill();ctx.stroke();
    ctx.fillStyle=INK;ctx.fillText(label,px+2,gy-23.5)}
  if(best>0){const px=X(best);if(px>-30&&px<v.vw+30){ctx.strokeStyle=INK;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(px,gy);ctx.lineTo(px,gy-48);ctx.stroke();
    ctx.fillStyle=RED;ctx.beginPath();ctx.moveTo(px,gy-48);ctx.lineTo(px+30,gy-41+Math.sin(v.now/250)*2);ctx.lineTo(px,gy-34);ctx.closePath();ctx.fill();ctx.stroke();
    ctx.fillStyle=PAPER;ctx.font='400 9px "Bowlby One", Impact, sans-serif';ctx.fillText('BEST',px+12,gy-41)}}
}

/* ---------- clouds: flat poster clouds with a shade band ---------- */
function clouds(ctx,v,b,night,grey){
  const {X,Y,sc,left,right,vw,vh}=v;
  if((right-left)/400>200)return;
  // painted clouds take the light of the hour: blue-grey at night, a warm wash at sunset, grey under storms
  const tint=night?['#2e3f66',.62]:grey?['#8a96a6',+(grey*.7).toFixed(2)]:b.name==='city'?['#f0a070',.22]:['#000',0];
  for(let k=Math.floor(left/400)-1;k<=Math.ceil(right/400)+1;k++){const h=hs(k*2.3);if(h>.6)continue;
    const cx=k*400+hs(k*4.4)*300,cy=150+hs(k*6.6)*900,w=30+hs(k*8.8)*40;const px=X(cx),py=Y(cy),pw=w*sc;
    if(pw<4||py<-pw||py>vh+pw||px<-pw*1.5||px>vw+pw*1.5)continue;
    // painted: never smaller than a little cloud on screen (zoomed far out a 40 m cloud would shrink to a speck)
    const im=skyImg('cloud'+(1+Math.floor(hs(k*5.5)*6)));
    if(im){const w2=Math.max(pw*1.25,70+hs(k*8.8)*60),h2=w2*im.naturalHeight/im.naturalWidth;
      ctx.drawImage(tinted(im,tint[0],tint[1]),px-w2/2,py-h2*.62,w2,h2);continue}
    const puff=(c)=>{ctx.fillStyle=c;ctx.beginPath();ctx.ellipse(px,py,pw*.5,pw*.17,0,0,7);ctx.ellipse(px-pw*.22,py-pw*.08,pw*.24,pw*.17,0,0,7);ctx.ellipse(px+pw*.12,py-pw*.13,pw*.26,pw*.2,0,0,7);ctx.ellipse(px+pw*.34,py-pw*.02,pw*.16,pw*.12,0,0,7);ctx.fill()};
    ctx.save();ctx.translate(0,pw*.05);puff(night?'rgba(20,30,52,.6)':'rgba(34,40,58,.12)');ctx.restore();
    puff(night?'#2e3f66':CANVAS);
  }
}

/* ---------- thermals: shimmering columns with a hawk riding them ---------- */
// above about 4 km a sea of cloud tops (at 3.6 km) rolls in below the craft (Cloud nine is at 5 km); it fades in with altitude and
// hides the ground. Puffs sit at fixed world positions, sized in meters, so they scroll and zoom like the world.
function cloudSea(ctx,v){
  const alt=v.camY;if(alt<3900)return;
  const a=clamp((alt-3900)/800,0,1),top=v.Y(3600);if(top>v.vh+40)return;
  const step=260,k0=Math.floor(v.left/step)-2,k1=Math.ceil(v.right/step)+2;
  const im=skyImg('cloudSea');
  if(im){ // the strip is 700 m tall in the world, its puffs topping out around 3.6 km; flat cloud below it
    const h=700*v.sc,w=h*im.naturalWidth/im.naturalHeight,y0=v.Y(3600+700*.18),tw=w/v.sc,k=Math.floor(v.left/tw);
    ctx.save();ctx.globalAlpha=a;
    for(let x=v.X(k*tw);x<v.vw;x+=w)ctx.drawImage(im,x,y0,w+.5,h);
    ctx.fillStyle='#e9ecf0';ctx.fillRect(0,y0+h-2,v.vw,v.vh);ctx.restore();return}
  ctx.save();ctx.globalAlpha=a;
  // body: a soft band from the cloud tops down off the screen
  const g=ctx.createLinearGradient(0,top,0,Math.min(v.vh,top+v.vh*.5));g.addColorStop(0,'#fbf5e8');g.addColorStop(1,'#d9dfe6');
  ctx.fillStyle=g;ctx.fillRect(0,top+8,v.vw,v.vh-top);
  ctx.fillStyle='#fbf5e8';ctx.strokeStyle=INK;ctx.lineWidth=2.5;
  for(const pass of [0,1])for(let k=k0;k<=k1;k++){const h=hs(k*4.1+9),r=(150+h*230)*v.sc,x=v.X(k*step+hs(k*1.7)*120),y=top+18*v.sc+(1-h)*60*v.sc;
    ctx.beginPath();ctx.arc(x,y,r,Math.PI,0);if(pass)ctx.fill();else ctx.stroke()}
  ctx.fillRect(0,top+30*v.sc,v.vw,v.vh);
  ctx.restore();
}
function thermals(ctx,v,st){
  const {X,Y,sc,left,right,now}=v, gy=Y(0);
  if((right-left)/120>300)return;
  for(let k=Math.floor(left/120)-1;k<=Math.ceil(right/120)+1;k++){const t=thermalSeg(k,st);if(!t)continue;const px=X(t.cx),w=22*sc;if(px<-w||px>v.vw+w)continue;
    const ty=Y(t.top);const gr=ctx.createLinearGradient(0,gy,0,ty);gr.addColorStop(0,'rgba(255,236,190,.36)');gr.addColorStop(1,'rgba(255,236,190,0)');
    ctx.fillStyle=gr;ctx.fillRect(px-w/2,ty,w,gy-ty);
    // warm air curling upward: swirls that rise, swell and fade, each ending in an arrowhead, and chevrons up the middle
    const ph=(now/1600)%1, r=clamp(w*.2,5,34), n=w>160?6:4;ctx.lineCap='round';ctx.lineJoin='round';
    for(let i=0;i<n;i++){const k=(i/n+ph)%1,yy=lerp(gy,ty,k),sx=px+(i%2?1:-1)*w*(n>4?.12+.1*(i%3):.18),a=Math.sin(k*Math.PI),rr=r*(.7+.5*k),a0=now/500*(i%2?-1:1)+i;
      if(yy<ty||yy>gy)continue;
      ctx.beginPath();
      for(let j=0;j<=14;j++){const t=a0+j/14*4.4,q=rr*(.35+.65*j/14);const x=sx+Math.cos(t)*q,y=yy-j*rr*.06+Math.sin(t)*q*.55;j?ctx.lineTo(x,y):ctx.moveTo(x,y)}
      const t1=a0+4.4,ex=sx+Math.cos(t1)*rr,ey=yy-14*rr*.06+Math.sin(t1)*rr*.55,hs2=Math.max(3,rr*.35);
      ctx.moveTo(ex-hs2,ey+hs2*.2);ctx.lineTo(ex,ey-hs2*.6);ctx.lineTo(ex+hs2,ey+hs2*.2);
      ctx.strokeStyle=`rgba(190,112,50,${a*.35})`;ctx.lineWidth=4.5;ctx.stroke();
      ctx.strokeStyle=`rgba(255,248,232,${a*.9})`;ctx.lineWidth=2.2;ctx.stroke()}
    const cw=Math.max(4,Math.min(w*.12,16));
    for(let i=0;i<3;i++){const k=(i/3+ph*1.4)%1,yy=lerp(gy,ty,k);ctx.globalAlpha=Math.sin(k*Math.PI);ctx.beginPath();ctx.moveTo(px-cw,yy+cw*.6);ctx.lineTo(px,yy-cw*.2);ctx.lineTo(px+cw,yy+cw*.6);
      ctx.strokeStyle='rgba(190,112,50,.3)';ctx.lineWidth=5;ctx.stroke();ctx.strokeStyle='rgba(255,248,232,.75)';ctx.lineWidth=2.5;ctx.stroke()}
    ctx.globalAlpha=1;
    // a hawk circling near the top
    const a=now/1400+k,hx=px+Math.cos(a)*w*.6,hy=lerp(gy,ty,.75)+Math.sin(a)*w*.2,hsz=Math.max(4,.9*sc);
    ctx.strokeStyle=INK;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(hx-hsz,hy-hsz*.3);ctx.quadraticCurveTo(hx-hsz*.4,hy-hsz*.7,hx,hy);ctx.quadraticCurveTo(hx+hsz*.4,hy-hsz*.7,hx+hsz,hy-hsz*.3);ctx.stroke();
  }
}

/* ---------- storms ---------- */
function stormFx(ctx,v,st,wx){
  const {vw,vh,now,Y}=v;
  if(st.ceiling){const cy=Y(st.ceiling);if(cy>-40){
    const g=ctx.createLinearGradient(0,cy-160,0,cy+30);g.addColorStop(0,'rgba(44,50,64,.95)');g.addColorStop(1,'rgba(64,72,88,0)');ctx.fillStyle=g;ctx.fillRect(0,0,vw,cy+30);
    ctx.fillStyle='#3a4152';ctx.beginPath();ctx.moveTo(0,0);for(let x=0;x<=vw+30;x+=26){const u=x+parOff(v,.3);ctx.lineTo(x,cy-6-Math.abs(Math.sin(u*.021))*20)}ctx.lineTo(vw,0);ctx.closePath();ctx.fill();
    ctx.strokeStyle=INK;ctx.lineWidth=2.5;ctx.stroke();
    if(Math.random()<.012){ctx.strokeStyle='#ffe08a';ctx.lineWidth=3;ctx.beginPath();let x=Math.random()*vw,y=cy;ctx.moveTo(x,y);for(let i=0;i<5;i++){x+=(Math.random()-.5)*40;y+=26;ctx.lineTo(x,y)}ctx.stroke()}}}
  if(wx==='headwind'||wx==='gusts'){
    // rain/wind streaks across the screen
    ctx.strokeStyle='rgba(251,245,232,.45)';ctx.lineWidth=2;
    for(let i=0;i<26;i++){const spd=wx==='headwind'?320+hs(i)*160:60,vy=wx==='gusts'?Math.sin(now/700+i)*140:40;
      const x=((hs(i*7.1)*(vw+120)-now/1000*spd)%(vw+120)+vw+120)%(vw+120)-60,y=((hs(i*3.7)*vh+now/1000*vy)%vh+vh)%vh;
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+(wx==='headwind'?30:6),y+(wx==='gusts'?-Math.sign(vy)*16:4));ctx.stroke()}
  }
  // each storm has its own sky: wrap(i,spd) places particle i in screen space, drifting with the camera (par) and time
  const wrap=(i,par,sx,sy)=>[((hs(i*7.1)*(vw+120)-parOff(v,par)-now/1000*sx)%(vw+120)+vw+120)%(vw+120)-60,((hs(i*3.7)*vh+now/1000*sy)%vh+vh)%vh];
  ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
  if(wx==='headwind'){ // leaves tumbling past
    for(let i=0;i<12;i++){const [x,y]=wrap(i+40,.6,260+hs(i)*120,20),a=now/200+i,r=7+hs(i*2)*4;
      ctx.save();ctx.translate(x,y);ctx.rotate(a);ctx.scale(1,.45+.55*Math.abs(Math.sin(a*.7)));ctx.fillStyle=['#c96a2b','#e9a93b','#8f9a3c'][i%3];ctx.strokeStyle=INK;ctx.lineWidth=1.5;
      ctx.beginPath();ctx.moveTo(-r,0);ctx.quadraticCurveTo(0,-r*.8,r,0);ctx.quadraticCurveTo(0,r*.8,-r,0);ctx.fill();ctx.stroke();ctx.restore()}}
  else if(wx==='gusts'){ // gust curls: little whirls that bob up and down
    ctx.strokeStyle='rgba(251,245,232,.6)';ctx.lineWidth=2.2;
    for(let i=0;i<6;i++){const [x,y0]=wrap(i+60,.3,30,0),y=y0+Math.sin(now/700+i)*40,r=10+hs(i*5)*8,a0=now/300+i;ctx.beginPath();
      for(let j=0;j<=16;j++){const t=a0+j/16*5,q=r*(1-j/20);const px=x+j*2.2+Math.cos(t)*q*.4,py=y+Math.sin(t)*q*.4;j?ctx.lineTo(px,py):ctx.moveTo(px,py)}ctx.stroke()}}
  else if(wx==='ceiling'&&st.ceiling){ // rain falling from the cloud deck
    const cy=Y(st.ceiling);if(cy<vh){ctx.strokeStyle='rgba(200,214,232,.5)';ctx.lineWidth=1.5;ctx.beginPath();
      for(let i=0;i<60;i++){const [x,y0]=wrap(i+80,.15,40,520),y=Math.max(cy,0)+y0*(1-Math.max(cy,0)/vh);ctx.moveTo(x,y);ctx.lineTo(x-4,y+14)}ctx.stroke()}}
  else if(wx==='thin'){ // thin air: ice glints twinkling high up, a pale violet wash at the top
    const g=ctx.createLinearGradient(0,0,0,vh*.6);g.addColorStop(0,'rgba(196,184,232,.28)');g.addColorStop(1,'rgba(196,184,232,0)');ctx.fillStyle=g;ctx.fillRect(0,0,vw,vh*.6);
    ctx.fillStyle='#fbf5e8';for(let i=0;i<24;i++){const [x,y]=wrap(i+120,.02,6,-8),k=Math.max(0,Math.sin(now/400+i*1.7));if(k<.2)continue;const r=1.5+k*3.5;
      ctx.globalAlpha=k*.85;ctx.beginPath();ctx.moveTo(x,y-r*2);ctx.lineTo(x+r*.5,y);ctx.lineTo(x,y+r*2);ctx.lineTo(x-r*.5,y);ctx.closePath();ctx.moveTo(x-r*2,y);ctx.lineTo(x,y-r*.5);ctx.lineTo(x+r*2,y);ctx.lineTo(x,y+r*.5);ctx.closePath();ctx.fill()}
    ctx.globalAlpha=1}
  else if(wx==='cargo'){ // mail run: loose letters fluttering across the sky
    for(let i=0;i<7;i++){const [x,y]=wrap(i+150,.4,40,12),a=Math.sin(now/500+i)*.6,fl=Math.abs(Math.cos(now/260+i*2)),w2=9,h2=6*(.4+.6*fl);
      ctx.save();ctx.translate(x,y+Math.sin(now/800+i)*14);ctx.rotate(a);ctx.fillStyle=CANVAS;ctx.strokeStyle=INK;ctx.lineWidth=1.5;
      ctx.beginPath();ctx.rect(-w2,-h2,w2*2,h2*2);ctx.fill();ctx.stroke();ctx.beginPath();ctx.moveTo(-w2,-h2);ctx.lineTo(0,h2*.2);ctx.lineTo(w2,-h2);ctx.stroke();
      ctx.fillStyle=RED;ctx.fillRect(w2*.35,-h2*.8,w2*.45,Math.max(1.5,h2*.6));ctx.restore()}}
  else if(wx==='ration'){ // fuel rationing: a dry, hot day, heat haze rippling over the ground
    const g=ctx.createLinearGradient(0,vh*.4,0,vh);g.addColorStop(0,'rgba(240,170,90,0)');g.addColorStop(1,'rgba(240,170,90,.22)');ctx.fillStyle=g;ctx.fillRect(0,vh*.4,vw,vh*.6);
    ctx.strokeStyle='rgba(255,236,190,.5)';ctx.lineWidth=2.5;const gy=Math.min(vh,Y(0));
    for(let i=0;i<7;i++){const y=gy-20-i*((gy-vh*.45)/7);if(y<0)continue;ctx.beginPath();for(let x=0;x<=vw;x+=14){const yy=y+Math.sin(x*.03+now/300+i*2)*3;x?ctx.lineTo(x,yy):ctx.moveTo(x,yy)}ctx.stroke()}}
  else if(wx==='short'){ // short catapult: crows on the wing, a sign of a bad start
    ctx.strokeStyle=INK;ctx.lineWidth=2.5;
    for(let i=0;i<8;i++){const [x,y0]=wrap(i+190,.25,-30,0),y=y0*.5+Math.sin(now/900+i)*10,f=Math.sin(now/120+i*1.3)*.6,r=9+hs(i)*5;
      ctx.beginPath();ctx.moveTo(x-r,y-r*f);ctx.quadraticCurveTo(x-r*.4,y-r*.4,x,y);ctx.quadraticCurveTo(x+r*.4,y-r*.4,x+r,y-r*f);ctx.stroke()}}
  ctx.restore();
}

/* ---------- the whole backdrop ---------- */
// v: {vw, vh, sc, X, Y, camX, camY, left, right, now, stage, wx, st, best, hype, cheer}
function drawWorld(ctx,v){
  parStep(v);
  const b=biomeOf(v.stage), night=b.name==='night', alt=v.camY;
  // sky: biome colors, darkening toward deep blue with altitude, storm-grey under weather fronts
  const a1=clamp(alt/5000,0,1), a2=clamp((alt-5000)/30000,0,1);
  let top=mix(mix(b.sky[0],'#1d4f9c',a1*(night?.2:1)),'#03050f',a2), bot=mix(mix(b.sky[1],'#6fa3d8',a1*(night?.2:1)),'#0a1230',a2);
  const grey=v.wx==='headwind'||v.wx==='gusts'||v.wx==='ceiling'?.42:v.wx==='thin'?.28:0;
  if(grey){top=mix(top,night?'#141c2c':'#5a6878',grey);bot=mix(bot,night?'#26324a':'#a9b4bf',grey)}
  const sky=ctx.createLinearGradient(0,0,0,v.vh);sky.addColorStop(0,top);sky.addColorStop(1,bot);ctx.fillStyle=sky;ctx.fillRect(0,0,v.vw,v.vh);
  v.skyTop=top; // the UI tints the status bar strip with it
  // stars at night or high up
  const starA=night?Math.max(.8-a1*.2,.6):clamp((alt-4000)/20000,0,1);
  if(starA>0){ctx.fillStyle=`rgba(255,248,225,${starA})`;for(let i=0;i<120;i++){const sx=((hs(i*1.7)*v.vw*1.3-parOff(v,.0004))%v.vw+v.vw)%v.vw,sy=hs(i*3.3)*v.vh*.8;const s=hs(i)*1.8+.6;ctx.fillRect(sx,sy,s,s)}}
  // sun or moon: a flat disc with a soft halo
  if(!grey){const [fx,fy,col,moon]=b.sun,sx=v.vw*fx,sy=v.RES+v.vh*fy;
    const hg=ctx.createRadialGradient(sx,sy,6,sx,sy,110);hg.addColorStop(0,moon?'rgba(243,236,210,.35)':'rgba(255,236,190,.65)');hg.addColorStop(1,'rgba(255,236,190,0)');ctx.fillStyle=hg;ctx.fillRect(sx-110,sy-110,220,220);
    const im=skyImg(b.body);
    if(im){const d=clamp(Math.min(v.vw,v.vh)*(moon?.15:.19),52,moon?88:110);ctx.drawImage(im,sx-d/2,sy-d/2,d,d*im.naturalHeight/im.naturalWidth)}
    else{ctx.fillStyle=col;ctx.beginPath();ctx.arc(sx,sy,moon?15:20,0,7);ctx.fill();ctx.strokeStyle=INK;ctx.lineWidth=2.5;ctx.stroke();
      if(moon){ctx.fillStyle='rgba(34,40,58,.18)';ctx.beginPath();ctx.arc(sx-4,sy-3,3,0,7);ctx.arc(sx+5,sy+4,2.2,0,7);ctx.fill()}}}
  // far above, the planet's curve rises at the bottom of the screen (from 15 km, full at 30 km): those flights had only
  // a darkening sky until 0.16
  if(alt>15000){const im=skyImg('earth');if(im){const w=Math.max(v.vw*1.15,v.vh*2.4),h=w*im.naturalHeight/im.naturalWidth,show=Math.min(h*.62,v.vh*.38);
    ctx.save();ctx.globalAlpha=clamp((alt-15000)/15000,0,1);ctx.drawImage(im,(v.vw-w)/2,v.vh-show,w,h);ctx.restore()}}
  // night finale: searchlights sweeping from the city
  if(night){for(let i=0;i<3;i++){const ang=-Math.PI/2+Math.sin(v.now/1800+i*2.1)*.5,bx=v.vw*(.2+i*.3),by=v.Y(0);
    ctx.fillStyle='rgba(255,240,190,.08)';ctx.beginPath();ctx.moveTo(bx,by);ctx.lineTo(bx+Math.cos(ang-.06)*v.vh*1.4,by+Math.sin(ang-.06)*v.vh*1.4);ctx.lineTo(bx+Math.cos(ang+.06)*v.vh*1.4,by+Math.sin(ang+.06)*v.vh*1.4);ctx.closePath();ctx.fill()}}
  clouds(ctx,v,b,night,grey);
  stormFx(ctx,v,v.st,v.wx);
  const gy=v.Y(0);
  if(gy<v.vh+260){
    const sp=layersOf(b.name);
    if(sp&&ready(sp.far))paintedLayer(ctx,v,sp.far,clamp(v.vh*.3,110,250),.05,'#8a96a6',+(grey*.6).toFixed(2));
    else silhouette(ctx,v,b.far[1],grey?mix(b.far[0],'#8a96a6',grey*.6):b.far[0],70,90,.05,1.3);
    if(sp&&ready(sp.near))paintedLayer(ctx,v,sp.near,clamp(v.vh*.26,90,215),.12,'#7a8696',+(grey*.5).toFixed(2));
    else silhouette(ctx,v,b.near[1],grey?mix(b.near[0],'#7a8696',grey*.5):b.near[0],34,50,.12,4.1);
    if(night&&!(sp&&ready(sp.near))){ // lit windows in the near skyline (painted layers bring their own)
      ctx.fillStyle='rgba(255,215,122,.8)';for(let i=0;i<40;i++){const x=((hs(i*5.7)*v.vw*1.5-parOff(v,.12))%(v.vw+40)+v.vw+40)%(v.vw+40)-20,y=gy-10-hs(i*2.9)*48;ctx.fillRect(x,y,3,4)}}
    // ground: two bands with grass tufts along the edge
    ctx.fillStyle=b.ground;ctx.fillRect(0,gy,v.vw,Math.max(0,v.vh-gy));
    ctx.fillStyle=b.ground2;ctx.fillRect(0,gy+Math.max(6,.8*v.sc),v.vw,Math.max(0,v.vh-gy));
    ctx.strokeStyle=INK;ctx.lineWidth=2.5;ctx.beginPath();ctx.moveTo(0,gy);ctx.lineTo(v.vw,gy);ctx.stroke();
    if(v.sc>2){ctx.strokeStyle=b.ground2;ctx.lineWidth=2;ctx.beginPath();const sp=Math.max(10,1.4*v.sc),off=((v.camX*v.sc)%sp+sp)%sp;
      for(let x=-off;x<v.vw;x+=sp){ctx.moveTo(x,gy+1);ctx.lineTo(x+3,gy-4)}ctx.stroke()}
    // props along the ground, skipped when too small to see
    // over a painted backdrop only small ground clutter stays (it shows speed); the code-drawn trees, barns, lighthouses
    // and lamps would clash with the painted ones
    const painted=sp&&ready(sp.near);
    if(v.sc>1.1){const seg=30,lw=2.5;
      for(let k=Math.floor(v.left/seg)-1;k<=Math.ceil(v.right/seg)+1;k++){if(k<1)continue;const h=hs(k*7.3+v.stage*1.7);if(h>.55)continue;
        const type=pickProp(b.props,hs(k*3.9+v.stage));if(!type||painted&&!SMALL_PROPS.has(type))continue;const size=PROP_SIZE[type]||3;if(size*v.sc<6)continue;
        const x=k*seg+hs(k*1.3)*18;const px=v.X(x);if(px<-size*v.sc*2||px>v.vw+size*v.sc*2)continue;
        ctx.save();ctx.translate(px,gy);ctx.scale(v.sc,v.sc);drawProp(ctx,type,lw/v.sc,v.now/1000,k,night);ctx.restore()}}
    launchSite(ctx,v,b);
    signposts(ctx,v,v.best);
  }
  thermals(ctx,v,v.st);
  cloudSea(ctx,v);
}
// the grain over everything (call last, before the HUD)
function drawGrain(ctx,vw,vh){ctx.fillStyle=halftonePattern(ctx);ctx.fillRect(0,0,vw,vh)}

export { BIOMES, biomeOf, drawWorld, drawGrain, preloadLayers };
