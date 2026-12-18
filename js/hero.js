import { gsap } from './vendor/gsap/index.js';

/* HERO — the mosaic assembles itself.
 *
 * Data:   assets/hero/<variant>/coordinate.json  (one entry per image in img/: x, y, w, h in px on the
 *         variant's own canvas, e.g. 1672 x 941 or 3840 x 2160). The images are lossless-alpha WebP
 *         (quality 95): ~85% lighter than PNG, visually identical.
 * Layers: DOM order = the order of the JSON = the z-order of the final artwork.
 *         The last piece (the "fughe" grout overlay) sits on top of everything.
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
  cocci2: 'assets/hero/cocci2/',
  cocci4k: 'assets/hero/cocci4k/',
  scomposto: 'assets/hero/scomposto/',   // big tiles are SVG (vector lettering), shards are WebP
  intero: 'assets/hero/intero/',         // same, but the whole mosaic: complete edge pieces + a margin around
};
export const DEFAULT_VARIANT = 'light';

/* coordinate.json of each variant: { width, height, background?, pieces: [{ file, x, y, w, h }] }
 * - width / height: size in px of the artwork canvas (every x, y, w, h is in these px)
 * - background: optional colour behind the pieces (what shows through the gaps)
 * Pieces are recognised by name: *ceramics*, *prints*, *projects*, *isabellakai* are the four big
 * tiles, *fughe* is a grout overlay, everything else is a small shard. */
const DEFAULT_SIZE = { width: 1672, height: 941 };
const FADE_OUT_MS = 350;      // keep in sync with the opacity transition in css/hero.css

function roleOf(name) {
  const n = name.toLowerCase();
  if (n.includes('fughe')) return 'grout';
  if (n.includes('ceramics')) return 'ceramics';
  if (n.includes('prints')) return 'prints';
  if (n.includes('projects')) return 'projects';
  if (n.includes('isabellakai')) return 'brand';
  return 'shard';
}

const EASE = 'power4.out';    // soft landing, no overshoot
const HIDDEN = 0.01;          // "invisible" opacity that still keeps the layer drawn (see above)

gsap.config({ force3D: true });   // always animate on the GPU, never switch 2D <-> 3D mid-tween

// Big tiles that carry the text baked into the artwork. They double as navigation.
// The href targets are placeholders until those sections exist.
const NAV = {
  ceramics: { href: '#ceramics', label: 'Ceramics' },
  prints: { href: '#prints', label: 'Prints' },
  projects: { href: '#projects', label: 'Projects' },
};

// Where each big tile starts from (px on the stage) and when it begins.
const TILE_START = {
  brand: { x: 0, y: 24, rotation: 0, scale: 1.03, delay: 0.0 },
  ceramics: { x: -110, y: -44, rotation: -2.5, scale: 1.03, delay: 0.1 },
  prints: { x: -100, y: 72, rotation: 2, scale: 1.03, delay: 0.2 },
  projects: { x: 130, y: 18, rotation: 2.5, scale: 1.03, delay: 0.28 },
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

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* Resolves after n animation frames (does not fire while the tab is hidden, by design). */
const frames = (n) => new Promise((resolve) => {
  const step = () => (--n <= 0 ? resolve() : requestAnimationFrame(step));
  requestAnimationFrame(step);
});

/* Network hiccups happen (a host under load can answer 503 for a moment), so loading
 * tries again a few times before giving up. */
async function loadData(base, tries = 3) {
  let lastError;
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const res = await fetch(`${base}coordinate.json`);
      if (res.ok) return await res.json();
      lastError = new Error(`Cannot load ${base}coordinate.json (${res.status})`);
    } catch (err) {
      lastError = err;
    }
    if (attempt < tries - 1) await wait(300 * (attempt + 1));
  }
  throw lastError;
}

/* Resolves when the image is decoded. If a request fails, tries again a few times, so a single
 * failed download never leaves a hole in the mosaic. */
export async function decodeWithRetry(img, src, tries = 4) {
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      await img.decode();
      return true;
    } catch (err) {
      if (attempt === tries - 1) break;
      await wait(300 * (attempt + 1));
      img.src = `${src}${src.includes('?') ? '&' : '?'}retry=${attempt + 1}`;   // new URL = new request
    }
  }
  console.warn('[hero] image could not be loaded:', src);
  return false;
}

function buildPiece(p, base) {
  const name = p.file.split('/').pop();
  const role = roleOf(name);
  const nav = NAV[role];

  const el = document.createElement(nav ? 'a' : 'div');
  el.className = 'hero__piece' + (role === 'grout' ? ' hero__piece--grout' : '');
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

  const kind = role === 'grout' ? 'grout' : (role in TILE_START ? 'tile' : 'shard');
  return { name, role, kind, p, el, img, button: Boolean(nav) };
}

function fitStage(hero, stage, width) {
  stage.style.transform = `scale(${hero.clientWidth / width})`;
}

function resetItems(items) {
  items.forEach((i) => {
    gsap.set(i.el, { clearProps: 'transform,opacity' });
    i.el.style.willChange = '';
  });
}

