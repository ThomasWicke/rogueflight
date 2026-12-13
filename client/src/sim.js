// Wingnut Circus simulation core: pure game logic, no DOM.
// Physics (step), craft assembly (makeCraft), scoring (scoreFlight), economy and run state (newRun, settleFlight).
// Imported by the browser UI (ui.js) and by the node tests/tools, so keep it free of window/document.
const GIMBAL=.4, NEUT=.8, PAR=.0016, VAC=.002, VAC2=1.5e-4, C_LIGHT=299792458, G0=9.81, COLS=7, ROWS=5, COCKPIT={c:2,r:2};
const MAXMODS=5, FLIGHTS=3, CONTRACTS=8, FLIGHT_TIME=120, DAILY_COINS=100;
// the physics step: callers advance step() in fixed 1/120 s steps so a flight is reproducible from its inputs
const SIM_DT=1/120;
// style goals a dedicated build can reach: Redline (500 km/h, needs a strong rocket build) and Cloud nine (5 km, balloons
// with Weather Envelope Lv 2+, or balloons then rockets). The old sound barrier and 100 km were out of reach for any craft.
const REDLINE=500/3.6, CLOUD9=5000, RAM_V=400/3.6, HOT_V=300/3.6;
// altitude milestones: peak height pays flat bonuses added to the base (so multipliers apply). ALT_AT are the heights,
// ALT_PAY what each adds; past the table a milestone every ALT_STEP m adds ALT_MORE more than the one before.
// It is a landing bonus: only a landing collects it (ALT_CRASH / ALT_AIR are what a crash or a flight that ends in the
// air keep; both 0, but Golden Parachute keeps part of it in the air). Partial credit for everyone was tried: at x0.5 /
// x0.75, 4 balloons just floating up to 1.7 km scored about as much as a well-flown propeller plane. Rubber Hull lets a
// wingless craft bounce to a stop and land.
// Distance milestones (0.12) are the same ladder at 5x the spacing (500, 1250, 2500, 3750, 5000 m, then every 1250 m) with
// the same pay, also a landing bonus, so flying far grows faster than linear too (logged flights: median 850 m, 90% under
// 3.3 km, 99% under 9.5 km; landed heights: median 65 m, 90% under 440 m, 99% under 4.1 km).
const ALT_CRASH=0, ALT_AIR=0;
const ALT_AT=[100,250,500,750,1000], ALT_PAY=[200,300,500,750,1000], ALT_STEP=250, ALT_MORE=250;
const DIST_AT=ALT_AT.map(x=>x*5), DIST_STEP=ALT_STEP*5;
// a milestone ladder: at(k) where milestone k sits, count(x) how many are passed, reached(x) the last one, bonus(x) the pay
function ladder(AT,PAY,STEP,MORE){
  const at=k=>k<AT.length?AT[k]:AT[AT.length-1]+(k-AT.length+1)*STEP;
  const count=x=>{let k=0;while(x>=at(k))k++;return k};
  return {count,reached:x=>{const k=count(x);return k?at(k-1):0},
    bonus:x=>{let t=0,last=0;for(let k=0,n=count(x);k<n;k++){last=k<PAY.length?PAY[k]:last+MORE;t+=last}return t}};
}
const ALT=ladder(ALT_AT,ALT_PAY,ALT_STEP,ALT_MORE), DIST=ladder(DIST_AT,ALT_PAY,DIST_STEP,ALT_MORE);
const altMilestones=ALT.count, altReached=ALT.reached, altBonus=ALT.bonus;
const distMilestones=DIST.count, distReached=DIST.reached, distBonus=DIST.bonus;
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
// Gameplay randomness: each run carries its own seeded generator state (run.rs, mulberry32), so one seed fixes the shop,
// packs, weather and storm rewards for everyone (daily puzzles, shared rooms, replays). Entry points that roll dice for a run
// set it as the current run; with no current run (or an old save without rs) rolls fall back to Math.random.
let CUR=null;
function rnd(){if(CUR&&CUR.rs!=null){let t=(CUR.rs=(CUR.rs+0x6d2b79f5)>>>0);t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296}return Math.random()}
const seeded=(run,fn)=>{const prev=CUR;CUR=run;try{return fn()}finally{CUR=prev}};

/* ---------- parts ---------- */
const PARTS={
  cockpit:{name:'Cockpit',d:'The goat, plus a little fuel',mass:1.0,price:0,mount:'all four sides',blurb:'Holds the pilot and a small fuel reserve. Drag it to move it; it works like a frame.'},
  wing:{name:'Wing',d:'Lift, grows with speed',mass:0.4,price:4,mount:'left, right or bottom edge, to a frame, tank or the cockpit',blurb:'Lift grows with speed. Flies best with its lift just behind the center of mass. Useless in thin air.'},
  prop:{name:'Propeller',d:'Steady push, weaker up high',mass:0.7,price:5,mount:'left edge only, to a frame, tank or the cockpit, with a free square in front',blurb:'Steady thrust while fuel lasts. Needs air. Keep it level with the center of mass or it pitches the nose.'},
  rocket:{name:'Rocket',d:'Strong push in any air, for height',mass:0.9,price:6,mount:'top, bottom or nose edge, to a frame, tank or the cockpit, with a free square behind for the exhaust',blurb:'Strong push that works in any air, where propellers fade: the way to height and its landing bonus. Hold Boost to fire; burns 4 fuel per second. Off-center rockets flip the craft.'},
  tank:{name:'Fuel tank',d:'Fuel, holds parts together',mass:0.6,price:4,mount:'all four sides, and passes connections on like a frame',blurb:'Adds fuel and weight, and works as structure. Use tanks to move the center of mass.'},
  balloon:{name:'Balloon',d:'Lift, weaker up high, bursts at 2 km',mass:0.15,price:4,mount:'bottom edge only (the string), to a frame, tank or the cockpit',blurb:'Pulls upward where it is tied and weakens as the air thins. Bursts above 2 km.'},
  frame:{name:'Frame',d:'Light, holds parts together',mass:0.45,price:3,mount:'all four sides, and passes connections on',blurb:'Light structure. Frames, tanks and the cockpit carry connections onward; everything else must bolt to one of them.'},
  // experimental parts (the parts branch): drop a stage, cut drag, earn coins. rareOnly: rare parts of their own, pulled
  // only where rare parts come from (RARE_W) and drawn with the rare look; the parts tray shows them once owned
  joint:{name:'Breakaway',rareOnly:1,d:'DROP sheds it and all beyond',mass:0.3,price:4,mount:'all four sides, and passes connections on',blurb:'Structure that lets go: DROP sheds it and everything beyond it (away from the cockpit). Each press drops the outermost; equally far ones go together.'},
  nose:{name:'Nose cone',rareOnly:1,d:'Drag ×0.85, one counts',mass:0.25,price:4,mount:'left edge only, to a frame, tank or the cockpit, with nothing in front',blurb:'Drag ×0.85 for the whole craft while nothing is in front of it. One counts.'},
  banner:{name:'Banner',rareOnly:1,d:'+1 coin per 500 m, one counts',mass:0.2,price:4,mount:'right edge only (the rope), to a frame, tank or the cockpit',blurb:'A sponsor banner on a rope: +1 coin per 500 m flown, up to 6 a flight. Adds drag. One counts.'},
};
const PALETTE=['wing','prop','rocket','tank','balloon','frame','joint','nose','banner'];
// one letter per part type for cell codes (telemetry, ghosts, bots): 's' for the banner, since 'b' is the balloon
const CELL_L={cockpit:'c',frame:'f',prop:'p',wing:'w',tank:'t',rocket:'r',balloon:'b',joint:'j',nose:'n',banner:'s'};
// rare variants: same sockets and rules as the base part, one trait each. In the inventory they count as 'wing+' etc.,
// on the bench a placed one is a normal cell with rare:1. They come from packs (RARE_CHANCE) and the shop's rare pack.
const RARE={
  prop:{name:'Brass Propeller',d:'+40% thrust'},
  rocket:{name:'Long-Burn Rocket',d:'40% less fuel'},
  wing:{name:'Silk Wing',d:'+30% lift, 30% lighter'},
  tank:{name:'Copper Tank',d:'+80% fuel'},
  balloon:{name:'Zeppelin Cell',d:'+60% lift, all Zeppelin Cells burst 1 km higher'},
  frame:{name:'Balsa Frame',d:'Half the weight'},
};
// RARE_CHANCE: 18% of later packs are a rare pull (15% until 0.18: with the new rare parts taking their share, rare
// variants came about a quarter less often; Thomas wanted the old pace back)
const RARE_CHANCE=.18, RARE_PACK_PRICE=8, RARE_PACK_CHANCE=.25;
const isRare=t=>typeof t==='string'&&t.endsWith('+'), baseOf=t=>isRare(t)?t.slice(0,-1):t;
// a rare variant ('wing+') or a rare part of its own (rareOnly: Breakaway, Nose cone, Banner): rare pulls, rare look
const rarePart=t=>isRare(t)||!!(PARTS[t]&&PARTS[t].rareOnly);
const partName=t=>isRare(t)?RARE[baseOf(t)].name:PARTS[t].name;

/* ---------- tuning (stackable shop upgrades) ---------- */
const TUNES={
  prop:{name:'Propeller tuning',d:'+30% thrust',needs:'prop'},
  rocket:{name:'Rocket tuning',d:'+25% thrust',needs:'rocket'},
  fuel:{name:'Bigger tanks',d:'+35% fuel'},
  wing:{name:'Wing flaps',d:'+15% lift',needs:'wing'},
  light:{name:'Featherweight',d:'−10% mass'},
  launch:{name:'Catapult spring',d:'+50% launch speed'},
  balloon:{name:'Helium refill',d:'+25% lift',needs:'balloon'},
  // capped: the flight clock is what bounds fuel-free thrust (Solar Wings, Ram Scoop), so it may only stretch so far
  time:{name:'Flight permit',d:'+1 minute',max:3},
};
const tuneCost=L=>4+2*L;

