// The art behind the itch.io cover (cover.html) and promo images (promo.html), in two versions to pick from (?v=a|b):
//   a  a scene from the game: the 0.16 painted sky, river town and launch site (drawWorld), the goat's plane climbing
//      out of a loop it flew off the catapult, coins ahead
//   b  the poster as it was, refreshed: sunburst sky and flat hills, with the painted sun and clouds, the same plane
//      bigger, the game's coins
// Both draw the plane with the game's parts (drawPart), a brass dotted trail (the title screen's) and the halftone grain.
import { drawPart } from '../src/art.js';
import { makeCraft, stats, weatherFx } from '../src/sim.js';
import { drawGrain, drawWorld, preloadLayers } from '../src/world.js';

const INK = '#22283a';
const IMG = {
  sun: new URL('../src/assets/sky-day.webp', import.meta.url).href,
  c1: new URL('../src/assets/cloud-1.webp', import.meta.url).href, c2: new URL('../src/assets/cloud-2.webp', import.meta.url).href,
  c3: new URL('../src/assets/cloud-3.webp', import.meta.url).href, c4: new URL('../src/assets/cloud-4.webp', import.meta.url).href,
  c5: new URL('../src/assets/cloud-5.webp', import.meta.url).href, c6: new URL('../src/assets/cloud-6.webp', import.meta.url).href,
};
const load = src => new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });

// the craft: a compact biplane that reads at thumbnail size: two wings (one Silk Wing), a rocket behind the goat, a
// tank under it and the Brass Propeller on the nose
const CELLS = 'cockpit22 wing21 wing+31 frame32 prop+42 tank23 rocket12'.split(' ').map(t => {
  const m = t.match(/^([a-z]+)(\+?)(\d)(\d)$/); return { type: m[1], c: +m[3], r: +m[4], ...(m[2] ? { rare: 1 } : {}) };
});
const ST = stats({}, {}, weatherFx(null, 0));
const STAGE = 1; // version a shows the river town: its painted mill, bridges and willows, and the sun on the right
function plane(g, x, y, ang, s, t) {
  const K = makeCraft(CELLS, ST);
  g.save(); g.translate(x, y); g.rotate(ang); g.scale(s, s);
  for (const p of K.parts) { g.save(); g.translate(p.lx, -p.ly); drawPart(g, p.type, t, { rare: p.rare, on: true, frac: .8, lw: 2.6 / s, mood: 'grin' }); g.restore(); }
  g.restore();
}
// the game's coin (flight.js drawCoin): cream halo, gold face, ink rim, white glint
function coin(g, px, py, r, sq = 1) {
  const rx = r * (.35 + .65 * sq), R = r * 2.3, h = g.createRadialGradient(px, py, r * .6, px, py, R);
  h.addColorStop(0, 'rgba(255,248,225,.65)'); h.addColorStop(1, 'rgba(255,248,225,0)'); g.fillStyle = h; g.beginPath(); g.arc(px, py, R, 0, 7); g.fill();
  g.beginPath(); g.ellipse(px, py, rx, r, 0, 0, 7); g.fillStyle = '#b97d1c'; g.fill();
  g.beginPath(); g.ellipse(px - rx * .08, py - r * .08, rx * .82, r * .82, 0, 0, 7); g.fillStyle = '#ffc93c'; g.fill();
  g.beginPath(); g.ellipse(px, py, rx, r, 0, 0, 7); g.strokeStyle = INK; g.lineWidth = Math.max(1.5, r * .22); g.stroke();
  if (sq > .35) { g.beginPath(); g.ellipse(px - rx * .35, py - r * .38, rx * .18, r * .24, .5, 0, 7); g.fillStyle = 'rgba(255,255,255,.85)'; g.fill(); }
}
// the flight path in screen pixels: from P0 a curve into the bottom of a loop (centre C, radius R). With P.on (0..1)
// the plane is on the loop that far round (.5 = upside down at the top); otherwise it flies the loop once, comes out
// and climbs to E, arriving with heading P.h (radians, screen space: negative is up). Returns the trail behind the
// plane (pts), the plane's pose and the way ahead (for the coins).
function path(P0, C, R, P, W, H) {
  const pts = [P0], B = [C[0], C[1] + R], ahead = [];
  const bez = (out, a, b, c, e, n) => { for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t;
    out.push([u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * e[0], u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * e[1]]); } };
  const at = a => [C[0] + R * Math.cos(a), C[1] + R * Math.sin(a)];
  bez(pts, P0, [P0[0] + R * .9, P0[1] - R * .33], [B[0] - R * 1.1, B[1]], B, 40);
  if (P.on != null) {
    const a1 = Math.PI / 2 - P.on * Math.PI * 2;
    for (let i = 1; i <= 90; i++) pts.push(at(Math.PI / 2 - i / 90 * P.on * Math.PI * 2));
    for (let i = 1; i <= 60; i++) ahead.push(at(a1 - i / 60 * Math.PI));
    return { pts, E: at(a1), ang: Math.atan2(-Math.cos(a1), Math.sin(a1)), ahead };
  }
  for (let i = 1; i <= 90; i++) pts.push(at(Math.PI / 2 - i / 90 * Math.PI * 2));
  const E = [W * P.E[0], H * P.E[1]], h = P.h;
  bez(pts, B, [B[0] + R * 1.1, B[1]], [E[0] - Math.cos(h) * R * .9, E[1] - Math.sin(h) * R * .9], E, 40);
  for (let i = 1; i <= 40; i++) { const d = i * R * .12, bend = d * d / (R * R) * .02; ahead.push([E[0] + Math.cos(h - bend) * d, E[1] + Math.sin(h - bend) * d]); }
  return { pts, E, ang: h, ahead };
}
// a point dist px along a polyline (from its start, or back from its end), null past its length
function along(pts, dist, back) {
  const q = back ? pts.slice().reverse() : pts;
  for (let i = 1, l = 0; i < q.length; i++) { const s = Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
    if (l + s >= dist) { const k = (dist - l) / s; return [q[i - 1][0] + (q[i][0] - q[i - 1][0]) * k, q[i - 1][1] + (q[i][1] - q[i - 1][1]) * k]; } l += s; }
  return null;
}
// a brass dotted trail along a polyline, every gap px, stopping short of the plane
function trail(g, pts, dot, gap, stop) {
  let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  g.fillStyle = '#e9a93b';
  for (let d = gap * .5; d < len - stop; d += gap) { const [x, y] = along(pts, d); g.beginPath(); g.arc(x, y, dot, 0, 7); g.fill(); }
}
// rocket smoke: white puffs fading along the trail behind the plane
function puffs(g, pts, s) {
  for (let i = 0; i < 5; i++) { const q = along(pts, s * (1.9 + i * .62), true); if (!q) break;
    g.fillStyle = `rgba(255,255,255,${.7 - i * .13})`; g.beginPath(); g.arc(q[0], q[1], s * (.24 + i * .06), 0, 7); g.fill(); }
}
// a few coins on the way ahead of the nose
function coins(g, ahead, s, n, r, W, H) { for (let i = 0; i < n; i++) { const q = along(ahead, s * (2.7 + i * 1.5));
  if (q && q[0] > r * 2 && q[0] < W - r * 2 && q[1] > r * 2 && q[1] < H - r * 2) coin(g, q[0], q[1], r, [1, .55, .9, .4][i % 4]); } }
