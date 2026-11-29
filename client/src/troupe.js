// The troupe's painted art (generated, see docs/concept/v011): the home card pictures. URLs; the ui places them.
// (The tour map lived here until 0.18.)

const CARD = {
  run: new URL('./assets/card-run.webp', import.meta.url).href,
  daily: new URL('./assets/card-daily.webp', import.meta.url).href,
  rooms: new URL('./assets/card-rooms.webp', import.meta.url).href,
};

// the barn workshop behind the hangar is a CSS background (style.css, url() bundled by Vite)

export { CARD };