/* ---------- mods ---------- */
// Mods level up: an owned mod can come back in the shop as an upgrade (up to MODMAX). v (and w) hold the value per level;
// Lv 1 is weaker than the old flat value, Lv 3 a bit stronger. d shows the current level's value: {v}, {w}, or {v%} for v×100.
const MODMAX=3;
const RARITY={C:{name:'Common',w:60,price:5},U:{name:'Uncommon',w:30,price:7},R:{name:'Rare',w:10,price:10}};
const MODS={
  overclock:{name:'Overclock',r:'C',tag:'Engine',d:'Props: ×{v} thrust, ×1.8 fuel burn.',v:[1.5,1.8,2.1],how:'Always on while your propellers run: more push, but the tanks empty much sooner.'},
  afterburner:{name:'Afterburner',r:'R',tag:'Engine',d:'Rockets +{v%} thrust per 100 m/s, up to ×4.',v:[.2,.3,.4],lock:4,how:'Rockets get stronger the faster you already fly. Build up speed, then let the rockets roar.'},
  solar:{name:'Solar Wings',r:'R',tag:'Engine',d:'Above 1 km, wings push without fuel ({v%} of a prop).',v:[.2,.3,.4],lock:6,how:'Climb above 1 km and your wings push you forward, even with empty tanks.'},
  secondwind:{name:'Second Wind',r:'C',tag:'Fuel',d:'Empty tanks refill to {v%}, once.',v:[.3,.5,.7],how:'The first time your fuel runs out, the tanks refill by this much.'},
  recycler:{name:'Dive Recycler',r:'U',tag:'Fuel',d:'Falling refills fuel, up to {v%}.',v:[.3,.5,.7],how:'Every time you sink or dive, a little fuel flows back in.'},
  ramscoop:{name:'Ram Scoop',r:'R',tag:'Fuel',d:'Above 400 km/h, air refills fuel. Rate ×{v}.',v:[1.5,2,2.5],lock:4,how:'Fly faster than 400 km/h and the rushing air refills your tanks.'},
  burnoff:{name:'Burn-off',r:'U',tag:'Body',d:'Up to {v%} lighter as fuel burns.',v:[.2,.3,.4],how:'Your craft gets lighter as it burns fuel. Best with several tanks.'},
  slipstream:{name:'Slipstream',r:'U',tag:'Body',d:'Drag ×{v}.',v:[.75,.6,.5],how:'Always on: less air drag, so you keep your speed longer.'},
  antigrav:{name:'Antigravity Coil',r:'R',tag:'Body',d:'Gravity ×{v}.',v:[.8,.65,.55],lock:6,how:'Always on: lighter gravity. Easier climbs, longer glides.'},
  gyro:{name:'Gyroscope',r:'C',tag:'Control',d:'Trim and steering +{v%}.',v:[.5,1,1.5],how:'Always on: a steadier nose and quicker response to UP / DOWN.'},
  bounce:{name:'Rubber Hull',r:'U',tag:'Control',d:'No crashes. Bounces +{v}×.',v:[.1,.2,.3],how:'Hard landings bounce instead of crashing. Every big bounce adds to the multiplier.'},
  sling:{name:'Slingshot',r:'C',tag:'Launch',d:'Launch ×{v}, 10° steeper. One kick in the air.',v:[1.3,1.6,1.9],how:'The catapult throws you faster and a bit steeper, and once per flight the KICK button gives you another catapult shove in the air, the way your nose points.'},
  thermal:{name:'Thermal Rider',r:'C',tag:'Air',d:'Thermals lift ×{v}. +{w}× each.',v:[1.2,1.4,1.6],w:[.3,.45,.6],how:'Fly through the rising air columns (thermals). They lift you harder and each one adds to the multiplier, a little less for every repeat.'},
  envelope:{name:'Weather Envelope',r:'U',tag:'Air',d:'Balloons +{v}% lift, burst at {w} km.',v:[20,40,60],w:[4,6,8],how:'Balloons lift more and burst much higher before they pop.'},
  odometer:{name:'Odometer',r:'C',tag:'Score',d:'+{v} base.',v:[100,150,250],how:'Adds flat meters to every flight, before the multipliers.'},
  wingman:{name:'Wingman',r:'C',tag:'Score',d:'+{v}× per wing.',v:[.2,.3,.4],how:'Counts the wings bolted to your craft.'},
  hauler:{name:'Fuel Hauler',r:'U',tag:'Score',d:'+{v}× per fuel tank.',v:[.25,.4,.55],how:'Counts the fuel tanks bolted to your craft.'},
  altimeter:{name:'Altimeter',r:'U',tag:'Score',d:'+{v}× per km of altitude.',v:[.3,.5,.8],how:'Counts your highest point: every full km of height adds to the multiplier.'},
  speedtrap:{name:'Speed Trap',r:'C',tag:'Score',d:'+{v}× per 50 km/h over 150.',v:[.15,.25,.35],how:'Counts your top speed: every 50 km/h above 150 adds to the multiplier.'},
  duster:{name:'Crop Duster',r:'C',tag:'Score',d:'Low passes +{v}×.',v:[.5,.75,1],how:'Fly low (under 4 m) and fast for a second, then climb back above 8 m. That is a low pass.'},
  stunt:{name:'Stunt Pilot',r:'U',tag:'Score',d:'Loops +{v}×.',v:[1,1.5,2],how:'Turn a full circle in the air: hold UP until you go over the top and come round. That is a loop.'},
  collector:{name:'Coin Collector',r:'C',tag:'Score',d:'Coins +{v}× each.',v:[.15,.25,.35],how:'Fly through the gold coins along the route.'},
  opening:{name:'Opening Act',r:'C',tag:'Score',d:'Flight 1 of a contract ×{v}.',v:[1.3,1.5,1.8],how:'Only counts on the first flight of each contract.'},
  third:{name:'Third Time Lucky',r:'U',tag:'Score',d:'Flight 3 of a contract ×{v}.',v:[2,2.5,3],how:'Only counts on the third flight of each contract. Save your best flight for last.'},
  frugal:{name:'Frugal',r:'U',tag:'Score',d:'×{v} if you land with 30% fuel.',v:[1.5,2,2.5],how:'Land without crashing with at least 30% fuel left in the tanks.'},
  minimal:{name:'Minimalist',r:'R',tag:'Score',d:'×{v} with 6 parts or fewer.',v:[2,2.5,3],lock:8,how:'Fly a craft of 6 parts or fewer, cockpit included.'},
  sonic:{name:'Overdrive',r:'U',tag:'Score',d:'Redline ×{v} instead of +1.',v:[1.5,2,2.5],how:'Reach Redline (500 km/h) and the whole flight’s score is multiplied.'},
  escape:{name:'Escape Plan',r:'R',tag:'Score',d:'Cloud nine ×{v} instead of +2.',v:[2,2.5,3],lock:8,how:'Reach Cloud nine: climb to 5 km in one flight. Then the whole flight’s score is multiplied. Hard: think balloons with Weather Envelope, or Antigravity with lots of thrust.'},
  greaser:{name:'Greaser',r:'U',tag:'Score',d:'Touchdown also ×{v}.',v:[1.15,1.3,1.5],how:'Land without crashing: roll to a stop on the ground. The touchdown bonus to the multiplier still counts, and the whole flight’s score is multiplied on top.'},
  crashtest:{name:'Crash Test',r:'U',tag:'Score',d:'Crashes keep the landing bonus, +{v}× per 100 km/h, up to +{w}×.',v:[.5,.75,1],w:[3,5,8],how:'Crash instead of flying all the way back down: you keep the altitude and distance bonus, and the faster you hit the ground the more it adds to the multiplier. Climb, point the nose down and dive in.'},
  logbook:{name:'Logbook',r:'R',tag:'Score',d:'×{v} more per contract cleared.',v:[.15,.25,.35],lock:8,how:'Grows with every contract cleared this run. Does nothing on contract 1, so daily puzzles never offer it.',noDaily:1},
  compound:{name:'Compound Interest',r:'R',tag:'Score',d:'×0.05 per coin held, up to ×{v}.',v:[2,3,4],lock:8,how:'Counts the coins you hold when the flight ends: 20 coins = ×2. Spend less, score more.'},
  piggy:{name:'Piggy Bank',r:'C',tag:'Coins',d:'+1 coin per 5 held after each flight, up to {v}.',v:[6,10,14],how:'After every flight you earn interest on the coins you hold.'},
  coupon:{name:'Coupon Book',r:'U',tag:'Coins',d:'Shop prices −{v}%.',v:[15,25,35],how:'Everything in the shop costs less.'},
  magnet:{name:'Coin Magnet',r:'C',tag:'Coins',d:'Coin reach ×{v}.',v:[2,2.5,3],how:'Grabs coins from farther away, so you can collect them without hitting them dead on.'},
  // added in 0.4: niches for balloons, gliders, dives, rockets, frames and low flying, plus run-long mods
  silent:{name:'Silent Flight',r:'U',tag:'Score',d:'×{v} with no propeller or rocket.',v:[1.5,1.75,2],how:'Fly a craft with no propeller and no rocket bolted on: rise on balloons, pop them, glide down.'},
  bouquet:{name:'Balloon Bouquet',r:'C',tag:'Score',d:'+{v}× per balloon.',v:[.2,.3,.4],how:'Counts the balloons bolted to your craft at launch, even after they pop.'},
  hedgehop:{name:'Hedgehopper',r:'U',tag:'Score',d:'×{v} if you never climb above 30 m.',v:[1.5,2,2.5],how:'Stay low the whole flight: never higher than 30 m. Pairs well with low passes.'},
  touchgo:{name:'Touch and Go',r:'C',tag:'Score',d:'Touch-and-gos +{v}×.',v:[1,1.5,2],how:'Touch the ground gently while flying fast, then lift off again and climb above 2 m. Each one pays a bit less.'},
  showboat:{name:'Showboat',r:'C',tag:'Score',d:'+{v}× per trick chained within 10 s.',v:[.2,.3,.4],how:'Do a loop, low pass, thermal or touch-and-go within 10 seconds of the last one to chain it. Each link pays a bit less.'},
  flyer:{name:'Frequent Flyer',r:'U',tag:'Score',d:'+{v}× per landing in a row. A crash resets it.',v:[.1,.15,.2],how:'Counts your landings without a crash in between, across the whole run (flights that end in the air keep the count).'},
  fanclub:{name:'Fan Club',r:'U',tag:'Score',d:'+{v}× per loop flown this run.',v:[.03,.05,.07],how:'Every loop this run adds to it for good (up to 3 loops per flight count).'},
  understudy:{name:'Understudy',r:'U',tag:'Score',d:'×{v} per empty mod slot.',v:[1.2,1.3,1.4],how:'Rewards running with fewer mods: every empty slot multiplies the score again. Alone in five slots that is ×2.07 at Lv 1, ×3.84 at Lv 3.'},
  carpenter:{name:'Carpenter',r:'C',tag:'Body',d:'Frames weigh nothing. +{v}× per frame.',v:[.15,.2,.25],how:'Every frame on your craft is weightless and adds to the multiplier. Build long.'},
  divebomb:{name:'Dive Bomber',r:'U',tag:'Body',d:'Diving nose-down: drag ×{v}.',v:[.4,.3,.2],how:'Point the nose down steeper than 30° and you cut through the air. Climb high, then dive for speed.'},
  sailplane:{name:'Sailplane',r:'C',tag:'Body',d:'Engines off: drag ×{v}.',v:[.8,.7,.6],how:'Whenever no propeller or rocket is pushing (out of fuel, throttle at 0, or none bolted on), you glide farther.'},
  booster:{name:'Booster',r:'C',tag:'Engine',d:'Rockets ×{v} thrust for the first 3 s.',v:[2,2.5,3],how:'A big kick right off the catapult. Great for climbing steeply early.'},
  supercharge:{name:'Supercharger',r:'U',tag:'Engine',d:'Props ×{v} thrust with the nose up.',v:[1.25,1.45,1.65],how:'Whenever the nose points up more than 15°, propellers pull harder at no extra fuel. Hold UP to climb, glide down later.'},
  burner:{name:'Hot-Air Burner',r:'U',tag:'Air',d:'Balloons keep {v%} of their lift high up. Burns fuel.',v:[.5,.75,1],how:'Balloons normally stall around 1.7 km as the air thins. The burner keeps them rising while there is fuel. Burst height still applies.'},
  // added in 0.5
  longhaul:{name:'Long Haul',r:'U',tag:'Score',d:'+{v}× per full minute in the air, if you land.',v:[.3,.4,.5],how:'Every full minute between the catapult and the landing adds to the multiplier. Flight permits give you more minutes; a crash or running out of time pays nothing.'},
  investor:{name:'Investor',r:'U',tag:'Coins',d:'+1 coin per 1,000 points, up to {v} a flight.',v:[8,12,16],how:'After each flight, its score pays coins: one per full 1,000 points.'},
  overachiever:{name:'Overachiever',r:'U',tag:'Coins',d:'Clear a contract: +{v} coins per 10% over target, up to {w}.',v:[1,2,3],w:[12,20,28],how:'When a contract clears, every full 10% your contract score is above the target pays coins. Not in daily puzzles or rooms.',noDaily:1},
  magpie:{name:'Magpie',r:'R',tag:'Score',d:'+{v}× per coin this run.',v:[.02,.03,.04],how:'Every coin you fly through this run adds to it for good. Coins get rarer the farther out you fly.'},
  sponsor:{name:'Sponsor Decal',r:'C',tag:'Coins',d:'+{v} coins per flight.',v:[2,3,4],how:'Extra coins after every flight, whatever happens.'},
  // added in 0.12: coins for the other builds (height, distance, speed, tricks), and a way to keep part of the landing bonus
  skywriter:{name:'Skywriter',r:'U',tag:'Coins',d:'+1 coin per altitude milestone, up to {v}, if you land.',v:[8,14,20],how:'Climb past 100, 250, 500, 750, 1000 m and on: every height you pass pays a coin after a landing.'},
  mileage:{name:'Mileage Club',r:'U',tag:'Coins',d:'+1 coin per distance milestone, up to {v}, if you land.',v:[8,14,20],how:'Fly past 500, 1250, 2500, 3750, 5000 m and on: every mark you pass pays a coin after a landing.'},
  bounty:{name:'Speed Bounty',r:'C',tag:'Coins',d:'+1 coin per 50 km/h over 150, up to {v}.',v:[6,10,16],how:'Counts your top speed: every full 50 km/h above 150 pays a coin, however the flight ends.'},
  tipjar:{name:'Tip Jar',r:'C',tag:'Coins',d:'+1 coin per trick, up to {v}.',v:[6,10,16],how:'The crowd tips for every loop, low pass, thermal and touch-and-go in a flight.'},
  parachute:{name:'Golden Parachute',r:'R',tag:'Score',d:'Out of time in the air: keep {v%} of the landing bonus.',v:[.1,.2,.3],lock:6,how:'The altitude and distance bonus normally needs a landing. With this, a flight that ends in the air (out of time, or stuck hovering) keeps part of it. A crash still pays nothing.'},
  // added in 0.13: a physics mod for low flying, a payoff for engines, storms, tunings and holding speed
  groundeffect:{name:'Ground Effect',r:'U',tag:'Body',d:'Below 10 m: drag ×{v}.',v:[.75,.6,.5],how:'Fly close to the ground (under 10 m) and the air cushion under your wings cuts drag. Low and long.'},
  engineroom:{name:'Engine Room',r:'C',tag:'Score',d:'+{v}× per propeller or rocket.',v:[.3,.45,.6],how:'Counts the propellers and rockets bolted to your craft.'},
  stormchaser:{name:'Storm Chaser',r:'U',tag:'Score',d:'Storm contracts ×{v}.',v:[1.3,1.6,2],how:'Every flight of a storm contract is multiplied. The forecast shows which contracts are storms. Daily puzzles have no storms, so they never offer it.',noDaily:1},
  mechanic:{name:'Mechanic',r:'U',tag:'Score',d:'+{v}× per tuning level.',v:[.05,.08,.12],how:'Counts every tuning bought this run: each level of propeller tuning, bigger tanks, flight permits and the rest.'},
  hotstreak:{name:'Hot Streak',r:'U',tag:'Score',d:'+{v}× per second over 300 km/h, up to +{w}×.',v:[.1,.15,.2],w:[3,4,5],how:'Every full second you fly faster than 300 km/h adds to the multiplier. Rockets, dives and Slipstream keep you there.'},
};
// owned mods as {id: level}; older saves stored only the ids, which count as Lv 1. Plain id arrays work too (tests).
const modLevels=r=>Array.isArray(r)?Object.fromEntries(r.map(id=>[id,1])):Object.fromEntries(r.mods.map(id=>[id,Math.min(MODMAX,(r.modLv&&r.modLv[id])||1)]));
// a mod's value at the owned level, or 0 when it is not owned
const modVal=(lv,id,key='v')=>lv[id]?MODS[id][key][lv[id]-1]:0;
const fmtVal=x=>String(Math.round(x*100)/100);
function modDesc(id,L){const M=MODS[id];L=L||1;
  return M.d.replace('{v%}',M.v?Math.round(M.v[L-1]*100)+'%':'').replace('{v}',M.v?fmtVal(M.v[L-1]):'').replace('{w}',M.w?fmtVal(M.w[L-1]):'')}