const cloudAt = (g, im, x, y, w) => { if (im) g.drawImage(im, x - w / 2, y - w * im.naturalHeight / im.naturalWidth * .6, w, w * im.naturalHeight / im.naturalWidth); };

// per format (screen px of the format; u = H / 500 scales sizes given at the cover's height): a: the world's scale
// (px per m), the cliff edge (x fraction) and the ground line below the bottom edge; both: loop centre C and radius R
// (fractions of W, H), the plane's end point E and heading h, plane size ps (px per part), coins ahead, clouds
// [image, x, y, width]; b: the sun at the sunburst's centre
const LAYOUT = {
  cover: { W: 630, H: 500,
    a: { sc: 8.4, cliff: .36, ground: -40, C: [.52, .66], R: .11, E: [.83, .58], h: -.5, ps: 32, coins: 2, clouds: [['c2', .6, .07, 110], ['c5', .99, .78, 80]] },
    b: { sun: [.52, .62], C: [.52, .62], R: .13, E: [.83, .52], h: -.5, ps: 32, coins: 2, clouds: [['c1', .08, .8, 150], ['c4', .94, .08, 110], ['c3', .99, .76, 80]] } },
  social: { W: 1200, H: 630,
    a: { sc: 8, cliff: .27, ground: -10, C: [.6, .6], R: .15, E: [.8, .56], h: -.5, ps: 34, coins: 3, clouds: [['c2', .62, .1, 170], ['c6', .97, .8, 100], ['c4', .97, .1, 100]] },
    b: { sun: [.6, .58], C: [.6, .58], R: .17, E: [.8, .5], h: -.5, ps: 36, coins: 3, clouds: [['c1', .07, .82, 190], ['c4', .97, .7, 120], ['c3', .45, .9, 140], ['c5', .62, .1, 110]] } },
  wide: { W: 1260, H: 540,
    a: { sc: 9, cliff: .27, ground: -43, C: [.58, .6], R: .16, E: [.8, .6], h: -.5, ps: 32, coins: 3, clouds: [['c2', .6, .1, 160], ['c6', .97, .82, 90], ['c4', .49, .6, 80]] },
    b: { sun: [.58, .58], C: [.58, .58], R: .18, E: [.8, .5], h: -.5, ps: 34, coins: 3, clouds: [['c1', .06, .82, 170], ['c4', .97, .7, 110], ['c3', .42, .9, 130], ['c5', .6, .1, 100]] } },
};

