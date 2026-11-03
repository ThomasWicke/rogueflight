// The troupe's painted art (generated, see docs/concept/v011): the home card pictures and the season's tour map with
// each town's spot on it (an upright map and a wide one). URLs and spots; the ui places them.

const CARD = {
  run: new URL('./assets/card-run.webp', import.meta.url).href,
  daily: new URL('./assets/card-daily.webp', import.meta.url).href,
  rooms: new URL('./assets/card-rooms.webp', import.meta.url).href,
};

// the tour map (portrait, 2:3) and each town's spot on it in percent, contract 1 at the bottom to the night fair on top
const MAP = new URL('./assets/tour-map.webp', import.meta.url).href;
const MAP_TOWNS = [[47.5, 91], [49.5, 72], [60.5, 61], [41.5, 51.5], [54, 38], [45, 26.5], [75, 18.5], [45.5, 9.4]];
// (version 1 of the map, docs/concept/v011/map-v1.jpg, would need [[52, 90], [55, 71], [62, 59], [57, 47], [73, 40], [52, 28], [50, 18], [55, 10]])
// the wide tour map (landscape, 3:2) for landscape screens (0.16; the upright map left most of a sideways phone empty),
// contract 1 on the left to the night fair on the right; each spot is the sandy clearing the painting leaves for the pin
const MAP_WIDE = new URL('./assets/tour-map-wide.webp', import.meta.url).href;
const MAP_TOWNS_WIDE = [[7.6, 50.9], [20.3, 50.1], [32.1, 48.9], [44.2, 49.3], [56.3, 48.7], [68.9, 50.8], [81.1, 51.7], [93.2, 51.6]];
const wideMap = () => typeof matchMedia !== 'undefined' && matchMedia('(orientation: landscape)').matches;
let mapImg = null;
// fetch the map ahead of the first contract clear, so it is there when the plane moves on
function preloadMap() { if (!mapImg) { mapImg = new Image(); mapImg.src = wideMap() ? MAP_WIDE : MAP; } }

// the barn workshop behind the hangar is a CSS background (style.css, url() bundled by Vite)

export { CARD, MAP, MAP_TOWNS, MAP_WIDE, MAP_TOWNS_WIDE, wideMap, preloadMap };