/* ---------- weather on storm contracts ---------- */
const WEATHER={
  headwind:{name:'Headwind',d:s=>`${Math.round((2+.8*s)*3.6)} km/h`},
  ceiling:{name:'Thunderheads',d:s=>`Ceiling at ${250+120*s} m`},
  thin:{name:'Thin air',d:()=>'Air at half density'},
  gusts:{name:'Gusts',d:()=>'Vertical gusts'},
  cargo:{name:'Mail run',d:s=>`+${(1+.25*s).toFixed(2)} t cargo`},
  ration:{name:'Fuel rationing',d:()=>'Tanks 60% full'},
  short:{name:'Short catapult',d:()=>'Catapult at 45%'},
};
function weatherFx(id,s){const f={wind:0,ceiling:0,rhoMul:1,gust:0,cargo:0,fuelMul:1,launchMul:1,clock:FLIGHT_TIME};
  if(id==='headwind')f.wind=-(2+.8*s);else if(id==='ceiling')f.ceiling=250+120*s;else if(id==='thin')f.rhoMul=.5;
  else if(id==='gusts')f.gust=5+.6*s;else if(id==='cargo')f.cargo=1+.25*s;else if(id==='ration')f.fuelMul=.6;else if(id==='short')f.launchMul=.45;
  return f}

/* ---------- storm rewards ---------- */
// After clearing a storm contract the player picks 1 of 2. Buffs stack, but a run has only 3-4 storms, so they stay bounded.
// once: at most one per run. up: offered only while an owned mod can still level up (the offer names the mod).
const BOONS={
  slot:{name:'Hangar Bay',d:'+1 mod slot.',once:true},
  coins:{name:'Prize Money',d:'+15 coins.'},
  upgrade:{name:'Field Upgrade',d:'Free upgrade: {mod}.',up:true},
  drag:{name:'Polished Hull',d:'Drag −8%.'},
  grav:{name:'Updraft Charm',d:'Gravity −8%.'},
  fuel:{name:'Reserve Tanks',d:'Fuel +12%.'},
  thermal:{name:'Thermal Map',d:'Thermals +0.1× each.'},
  pass:{name:'Low Rider',d:'Low passes +0.1× each.'},
  loop:{name:'Barnstormer',d:'Loops +0.1× each.'},
  coin:{name:'Lucky Coin',d:'Coins +0.03× each.'},
  land:{name:'Soft Landing',d:'Touchdown +0.25×.'},
};
const boonN=(run,id)=>(run.boons&&run.boons[id])||0;
function rollBoons(run){return seeded(run,()=>_rollBoons(run))}
function _rollBoons(run){
  const lv=modLevels(run), canUp=run.mods.filter(id=>lv[id]<MODMAX);
  const pool=Object.keys(BOONS).filter(k=>!(BOONS[k].once&&boonN(run,k))&&!(BOONS[k].up&&!canUp.length));
  for(let i=pool.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]]}
  return pool.slice(0,2).map(id=>id==='upgrade'?{id,mod:canUp[Math.floor(rnd()*canUp.length)]}:{id})}
const boonDesc=o=>BOONS[o.id].d.replace('{mod}',o.mod?MODS[o.mod].name:'');
// telemetry: what the player did and when, as compact arrays [kind, contract, flight, ...] in run.ev
function note(run,...a){(run.ev=run.ev||[]).push([a[0],run.stage,run.flight,...a.slice(1)])}
// the same letters as ui/core.js cellCodeOf (CELL_L; 0.17.0 still used the first letter here, so banners went into the
// telemetry as balloons)
const cellCode=cells=>cells.map(c=>{const l=CELL_L[c.type]||c.type[0];return (c.rare?l.toUpperCase():l)+c.c+c.r}).join(' ');
function pickBoon(run,i){
  const o=run.boonOffer&&run.boonOffer[i];if(!o)return false;note(run,'boon',o.id,o.mod||'');
  run.boons=run.boons||{};run.boons[o.id]=(run.boons[o.id]||0)+1;
  if(o.id==='coins')run.coins+=15;
  if(o.id==='upgrade'&&run.mods.includes(o.mod)){run.modLv=run.modLv||{};run.modLv[o.mod]=Math.min(MODMAX,(run.modLv[o.mod]||1)+1)}
  run.boonOffer=null;return true}
const modSlots=run=>MAXMODS+boonN(run,'slot')+(hasSkill(run,'slot6')?1:0);

/* ---------- every run starts the same: a bare cockpit, 12 coins and the opening packs ---------- */
const START={coins:12,inv:{}};
/* ---------- skills (0.21): a skill tree in place of the unlocks ---------- */
// Skill points come from progress the save already records, so there is no counter to farm: 1 each for clearing 2, 4 and
// 6 contracts in one run (meta.bestStage), 3 for each first win at a new Difficulty (meta.level), 1 for each repeat win.
// Four branches, each bought top down. Content (mods and parts that join the pools) and buffs (the start, the shop).
// newRun copies the owned skills into run.skills, so a run never changes under the player; daily puzzles and rooms use
// a fixed meta with the content skills only. A save without meta.skills (before 0.21, the bot, tests) keeps the old
// rules: mods unlocked by contracts cleared, every part in the pools, no buffs. migrateSkills turns an old save into one.
const SKILL_BRANCHES=[
  {id:'mods',name:'Mods',nodes:[
    {id:'mods1',cost:1,name:'Speed mods',d:'Afterburner and Ram Scoop in the shop',content:1},
    {id:'mods2',cost:2,name:'Sky mods',d:'Solar Wings, Antigravity Coil and Golden Parachute in the shop',content:1},
    {id:'mods3',cost:3,name:'Rare score mods',d:'Minimalist, Escape Plan, Logbook and Compound Interest in the shop',content:1},
    {id:'slot6',cost:5,name:'Sixth mod slot',d:'Hold 6 mods'}]},
  {id:'parts',name:'Parts',nodes:[
    {id:'nose',cost:1,name:'Nose cone',d:'Nose cones come in rare packs',content:1,part:'nose'},
    {id:'joint',cost:1,name:'Breakaway',d:'Breakaways come in rare packs',content:1,part:'joint'},
    {id:'banner',cost:1,name:'Banner',d:'Banners come in rare packs',content:1,part:'banner'},
    {id:'packs2',cost:3,name:'Double packs',d:'Two parts packs after every contract'}]},
  {id:'start',name:'Start',nodes:[
    {id:'pick4',cost:1,name:'Four to pick',d:'The starting mod offers 4'},
    {id:'pickU',cost:2,name:'Uncommon start',d:'One more starting mod is Uncommon'},
    {id:'pack5',cost:2,name:'Fifth pack',d:'One more pack in the starting parts'},
    {id:'pickR',cost:4,name:'Rare start',d:'One starting mod is Rare, even a locked one'}]},
  {id:'shop',name:'Shop',nodes:[
    {id:'coins3',cost:1,name:'Pocket money',d:'Start every run with 3 more coins'},
    {id:'reroll1',cost:2,name:'Free reroll',d:'The first reroll in each town is free'},
    {id:'rare2',cost:3,name:'Rare stock',d:'The shop has a rare parts pack twice as often'},
    {id:'mods4',cost:3,name:'Wide shop',d:'4 mods on offer instead of 3'}]},
];
const SKILL=Object.fromEntries(SKILL_BRANCHES.flatMap(b=>b.nodes.map((n,i)=>[n.id,{...n,branch:b.id,prev:i?b.nodes[i-1].id:null}])));
const CONTENT_SKILLS=Object.fromEntries(Object.values(SKILL).filter(n=>n.content).map(n=>[n.id,1]));
const LOCK_SKILL={4:'mods1',6:'mods2',8:'mods3'}; // a mod's lock (contracts cleared before 0.21) to the skill that opens it
const skillPoints=meta=>{const b=meta.bestStage||0,l=meta.level||0;return (b>=2)+(b>=4)+(b>=6)+3*l+Math.max(0,(meta.wins||0)-l)};
const skillSpent=meta=>Object.entries(meta.skills||{}).reduce((t,[id,v])=>t+(v===1&&SKILL[id]?SKILL[id].cost:0),0);
const skillLeft=meta=>Math.max(0,skillPoints(meta)-skillSpent(meta));
const canSkill=(meta,id)=>{const n=SKILL[id],sk=meta.skills||{};return !!n&&!sk[id]&&(!n.prev||!!sk[n.prev])&&skillLeft(meta)>=n.cost};
function buySkill(meta,id){if(!canSkill(meta,id))return false;meta.skills={...(meta.skills||{}),[id]:1};return true}
// a reset gives every bought point back; gifts (2: what an old save already had, see migrateSkills) stay
function resetSkills(meta){meta.skills=Object.fromEntries(Object.entries(meta.skills||{}).filter(([,v])=>v===2))}
// the first load of 0.21: the mods a player had unlocked become bought skills (their points always cover them: clearing 4
// gives 2 points for a 1-point skill, 6 gives 3 for 3, a win 6 for 6), and anyone who has played keeps the three 0.17
// parts as gifts; a brand-new player starts with none
function migrateSkills(meta){if(meta.skills)return false;const sk={},b=meta.bestStage||0;
  if(b>=4)sk.mods1=1;if(b>=6)sk.mods2=1;if(b>=8)sk.mods3=1;
  if(meta.runs||b)for(const id of ['nose','joint','banner'])sk[id]=2;
  // a save whose points fall short (a win before Difficulty was recorded) keeps the mods as gifts, so it never starts in debt
  for(const id of ['mods3','mods2','mods1'])if(sk[id]===1&&skillSpent({skills:sk})>skillPoints(meta))sk[id]=2;
  meta.skills=sk;return true}
const hasSkill=(run,id)=>!!(run&&run.skills&&run.skills[id]);
// a run keeps the skills it started with (copied in newRun), so a skill bought or reset mid-run changes the next run, mods
// included; runs from before 0.21 have no copy and use the profile's
// the skill that puts a locked mod in the shop (the Mods library names it)
const modSkill=id=>MODS[id]&&MODS[id].lock?LOCK_SKILL[MODS[id].lock]:null;
const runUnlocks=(run,meta)=>run&&run.skills?{skills:run.skills}:meta;
const modUnlocked=(id,meta)=>!MODS[id].lock||(meta.skills?!!meta.skills[LOCK_SKILL[MODS[id].lock]]:(meta.bestStage||0)>=MODS[id].lock);

/* ---------- contracts ---------- */
const QUOTA=[500,1300,2500,5000,9500,20000,38000,68000];
// Difficulty raises the targets, the later contracts more (levelW: .4 on contract 1 up to 1 on contract 8 and endless):
// at Difficulty 10 contract 1 is ×2 and contract 8 ×3.5. Until 0.15 every level added 25% to every target (×3.5 on all
// at Difficulty 10), so the first contracts, flown with a starter plane and no mods, were the whole challenge, and
// Difficulty stopped at 10. Now it has no top.
const levelW=i=>Math.min(1,.4+.6*i/(CONTRACTS-1));
function quotaFor(i,level){const q=i<CONTRACTS?QUOTA[i]:QUOTA[CONTRACTS-1]*Math.pow(2.5,i-CONTRACTS+1);return Math.round(q*(1+.25*(level||0)*levelW(i))/10)*10}
// what a Difficulty adds to the first and the last contract's target, in percent (for the title's level picker)
const targetBoost=level=>[Math.round(25*(level||0)*levelW(0)),25*(level||0)];
// even levels up to 10 also add a rule (cumulative); above 10 only the targets grow
const CEILING_RULES={2:'Shop prices +1',4:'Contract 5 has a storm too',6:'Rare packs cost more',8:'Storms hit harder',10:'90-second flights'};
// the rare pack's markup by Difficulty (the rules list shows one line with the current step, not one line per step)
const RARE_PACK_UP={6:.1,8:.25,10:.5};
const rarePackUp=level=>Math.max(0,...Object.keys(RARE_PACK_UP).filter(k=>+k<=(level||0)).map(k=>RARE_PACK_UP[k]));
const ceilingRules=level=>Object.keys(CEILING_RULES).filter(k=>+k<=(level||0)).map(k=>+k===6?`Rare packs cost +${Math.round(rarePackUp(level)*100)}%`:CEILING_RULES[k]);
const isStorm=(i,level)=>i===CONTRACTS-1||i%3===2||((level||0)>=4&&i===4);
// storm strength grows with the contract; from Ceiling 8 every storm counts as two contracts later
const severity=(run,i)=>i+((run.level||0)>=8?2:0);
function weatherOf(run,i){return seeded(run,()=>_weatherOf(run,i))}
function _weatherOf(run,i){if(run.mode==='daily'||!isStorm(i,run.level))return null;
  if(!run.weather[i]){const used=Object.values(run.weather);const ids=Object.keys(WEATHER).filter(k=>!used.includes(k));const pool=ids.length?ids:Object.keys(WEATHER);run.weather[i]=pool[Math.floor(rnd()*pool.length)]}
  return run.weather[i]}

