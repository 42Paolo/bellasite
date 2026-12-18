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

// Big tiles that carry the text baked into the artwork. They double as navigation.
// The href targets are placeholders until those sections exist.
const NAV = {
  '01-ceramics.png': { href: '#ceramics', label: 'Ceramics' },
  '02-prints.png': { href: '#prints', label: 'Prints' },
  '04-projects.png': { href: '#projects', label: 'Projects' },
};

// Where each big tile starts from (px on the stage) and when it begins.
const TILE_START = {
  '03-isabellakai.png': { x: 0, y: 28, rotation: 0, scale: 0.95, delay: 0.0 },
  '01-ceramics.png': { x: -120, y: -48, rotation: -3, scale: 0.96, delay: 0.12 },
  '02-prints.png': { x: -110, y: 80, rotation: 2.5, scale: 0.96, delay: 0.22 },
  '04-projects.png': { x: 140, y: 20, rotation: 3, scale: 0.96, delay: 0.3 },
};

// Tunables for the small coloured shards
const SHARDS = {
  firstDelay: 0.35,   // s before the first shard starts
  spread: 1.15,       // s between the first and the last shard to start
  durationMin: 1.35,  // s
  durationVar: 0.4,   // s
  distMin: 200,       // px the shard travels (along the line from the canvas centre)
  distVar: 200,
  tinyBonus: 120,     // extra px for tiny shards so they glide in from farther
  rotMin: 16,         // deg
  rotVar: 30,
};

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
    .map((i) => ({ ...i, cx: i.p.x + i.p.w / 2, cy: i.p.y + i.p.h / 2 }))
    .map((i) => ({ ...i, d: Math.hypot(i.cx - centre.x, i.cy - centre.y) }))
    .sort((a, b) => a.d - b.d);                // centre first, rim last

  const tl = gsap.timeline({ paused: true });

  /* 1. The big tiles settle first: they are the base of the mosaic. */
  tiles.forEach((t) => {
    const s = TILE_START[t.name];
    gsap.set(t.el, { x: s.x, y: s.y, rotation: s.rotation, scale: s.scale, opacity: 0 });
    tl.to(t.el, { x: 0, y: 0, rotation: 0, scale: 1, duration: 1.5, ease: 'power3.out' }, s.delay)
      .to(t.el, { opacity: 1, duration: 0.7, ease: 'power1.out' }, s.delay);
  });

  /* 2. The coloured shards glide in from outside, rotating, and click into place,
        spreading from the centre towards the rim. */
  shards.forEach((s, idx) => {
    const angle = Math.atan2(s.cy - centre.y, s.cx - centre.x) + (rand() - 0.5) * 0.5;
    const tiny = s.p.w * s.p.h < 12000 ? SHARDS.tinyBonus : 0;
    const dist = SHARDS.distMin + rand() * SHARDS.distVar + tiny;
    const spin = (rand() < 0.5 ? -1 : 1) * (SHARDS.rotMin + rand() * SHARDS.rotVar);
    const duration = SHARDS.durationMin + rand() * SHARDS.durationVar;
    const at = SHARDS.firstDelay + (idx / Math.max(1, shards.length - 1)) * SHARDS.spread + rand() * 0.1;

    gsap.set(s.el, {
      x: Math.cos(angle) * dist,
      y: Math.sin(angle) * dist,
      rotation: spin,
      scale: 0.85 + rand() * 0.1,
      opacity: 0,
    });

    tl.to(s.el, { x: 0, y: 0, scale: 1, duration, ease: 'power3.out' }, at)
      .to(s.el, { rotation: 0, duration: duration * 0.95, ease: 'back.out(1.1)' }, at)
      .to(s.el, { opacity: 1, duration: duration * 0.4, ease: 'power1.out' }, at);
  });

  /* 3. The grout fades in last and "fuses" the pieces together. */
  if (grout) {
    gsap.set(grout.el, { opacity: 0 });
    tl.to(grout.el, { opacity: 1, duration: 1.2, ease: 'power1.inOut' }, Math.max(0, tl.duration() - 1.2));
  }

  tl.eventCallback('onComplete', () => {
    resetItems(items);
    items.forEach((i) => { i.el.style.willChange = 'auto'; });   // free the GPU layers
  });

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
      stage.classList.add('is-ready');
      stage.classList.remove('is-switching');
      requestAnimationFrame(() => { if (mine === token && timeline) timeline.play(); });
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
