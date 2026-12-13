// First-time tips (0.20): teach each thing the moment a player first meets it, as a pulse on the control or a short line
// beside it, instead of a slideshow up front (a new player never opened the "?" guide). Every tip is in this one list, so
// the wording is in one place. A tip shows up to n times (people miss the first) and stops for good once the player has
// done what it points at. Counts live in save.meta.tips ({id: times shown, n when done}); players who already have
// progress when this version first meets their save count as having seen them all, and "Show tips again" in the
// settings starts over. Main runs only: never in live rooms or the daily puzzle. Imports only core.js.
import { persist, save, ui } from './core.js';

export const TIPS = {
  guide:    { n: 1 },                                     // first run: the How to play slides open at Start run, before the packs (Thomas: show the tutorial too)
  tray:     { n: 1 },                                     // hangar, bench with only the cockpit: the parts tray pulses until a part is placed
  launch:   { n: 1 },                                     // hangar, something on the plane flies: LAUNCH pulses until the first launch
  flights:  { n: 1, t: '3 flights, scores add up' },      // poster, contract 1 before its first flight, beside the flight pips
  shop:     { n: 1, t: 'Spend your coins here' },         // hangar after the first flight, when something is affordable: a note on the Shop button, which pulses, until the first purchase
  controls: { n: 3 },                                     // flight run-up: UP and DOWN pulse until the first pitch input
  actions:  { n: 2 },                                     // flight: POP and DROP pulse until pressed
  fuel:     { n: 2, t: ['Out of fuel', 'Let go, it glides'] }, // flight: a toast the moment the tanks run dry (with an engine)
  sheet:    { n: 2, t: 'Distance + bonus, × multiplier' }, // score sheet: a legend under the equation
};

const veteran = () => { const m = save.meta || {}, r = save.run; return !!(m.runs || m.bestFlight || m.dailyEver || (r && r.log && r.log.length)); };
function counts() {
  const m = save.meta;
  if (!m.tips) { m.tips = {}; if (veteran()) for (const k in TIPS) m.tips[k] = TIPS[k].n; }
  return m.tips;
}
// tips only in a main run (not rooms, not the daily puzzle)
export const tipsHere = () => ui.slot === 'run';
export const tipLeft = (id) => tipsHere() && (counts()[id] || 0) < TIPS[id].n;
export function tipShown(id) { const c = counts(); c[id] = (c[id] || 0) + 1; persist(); }
export function tipDone(id) { const c = counts(); if ((c[id] || 0) < TIPS[id].n) { c[id] = TIPS[id].n; persist(); } }
export function tipsReset() { save.meta.tips = {}; persist(); }