/* ---------- physics stats ---------- */
// mods: {id: level} from modLevels(run), or a plain array of ids (counts as Lv 1)
function stats(tune,mods,wx){
  const lv=Array.isArray(mods)?modLevels(mods):mods, has=k=>!!lv[k], mv=(k,key)=>modVal(lv,k,key);
  const t=k=>tune[k]||0, pw=(k,b)=>Math.pow(b,t(k));
  wx=wx||weatherFx(null,0);
  const propMul=pw('prop',1.3);
  return {
    prop:15*propMul*(has('overclock')?mv('overclock'):1), propUse:has('overclock')?2.5:1.4,
    rocket:34*pw('rocket',1.25), afterburner:mv('afterburner'),
    tankFuel:6*pw('fuel',1.35)*wx.fuelMul, reserve:3*pw('fuel',1.35)*wx.fuelMul,
    wing:.075*pw('wing',1.15), wingCD:.012,
    launch:15*pw('launch',1.5)*(has('sling')?mv('sling'):1)*wx.launchMul, launchAng:(20+(has('sling')?10:0))*Math.PI/180, kick:has('sling')?15*mv('sling'):0,
    massMul:1/(1+.12*t('light')), cargo:wx.cargo,
    balloon:11*pw('balloon',1.25)*(1+mv('envelope')/100), burstAlt:has('envelope')?mv('envelope','w')*1000:2000,
    magnetR:has('magnet')?mv('magnet'):1,
    ramscoop:mv('ramscoop'), recycler:mv('recycler'), secondwind:mv('secondwind'),
    solar:mv('solar'), burnoff:mv('burnoff'), drag:has('slipstream')?mv('slipstream'):1,
    grav:has('antigrav')?mv('antigrav'):1, gyro:mv('gyro'), bounce:has('bounce')?1:0, thermal:has('thermal')?mv('thermal'):1,
    dive:has('divebomb')?mv('divebomb'):1, lowDrag:has('groundeffect')?mv('groundeffect'):1, sail:has('sailplane')?mv('sailplane'):1, booster:has('booster')?mv('booster'):1, supercharge:has('supercharge')?mv('supercharge'):1, burner:mv('burner'),
    frameMass:has('carpenter')?0:1,
    wind:wx.wind, ceiling:wx.ceiling, rhoMul:wx.rhoMul, gust:wx.gust,
    flightTime:(wx.clock||FLIGHT_TIME)+60*Math.min(t('time'),TUNES.time.max),
  };
}

/* ---------- structure ---------- */
// edges: 0 right (nose side), 1 top, 2 left (tail side), 3 bottom
const DIRS=[[1,0],[0,-1],[-1,0],[0,1]];
const SOCK={cockpit:[1,1,1,1],frame:[1,1,1,1],tank:[1,1,1,1],wing:[1,0,1,1],prop:[0,0,1,0],rocket:[1,1,0,1],balloon:[0,0,0,1],joint:[1,1,1,1],nose:[0,0,1,0],banner:[1,0,0,0]};
const STRUCT={cockpit:1,frame:1,tank:1,joint:1};
// skip: a Set of cell keys the search must not pass through (breakaway joints being dropped)
function linkage(cells,skip){
  const key=(c,r)=>c+','+r, map=new Map(cells.map(x=>[key(x.c,x.r),x]));
  // the cockpit can sit anywhere on the bench since the parts branch (it stood at COCKPIT, (2,2), until then)
  const start=cells.find(x=>x.type==='cockpit');
  const seen=new Set(), joints=[];
  if(!start)return {list:[],joints,seen};
  seen.add(key(start.c,start.r));const q=[start];
  while(q.length){const p=q.pop();
    for(let e=0;e<4;e++){if(!SOCK[p.type][e])continue;const [dx,dy]=DIRS[e];const n=map.get(key(p.c+dx,p.r+dy));
      if(!n||!SOCK[n.type][(e+2)%4])continue;
      if(skip&&skip.has(key(n.c,n.r)))continue;
      joints.push({c:p.c,r:p.r,e});
      const k=key(n.c,n.r);if(seen.has(k))continue;seen.add(k);if(STRUCT[n.type])q.push(n)}}
  return {list:cells.filter(x=>seen.has(key(x.c,x.r))),joints,seen};
}
const connected=cells=>linkage(cells).list;
const balanceOf=off=>off<=-.3?clamp(1-(-.3-off)*.45,.15,1):clamp(1-(off+.3)*.15,.5,1);
function makeCraft(cells,st){
  const list=connected(cells), parts=[], counts={};
  const occ=new Set(cells.map(x=>x.c+','+x.r));
  let m=0,cx=0,cy=0;
  let wingLift=0,balLift=0,propPow=0,fuelTanks=0,balRare=0;
  for(const c of list){const rm=c.rare?(c.type==='wing'?.7:c.type==='frame'?.5:1):1;
    const mass=PARTS[c.type].mass*st.massMul*(c.type==='frame'&&st.frameMass!=null?st.frameMass:1)*rm;const lx=c.c+.5,ly=-(c.r+.5);
    const blocked=((c.type==='prop'||c.type==='nose')&&occ.has((c.c+1)+','+c.r))||(c.type==='rocket'&&occ.has((c.c-1)+','+c.r));
    parts.push({type:c.type,lx,ly,m:mass,blocked,gc:c.c,gr:c.r,rare:!!c.rare});m+=mass;cx+=mass*lx;cy+=mass*ly;if(!blocked)counts[c.type]=(counts[c.type]||0)+1;
    if(c.type==='wing')wingLift+=c.rare?1.3:1;else if(c.type==='balloon'){balLift+=c.rare?1.6:1;if(c.rare)balRare++}
    else if(c.type==='prop'&&!blocked)propPow+=c.rare?1.4:1;else if(c.type==='tank')fuelTanks+=c.rare?1.8:1}
  const ck=list.find(x=>x.type==='cockpit')||COCKPIT, cg={x:ck.c+.5,y:-(ck.r+.5)};
  if(st.cargo){m+=st.cargo;cx+=st.cargo*cg.x;cy+=st.cargo*cg.y}
  cx/=m;cy/=m;let I=0;
  for(const p of parts){p.lx-=cx;p.ly-=cy;I+=p.m*(p.lx*p.lx+p.ly*p.ly+1/6)}
  const cargoPos={x:cg.x-cx,y:cg.y-cy};if(st.cargo)I+=st.cargo*(cargoPos.x**2+cargoPos.y**2+1/6);
  const n=k=>counts[k]||0;
  const wings=parts.filter(p=>p.type==='wing'), props=parts.filter(p=>p.type==='prop'&&!p.blocked), rockets=parts.filter(p=>p.type==='rocket'&&!p.blocked);
  const balloons=parts.filter(p=>p.type==='balloon');
  // centres where a kind of force acts, relative to the centre of mass, weighted as step() pushes: a Brass Propeller 1.4,
  // a Zeppelin Cell 1.6, wings and rockets alike (0.18.3: propLine was a plain average, so a mix of props misjudged it)
  const avg=(a,f,w=()=>1)=>{if(!a.length)return null;let t=0,W=0;for(const p of a){t+=w(p)*f(p);W+=w(p)}return t/W};
  return {parts,m,I,cells:list,cargoPos,counts:{prop:n('prop'),rocket:n('rocket'),wing:n('wing'),tank:n('tank'),balloon:n('balloon'),joint:n('joint'),nose:n('nose'),banner:n('banner')},
    noseDrag:n('nose')?.85:1,
    fuelMax:st.reserve+fuelTanks*st.tankFuel,loose:cells.length-list.length,
    // rare parts count for more: wing lift, balloon lift and prop power in base-part units; Zeppelin Cells burst higher
    wingLift,balLift,propPow,burstBonus:balRare&&balRare===n('balloon')?1000:0,
    rad:parts.reduce((t,p)=>Math.max(t,Math.hypot(p.lx,p.ly)),0),
    com:{x:cx,y:-cy},lift:avg(wings,p=>p.lx),propLine:avg(props,p=>p.ly,p=>p.rare?1.4:1),rocketLine:avg(rockets,p=>p.ly),
    balLine:avg(balloons,p=>p.lx,p=>p.rare?1.6:1),
    blocked:parts.filter(p=>p.blocked).length};
}

/* ---------- world ---------- */
const hs=n=>{const x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x)};
const groundY=x=>x<0?20:0;
const COINSEG=40, COINR=3, PART_R=1.2; // PART_R: a coin touching any part (half a square plus the coin)
function thermalSeg(k,st){if(k<1||hs(k*3.1)>.35)return null;return{cx:k*120+30+hs(k*7.7)*60,top:(70+hs(k*1.9)*60)*(1+.5*(st.thermal-1)),str:6*st.thermal*st.grav}}
// coins thin out with distance so a long flight is not an endless money printer
// salt: from the run's seed (coinSalt), so a run keeps the same coins on every flight (a route worth learning) but each run
// lays out new ones; daily puzzles and rooms share a seed, so everyone there gets the same coins. Until 0.12.3 every run had
// the same coins and players learned the opening sequence by heart.
// most coins sit low (3 m to 28 m, a band that rises farther out); from 400 m on about one in four floats higher (40 m to
// 120 m, more farther out, up to 540 m), so climbers and balloons have coins to collect too. Until 0.15 every coin sat
// in the low band, so only a long, low flight had an economy.
function coinAt(k,salt=0){if(k<1)return null;const x=k*COINSEG+20;const p=x<1500?.5:.5*1500/x;if(hs(k*5.3+salt)>p)return null;
  const h=hs(k*9.1+salt*1.7);
  if(x>400&&hs(k*2.9+salt*.7)<.25)return{x,y:40+h*(80+Math.min(500,x*.06))};
  return{x,y:3+h*(25+Math.min(300,x*.03))}}
const coinSalt=seed=>((seed>>>0)%9973)/9.973;

