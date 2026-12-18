import { gsap } from './vendor/gsap/index.js';

/* HERO — the mosaic assembles itself.
 *
 * Data:   assets/hero/<variant>/coordinate.json  (one entry per PNG: x, y, w, h in px on a 1672 x 941 canvas)
 * Layers: DOM order = the order of the JSON = the z-order of the final artwork.
 *         The last piece (00-fughe.png) is the grout overlay that sits on top of everything.
 *
 * The final, assembled state is exactly the artwork; the animation only changes
 * where the pieces start from.
 *
 * Variants: the same 46 pieces exist in two colour versions ("light" and "dark").
 * Each lives in its own folder with its own coordinate.json. To add a version,
 * drop a new folder in assets/hero/ and register it in VARIANTS below.
 *
 * Why it looks smooth (keep these if you tweak the motion):
 *  - Every piece moves with ONE tween (x, y, rotation, scale) and ONE ease, so the motion is coherent.
 *  - 'power4.out' has no overshoot: pieces glide in and settle softly, with nothing bouncing.
 *  - Pieces start slightly LARGER than final (scale > 1) and settle down onto the surface. Starting
 *    smaller makes the browser rasterise them at low resolution and "snap" sharp at the end.
 *  - Hidden pieces sit at opacity 0.01, not 0: at exactly 0 the browser skips drawing them, then has to
 *    draw each piece in the very frame it appears, which causes small hitches.
 *  - Layers are drawn ahead of time (a few frames) before the animation starts.
 *  - Heavier (bigger) shards take a little longer, which reads as weight.
 */

export const VARIANTS = {
  light: 'assets/hero/light/',
  dark: 'assets/hero/dark/',
};
export const DEFAULT_VARIANT = 'light';

const DESIGN_W = 1672;
const DESIGN_H = 941;
const FADE_OUT_MS = 350;      // keep in sync with the opacity transition in css/hero.css

const GROUT = '00-fughe.png';

const EASE = 'power4.out';    // soft landing, no overshoot
const HIDDEN = 0.01;          // "invisible" opacity that still keeps the layer drawn (see above)

gsap.config({ force3D: true });   // always animate on the GPU, never switch 2D <-> 3D mid-tween

// Big tiles that carry the text baked into the artwork. They double as navigation.
// The href targets are placeholders until those sections exist.
const NAV = {
  '01-ceramics.png': { href: '#ceramics', label: 'Ceramics' },
  '02-prints.png': { href: '#prints', label: 'Prints' },
  '04-projects.png': { href: '#projects', label: 'Projects' },
};

// Where each big tile starts from (px on the stage) and when it begins.
const TILE_START = {
  '03-isabellakai.png': { x: 0, y: 24, rotation: 0, scale: 1.03, delay: 0.0 },
  '01-ceramics.png': { x: -110, y: -44, rotation: -2.5, scale: 1.03, delay: 0.1 },
  '02-prints.png': { x: -100, y: 72, rotation: 2, scale: 1.03, delay: 0.2 },
  '04-projects.png': { x: 130, y: 18, rotation: 2.5, scale: 1.03, delay: 0.28 },
};
const TILE_DURATION = 2.0;    // s

// Tunables for the small coloured shards
const SHARDS = {
  firstDelay: 0.25,      // s before the first shard starts
  spread: 1.2,           // s between the first and the last shard to start
  durationBase: 1.9,     // s for the smallest shards
  durationBySize: 0.5,   // + up to this many s for the biggest ones (heavier = slower)
  durationJitter: 0.15,  // s of random variation
  distMin: 180,          // px the shard travels (along the line from the canvas centre)
  distVar: 180,
  tinyBonus: 100,        // extra px for tiny shards so they glide in from farther
  rotMin: 10,            // deg
  rotVar: 22,
  liftMin: 1.05,         // start scale (> 1: the piece settles down onto the surface)
  liftVar: 0.06,
};

const GROUT_FADE = 1.6;  // s, the grout fades in at the very end and "fuses" the pieces

