import { initHero, VARIANTS, DEFAULT_VARIANT } from './hero.js';
import { initVersionSwitch } from './version-switch.js';

// ?version=dark opens straight on the darker mosaic (anything else falls back to the default)
const requested = new URLSearchParams(window.location.search).get('version');
const start = Object.hasOwn(VARIANTS, requested) ? requested : DEFAULT_VARIANT;

const hero = initHero(document.querySelector('.hero'), start);

// Presentation tool: remove together with the markup in index.html before launch.
initVersionSwitch(document.querySelector('[data-version-switch]'), {
  initial: start,
  onChange: (name) => hero.show(name),
});