/* ---------- flight ---------- */
function newFlight(K,st){
  return {x:-4,y:21.2,vx:st.launch*Math.cos(st.launchAng),vy:st.launch*Math.sin(st.launchAng),th:st.launchAng,w:0,fuel:K.fuelMax,t:0,
    maxX:0,maxY:21,maxV:0,ground:0,done:false,crashed:false,landed:false,sw:false,bounces:0,coins:0,got:new Set(),flags:{},events:[],
    rocketOn:false,propOn:false,touch:false,calm:0,slow:0,progX:-4,recyc:0,gPrev:st.launchAng,
    spin:0,loops:0,passes:0,skim:0,passReady:false,thermals:0,thSeen:new Set(),gustE:0,burst:false,popped:false,touchgos:0,tgArm:false,combos:0,lastTrick:-9,altMs:0,distMs:0,hotT:0,kicked:false};
}
function segDist(px,py,ax,ay,bx,by){const dx=bx-ax,dy=by-ay,l=dx*dx+dy*dy;let t=l?((px-ax)*dx+(py-ay)*dy)/l:0;t=clamp(t,0,1);return Math.hypot(px-ax-dx*t,py-ay-dy*t)}
function flag(S,k,msg){if(!S.flags[k]){S.flags[k]=1;S.events.push(msg)}}
// a trick (loop, low pass, thermal, touch-and-go); one within 3 s of the last one also chains a combo (Showboat)
// Showboat chains a trick done within COMBO_S of the previous one. It was 3 s until 0.12.2, but a full loop takes about
// 9 s holding NOSE UP (measured in the sim with a tuned propeller plane), so loops could never chain
const COMBO_S=10;
function trick(S,e){S.events.push(e);if(S.t-S.lastTrick<=COMBO_S){S.combos++;S.events.push('combo')}S.lastTrick=S.t}
function step(S,K,st,dt,ctl){
  const px0=S.x,py0=S.y;
  const dens=Math.exp(-Math.max(0,S.y)/8500), rho=dens*st.rhoMul;
  // Hot-Air Burner: balloons get back part of the lift thin air takes away with height (paid for in fuel below)
  const burnOn=st.burner&&K.counts.balloon&&S.fuel>0;
  const rhoBal=burnOn?(dens+st.burner*(1-dens))*st.rhoMul:rho;
  // aerodynamics use the air-relative velocity, so a headwind costs lift and ground speed
  const ax=S.vx-st.wind, ay=S.vy;
  const v=Math.hypot(ax,ay), q=v*v;
  const c=Math.cos(S.th), s=Math.sin(S.th);
  let ux=0,uy=0,alpha=0;
  if(v>.3){ux=ax/v;uy=ay/v;alpha=Math.atan2(ux*s-uy*c,ux*c+uy*s)}
  const hasFuel=S.fuel>0;
  const light=1-st.burnoff*(1-S.fuel/Math.max(1e-9,K.fuelMax));
  // Dive Bomber: nose down steeper than 30 degrees while descending cuts all drag. Sailplane: so does gliding with no
  // engine pushing (decided from the last step's engines, which is what the craft is doing right now)
  const na=Math.atan2(Math.sin(S.th),Math.cos(S.th)), diving=st.dive<1&&S.vy<0&&na<-Math.PI/6&&na>-5*Math.PI/6;
  // Ground Effect: under 10 m the air cushion under the wings cuts drag
  const drag=st.drag*(diving?st.dive:1)*(st.sail<1&&!S.propOn&&!S.rocketOn&&S.t>.5?st.sail:1)*(st.lowDrag<1&&S.y-groundY(S.x)<10?st.lowDrag:1)*(K.noseDrag||1);
  // Supercharger: props pull harder while the nose points up more than 15 degrees (so it helps a craft start climbing)
  const climbK=st.supercharge>1&&na>Math.PI/12&&na<Math.PI*.6?st.supercharge:1;
  const m=K.m*light, I=K.I*light+.3*st.massMul, W=m*G0*st.grav;
  const pitch=ctl.pitch||0;
  // one throttle drives every engine; old callers that only pass boost keep props on full
  const thrl=ctl.throttle==null?1:clamp(ctl.throttle,0,1), rocketThr=ctl.throttle==null?(ctl.boost?1:0):thrl;
  const nw=K.counts.wing, Lfull=(K.wingLift??nw)*st.wing*rho*q;
  const off=K.lift==null?0:K.lift;
  const Lcap=Lfull*.56*balanceOf(off);
  const up0=(K.balLift??K.counts.balloon)*st.balloon*rhoBal, Wn=Math.max(0,W-up0);
  // hands off, the autopilot holds a slight climb under power and a shallow glide without it
  const neut=hasFuel&&((K.counts.prop&&thrl>.3)||(K.counts.rocket&&rocketThr>.3))?1.05:NEUT;
  const Lcmd=clamp(Wn*neut-W*1.5*uy+W*2.5*pitch,-Lcap,Lcap);
  const aEff=Lfull>1e-12?.5*Math.asin(clamp(Math.abs(Lcmd)/Lfull,0,1))*Math.sign(Lcmd):0;
  const dev=v>3?Math.atan2(Math.sin(alpha-aEff),Math.cos(alpha-aEff)):0;
  const Lact=Lcmd*Math.max(0,Math.cos(clamp(dev*2.5,-Math.PI/2,Math.PI/2)));
  const sa=Math.sin(Math.min(Math.PI/2,Math.abs(aEff)+Math.abs(dev)));
  let Fx=0,Fy=-W,Ta=0,Tt=0,use=0,thr=0;
  // engines push only for the fuel there is: a trace of fuel used to buy a whole step of thrust, so a trickle of refills
  // (Dive Recycler while gliding) kept an empty plane cruising level until the clock ran out
  let need=0;for(const p of K.parts){if(p.blocked)continue;if(p.type==='prop'&&thrl>0)need+=st.propUse*thrl;else if(p.type==='rocket'&&rocketThr>0)need+=4*rocketThr*(p.rare?.6:1)}
  const fk=hasFuel&&need>0?Math.min(1,S.fuel/(need*dt)):0;
  S.rocketOn=false;S.propOn=false;
  for(const p of K.parts){
    const rx=p.lx*c-p.ly*s, ry=p.lx*s+p.ly*c;
    let fx=0,fy=0,tx=0,ty=0;
    if(p.type==='prop'){if(hasFuel&&!p.blocked&&thrl>0){const th=st.prop*rho*thrl*climbK*(p.rare?1.4:1)*fk;tx=c*th;ty=s*th;thr+=th;use+=st.propUse*thrl*fk;S.propOn=true}}
    else if(p.type==='rocket'){if(hasFuel&&rocketThr>0&&!p.blocked){const th=st.rocket*rocketThr*(1+st.afterburner*Math.min(v,1000)/100)*(S.t<3?st.booster||1:1)*fk;tx=c*th;ty=s*th;thr+=th;use+=4*rocketThr*(p.rare?.6:1)*fk;S.rocketOn=true}}
    else if(p.type==='wing'){
      const L=Lact/nw;Fx+=-uy*L;Fy+=ux*L;
      const D=st.wingCD*rho*q*(.06+sa*sa)*drag;fx-=ux*D;fy-=uy*D;
      if(st.solar&&S.y>800){const sp=st.solar*st.prop*clamp((S.y-800)/400,0,1);tx+=c*sp;ty+=s*sp}
    }
    else if(p.type==='balloon'){fy+=st.balloon*rhoBal*(p.rare?1.6:1);const bd=.004*rho*q;fx-=ux*bd;fy-=uy*bd}
    else if(p.type==='banner'){const bd=.003*rho*q*drag;fx-=ux*bd;fy-=uy*bd} // the cloth drags like two more parts
    const pd=PAR*rho*q*drag;fx-=ux*pd;fy-=uy*pd;
    Fx+=fx+tx;Fy+=fy+ty;Ta+=rx*fy-ry*fx;Tt+=rx*ty-ry*tx;
  }
  if(off>0)Ta+=off*Lact;
  // propellers lose thrust with the air (height, the Thin Air storm): say so once, at 60% (0.20, so players learn why rockets exist)
  if(S.propOn&&rho<.6&&!S.flags.thin){S.thinPct=Math.round(rho*100);flag(S,'thin','thin')}
  const tk=Math.floor(S.x/120), th=thermalSeg(tk,st);
  if(th&&S.y<th.top){const d=Math.abs(S.x-th.cx);
    // smooth column: strongest in the middle, fading at the edges and near the top, so it lifts rather than kicks
    if(d<12){const b=Math.cos(d/12*Math.PI/2)**2*clamp((th.top-S.y)/25,0,1);Fy+=m*th.str*b}
    if(d<8&&!S.thSeen.has(tk)){S.thSeen.add(tk);S.thermals++;trick(S,'thermal')}}
  // gusts shove the craft up and down and rock its nose. The air sinks a little more than it rises, and the net upward
  // push a flight can get is capped (S.gustE, as velocity it could add), so gusts cost height and make low flying and
  // landings risky; they cannot be ridden or farmed, whichever way the craft is moving
  if(st.gust){const gw=Math.sin(S.x/61+1.3)*Math.cos(S.t*.9+S.x/97)-.08,gF=m*st.gust*gw;
    if(gF<=0||S.gustE<17){Fy+=gF;S.gustE+=gF/m*dt} // net budget: sinking earns back room to rise, so the cap never turns gusts into a pure downdraft
    Ta+=.12*m*st.gust*Math.sin(S.t*1.7+S.x/43)}
  if(st.ceiling&&S.y>st.ceiling){Fy-=m*(14+.4*(S.y-st.ceiling));flag(S,'storm','Downdraft!')}
  {const k=(VAC+VAC2*v)*(1-Math.exp(-Math.max(0,S.y)/8500))*drag;Fx-=m*k*S.vx;Fy-=m*k*S.vy}
  const gyro=1+st.gyro;
  const Amax=(.35*Lcap+.2*W)*gyro;
  {const g=GIMBAL*thr*gyro;Tt=Math.sign(Tt)*Math.max(0,Math.abs(Tt)-g)}
  const gam=Math.atan2(ay,ax);let gd=gam-S.gPrev;gd=Math.atan2(Math.sin(gd),Math.cos(gd));S.gPrev=gam;
  const gdot=v>3?gd/dt:0;
  let Tas;
  if(v>3&&Lfull>.05*W){let e=S.th-(gam+aEff);e=Math.atan2(Math.sin(e),Math.cos(e));Tas=clamp(-(Ta+Tt)-I*(60*e+14*(S.w-gdot)),-Amax,Amax)}
  else Tas=clamp(-(Ta+Tt)-I*6*S.w,-Amax,Amax);
  const Tp=pitch*.35*W*(1+.5*st.gyro);
  let aa=(Ta+Tt+Tas+Tp)/I;aa=clamp(aa,-60,60);
  S.w+=aa*dt;S.w*=Math.exp(-(.8+2*Math.min(1,rho*v/40))*dt);S.w=clamp(S.w,-6,6);S.th+=S.w*dt;
  S.vx+=Fx/m*dt;S.vy+=Fy/m*dt;
  {const sp=Math.hypot(S.vx,S.vy);if(!(sp<=C_LIGHT)){const f=sp>0&&isFinite(sp)?C_LIGHT/sp:0;S.vx=isFinite(S.vx)?S.vx*f:C_LIGHT;S.vy=isFinite(S.vy)?S.vy*f:0;flag(S,'light','Speed of light')}}
  S.x+=S.vx*dt;S.y+=S.vy*dt;S.t+=dt;
  // the burner pays for the lift it gives back, so it cannot climb for free
  if(burnOn)use+=.06*K.counts.balloon*st.burner*(1-dens);
  if(use>0)S.fuel-=use*dt;
  if(st.ramscoop&&v>RAM_V)S.fuel+=st.ramscoop*.006*(v-RAM_V)*rho*dt;
  if(st.recycler&&S.vy<0&&S.recyc<st.recycler*K.fuelMax){const g=Math.min(.1*(-S.vy)*dt,st.recycler*K.fuelMax-S.recyc);S.fuel+=g;S.recyc+=g}
  S.fuel=Math.min(S.fuel,K.fuelMax);
  if(S.fuel<=0){S.fuel=0;if(st.secondwind&&!S.sw){S.sw=true;S.fuel=K.fuelMax*st.secondwind;S.events.push('Second Wind')}}
  if(K.counts.balloon&&!S.burst&&S.y>st.burstAlt+(K.burstBonus||0)){S.burst=true;S.events.push('burst')}
  if(S.x<0&&px0>=0&&S.y<20){S.x=.05;S.vx=Math.abs(S.vx)*.3}
  // ground
  const cs=Math.cos(S.th), sn=Math.sin(S.th);
  let minY=1e18;for(const p of K.parts){const wy=S.y+p.lx*sn+p.ly*cs-.5;if(wy<minY)minY=wy}
  const gy=groundY(S.x), h=minY-gy;
  S.touch=false;
  if(minY<gy){
    S.touch=true;S.y+=gy-minY;
    const imp=-S.vy;
    // a gentle touch at speed arms a touch-and-go; it counts once the craft climbs back above 2 m
    if(S.x>5&&imp<7&&Math.hypot(S.vx,S.vy)>10)S.tgArm=true;
    if(imp>0){
      // a hard hit (over ~55 km/h straight down) or a nose-first impact steeper than 45 degrees is a crash
      {let a=S.th%(2*Math.PI);if(a>Math.PI)a-=2*Math.PI;if(a<-Math.PI)a+=2*Math.PI;
       if(!st.bounce&&(imp>15||(imp>5&&a<-Math.PI/4))){S.crashed=true;S.done=true;S.impact=imp;S.impactV=Math.hypot(S.vx,S.vy);return}}
      // Rubber Hull bounces big hits back up, but small ones die out so the craft can settle and land
      const e=st.bounce&&imp>3?.8:.18;
      S.vy=imp*e;if(imp>2){S.vx*=st.bounce?.97:.95;S.w*=.5}
      if(st.bounce&&imp>4){S.bounces++;S.events.push('bounce')}
    }
    S.vx*=Math.exp(-(st.bounce?.3:1.4)*dt);
    let a=S.th%(2*Math.PI);if(a>Math.PI)a-=2*Math.PI;if(a<-Math.PI)a+=2*Math.PI;S.th-=a*Math.min(1,4*dt);
  }
  if(!S.touch&&S.tgArm&&h>2){S.tgArm=false;S.touchgos++;trick(S,'touchgo')}
  // style: loops, and low passes that pull back up
  if(!S.touch){S.spin+=S.w*dt;if(Math.abs(S.spin)>=2*Math.PI){S.loops++;S.spin-=Math.sign(S.spin)*2*Math.PI;trick(S,'loop')}}else S.spin=0;
  const gs=Math.hypot(S.vx,S.vy);
  if(S.touch){S.skim=0;S.passReady=false}
  else if(h<4&&gs>25){S.skim+=dt;if(S.skim>=1)S.passReady=true}
  else{S.skim=0;if(h>8&&S.passReady){S.passReady=false;S.passes++;trick(S,'pass')}}
  // coins
  // a coin counts when it comes within COINR of the centre of mass, or within PART_R of any part (0.20: a player flew a
  // tank hanging below the plane right through coins that did not count, since only the centre collected them)
  const R=COINR*st.magnetR, Rp=PART_R*st.magnetR, ext=Math.max(R,(K.rad||0)+Rp), lo=Math.min(px0,S.x)-ext, hi=Math.max(px0,S.x)+ext;
  let k0=Math.floor(lo/COINSEG), k1=Math.floor(hi/COINSEG);if(k1-k0>400)k0=k1-400;
  if(isFinite(k0)&&isFinite(k1))for(let k=k0;k<=k1;k++){if(S.got.has(k))continue;const cn=coinAt(k,st.coinSalt||0);if(!cn)continue;
    let hit=segDist(cn.x,cn.y,px0,py0,S.x,S.y)<R;
    if(!hit&&Math.abs(cn.y-S.y)<ext+Math.abs(S.y-py0))for(const p of K.parts){const ox=p.lx*c-p.ly*s,oy=p.lx*s+p.ly*c;
      if(segDist(cn.x,cn.y,px0+ox,py0+oy,S.x+ox,S.y+oy)<Rp){hit=true;break}}
    if(hit){S.got.add(k);S.coins++;S.events.push('coin');(S.coinFx=S.coinFx||[]).push(cn)}}
  // records
  const nv=gs;
  if(S.x>S.maxX)S.maxX=S.x;if(S.y>S.maxY)S.maxY=S.y;if(nv>S.maxV)S.maxV=nv;
  if(nv>REDLINE)flag(S,'mach','Redline');
  if(nv>HOT_V)S.hotT+=dt;
  if(S.y>CLOUD9)flag(S,'karman','Cloud nine');
  if(altMilestones(S.y)>S.altMs){S.altMs=altMilestones(S.y);S.events.push('altitude')}
  if(distMilestones(S.maxX)>S.distMs){S.distMs=distMilestones(S.maxX);S.events.push('distance')}
  if(S.y>11000)flag(S,'cruise','Above the airliners');
  if(nv>11186)flag(S,'escape','Escape velocity');
  if(S.x>40075000)flag(S,'earth','Once around the Earth');
  if(S.touch&&nv<1.5)S.ground+=dt;else S.ground=0;
  const idle=S.fuel<=0||(!S.propOn&&!S.rocketOn);
  if(S.x>S.progX+.5){S.progX=S.x;S.calm=0}else if(idle)S.calm+=dt;
  // stalled in the air (hovering balloons, headwind): end the flight. Climbing or sinking is not stalling, so a balloon
  // can still rise to where it bursts (bounded by burstAlt and the clock)
  if(idle&&nv<6&&!S.touch&&Math.abs(S.vy)<1)S.slow+=dt;else S.slow=0;
  if(Math.abs(S.vy)>1)S.calm=0;
  if(S.touch)S.lastTouch=S.t;
  // stalled while sitting on the ground (say a Rubber Hull craft that bounced itself out): that is a landing
  if(S.calm>6||S.slow>5){S.done=true;if(S.t-(S.lastTouch??-9)<1&&nv<3)S.landed=true;else S.becalmed=true}
  if(S.ground>.5){S.done=true;S.landed=true}
  if(S.t>st.flightTime){S.done=true;S.timeout=true}
}
// Slingshot: once per flight, a catapult shove in the air along the nose
function kick(S,st){if(!st.kick||S.kicked||S.done)return false;S.kicked=true;S.vx+=Math.cos(S.th)*st.kick;S.vy+=Math.sin(S.th)*st.kick;S.events.push('kick');return true}
// balloons burst: rebuild the craft without them and keep it where it is in the sky
function popBalloons(S,K,st){
  let m=0,x=0,y=0;for(const p of K.parts){if(p.type==='balloon')continue;m+=p.m;x+=p.m*p.lx;y+=p.m*p.ly}
  if(st.cargo){m+=st.cargo;x+=st.cargo*K.cargoPos.x;y+=st.cargo*K.cargoPos.y}
  x/=m;y/=m;const c=Math.cos(S.th),s=Math.sin(S.th);S.x+=x*c-y*s;S.y+=x*s+y*c;
  const K2=makeCraft(K.cells.filter(c=>c.type!=='balloon'),st);K2.fuelMax=K.fuelMax;S.popped=true;return K2;
}
// a breakaway joint lets go (DROP): the joint farthest from the cockpit (by bolts) goes (equally far ones together), with everything that only hangs
// on through it. The rest keeps its speed and spin and is rebuilt like after a balloon pop (the craft's position follows
// the new centre of mass); fuel stays up to what the remaining tanks hold, so a stage is best dropped once its share is
// burned. Returns {K, dropped} (dropped: the parts that fell, in the old craft's frame, for the debris) or null.
function jointDepth(cells){
  const key=(c,r)=>c+','+r, map=new Map(cells.map(x=>[key(x.c,x.r),x])), start=cells.find(x=>x.type==='cockpit'), d=new Map();
  if(!start)return d;d.set(key(start.c,start.r),0);const q=[start];
  while(q.length){const p=q.shift(),dp=d.get(key(p.c,p.r));if(!STRUCT[p.type])continue;
    for(let e=0;e<4;e++){if(!SOCK[p.type][e])continue;const [dx,dy]=DIRS[e],n=map.get(key(p.c+dx,p.r+dy));
      if(!n||!SOCK[n.type][(e+2)%4]||d.has(key(n.c,n.r)))continue;d.set(key(n.c,n.r),dp+1);q.push(n)}}
  return d;
}
// the next DROP on these (connected) cells: {keep, gone} as cell lists, or null without joints
function nextStage(cells){
  const d=jointDepth(cells), joints=cells.filter(c=>c.type==='joint');if(!joints.length)return null;
  // the outermost joints let go; equally far ones together (0.17.3-parts: one at a time, in placing order, which tipped a
  // plane with a matching pair of side pods)
  const dj=j=>d.get(j.c+','+j.r)||0, far=Math.max(...joints.map(dj));
  const keep=new Set(linkage(cells,new Set(joints.filter(j=>dj(j)===far).map(j=>j.c+','+j.r))).list.map(c=>c.c+','+c.r));
  return {keep:cells.filter(c=>keep.has(c.c+','+c.r)),gone:cells.filter(c=>!keep.has(c.c+','+c.r))};
}
// every DROP of a bench layout in order: [[cell keys that fall at DROP 1], [... DROP 2], ...]
function stagesOf(cells){const out=[];let cur=connected(cells),n;while((n=nextStage(cur))){out.push(n.gone.map(c=>c.c+','+c.r));cur=n.keep}return out}
// engines (and nose cones) blocked on the bench that a DROP clears: cell key -> the DROP (1, 2 ...) that starts them.
// After a drop the craft is rebuilt without the dropped parts, so a rocket whose exhaust square they filled fires from
// then on (a propeller or nose cone likewise when the square in front empties); this is how a booster stage works.
function waitingEngines(cells){
  const st=stagesOf(cells), out=new Map();
  for(const c of connected(cells)){const k=c.c+','+c.r;
    const front=(c.type==='prop'||c.type==='nose')?(c.c+1)+','+c.r:c.type==='rocket'?(c.c-1)+','+c.r:null;
    if(!front||!cells.some(x=>x.c+','+x.r===front))continue;
    for(let i=0;i<st.length;i++){if(st[i].includes(k))break;if(st[i].includes(front)){out.set(k,i+1);break}}}
  return out;
}
// the fuel the craft can still hold after each DROP: [after DROP 1, after DROP 2, ...]. A drop caps the fuel at that,
// so burning down to it first wastes nothing (the flight HUD marks these on the fuel bar)
function stageFuel(cells,st){const out=[];let cur=connected(cells),n;while((n=nextStage(cur))){cur=n.keep;out.push(makeCraft(cur,st).fuelMax)}return out}
function dropStage(S,K,st){
  const n=nextStage(K.cells);if(!n)return null;
  const gone=new Set(n.gone.map(c=>c.c+','+c.r)), keep=new Set(n.keep.map(c=>c.c+','+c.r));
  const dropped=K.parts.filter(p=>gone.has(p.gc+','+p.gr));
  let m=0,x=0,y=0;for(const p of K.parts){if(gone.has(p.gc+','+p.gr))continue;m+=p.m;x+=p.m*p.lx;y+=p.m*p.ly}
  if(st.cargo){m+=st.cargo;x+=st.cargo*K.cargoPos.x;y+=st.cargo*K.cargoPos.y}
  x/=m;y/=m;const c=Math.cos(S.th),s=Math.sin(S.th);S.x+=x*c-y*s;S.y+=x*s+y*c;
  const K2=makeCraft(K.cells.filter(c=>keep.has(c.c+','+c.r)),st);
  S.fuel=Math.min(S.fuel,K2.fuelMax);S.drops=(S.drops||0)+1;S.events.push('drop');
  return {K:K2,dropped};
}
function summaryOf(S,K){return {dist:Math.max(0,S.maxX),maxY:S.maxY,maxV:S.maxV,coins:S.coins,loops:S.loops,passes:S.passes,thermals:S.thermals,
  bounces:S.bounces,mach:!!S.flags.mach,space:!!S.flags.karman,crashed:S.crashed,landed:!!S.landed,banked:!!S.banked,fuelFrac:K.fuelMax?S.fuel/K.fuelMax:0,
  touchgos:S.touchgos||0,combos:S.combos||0,landX:S.x,t:S.t,timeout:!!S.timeout,becalmed:!!S.becalmed,impactV:S.impactV||0,hotT:S.hotT||0,
  banners:K.counts.banner||0,drops:S.drops||0}}