/* Deterministic pseudo-random numbers: the animation is the same on every visit. */
function mulberry32(seed) {
  return function next() {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* Resolves after n animation frames (does not fire while the tab is hidden, by design). */
const frames = (n) => new Promise((resolve) => {
  const step = () => (--n <= 0 ? resolve() : requestAnimationFrame(step));
  requestAnimationFrame(step);
});

async function loadData(base) {
  const res = await fetch(`${base}coordinate.json`);
  if (!res.ok) throw new Error(`Cannot load ${base}coordinate.json (${res.status})`);
  return res.json();
}

function buildPiece(p, base) {
  const name = p.file.split('/').pop();
  const nav = NAV[name];

  const el = document.createElement(nav ? 'a' : 'div');
  el.className = 'hero__piece' + (name === GROUT ? ' hero__piece--grout' : '');
  el.style.left = `${p.x}px`;
  el.style.top = `${p.y}px`;
  el.style.width = `${p.w}px`;
  el.style.height = `${p.h}px`;

  if (nav) {
    el.href = nav.href;
    el.setAttribute('aria-label', nav.label);
  } else {
    el.setAttribute('aria-hidden', 'true');   // decorative; the <h1> carries the name
  }

  const img = new Image();
  img.src = `${base}${p.file}`;
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  el.append(img);

  const kind = name === GROUT ? 'grout' : (name in TILE_START ? 'tile' : 'shard');
  return { name, kind, p, el, img };
}

function fitStage(hero, stage) {
  stage.style.transform = `scale(${hero.clientWidth / DESIGN_W})`;
}

function resetItems(items) {
  items.forEach((i) => {
    gsap.set(i.el, { clearProps: 'transform,opacity' });
    i.el.style.willChange = '';
  });
}

function buildTimeline(items) {
  const rand = mulberry32(20241218);
  const centre = { x: DESIGN_W / 2, y: DESIGN_H / 2 };

  const tiles = items.filter((i) => i.kind === 'tile');
  const grout = items.find((i) => i.kind === 'grout');
  const shards = items
    .filter((i) => i.kind === 'shard')
    .map((i) => ({ ...i, cx: i.p.x + i.p.w / 2, cy: i.p.y + i.p.h / 2, area: i.p.w * i.p.h }))
    .map((i) => ({ ...i, d: Math.hypot(i.cx - centre.x, i.cy - centre.y) }))
    .sort((a, b) => a.d - b.d);                // centre first, rim last
  const maxArea = Math.max(...shards.map((s) => s.area));

  const tl = gsap.timeline({ paused: true });

  /* 1. The big tiles settle first: they are the base of the mosaic. */
  tiles.forEach((t) => {
    const s = TILE_START[t.name];
    gsap.set(t.el, { x: s.x, y: s.y, rotation: s.rotation, scale: s.scale, opacity: HIDDEN });
    tl.to(t.el, { x: 0, y: 0, rotation: 0, scale: 1, duration: TILE_DURATION, ease: EASE }, s.delay)
      .to(t.el, { opacity: 1, duration: 0.9, ease: 'sine.out' }, s.delay);
  });

  /* 2. The coloured shards glide in from outside, turning slowly, and settle into place,
        spreading from the centre towards the rim. */
  shards.forEach((s, idx) => {
    const angle = Math.atan2(s.cy - centre.y, s.cx - centre.x) + (rand() - 0.5) * 0.5;
    const tiny = s.area < 12000 ? SHARDS.tinyBonus : 0;
    const dist = SHARDS.distMin + rand() * SHARDS.distVar + tiny;
    const spin = (rand() < 0.5 ? -1 : 1) * (SHARDS.rotMin + rand() * SHARDS.rotVar);
    const lift = SHARDS.liftMin + rand() * SHARDS.liftVar;
    const duration = SHARDS.durationBase
      + SHARDS.durationBySize * (s.area / maxArea)
      + rand() * SHARDS.durationJitter;
    const at = SHARDS.firstDelay + (idx / Math.max(1, shards.length - 1)) * SHARDS.spread + rand() * 0.1;

    gsap.set(s.el, {
      x: Math.cos(angle) * dist,
      y: Math.sin(angle) * dist,
      rotation: spin,
      scale: lift,
      opacity: HIDDEN,
    });

    tl.to(s.el, { x: 0, y: 0, rotation: 0, scale: 1, duration, ease: EASE }, at)
      .to(s.el, { opacity: 1, duration: Math.min(0.9, duration * 0.45), ease: 'sine.out' }, at);
  });

  /* 3. The grout fades in over the last stretch and "fuses" the pieces together. */
  if (grout) {
    gsap.set(grout.el, { opacity: HIDDEN });
    tl.to(grout.el, { opacity: 1, duration: GROUT_FADE, ease: 'sine.inOut' }, Math.max(0, tl.duration() - GROUT_FADE));
  }

  return tl;
}

/* Public API: initHero(hero) returns { show(variantName), current }.
 * show() cross-fades out the current mosaic and plays the assembly of the requested one. */
export function initHero(hero, startVariant = DEFAULT_VARIANT) {
  const stage = hero.querySelector('[data-hero-stage]');
  fitStage(hero, stage);
  new ResizeObserver(() => fitStage(hero, stage)).observe(hero);

  const cache = new Map();          // variant name -> Promise<items[]> (decoded <img>s, built once)
  let currentName = null;
  let currentItems = null;
  let timeline = null;
  let demoteCall = null;            // pending "free the GPU layers" call
  let token = 0;                    // lets a newer show() cancel an older one still in progress

  function load(name) {
    if (!cache.has(name)) {
      cache.set(name, (async () => {
        const base = VARIANTS[name];
        const data = await loadData(base);
        const items = data.pieces.map((p) => buildPiece(p, base));
        // Wait until every PNG is decoded so the animation never stutters on loading.
        await Promise.all(items.map((i) => i.img.decode().catch(() => {})));
        return items;
      })());
    }
    return cache.get(name);
  }

  async function show(name) {
    if (!(name in VARIANTS)) name = DEFAULT_VARIANT;
    const mine = ++token;

    try {
      const items = await load(name);
      if (mine !== token) return;

      if (timeline) { timeline.kill(); timeline = null; }
      if (demoteCall) { demoteCall.kill(); demoteCall = null; }

      if (currentItems && stage.classList.contains('is-ready')) {
        stage.classList.add('is-switching');            // fade the old mosaic out
        await wait(FADE_OUT_MS);
        if (mine !== token) return;
      }

      if (currentItems) resetItems(currentItems);
      resetItems(items);
      stage.replaceChildren(...items.map((i) => i.el));
      currentName = name;
      currentItems = items;

      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduceMotion) {                                // final artwork, no movement
        items.forEach((i) => { i.el.style.willChange = 'auto'; });
        stage.classList.add('is-ready');
        stage.classList.remove('is-switching');
        return;
      }

      timeline = buildTimeline(items);
      timeline.eventCallback('onComplete', () => {
        // Give the last frame a moment, then free the GPU layers (the picture does not change).
        demoteCall = gsap.delayedCall(0.4, () => {
          resetItems(items);
          items.forEach((i) => { i.el.style.willChange = 'auto'; });
        });
      });

      stage.classList.add('is-ready');
      stage.classList.remove('is-switching');

      // Let the browser draw every layer (they are nearly invisible) BEFORE anything moves.
      await frames(3);
      if (mine !== token || !timeline) return;
      timeline.play();
    } catch (err) {
      console.error('[hero]', err);
    }
  }

  const ready = show(startVariant).then(() => {
    // Warm up the other versions in the background so switching is instant.
    setTimeout(() => Object.keys(VARIANTS).forEach((n) => load(n).catch(() => {})), 1200);
  });

  return {
    show,
    ready,
    get current() { return currentName; },
  };
}
