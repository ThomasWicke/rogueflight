// How-to-play drawer: a swipeable slide show that explains the parts of the game a player would not guess.
// Content only; ui.js passes in the part icons and opens it from the title screen and the hangar.
import { decalURL } from './decals.js';
let ICON = {}, onSeen = () => {};
const $ = (id) => document.getElementById(id);

/* ---------- illustrations (small HTML/SVG pictures, styled in style.css under .gr-) ---------- */
const artRun = () => `<div class="gr-run">
  <div class="gr-pips">${Array.from({ length: 8 }, (_, i) => `<i class="${i < 2 ? 'done' : i === 2 ? 'now storm' : i === 5 || i === 7 ? 'storm' : ''}">${i + 1}</i>`).join('')}</div>
  <div class="gr-flights"><span class="label">Contract 3</span><span class="fpips"><i class="used"></i><i class="used"></i><i></i></span></div>
  <div class="cbar"><i style="transform:scaleX(.72)"></i><span>1,800 / 2,500</span></div></div>`;
// side view: wing above the cockpit, mass marker just ahead of the lift arrow
const balanceSvg = (liftX, ok) => `<svg viewBox="0 0 120 92" class="gr-bal ${ok ? 'ok' : 'bad'}" aria-hidden="true">
  <image href="${ICON.wing}" x="${liftX - 17}" y="6" width="34" height="34"/><image href="${ICON.cockpit}" x="22" y="38" width="34" height="34"/>
  <image href="${ICON.frame}" x="54" y="38" width="34" height="34"/><image href="${ICON.prop}" x="86" y="38" width="34" height="34"/>
  <g class="col"><line x1="${liftX}" y1="58" x2="${liftX}" y2="30"/><path d="M${liftX - 5} 33L${liftX} 24L${liftX + 5} 33Z"/></g>
  <circle cx="62" cy="58" r="6" class="c0"/><path d="M62 58h6a6 6 0 0 1-6 6zM62 58h-6a6 6 0 0 1 6-6z" class="c1"/>
  <text x="60" y="88">${ok ? '✓' : '✗'}</text></svg>`;
const artBalance = () => `<div class="gr-bals">${balanceSvg(52, true)}${balanceSvg(80, false)}</div>
  <div class="legend" style="justify-content:center"><span><i class="lg-com"></i>Mass</span><span><i class="lg-col"></i>Lift</span></div>`;
const artFly = () => `<svg viewBox="0 0 300 130" class="gr-fly" aria-hidden="true">
  <path class="ground" d="M0 118H300"/><path class="ramp" d="M0 104H18V118"/>
  <path class="bad" d="M18 104C26 80 34 50 44 36C52 26 60 32 56 44C52 58 58 96 66 118"/>
  <path class="good" d="M18 104C51 81 80 56 110 46C140 38 165 44 200 64C235 84 265 104 292 116"/>
  <text x="58" y="20" class="lbl bad">too steep: stall</text><text x="128" y="36" class="lbl">climb at 35°</text><text x="214" y="60" class="lbl">fuel out: let go</text></svg>`;
// the in-flight score line: distance plus the pending landing bonus, times the multiplier
const artScore = () => `<div class="gr-score"><span class="label">Score</span><b>(1,365 <em>+ 2,750</em>) <span class="cm">×1.6</span></b></div>
  <div class="gr-row"><span class="gr-key">distance</span><span class="gr-key alt">landing bonus</span><span class="gr-key">multiplier</span></div>
  <div class="gr-chips">${[['Landing','+0.5×'],['Loop','+0.5×'],['Low pass','+0.25×'],['Thermal','+0.1×'],['Coin','+0.05×']].map(([n,v])=>`<span>${n} <b class="cm">${v}</b></span>`).join('')}</div>`;