/* ---------- scoring: distance x multipliers ---------- */
// repeated tricks pay less each time: the n-th loop or low pass is worth 1/(1+0.5(n-1)) of the first,
// so technique pays but farming one trick for the whole flight does not
const repeats=n=>{let t=0;for(let k=0;k<n;k++)t+=1/(1+.5*k);return t};
// ctx.lv: owned mods as {id: level} (ctx.mods, a plain id array, still works and counts as Lv 1)
// what one loop, low pass, thermal or coin adds to the mult: the base value or its mod's, plus storm rewards
// (scoreFlight and the in-flight pop-ups both use it, so they always agree)
function trickVal(ctx,k){const lv=ctx.lv||modLevels(ctx.mods||[]),has=m=>!!lv[m],mv=(m,key)=>modVal(lv,m,key),bn=b=>(ctx.boons&&ctx.boons[b])||0;
  return k==='loop'?(has('stunt')?mv('stunt'):.5)+.1*bn('loop'):k==='pass'?(has('duster')?mv('duster'):.25)+.1*bn('pass')
    :k==='thermal'?(has('thermal')?mv('thermal','w'):.1)+.1*bn('thermal'):k==='coin'?(has('collector')?mv('collector'):.05)+.03*bn('coin'):0}
// how much of the altitude and distance landing bonus a flight keeps: all on a landing, none on a crash (all with Crash
// Test, 0.16.2), and in the air none, or Golden Parachute's share
function landingShare(f,ctx){const lv=ctx.lv||modLevels(ctx.mods||[]);return f.landed?1:f.crashed?(lv.crashtest?1:ALT_CRASH):lv.parachute?modVal(lv,'parachute'):ALT_AIR}
// Crash Test's mult for an impact at v m/s: per full 100 km/h, capped by level
const crashMult=(lv,v)=>Math.min(modVal(lv,'crashtest','w'),modVal(lv,'crashtest')*Math.floor((v||0)*3.6/100));
// Speed Trap and Speed Bounty count full 50 km/h steps of top speed above 150 km/h
const speedSteps=f=>Math.max(0,Math.floor((f.maxV*3.6-150)/50));
function scoreFlight(f,ctx){
  const lv=ctx.lv||modLevels(ctx.mods||[]), has=k=>!!lv[k], mv=(k,key)=>modVal(lv,k,key), bn=k=>(ctx.boons&&ctx.boons[k])||0, lines=[];
  let base=Math.floor(f.dist);lines.push({t:'b',label:'Distance',v:base,dist:true});
  if(has('odometer')){base+=mv('odometer');lines.push({t:'b',label:'Odometer',v:mv('odometer')})}
  {const k=landingShare(f,ctx),ab=Math.round(altBonus(f.maxY)*k),db=Math.round(distBonus(f.dist)*k),x=k<1?' ×'+k:'';
   if(ab){base+=ab;lines.push({t:'b',label:`Altitude ${altReached(f.maxY)} m${x}`,v:ab})}
   if(db){base+=db;lines.push({t:'b',label:`Distance ${distReached(f.dist)} m${x}`,v:db})}}
  let mult=1,xm=1;
  const addM=(label,v)=>{v=Math.round(v*100)/100;if(v>0){mult+=v;lines.push({t:'m',label,v})}};
  const addX=(label,v)=>{if(v>1){xm*=v;lines.push({t:'x',label,v})}};
  const pl=(n,w)=>n+' '+w+(n===1?'':/s$/.test(w)?'es':'s');
  if(f.landed){addM('Clean touchdown',.5);if(bn('land'))addM('Soft Landing',.25*bn('land'));if(has('greaser'))addX('Greaser touchdown',mv('greaser'))}
  if(f.crashed&&has('crashtest'))addM('Crash Test',crashMult(lv,f.impactV));
  if(f.loops)addM(pl(f.loops,'loop'),repeats(f.loops)*trickVal(ctx,'loop'));
  if(f.passes)addM(pl(f.passes,'low pass'),repeats(f.passes)*trickVal(ctx,'pass'));
  // thermals pay less on repeats too (0.15): until then each paid the full value, and a long, low, fast flight rode one
  // every ~340 m, so distance paid twice (base and mult) and a 75 km flight scored +86.8× from 217 thermals
  if(f.thermals)addM(pl(f.thermals,'thermal')+' ridden',repeats(f.thermals)*trickVal(ctx,'thermal'));
  if(f.bounces&&has('bounce'))addM(pl(f.bounces,'bounce'),f.bounces*mv('bounce'));
  if(f.mach){if(has('sonic'))addX('Overdrive',mv('sonic'));else addM('Redline',1)}
  if(f.space){if(has('escape'))addX('Escape Plan',mv('escape'));else addM('Cloud nine',2)}
  if(has('wingman'))addM('Wingman',mv('wingman')*ctx.wings);
  if(has('hauler'))addM('Fuel Hauler',mv('hauler')*ctx.tanks);
  if(has('altimeter'))addM('Altimeter',mv('altimeter')*Math.floor(f.maxY/1000));
  if(has('speedtrap'))addM('Speed Trap',mv('speedtrap')*speedSteps(f));
  if(f.coins)addM(pl(f.coins,'coin'),f.coins*trickVal(ctx,'coin'));
  if(has('opening')&&ctx.flightIdx===0)addX('Opening Act',mv('opening'));
  if(has('third')&&ctx.flightIdx===2)addX('Third Time Lucky',mv('third'));
  if(has('frugal')&&f.landed&&f.fuelFrac>=.3)addX('Frugal',mv('frugal'));
  if(has('minimal')&&ctx.parts<=6)addX('Minimalist',mv('minimal'));
  if(has('logbook')&&ctx.cleared>0)addX('Logbook',1+mv('logbook')*ctx.cleared);
  if(has('compound'))addX('Compound Interest',Math.min(mv('compound'),1+.05*ctx.coins));
  if(has('silent')&&!ctx.engines)addX('Silent Flight',mv('silent'));
  if(has('bouquet'))addM('Balloon Bouquet',mv('bouquet')*(ctx.balloons||0));
  if(has('hedgehop')&&f.maxY<=30&&f.dist>0)addX('Hedgehopper',mv('hedgehop'));
  if(has('touchgo')&&f.touchgos)addM(pl(f.touchgos,'touch-and-go'),repeats(f.touchgos)*mv('touchgo'));
  if(has('showboat')&&f.combos)addM(pl(f.combos,'combo'),repeats(f.combos)*mv('showboat'));
  // run-long counts: ctx holds the run so far, this flight is added here
  const streak=f.landed?(ctx.streak||0)+1:f.crashed?0:(ctx.streak||0);
  if(has('flyer')&&streak)addM('Frequent Flyer',mv('flyer')*streak);
  if(has('fanclub'))addM('Fan Club',mv('fanclub')*((ctx.loopsRun||0)+Math.min(3,f.loops||0)));
  if(has('understudy'))addX('Understudy',Math.round(Math.pow(mv('understudy'),ctx.empty||0)*100)/100);
  if(has('carpenter'))addM('Carpenter',mv('carpenter')*(ctx.frames||0));
  if(has('longhaul')&&f.landed&&f.t>=60)addM('Long Haul',mv('longhaul')*Math.floor(f.t/60));
  if(has('magpie'))addM('Magpie',mv('magpie')*((ctx.coinsRun||0)+(f.coins||0)));
  if(has('engineroom'))addM('Engine Room',mv('engineroom')*(ctx.engines||0));
  if(has('mechanic'))addM('Mechanic',mv('mechanic')*(ctx.tunes||0));
  if(has('hotstreak'))addM('Hot Streak',Math.min(mv('hotstreak','w'),mv('hotstreak')*Math.floor(f.hotT||0)));
  if(has('stormchaser')&&ctx.storm)addX('Storm Chaser',mv('stormchaser'));
  const total=Math.floor(base*mult*xm);
  return {lines,base,mult:Math.round(mult*100)/100,xm,total};
}

