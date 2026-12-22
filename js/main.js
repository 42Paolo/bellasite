import { initHero, VARIANTS, DEFAULT_VARIANT } from './hero.js';
import { initPortal } from './portal.js';
import { initProjects } from './projects.js';

// ?version=name opens a specific mosaic version (only "scomposto" exists now; anything else falls back to it)
const requested = new URLSearchParams(window.location.search).get('version');
const start = Object.hasOwn(VARIANTS, requested) ? requested : DEFAULT_VARIANT;

const heroElement = document.querySelector('.hero');
const hero = initHero(heroElement, start);

// Portal Zoom: the central tile opens the gallery (js/portal.js).
initPortal(heroElement, hero);

// The "Projects" tile opens the page with all the projects (js/projects.js).
initProjects(heroElement, document.querySelector('main'));