function buildTimeline(items, size) {
  const rand = mulberry32(20241218);
  const centre = { x: size.width / 2, y: size.height / 2 };
  // The distances below were tuned on a 1672 px wide canvas. A bigger canvas (e.g. 4K) is shown
  // scaled down, so everything is scaled up by the same factor: the motion looks the same on screen.
  const k = size.width / DEFAULT_SIZE.width;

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
    const s = TILE_START[t.role];
    gsap.set(t.el, { x: s.x * k, y: s.y * k, rotation: s.rotation, scale: s.scale, opacity: HIDDEN });
    tl.to(t.el, { x: 0, y: 0, rotation: 0, scale: 1, duration: TILE_DURATION, ease: EASE }, s.delay)
      .to(t.el, { opacity: 1, duration: 0.9, ease: 'sine.out' }, s.delay);
  });

  /* 2. The coloured shards glide in from outside, turning slowly, and settle into place,
        spreading from the centre towards the rim. */
  shards.forEach((s, idx) => {
    const angle = Math.atan2(s.cy - centre.y, s.cx - centre.x) + (rand() - 0.5) * 0.5;
    const tiny = s.area < 12000 * k * k ? SHARDS.tinyBonus : 0;
    const dist = (SHARDS.distMin + rand() * SHARDS.distVar + tiny) * k;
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

/* ---------- Buttons ----------
 * The nav tiles (and the door of the portal, see js/portal.js) are "buttons" whose whole picture is the
 * click area - the clay shape, not only the lettering - and which light up under the mouse.
 * The pieces overlap and their pictures have transparent corners, so the browser's own hit-testing (which
 * uses each piece's rectangle) would give the click to the wrong piece. Instead the hero looks at the
 * transparent / opaque pixels of each button's picture (a small copy drawn on a canvas). If the browser
 * will not let us read the picture, the button simply uses its rectangle. A button piece may have:
 *   button   true
 *   enabled  () => boolean   (optional) can it be used right now?
 *   activate (event) => void (optional) what a click does; without it the piece's own <a> is followed */
const MASK_ALPHA = 20;        // 0-255: below this a pixel counts as empty

function buildMask(item) {
  const { img, p } = item;
  if (!img.complete || !img.naturalWidth) return undefined;      // not decoded yet: try again later
  try {
    const cw = Math.max(1, Math.round(p.w / 2));
    const ch = Math.max(1, Math.round(p.h / 2));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, cw, ch);
    const data = ctx.getImageData(0, 0, cw, ch).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] > MASK_ALPHA) return { cw, ch, data };
    return null;              // nothing drawn at all (the browser did not render this picture): use the rectangle
  } catch (err) {
    return null;              // the browser refuses to read it: use the rectangle
  }
}

function opaqueAt(mask, x, y, w, h) {
  if (!mask) return true;
  const mx = Math.min(mask.cw - 1, Math.max(0, Math.floor((x / w) * mask.cw)));
  const my = Math.min(mask.ch - 1, Math.max(0, Math.floor((y / h) * mask.ch)));
  const solid = (px, py) => px >= 0 && py >= 0 && px < mask.cw && py < mask.ch && mask.data[(py * mask.cw + px) * 4 + 3] > MASK_ALPHA;
  // the pixel itself or any next to it: a click right on the edge still counts
  return solid(mx, my) || solid(mx - 1, my) || solid(mx + 1, my) || solid(mx, my - 1) || solid(mx, my + 1);
}

/* Public API: initHero(hero) returns { show(variantName), current }.
 * show() cross-fades out the current mosaic and plays the assembly of the requested one.
 *
 * Events on the hero element (used by js/portal.js, ignored by everything else):
 *   hero:leave      the current mosaic is about to be replaced
 *   hero:shown      the new mosaic is in the DOM          detail: { name, items, size, camera }
 *   (hero.dataset.assembled = 'true' once the assembly has finished and the pieces are at rest) */