/* ---------- run ---------- */
function wpick(obj){let s=0;for(const k in obj)s+=obj[k];let r=rnd()*s;for(const k in obj){r-=obj[k];if(r<=0)return k}return Object.keys(obj)[0]}
// frames are the weakest part: since 0.16.2 they are a less likely pack pull (weight 2, was 3: 22% of packs)
const PART_W={frame:2,wing:3,tank:2.5,prop:2,rocket:1.5,balloon:1.5};
// what a rare pull gives: the rare variants as often as their base parts come, plus the rare parts of their own (parts branch)
// the new parts start high (0.17.4-parts: 1.2 / 1 / 1 before) because their odds drop hard once you own one (OWN_DECAY)
const RARE_W={...Object.fromEntries(Object.keys(RARE).map(k=>[k+'+',PART_W[k]])),joint:2,nose:3,banner:3};
// the more of a rare part you own (on the bench or not), the less often a rare pull gives another: each copy multiplies its
// weight by this (0.17.4-parts, Thomas: "if I already have 5 rare frames I don't want more"; only one nose cone and one
// banner count). Copper Tank and Zeppelin Cell keep their odds.
const OWN_DECAY={nose:.5,banner:.5,joint:.8,'wing+':.8,'frame+':.8,'prop+':.9,'rocket+':.9};
// sk: the run's skills; the three 0.17 parts stay out of rare pulls until their skill is bought (no sk: all of them, as before 0.21)
const rareWeights=(inv,sk)=>Object.fromEntries(Object.entries(RARE_W).filter(([k])=>!sk||!SKILL[k]||sk[k]).map(([k,w])=>[k,w*Math.pow(OWN_DECAY[k]||1,(inv&&inv[k])||0)]));
// owned mods below MODMAX come back as upgrades, a bit less often than new mods
function rollMods(run,meta,n,exclude){return seeded(run,()=>_rollMods(run,meta,n,exclude))}
function _rollMods(run,meta,n,exclude){
  const lv=modLevels(run);
  // noDaily: mods that cannot work in a one-contract daily puzzle stay out of its shop
  const um=runUnlocks(run,meta),pool=Object.keys(MODS).filter(k=>modUnlocked(k,um)&&!(run.mode==='daily'&&MODS[k].noDaily)&&(!lv[k]||lv[k]<MODMAX)&&!exclude.includes(k)),out=[];
  while(out.length<n&&pool.length){const w={};for(const k of pool)w[k]=RARITY[MODS[k].r].w*(lv[k]?.7:1);const k=wpick(w);out.push(k);pool.splice(pool.indexOf(k),1)}
  return out}
function rollTunes(run,n,exclude){return seeded(run,()=>_rollTunes(run,n,exclude))}
function _rollTunes(run,n,exclude){
  // a tuning for a part type needs one of that type, the rare variant counts too (until 0.16.1 only the plain part did,
  // so a run whose only rocket was a Long-Burn Rocket was never offered Rocket tuning)
  const owns=t=>(run.inv[t]||0)+(run.inv[t+'+']||0)>0;
  const pool=Object.keys(TUNES).filter(k=>(!TUNES[k].needs||owns(TUNES[k].needs))&&!(TUNES[k].max&&(run.tune[k]||0)>=TUNES[k].max)&&!exclude.includes(k));
  for(let i=pool.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]]}
  return pool.slice(0,n)}
// each new shop notes its mods in the run's events (telemetry: what was offered, not only what was bought)
function genShop(run,meta){const S=seeded(run,()=>_genShop(run,meta));note(run,'offer',...S.mods.map(o=>o.id));return S}
const shopMods=run=>hasSkill(run,'mods4')?4:3; // the Wide shop skill: one more mod on offer
function _genShop(run,meta){return {parts:[0,1,2].map(()=>({t:wpick(PART_W)})),tunes:rollTunes(run,2,[]).map(k=>({k})),mods:rollMods(run,meta,shopMods(run),[]).map(id=>({id})),rerolls:0,pack:rollRarePack(run)}}
// sometimes the shop has a rare parts pack: a guaranteed rare part of a random type (rolled now, revealed when opened)
const rollRarePack=run=>rnd()<RARE_PACK_CHANCE*(hasSkill(run,'rare2')?2:1)?{t:wpick(rareWeights(run.inv,run.skills))}:null;
// a reroll is a whole new shop, sold slots included; only the mods on offer right now are kept out of the new picks
function rerollShop(run,meta){note(run,'reroll',run.shop.rerolls);return seeded(run,()=>_rerollShop(run,meta))}
function _rerollShop(run,meta){
  const S=run.shop;
  S.parts=[0,1,2].map(()=>({t:wpick(PART_W)}));
  S.tunes=rollTunes(run,2,[]).map(k=>({k}));
  S.mods=rollMods(run,meta,shopMods(run),S.mods.map(o=>o.id)).map(id=>({id}));
  S.pack=rollRarePack(run);
  S.rerolls++;note(run,'offer',...S.mods.map(o=>o.id))}
const priceOf=(run,p)=>{const lv=modLevels(run);if(lv.coupon)p=Math.max(1,Math.floor(p*(1-modVal(lv,'coupon')/100)));return p+((run.level||0)>=2?1:0)};
// an upgrade costs the rarity price plus 2 per level already owned
const modPrice=(run,id)=>RARITY[MODS[id].r].price+2*(modLevels(run)[id]||0);
// Difficulty 6 / 8 / 10: rare packs cost 10% / 25% / 50% more (RARE_PACK_UP; they used to vanish from Difficulty 6)
const rarePackPrice=run=>Math.round(RARE_PACK_PRICE*(1+rarePackUp(run.level)));
function offerPrice(run,kind,o){return priceOf(run,kind==='part'?PARTS[o.t].price:kind==='pack'?rarePackPrice(run):kind==='tune'?tuneCost(run.tune[o.k]||0):modPrice(run,o.id))}
const rerollCost=run=>hasSkill(run,'reroll1')&&!run.shop.rerolls?0:2+run.shop.rerolls; // Free reroll: the first in each town
const sellValue=(id,L)=>Math.floor(RARITY[MODS[id].r].price/2)+2*((L||1)-1);
// mods taken out of the game (Bullseye in 0.12.1: you cannot brake on the ground, so landing on a target was luck). A run
// that owns one gets it removed and refunded at its rarity's price plus 2 per level above 1; offers of it disappear.
const REMOVED_MODS={bullseye:'U'};
function dropRemovedMods(run){
  if(!run)return 0;let refund=0;
  for(const id of (run.mods||[]).filter(id=>!MODS[id])){refund+=(REMOVED_MODS[id]?RARITY[REMOVED_MODS[id]].price:0)+2*(((run.modLv&&run.modLv[id])||1)-1);if(run.modLv)delete run.modLv[id]}
  if(run.mods)run.mods=run.mods.filter(id=>MODS[id]);
  if(run.shop&&run.shop.mods)run.shop.mods=run.shop.mods.filter(o=>MODS[o.id]);
  if(run.boonOffer)run.boonOffer=run.boonOffer.filter(o=>!o.mod||MODS[o.mod]);
  run.coins=(run.coins||0)+refund;return refund}
// can this offer be bought right now (coins aside)? New mods need a free slot, upgrades do not
function canBuy(run,kind,o){if(o.sold)return false;if(kind==='mod'){const L=modLevels(run)[o.id];return L?L<MODMAX:run.mods.length<modSlots(run)}return true}
function applyPurchase(run,kind,o){
  const p=offerPrice(run,kind,o);if(!canBuy(run,kind,o)||p>run.coins)return false;
  run.coins-=p;o.sold=true;note(run,'buy',kind,o.t||o.k||o.id,p);
  if(kind==='part')run.inv[o.t]=(run.inv[o.t]||0)+1;
  else if(kind==='pack')(run.packs=run.packs||[]).push(o.t);
  else if(kind==='tune')run.tune[o.k]=(run.tune[o.k]||0)+1;
  else{run.modLv=run.modLv||{};if(run.mods.includes(o.id))run.modLv[o.id]=Math.min(MODMAX,(run.modLv[o.id]||1)+1);else{run.mods.push(o.id);run.modLv[o.id]=1}}
  return true}
function sellMod(run,id){const i=run.mods.indexOf(id);if(i<0)return 0;const v=sellValue(id,modLevels(run)[id]);note(run,'sell',id,v);run.mods.splice(i,1);if(run.modLv)delete run.modLv[id];run.coins+=v;return v}
// everything a flight of this run needs: tunings, mod levels, this contract's weather, the ceiling's clock
function flightStats(run){const w=weatherOf(run,run.stage),fx=weatherFx(w,severity(run,run.stage));if((run.level||0)>=10)fx.clock=90;
  const st=stats(run.tune,modLevels(run),fx),b=k=>boonN(run,k);
  // live rooms fly together, so their flights are short: 2 minutes, +20 s per Flight permit
  if(isOnline(run))st.flightTime=ONLINE_TIME+20*Math.min(run.tune.time||0,TUNES.time.max);
  st.drag*=Math.pow(.92,b('drag'));st.grav*=Math.pow(.92,b('grav'));const fm=Math.pow(1.12,b('fuel'));st.tankFuel*=fm;st.reserve*=fm;
  st.coinSalt=coinSalt(run.seed||0);
  return st}