// five mod slots, two still empty
const artMods = () => `<div class="gr-mods">${['stunt', 'greaser', 'collector'].map((id, i) => `<img alt="" src="${decalURL(id, 52, i === 0 ? 3 : 1)}">`).join('')}<i></i><i></i></div>
`;
/* ---------- slides ---------- */
// five slides (0.20, after a review: the in-game tips now teach the tray, LAUNCH, the controls, "3 flights" and fuel,
// so the slides carry the goal, why a plane fails, and how score is made; they open on a new player's first run)
const SLIDES = [
  { t: 'The run', art: artRun, p: [
    '8 contracts, 3 flights each. Your flights add up to the target. Miss it and the run ends.',
    'A flight lasts 2 minutes. Storm clouds on the route mark the hard contracts.'] },
  { t: 'Building', art: artBalance, p: [
    'Drag a part to move it, off the grid to put it back. Parts bolt to the cockpit, a frame or a tank.',
    'Keep the lift arrow just behind the mass marker, or the plane flips. Keep the thrust arrows level with it.',
    'Propellers need a free square in front, rockets one behind.'] },
  { t: 'Flying', art: artFly, p: [
    'Wings need speed. Climb at about 35°; steeper and you stall.',
    'Propellers fade as the air thins up high. Rockets don\u2019t, and height pays a landing bonus.'] },
  { t: 'Scoring', art: artScore, p: [
    'Distance plus a landing bonus for height and distance marks, times the multiplier. Crash and the bonus is gone.',
    'Landings, tricks and coins raise the multiplier. Repeated tricks pay less.',
    'Coins are also money for the shop.'] },
  { t: 'Shop & mods', art: artMods, p: [
    'Every contract brings new parts and new shop stock.',
    'Mods change the rules, up to 5. Buy one again to level it up. Clear a storm contract to pick a reward.'] },
];

/* ---------- drawer ---------- */
let idx = 0;
const track = () => $('grTrack');
function go(i, smooth = true) {
  idx = Math.max(0, Math.min(SLIDES.length - 1, i));
  track().scrollTo({ left: idx * track().clientWidth, behavior: smooth ? 'smooth' : 'auto' });
  sync();
}
function sync() {
  $('grCount').textContent = `${idx + 1} / ${SLIDES.length}`;
  [...$('grDots').children].forEach((d, i) => d.classList.toggle('on', i === idx));
  $('grPrev').disabled = idx === 0;
  $('grNext').textContent = idx === SLIDES.length - 1 ? 'Got it' : 'Next';
}
function openGuide() {
  if (!track().children.length) {
    track().innerHTML = SLIDES.map((s) => `<section class="gr-slide"><div class="gr-art">${s.art()}</div><h3>${s.t}</h3><ul>${s.p.map((x) => `<li>${x}</li>`).join('')}</ul></section>`).join('');
    $('grDots').innerHTML = SLIDES.map((_, i) => `<button type="button" aria-label="Slide ${i + 1}" data-i="${i}"></button>`).join('');
  }
  $('guide').hidden = false;
  requestAnimationFrame(() => { $('guide').classList.add('open'); go(0, false); });
  onSeen();
}
function closeGuide() {
  const g = $('guide');
  g.classList.remove('open');
  setTimeout(() => { g.hidden = true; }, 260);
}
function initGuide(icons, seen) {
  ICON = icons; onSeen = seen || onSeen;
  $('grClose').onclick = closeGuide;
  $('grScrim').onclick = closeGuide;
  $('grPrev').onclick = () => go(idx - 1);
  $('grNext').onclick = () => (idx === SLIDES.length - 1 ? closeGuide() : go(idx + 1));
  $('grDots').onclick = (e) => { const b = e.target.closest('button'); if (b) go(+b.dataset.i); };
  // swiping moves the track natively; follow it to keep the counter and dots right
  let t = 0;
  track().addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(() => { idx = Math.round(track().scrollLeft / track().clientWidth); sync(); }, 60); });
  document.addEventListener('keydown', (e) => {
    if ($('guide').hidden) return;
    if (e.key === 'Escape') closeGuide();
    if (e.key === 'ArrowRight') go(idx + 1);
    if (e.key === 'ArrowLeft') go(idx - 1);
  });
}

export { initGuide, openGuide };