export function initHero(hero, startVariant = DEFAULT_VARIANT) {
  const stage = hero.querySelector('[data-hero-stage]');

  // The "camera": a wrapper around the stage. Anything that moves the whole view (the portal zoom in
  // js/portal.js) animates this element, so it never fights with the stage's own scale-to-fit.
  const camera = document.createElement('div');
  camera.className = 'hero__camera';
  stage.before(camera);
  camera.append(stage);
  const emit = (type, detail) => hero.dispatchEvent(new CustomEvent(type, { detail }));

  let size = { ...DEFAULT_SIZE };   // artwork canvas of the variant on screen
  const fit = () => fitStage(hero, stage, size.width);
  fit();
  new ResizeObserver(fit).observe(hero);

  /* Size the section and the stage to the variant's canvas, and set its background colour. */
  function applyCanvas(variant) {
    size = variant.size;
    hero.style.aspectRatio = `${size.width} / ${size.height}`;
    hero.style.backgroundColor = variant.background || '';   // '' = default cream from the CSS
    stage.style.width = `${size.width}px`;
    stage.style.height = `${size.height}px`;
    fit();
  }

  const cache = new Map();          // variant name -> Promise<{ items, size, background }> (built once)
  let currentName = null;
  let currentItems = null;
  let timeline = null;
  let demoteCall = null;            // pending "free the GPU layers" call
  let token = 0;                    // lets a newer show() cancel an older one still in progress

  function load(name) {
    if (!cache.has(name)) {
      const loading = (async () => {
        const base = VARIANTS[name];
        const data = await loadData(base);
        const items = data.pieces.map((p) => buildPiece(p, base));
        // Wait until every PNG is decoded so the animation never stutters on loading.
        await Promise.all(items.map((i) => decodeWithRetry(i.img, i.img.getAttribute('src'))));
        return {
          items,
          size: { width: data.width || DEFAULT_SIZE.width, height: data.height || DEFAULT_SIZE.height },
          background: data.background || '',
        };
      })();
      loading.catch(() => cache.delete(name));     // a failed load is not remembered: the next click tries again
      cache.set(name, loading);
    }
    return cache.get(name);
  }

  async function show(name) {
    if (!(name in VARIANTS)) name = DEFAULT_VARIANT;
    const mine = ++token;

    try {
      const variant = await load(name);
      const items = variant.items;
      if (mine !== token) return;

      if (timeline) { timeline.kill(); timeline = null; }
      if (demoteCall) { demoteCall.kill(); demoteCall = null; }

      if (currentItems && stage.classList.contains('is-ready')) {
        stage.classList.add('is-switching');            // fade the old mosaic out
        await wait(FADE_OUT_MS);
        if (mine !== token) return;
      }

      delete hero.dataset.assembled;
      setHover(null);
      emit('hero:leave', { name: currentName });
      gsap.set(camera, { clearProps: 'all' });           // undo any camera move (portal zoom)

      if (currentItems) resetItems(currentItems);
      resetItems(items);
      applyCanvas(variant);
      stage.replaceChildren(...items.map((i) => i.el));
      currentName = name;
      currentItems = items;
      emit('hero:shown', { name, items, size: variant.size, camera });

      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduceMotion) {                                // final artwork, no movement
        items.forEach((i) => { i.el.style.willChange = 'auto'; });
        stage.classList.add('is-ready');
        stage.classList.remove('is-switching');
        hero.dataset.assembled = 'true';
        return;
      }

      timeline = buildTimeline(items, variant.size);
      timeline.eventCallback('onComplete', () => {
        // Give the last frame a moment, then free the GPU layers (the picture does not change).
        demoteCall = gsap.delayedCall(0.4, () => {
          resetItems(items);
          items.forEach((i) => { i.el.style.willChange = 'auto'; });
          hero.dataset.assembled = 'true';               // at rest: the mosaic can now be interacted with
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

  /* ---------- buttons: hover and click ---------- */
  let hovered = null;
  let passing = false;              // true while we hand a click on to a piece's own <a>

  function setHover(item) {
    if (item === hovered) return;
    if (hovered) hovered.el.classList.remove('is-lit');
    hovered = item;
    if (item) item.el.classList.add('is-lit');
    hero.classList.toggle('is-button-hover', Boolean(item));
  }

  /* The topmost enabled button whose picture is solid under the pointer (null if none). */
  function buttonAt(event) {
    if (!currentItems || hero.dataset.assembled !== 'true' || hero.classList.contains('is-portal-busy')) return null;
    const rect = hero.getBoundingClientRect();
    const scale = rect.width / size.width;
    const cx = (event.clientX - rect.left) / scale;
    const cy = (event.clientY - rect.top) / scale;
    for (let k = currentItems.length - 1; k >= 0; k--) {
      const item = currentItems[k];
      if (!item.button || (item.enabled && !item.enabled())) continue;
      const { x, y, w, h } = item.p;
      if (cx < x || cy < y || cx > x + w || cy > y + h) continue;
      if (item.mask === undefined) item.mask = buildMask(item);
      if (opaqueAt(item.mask, cx - x, cy - y, w, h)) return item;
    }
    return null;
  }

  hero.addEventListener('pointermove', (e) => setHover(e.pointerType === 'touch' ? null : buttonAt(e)));
  hero.addEventListener('pointerleave', () => setHover(null));
  hero.addEventListener('click', (e) => {
    if (passing || e.detail === 0) return;      // our own hand-over, or a keyboard / scripted click: leave it alone
    const item = buttonAt(e);
    if (!item) return;
    e.preventDefault();
    e.stopPropagation();                         // a piece lying underneath must not take this click
    if (item.activate) { item.activate(e); return; }
    passing = true;                              // follow the piece's own link (keeps Cmd/Ctrl-click etc.)
    item.el.dispatchEvent(new MouseEvent('click', {
      bubbles: true, cancelable: true, button: e.button,
      ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey,
    }));
    passing = false;
  }, true);

  const ready = show(startVariant);

  // Warm up the other versions in the background so switching is instant. One at a time: asking
  // for 160+ files at once can make the host answer 503 to some of them.
  ready.then(async () => {
    await wait(1200);
    for (const n of Object.keys(VARIANTS)) await load(n).catch(() => {});
  });

  return {
    show,
    ready,
    camera,
    get current() { return currentName; },
  };
}
