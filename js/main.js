import { initHero, VARIANTS, DEFAULT_VARIANT } from './hero.js';
import { initPortal } from './portal.js';
import { initProjects } from './projects.js';

// ?version=name opens a specific mosaic version (only "scomposto" exists now; anything else falls back to it)
const requested = new URLSearchParams(window.location.search).get('version');
const start = Object.hasOwn(VARIANTS, requested) ? requested : DEFAULT_VARIANT;

const heroElement = document.querySelector('.hero');
const hero = initHero(heroElement, start);

// Portal Zoom: every button of the mosaic opens through the same zoom (js/portal.js).
const portal = initPortal(heroElement, hero);

// The "Projects" page (js/projects.js) is the one the Projects tile opens.
initProjects(portal);
