import { initHero, VARIANTS, DEFAULT_VARIANT } from './hero.js';
import { initPortal } from './portal.js';
import { initVersionSwitch } from './version-switch.js';

// ?version=dark opens straight on the darker mosaic (anything else falls back to the default)
const requested = new URLSearchParams(window.location.search).get('version');
const start = Object.hasOwn(VARIANTS, requested) ? requested : DEFAULT_VARIANT;

const heroElement = document.querySelector('.hero');
const hero = initHero(heroElement, start);

// Portal Zoom: on the "Scomposto" version only, the central tile opens the gallery (js/portal.js).
initPortal(heroElement, hero);

// Presentation tool: remove together with the markup in index.html before launch.
initVersionSwitch(document.querySelector('[data-version-switch]'), {
  initial: start,
  onChange: (name) => hero.show(name),
});