export async function paintPromo(canvas, fmt, variant) {
  const L = LAYOUT[fmt], P = L[variant === 'b' ? 'b' : 'a'], { W, H } = L, u = H / 500, d = window.devicePixelRatio || 1;
  canvas.width = W * d; canvas.height = H * d; canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  const g = canvas.getContext('2d');
  preloadLayers(STAGE);
  const im = {}; await Promise.all(Object.entries(IMG).map(async ([k, s]) => { im[k] = await load(s); }));
  const t = 1.3; // a moment of the animation (crowd, propeller blur)
  if (variant !== 'b') {
    // world.js loads its own copies of the painted pieces; draw until they are all in (the code-drawn stand-ins until then)
    const sc = P.sc * u, gy = H - P.ground * u, cx = W * P.cliff, camX = (W / 2 - cx) / sc, camY = (gy - H / 2) / sc;
    const X = wx => W / 2 + (wx - camX) * sc, Y = wy => H / 2 - (wy - camY) * sc;
    const v = { vw: W, vh: H, sc, X, Y, camX, camY, left: camX - W / 2 / sc, right: -1, now: t * 1000, RES: 0, stage: STAGE, town: '', wx: null, st: ST, best: 0, hype: .7, cheer: .6, pull: 0, launchT: 3 };
    for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 50)); g.setTransform(d, 0, 0, d, 0, 0); drawWorld(g, v); }
    for (const [k, x, y, w] of P.clouds) cloudAt(g, im[k], W * x, H * y, w * u);
    // off the catapult (the ramp's top end) into the loop
    const p = path([X(.6), Y(23.4)], [W * P.C[0], H * P.C[1]], H * P.R, P, W, H), s = P.ps * u;
    trail(g, p.pts, 3.4 * u, 15 * u, s * 2.2);
    coins(g, p.ahead, s, P.coins, 10 * u, W, H);
    puffs(g, p.pts, s);
    plane(g, p.E[0], p.E[1], p.ang, s, t);
  } else {
    const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#7cc4dd'); sky.addColorStop(.75, '#f3d9a4'); sky.addColorStop(1, '#f0c98a');
    g.setTransform(d, 0, 0, d, 0, 0); g.fillStyle = sky; g.fillRect(0, 0, W, H);
    const [sx, sy] = [W * P.sun[0], H * P.sun[1]];
    g.save(); g.translate(sx, sy); for (let i = 0; i < 20; i++) { g.rotate(Math.PI / 10); g.fillStyle = i % 2 ? 'rgba(251,245,232,.24)' : 'rgba(255,255,255,0)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(-150 * u, -1500 * u); g.lineTo(150 * u, -1500 * u); g.closePath(); g.fill(); } g.restore();
    const hg = g.createRadialGradient(sx, sy, 10 * u, sx, sy, 150 * u); hg.addColorStop(0, 'rgba(255,236,190,.7)'); hg.addColorStop(1, 'rgba(255,236,190,0)'); g.fillStyle = hg; g.fillRect(sx - 150 * u, sy - 150 * u, 300 * u, 300 * u);
    if (im.sun) { const ds = 120 * u; g.drawImage(im.sun, sx - ds / 2, sy - ds / 2, ds, ds * im.sun.naturalHeight / im.sun.naturalWidth); }
    for (const [k, x, y, w] of P.clouds) cloudAt(g, im[k], W * x, H * y, w * u);
    // flat hills with an ink edge, a darker band in front
    g.fillStyle = '#7faf55'; g.strokeStyle = INK; g.lineWidth = 3; g.beginPath(); g.moveTo(0, H); g.lineTo(0, H * .88); g.bezierCurveTo(W * .22, H * .82, W * .41, H * .91, W * .63, H * .86); g.bezierCurveTo(W * .79, H * .82, W * .92, H * .86, W, H * .84); g.lineTo(W, H); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#5e8f43'; g.beginPath(); g.moveTo(0, H); g.lineTo(0, H * .94); g.bezierCurveTo(W * .32, H * .9, W * .6, H * .96, W, H * .92); g.lineTo(W, H); g.closePath(); g.fill();
    const C = [W * P.C[0], H * P.C[1]], R = H * P.R;
    const p = path([C[0] - R * 2.8, H * .8], C, R, P, W, H), s = P.ps * u;
    trail(g, p.pts, 3.6 * u, 15 * u, s * 2.2);
    coins(g, p.ahead, s, P.coins, 11 * u, W, H);
    puffs(g, p.pts, s);
    plane(g, p.E[0], p.E[1], p.ang, s, t);
  }
  drawGrain(g, W, H);
}