// opts.seed fixes everything random in the run; opts.mode: 'run' (default), 'daily' (one contract, 100 coins, no storms),
// 'team' (a live room: the team's flights add up toward the target, the room decides clears) or 'elim' (a live room: one
// flight per round, the room knocks out the lowest scores)
const isOnline=run=>run.mode==='team'||run.mode==='elim';
const ONLINE_TIME=120;
function newRun(level,meta,opts={}){
  const seed=opts.seed!=null?opts.seed>>>0:Math.floor(Math.random()*4294967296);
  const run={seed,rs:seed,mode:opts.mode||'run',level:level||0,stage:0,flight:0,score:0,total:0,best:0,bestDist:0,coins:START.coins,inv:{...START.inv},
    cells:[{...COCKPIT,type:'cockpit'}],mods:[],modLv:{},boons:{},boonOffer:null,tune:{},weather:{},shop:null,phase:'contract',log:[],endless:false,unlocks:[],packs:[]};
  // the skills this run plays with (a copy: buying more later does not change a run), and the points it started with
  // daily puzzles and rooms get the content skills whatever meta is passed: the same pools for everyone, no buffs
  if(meta.skills){run.skills=run.mode==='run'?{...meta.skills}:{...CONTENT_SKILLS};run.pts0=skillPoints(meta)}
  if(hasSkill(run,'coins3'))run.coins+=3;
  if(run.mode==='daily')run.coins=DAILY_COINS;
  // the weather comes first, so it depends on the seed alone (players in a room share it whatever their shops do)
  for(let i=0;i<CONTRACTS;i++)weatherOf(run,i);
  run.shop=genShop(run,meta);
  grantPacks(run);
  if(run.mode==='run'){run.startOffer=rollStart(run,meta);note(run,'startoffer',...run.startOffer)}
  return run}
// the starting pick (0.15): a free mod at the start of a run, one of three. Three Commons, or two Commons and an
// Uncommon when the last run cleared its first contract (meta.lastCleared; Slay the Spire's Neow does the same), so
// abandoning a run to fish for a better start gains nothing. No Rare without the Rare start skill. Main runs only: in a
// ranked daily it would depend on each player's last run.
// skills (0.21): Four to pick offers 4; Uncommon start makes one more Uncommon (on top of the one for clearing contract 1,
// or it would do nothing for most players); Rare start makes one Rare, from every Rare mod: the unlocked Rares alone are
// only Magpie until the Mods branch is bought, so it would offer the same mod every run
function rollStart(run,meta){return seeded(run,()=>{const out=[],rs=Array(hasSkill(run,'pick4')?4:3).fill('C');
  const u=((meta.lastCleared||0)>=1?1:0)+(hasSkill(run,'pickU')?1:0);for(let i=0;i<u;i++)rs[rs.length-1-i]='U';if(hasSkill(run,'pickR'))rs[0]='R';
  for(const rr of rs){
    const pool=Object.keys(MODS).filter(k=>MODS[k].r===rr&&(rr==='R'||modUnlocked(k,runUnlocks(run,meta)))&&!out.includes(k));if(pool.length)out.push(pool[Math.floor(rnd()*pool.length)])}
  return out})}
function pickStart(run,i){const id=run.startOffer&&run.startOffer[i];if(!id)return false;
  run.mods.push(id);run.modLv={...(run.modLv||{}),[id]:1};note(run,'start',id);run.startOffer=null;return true}
// parts packs: one random part each, handed out at the start of every contract (1, or 4 for the first); later packs can be rare.
// The opening four always hold a tank, a wing and an engine, so every run can fly; the fourth is random.
const PACKS=1, FIRST_PACKS=4; // 0.5: later contracts give 1 pack (was 2), which may hold a rare part
// daily puzzles: number N is the Nth UTC day since launch; its seed is a hash of N, the same for everyone
const DAILY_EPOCH=Date.UTC(2026,9,11);
const dailyNumber=(ms=Date.now())=>Math.floor((ms-DAILY_EPOCH)/86400000)+1;
function dailySeed(n){let h=(n*2654435761)>>>0;h^=h>>>16;h=Math.imul(h,0x45d9f3b)>>>0;h^=h>>>16;return h>>>0}
function rollPacks(first,rareOk=true,inv,sk){
  if(!first){const t=wpick(PART_W);return [rareOk&&rnd()<RARE_CHANCE?wpick(rareWeights(inv,sk)):t]}
  const out=first?['tank','wing',wpick({prop:PART_W.prop,rocket:PART_W.rocket}),wpick(PART_W)]:Array.from({length:PACKS},()=>wpick(PART_W));
  if(sk&&sk.pack5)out.push(wpick(PART_W)); // the Fifth pack skill
  for(let i=out.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[out[i],out[j]]=[out[j],out[i]]}
  return out}
function grantPacks(run){return seeded(run,()=>_grantPacks(run))}
function _grantPacks(run){const first=run.stage===0&&!run.endless;(run.packs=run.packs||[]).push(...rollPacks(first,true,run.inv,run.skills));
  if(!first&&hasSkill(run,'packs2'))run.packs.push(...rollPacks(false,true,run.inv,run.skills))} // Double packs
function openPack(run){const t=run.packs&&run.packs.shift();if(t){run.inv[t]=(run.inv[t]||0)+1;note(run,'pack',t)}return t}
function craftCounts(cells){const l=connected(cells);const n=t=>l.filter(c=>c.type===t).length;
  return {parts:l.length,wings:n('wing'),tanks:n('tank'),balloons:n('balloon'),frames:n('frame'),engines:n('prop')+n('rocket')}}
// everything scoreFlight needs to know about the run around a flight
function flightCtx(run){return {lv:modLevels(run),boons:run.boons,flightIdx:run.flight,cleared:run.stage,coins:run.coins,streak:run.streak||0,loopsRun:run.loopsRun||0,coinsRun:run.coinsRun||0,
  empty:Math.max(0,modSlots(run)-run.mods.length),storm:!!weatherOf(run,run.stage),tunes:Object.values(run.tune||{}).reduce((a,b)=>a+b,0),...craftCounts(run.cells)}}
// coins the 0.12 economy mods pay for a flight: altitude and distance milestones (on a landing), top speed, tricks
// a sponsor banner (a part, not a mod) pays +1 coin per 500 m flown, up to 6 a flight; one counts
const bannerCoins=f=>f.banners?Math.min(6,Math.floor((f.dist||0)/500)):0;
function flightCoins(lv,f){const v=k=>modVal(lv,k);
  return (f.landed?Math.min(v('skywriter'),altMilestones(f.maxY))+Math.min(v('mileage'),distMilestones(f.dist)):0)
    +Math.min(v('bounty'),speedSteps(f))+Math.min(v('tipjar'),(f.loops||0)+(f.passes||0)+(f.thermals||0)+(f.touchgos||0))+bannerCoins(f)}
function settleFlight(run,meta,f){
  const lv=modLevels(run), has=k=>!!lv[k];
  const sc=scoreFlight(f,flightCtx(run));
  run.streak=f.landed?(run.streak||0)+1:f.crashed?0:(run.streak||0);run.loopsRun=(run.loopsRun||0)+Math.min(3,f.loops||0);run.coinsRun=(run.coinsRun||0)+(f.coins||0);
  const invest=has('investor')?Math.min(modVal(lv,'investor'),Math.floor(sc.total/1000)):0;
  let pay=3+f.coins+modVal(lv,'sponsor')+invest+flightCoins(lv,f);
  // Piggy Bank: interest on the coins held once this flight has paid
  if(has('piggy'))pay+=Math.min(modVal(lv,'piggy'),Math.floor((run.coins+pay)/5));
  run.coins+=pay;run.cPay=(run.cPay||0)+pay;run.score+=sc.total;run.total+=sc.total;run.flight++;run.best=Math.max(run.best,sc.total);run.bestDist=Math.max(run.bestDist||0,f.dist);
  // s: the flight's snapshot for balancing: the build it flew with, where the score came from, how it went
  const lvs=modLevels(run),r1=x=>Math.round(x*100)/100;
  run.log.push({stage:run.stage,flight:run.flight,score:sc.total,d:Math.round(f.dist),x:r1(sc.mult*sc.xm),
    s:{mods:run.mods.map(id=>lvs[id]>1?id+':'+lvs[id]:id),tune:{...run.tune},cells:cellCode(run.cells),lines:sc.lines.map(l=>[l.label,l.t,r1(l.v)]),
      maxY:Math.round(f.maxY),maxV:Math.round(f.maxV*3.6),end:f.crashed?'crash':f.landed?'land':f.banked?'bank':f.timeout?'time':f.becalmed?'calm':'air',
      // how long the flight lasted against the clock it had (seconds), to see how often flights run out of time
      t:Math.round(f.t||0),clock:Math.round(flightStats(run).flightTime),fuel:r1(f.fuelFrac||0),coinsPicked:f.coins,coins:run.coins}});
  meta.bestFlight=Math.max(meta.bestFlight||0,sc.total);
  const quota=run.mode==='daily'?Infinity:quotaFor(run.stage,run.level);
  const out={sc,pay,coinsPicked:f.coins,sponsor:has('sponsor'),quota,contractScore:run.score,prevScore:run.score-sc.total,stage:run.stage,flightNo:run.flight};
  // daily puzzle: one contract, three flights, the score is the sum; no target, no clearing
  if(run.mode==='daily'){if(run.flight>=FLIGHTS){run.phase='done';out.dailyDone=true}return out}
  // live rooms: the room adds everyone's flights up and says when a contract is cleared (clearContract) or lost
  if(isOnline(run)){out.quota=Infinity;return out}
  if(run.score>=quota){
    // Overachiever: every full 10% over the target pays coins
    if(has('overachiever')){const k=Math.floor((run.score-quota)/quota*10);out.over=Math.min(modVal(lv,'overachiever','w'),k*modVal(lv,'overachiever'));run.coins+=out.over}
    clearContract(run,meta,out)}
  else if(run.flight>=FLIGHTS){run.phase='over';out.failed=true}
  return out}
// a cleared contract: the reward (more for unused flights and storms), the next town's shop and packs, a storm reward
function clearContract(run,meta,out={}){
  const unused=Math.max(0,FLIGHTS-run.flight), storm=isStorm(run.stage,run.level);
  // every unused flight pays what this contract's flights paid on average, +2: clearing early no longer costs the
  // coins those flights would have earned (it paid a flat 2 each until 0.13.1)
  const perFlight=run.flight?Math.round((run.cPay||0)/run.flight):0;
  const reward=6+unused*(perFlight+2)+(storm?4:0);run.cPay=0;
  run.coins+=reward;
  Object.assign(out,{cleared:true,reward,unused,perFlight,storm});
  run.stage++;run.flight=0;run.score=0;
  const before=meta.bestStage||0,p0=skillPoints(meta);meta.bestStage=Math.max(before,run.stage);meta.deepest=Math.max(meta.deepest||0,run.stage);
  out.unlocks=[]; // 0.21: skill points instead (out.points, counted below once the win is in)
  if(run.stage>=CONTRACTS&&!run.endless){run.phase='won';out.won=true;
    if(!isOnline(run)){meta.wins=(meta.wins||0)+1;if(run.level>=(meta.level||0)){meta.level=run.level+1;out.newLevel=meta.level}}}
  else{run.phase=isOnline(run)?'contract':'shop';run.shop=genShop(run,meta);weatherOf(run,run.stage);grantPacks(run);if(storm){run.boonOffer=rollBoons(run);out.boons=true}}
  out.points=isOnline(run)||run.mode!=='run'?0:skillPoints(meta)-p0; // skill points this clear earned (a milestone or a win)
  return out}

export {
  GIMBAL, NEUT, PAR, VAC, VAC2, C_LIGHT, G0, COLS,
  ROWS, COCKPIT, CELL_L, MAXMODS, FLIGHTS, CONTRACTS, FLIGHT_TIME, clamp, PARTS, PALETTE,
  TUNES, tuneCost, RARITY, MODS, WEATHER, weatherFx, START,
  modUnlocked, QUOTA, quotaFor, isStorm, weatherOf, stats, DIRS,
  SOCK, STRUCT, linkage, connected, balanceOf, makeCraft, hs, groundY,
  COINSEG, COINR, PART_R, thermalSeg, coinAt, coinSalt, newFlight, segDist, flag, step, dropStage, stagesOf, stageFuel, waitingEngines, bannerCoins,
  popBalloons, kick, summaryOf, scoreFlight, trickVal, speedSteps, wpick, PART_W, rollMods, rollTunes, genShop,
  rerollShop, priceOf, offerPrice, rerollCost, sellValue, newRun, craftCounts, flightCtx, dropRemovedMods, settleFlight,
  PACKS, FIRST_PACKS, rollPacks, grantPacks, openPack, RARE, RARE_CHANCE, RARE_PACK_PRICE, isRare, rarePart, RARE_W, OWN_DECAY, rareWeights, baseOf, partName,
  MODMAX, modLevels, modVal, modDesc, modPrice, canBuy, applyPurchase, sellMod, flightStats, repeats, severity,
  CEILING_RULES, ceilingRules, targetBoost, levelW, REDLINE, CLOUD9, RAM_V, HOT_V, ALT_STEP, altBonus, altMilestones, altReached,
  distBonus, distMilestones, distReached, landingShare, crashMult, flightCoins,
  BOONS, rollBoons, boonDesc, pickBoon, modSlots, rollStart, pickStart,
  SKILL_BRANCHES, SKILL, CONTENT_SKILLS, skillPoints, skillSpent, skillLeft, canSkill, buySkill, resetSkills, migrateSkills, hasSkill, modSkill,
  DAILY_COINS, dailyNumber, dailySeed, SIM_DT, isOnline, ONLINE_TIME, clearContract,
};
