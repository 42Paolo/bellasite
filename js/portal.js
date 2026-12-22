import { gsap } from './vendor/gsap/index.js';
import { wait, decodeWithRetry } from './hero.js';
import { createDetail } from './detail.js';

/* PORTAL ZOOM — only on the "Scomposto" mosaic.
 *
 * The central tile is a door:
 *   1. hover  -> the tile lights up slightly (CSS: .hero__piece.is-lit, see css/portal.css)
 *   2. click  -> the tile vanishes and a deep white space shows where it was
 *   3. the camera moves towards that opening and passes through the mosaic
 *   4. the gallery appears: the photographs come out of the depth into their own spaces
 *   5. the gallery scrolls for ever (wheel, drag or arrow keys): works with captions and shards of the
 *      mosaic float at different depths (nearer = faster, blurrier, turning), as in the reference page the
 *      client chose. When the last piece has gone by, the first comes round again.
 *
 * What is shown (photos, shards, where they sit, how far apart) lives in assets/gallery/gallery.json,
 * so it can be changed without touching this file.
 *
 * How it hooks in: js/hero.js fires 'hero:shown' / 'hero:leave' on the hero element and sets
 * hero.dataset.assembled once the mosaic is at rest. Nothing here runs on the other versions.
 */

const PORTAL_VARIANT = 'scomposto';
const DOOR_ROLE = 'brand';                       // the central tile (svg/Isabellakai.svg)
const DOOR_LABEL = 'Enter the gallery';

const GALLERY_DATA = 'assets/gallery/gallery.json';
const GALLERY_DIR = 'assets/gallery/';

const ABOUT_TEXT = 'Handmade ceramics and botanical prints.';     // placeholder, like the nav links
// The nav of the gallery: what each button does. 'work' = scroll to that work (its number in gallery.json).
const NAV = [
  { label: 'Ceramics', top: true },
  { label: 'Prints', work: 3 },
  { label: 'Projects', work: 5 },
  { label: 'About', about: true },
];

// The header of the detail page (the page that opens when a photo is clicked): same kind of buttons, placeholders as well.
const DETAIL_NAV = [
  { label: 'Ceramics', top: true },
  { label: 'Vases', work: 1 },
  { label: 'Sculpture', work: 2 },
  { label: 'Collections', work: 5 },
  { label: 'Studio', work: 7 },
  { label: 'About', about: true },
];
const DETAIL_ICON = 'assets/brand/vase-icon.png';     // the vase of the brand logo

const OPEN = {
  doorOut: 0.6,         // s: the tile vanishes
  zoomAt: 0.3,          // s after the click: the camera starts to move
  zoom: 2.5,            // s: camera travel through the opening
  galleryAt: 1.8,       // s: the gallery background starts to appear
  galleryFade: 0.8,
  itemsAt: 1.95,        // s: the first photo starts to emerge
  itemStagger: 0.11,    // s between one item and the next (centre first, edges last)
  itemDur: 1.9,         // s each item takes to come out of the depth
  barAt: 2.7,           // s: top bar
};
const CLOSE = { itemsDur: 0.65, itemStagger: 0.04, fade: 0.7 };
const HIDDEN = 0.01;    // "invisible" opacity that still keeps the layer drawn (same trick as js/hero.js)

const SCROLL_SMOOTHING = 9.5;     // higher = the gallery follows the wheel more tightly (1 / 0.105 s, as the reference)
const TALL_QUERY = '(max-width: 750px)';          // phones; keep in sync with css/portal.css
const layoutKey = () => (window.matchMedia(TALL_QUERY).matches ? 'tall' : 'wide');

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rand = gsap.utils.random;

const frames = (n) => new Promise((resolve) => {
  const step = () => (--n <= 0 ? resolve() : requestAnimationFrame(step));
  requestAnimationFrame(step);
});

async function fetchJson(url, tries = 3) {
  let lastError;
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
      lastError = new Error(`Cannot load ${url} (${res.status})`);
    } catch (err) {
      lastError = err;
    }
    if (attempt < tries - 1) await wait(300 * (attempt + 1));
  }
  throw lastError;
}

export function initPortal(hero, heroApi) {
  const root = document.documentElement;
  const main = hero.closest('main');
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let door = null;            // { item, el, depth, mask, size } while the portal's mosaic is on screen
  let state = 'idle';         // idle | opening | open | closing
  let timeline = null;
  let galleryPromise = null;
  let gallery = null;         // the built gallery, once ready

  /* ---------- the door ---------- */

  function enable({ items, size, camera }) {
    disable();
    const item = items.find((i) => i.role === DOOR_ROLE);
    if (!item) return;

    const el = item.el;
    el.classList.add('is-door');
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', DOOR_LABEL);
    el.removeAttribute('aria-hidden');

    // The deep white space: same shape as the tile (its own picture is the mask), placed just under it.
    const depth = document.createElement('div');
    depth.className = 'hero__depth';
    depth.style.left = `${item.p.x}px`;
    depth.style.top = `${item.p.y}px`;
    depth.style.width = `${item.p.w}px`;
    depth.style.height = `${item.p.h}px`;
    const mask = `url("${item.img.currentSrc || item.img.src}")`;
    depth.style.webkitMaskImage = mask;
    depth.style.maskImage = mask;
    el.before(depth);

    door = { item, el, depth, camera, size };

    // The door is a button like the nav tiles (hover light, click area = its whole picture): js/hero.js
    // does the hit-testing, and calls these.
    item.button = true;
    item.enabled = ready;
    item.activate = () => open();

    // Start loading the gallery in the background, once the mosaic has settled.
    wait(2500).then(() => door && door.el === el && ensureGallery().catch(() => {}));
  }

  function disable() {
    if (!door) return;
    const { item, el, depth } = door;
    item.button = false;
    delete item.enabled;
    delete item.activate;
    depth.remove();
    el.classList.remove('is-door', 'is-lit');
    el.removeAttribute('role');
    el.removeAttribute('tabindex');
    el.removeAttribute('aria-label');
    el.setAttribute('aria-hidden', 'true');
    door = null;
  }

  const ready = () => door && state === 'idle' && hero.dataset.assembled === 'true';

  hero.addEventListener('keydown', (e) => {
    if (door && e.target === door.el && (e.key === 'Enter' || e.key === ' ') && ready()) {
      e.preventDefault();
      open();
    }
  });
  // The door lights up for keyboard users too (see :focus-visible in css/portal.css).

  hero.addEventListener('hero:shown', (e) => {
    if (e.detail.name === PORTAL_VARIANT) enable(e.detail);
    else disable();
  });
  hero.addEventListener('hero:leave', () => {
    if (state === 'closing') return;      // our own close() is re-assembling the mosaic
    disable();
    if (state !== 'idle') abortToIdle();  // the visitor picked another version while inside the gallery
  });

  /* ---------- the gallery ---------- */

  function ensureGallery() {
    if (!galleryPromise) {
      galleryPromise = buildGallery().then((g) => (gallery = g));
      galleryPromise.catch((err) => {
        galleryPromise = null;            // not remembered: the next click tries again
        console.warn('[portal] gallery could not be loaded:', err);
      });
    }
    return galleryPromise;
  }

  /* item (a zero-size anchor at the item's centre; the scroll moves it up and down, and turns shards)
   *   > enter (how it comes out of the depth when the gallery opens)
   *     > bob (the slow drifting of the shards)
   *       > the work (figure with caption) or the shard (img), centred on the anchor by CSS
   * Positions in gallery.json are plain numbers; css/portal.css turns x into % and width into vw.
   *   --wx --ww: computers.  --tx --tw: phones. */
  function makeItem(kind, spec, content, depthOf) {
    const el = document.createElement('div');
    el.className = `gallery__item gallery__item--${kind}`;
    el.style.setProperty('--wx', spec.wide.x);
    el.style.setProperty('--ww', spec.wide.w);
    el.style.setProperty('--tx', spec.tall.x);
    el.style.setProperty('--tw', spec.tall.w);
    const enter = document.createElement('div');
    enter.className = 'gallery__enter';
    const bob = document.createElement('div');
    bob.className = 'gallery__bob';
    bob.append(content);
    enter.append(bob);
    el.append(enter);
    return {
      el, enter, bob, kind, spec,
      speed: depthOf(spec.depth),
      setY: gsap.quickSetter(el, 'y', 'px'),
      setR: kind === 'shard' ? gsap.quickSetter(el, 'rotation', 'deg') : null,
    };
  }

  function makeImage(src, alt) {
    const img = new Image();
    img.className = 'gallery__img';
    img.src = src;
    img.alt = alt;
    img.decoding = 'async';
    img.draggable = false;
    return img;
  }

  async function buildGallery() {
    const data = await fetchJson(GALLERY_DATA);

    const el = document.createElement('div');
    el.className = 'gallery';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Gallery');
    el.tabIndex = -1;
    el.innerHTML = `
      <div class="gallery__scene"></div>
      <header class="gallery__bar">
        <a class="gallery__brand" href="#top" data-gallery-back>Isabellakai</a>
        <nav class="gallery__nav" aria-label="Gallery">
          ${NAV.map((n, i) => `<button type="button" data-nav="${i}">${n.label}</button>`).join('')}
        </nav>
        <button class="gallery__back" type="button" aria-label="Back to the mosaic"><span aria-hidden="true">&times;</span></button>
      </header>
      <button class="gallery__hint" type="button">Scroll to explore<br><span aria-hidden="true">&darr;</span></button>`;
    const scene = el.querySelector('.gallery__scene');
    const bar = el.querySelector('.gallery__bar');
    const back = el.querySelector('.gallery__back');
    const hint = el.querySelector('.gallery__hint');

    // The enlarged view of a work (and the About text): a native <dialog>, so Esc and focus just work.
    const box = document.createElement('dialog');
    box.className = 'gallery__box';
    box.innerHTML = '<button class="gallery__box-close" type="button" aria-label="Close">&times;</button><section></section>';
    const boxBody = box.querySelector('section');
    box.querySelector('.gallery__box-close').addEventListener('click', () => box.close());
    box.addEventListener('click', (e) => { if (e.target === box) box.close(); });

    // Works: depth 1 = like the page; the reference moves them only a little against it.
    const works = data.works.map((w, n) => {
      const spec = { depth: w.wide[3], wide: { x: w.wide[0], y: w.wide[1], w: w.wide[2] }, tall: { x: w.tall[0], y: w.tall[1], w: w.tall[2] } };
      const fig = document.createElement('figure');
      fig.className = 'gallery__work';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gallery__work-open';
      const img = makeImage(`${GALLERY_DIR}${w.file}`, w.title);
      if (w.crop) {
        btn.classList.add('is-cropped');
        btn.style.aspectRatio = String(w.crop.ratio);
        img.style.scale = String(w.crop.zoom);
        img.style.transformOrigin = w.crop.origin;
      }
      btn.append(img);
      const cap = document.createElement('figcaption');
      cap.textContent = `${String(n + 1).padStart(2, '0')}    ${w.title}`;
      fig.append(btn, cap);
      btn.addEventListener('click', () => g.detail.open(n, btn));      // the detail page (js/detail.js)
      const item = makeItem('work', spec, fig, (d) => 1 + (d - 1) * 0.52);
      item.img = img;
      return item;
    });

    // Shards: the nearer (higher depth), the faster, the more they turn, and in front of the works.
    const shards = data.shards.map((s) => {
      const spec = { depth: s.depth, wide: { x: s.x, y: s.y, w: s.w }, tall: { x: s.x < 50 ? 8 : 92, y: s.y * 1.68, w: s.w * 1.3 } };
      const img = makeImage(`${GALLERY_DIR}${s.file}`, '');
      img.setAttribute('aria-hidden', 'true');
      img.style.filter = `blur(${s.blur || 0}px)`;
      const item = makeItem('shard', spec, img, (d) => 1.12 + 0.79 * (d - 0.6));
      item.img = img;
      item.front = s.depth > 1;
      return item;
    });
    const items = [...works, ...shards];

    // Back shards, then works, then front shards (the same z-order as the reference page).
    [...shards.filter((s) => !s.front), ...works, ...shards.filter((s) => s.front)].forEach((i) => scene.append(i.el));
    document.body.append(el, box);

    el.querySelectorAll('[data-gallery-back]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      close();
    }));
    back.addEventListener('click', close);

    const g = { el, scene, bar, back, hint, box, boxBody, data, works, shards, items, floats: [], loop: 0, hintShown: false };
    g.detail = createDetail({
      dir: GALLERY_DIR,
      works: data.works,
      nav: DETAIL_NAV,
      icon: DETAIL_ICON,
      reduceMotion,
      tileOf: (i) => works[i].el.querySelector('.gallery__work-open'),
      bringIntoView: (i) => bringIntoView(g, i),
      onShow: () => { g.el.inert = true; g.floats.forEach((f) => f.pause()); },
      onHide: () => { g.el.inert = false; g.floats.forEach((f) => f.resume()); },
      onNavigate: (entry) => { if (entry.about) openBox(g, { about: true }); else goTo(g, entry.top ? null : entry.work); },
    });
    document.body.append(g.detail.el);
    attachScrollInput(g);
    el.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => {
      const n = NAV[b.dataset.nav];
      if (n.about) openBox(g, { about: true });
      else goTo(g, n.top ? null : n.work);
    }));
    hint.addEventListener('click', () => goTo(g, layoutKey() === 'tall' ? null : 3));

    // Every picture decoded before the gallery can ever open, so nothing pops in.
    await Promise.all(items.map((i) => decodeWithRetry(i.img, i.img.getAttribute('src'))));
    g.detail.preload();
    return g;
  }

  function openBox(g, what) {
    g.boxBody.replaceChildren();
    if (what.about) {
      const b = document.createElement('b');
      b.textContent = 'ISABELLAKAI';
      const p = document.createElement('p');
      p.textContent = ABOUT_TEXT;
      g.boxBody.append(b, p);
    } else {
      const img = makeImage(what.src, what.alt);
      img.className = '';
      const t = document.createElement('div');
      t.textContent = what.title;
      g.boxBody.append(img, t);
    }
    g.box.showModal();
  }

  /* ---------- infinite scroll ----------
   * There is no real page height: a "scroll" number goes up and down with the wheel, a drag or the arrow
   * keys, and eases towards where the visitor pushed it. Every item's vertical position comes from that
   * number (times its own speed) and wraps around, so the gallery never ends. */

  const engine = { on: false, scroll: 0, target: 0, drawn: NaN };

  function hideHint(g) {
    if (!g.hintShown) return;
    g.hintShown = false;
    gsap.to(g.hint, { opacity: 0, duration: 0.6, overwrite: true });
    g.hint.style.pointerEvents = 'none';
  }

  function push(g, amount) {            // the visitor moves the gallery: any automatic scroll stops
    gsap.killTweensOf(engine);
    engine.target += amount;
    hideHint(g);
  }

  function attachScrollInput(g) {
    g.el.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (state !== 'open' || g.box.open) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
      push(g, e.deltaY * unit);
    }, { passive: false });

    // Drag with a finger or the mouse: the gallery follows exactly, then glides on a little. Dragging
    // only starts after a few pixels, so a plain click on a work still opens it.
    let drag = null;
    g.el.addEventListener('pointerdown', (e) => {
      if (state !== 'open' || g.box.open || e.target.closest('.gallery__bar, .gallery__hint')) return;
      drag = { id: e.pointerId, startY: e.clientY, y: e.clientY, t: performance.now(), v: 0, active: false };
    });
    g.el.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.active) {
        if (Math.abs(e.clientY - drag.startY) < 6) return;
        drag.active = true;
        drag.y = e.clientY;
        drag.t = performance.now();
        try { g.el.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone: nothing to capture */ }
        return;
      }
      const now = performance.now();
      const dy = drag.y - e.clientY;
      gsap.killTweensOf(engine);
      engine.target += dy;
      engine.scroll += dy;
      drag.v = 0.7 * drag.v + 0.3 * (dy / Math.max(8, now - drag.t));    // px per ms (8 ms: one frame at most, so a single big jump is not read as a huge speed)
      drag.y = e.clientY;
      drag.t = now;
      hideHint(g);
    });
    const endDrag = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.active && performance.now() - drag.t < 90) {                    // flick: keep gliding, but never more than two screens
        engine.target += clamp(drag.v * 320, -2 * window.innerHeight, 2 * window.innerHeight);
      }
      drag = null;
    };
    g.el.addEventListener('pointerup', endDrag);
    g.el.addEventListener('pointercancel', endDrag);
  }

  document.addEventListener('keydown', (e) => {
    if (state !== 'open' || !gallery || gallery.box.open || gallery.detail.isOpen) return;     // (Esc closes the enlarged view / the detail page first)
    if (e.key === 'Escape') { close(); return; }
    const page = window.innerHeight * 0.8;
    let step;
    if (e.key === 'ArrowDown') step = 140;
    else if (e.key === 'ArrowUp') step = -140;
    else if (e.key === 'PageDown') step = page;
    else if (e.key === 'PageUp') step = -page;
    else if (e.key === ' ' && e.target === gallery.el) step = e.shiftKey ? -page : page;
    if (step === undefined) return;
    e.preventDefault();
    push(gallery, step);
  });

  /* Where each piece sits, in screen heights (100 = one screen down), and how long one round is. */
  function layout(g) {
    const key = layoutKey();
    g.loop = g.data.loop[key];
    g.items.forEach((i) => { i.c = i.spec[key].y; });
  }

  const wrap = (v, L) => ((((v + L / 2) % L) + L) % L) - L / 2;      // v brought into -L/2 .. L/2

  /* The same parallax as the reference page: a piece sits at its own place and, scrolled, moves `speed`
   * times as fast as the page, measured from the middle of the screen (pieces that start on the first
   * screen measure from where they start). Shards also turn a little as they go by. Everything wraps
   * round the loop, always while off screen, so the gallery has no end. */
  function render(g, force) {
    if (!force && Math.abs(engine.scroll - engine.drawn) < 0.05) return;
    engine.drawn = engine.scroll;
    const H = window.innerHeight;
    const L = (g.loop * H) / 100;                    // length of one full loop, in px
    g.items.forEach((i) => {
      const c = (i.c * H) / 100;
      const pivot = i.c < 100 ? c : H / 2;
      i.setY(pivot - H / 2 + i.speed * wrap(c - pivot - engine.scroll, L));
      if (i.setR) i.setR((-wrap(c - H / 2 - engine.scroll, L) / H) * (i.speed - 1) * 24);
    });
  }

  function tick(time, deltaTime) {
    if (!gallery) return;
    const gap = engine.target - engine.scroll;
    engine.scroll += Math.abs(gap) < 0.01 ? gap : gap * (1 - Math.exp(-(deltaTime / 1000) * SCROLL_SMOOTHING));
    render(gallery, false);
  }

  /* Scroll (smoothly, by the shortest way round) so that a work is in the middle of the screen; null = the start. */
  function goTo(g, workIndex) {
    const H = window.innerHeight;
    const L = (g.loop * H) / 100;
    let wanted = 0;
    if (workIndex !== null) {
      const w = g.works[workIndex];
      wanted = (w.c < 100 ? (w.c - 50) / w.speed : w.c - 50) * (H / 100);
    }
    gsap.killTweensOf(engine);
    gsap.to(engine, { target: engine.scroll + wrap(wanted - engine.scroll, L), duration: 1.5, ease: 'power3.inOut', overwrite: true });
    hideHint(g);
  }

  /* Instantly (no motion): scroll so that a work is in the middle of the screen, unless it is on screen already. */
  function bringIntoView(g, workIndex) {
    const r = g.works[workIndex].el.querySelector('.gallery__work-open').getBoundingClientRect();
    const H = window.innerHeight;
    const cy = (r.top + r.bottom) / 2;
    if (cy > 0 && cy < H) return;
    const L = (g.loop * H) / 100;
    const w = g.works[workIndex];
    const wanted = (w.c < 100 ? (w.c - 50) / w.speed : w.c - 50) * (H / 100);
    gsap.killTweensOf(engine);
    engine.scroll += wrap(wanted - engine.scroll, L);
    engine.target = engine.scroll;
    render(g, true);
  }

  function onResize() {
    if (!gallery) return;
    layout(gallery);
    render(gallery, true);
  }

  function startEngine(g) {
    engine.on = true;
    layout(g);
    engine.scroll = 0;
    engine.target = 0;
    render(g, true);
    gsap.ticker.add(tick);
    window.addEventListener('resize', onResize);
  }

  function stopEngine() {
    if (!engine.on) return;
    engine.on = false;
    gsap.killTweensOf(engine);
    gsap.ticker.remove(tick);
    window.removeEventListener('resize', onResize);
  }

  /* ---------- how items come in and out ---------- */

  /* Items on screen when the gallery opens start from the middle of the screen (the opening we just flew
   * through), small and blurred, as if far away; each then comes to its own place. Items off screen
   * simply wait where they are. */
  function prepareGallery(g) {
    g.items.forEach((i) => {
      gsap.set(i.bob, { clearProps: 'transform' });
      // (not clearProps 'all': that would also wipe the --wx / --ww values set on the element)
      gsap.set(i.enter, { clearProps: 'transform,opacity,filter,willChange' });
      gsap.set(i.el, { clearProps: 'opacity' });
    });
    gsap.set(g.el, { visibility: 'visible', opacity: HIDDEN, pointerEvents: 'none' });
    gsap.set([g.bar, g.hint], { opacity: 0 });
    g.hintShown = true;
    g.hint.style.pointerEvents = '';
    gsap.killTweensOf(engine);

    startEngine(g);                                 // positions every item for scroll = 0

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    g.items.forEach((i) => {
      const r = i.el.getBoundingClientRect();        // zero-size anchor: left/top is the item's centre
      i.dx = vw / 2 - r.left;
      i.dy = vh / 2 - r.top;
      i.dist = Math.hypot(i.dx, i.dy);
      i.intro = r.top > -0.15 * vh && r.top < 1.15 * vh && r.left > -0.15 * vw && r.left < 1.15 * vw;
      if (i.intro) {
        gsap.set(i.enter, {
          x: i.dx, y: i.dy, scale: 0.12,
          rotation: i.kind === 'shard' ? rand(-50, 50) : 0,
          opacity: HIDDEN, filter: 'blur(18px)',
        });
      }
    });
  }

  function startFloat(g, i) {
    if (reduceMotion() || i.kind !== 'shard') return;
    const t = gsap.to(i.bob, { y: -9, duration: 9, ease: 'sine.inOut', yoyo: true, repeat: -1 });
    t.time(g.floats.length % 18);
    g.floats.push(t);
  }

  function stopFloats(g) {
    g.floats.forEach((f) => f.kill());
    g.floats.length = 0;
  }

  /* ---------- open / close ---------- */

  async function open() {
    if (state !== 'idle' || !door) return;
    state = 'opening';
    hero.classList.add('is-portal-busy');

    let g;
    try {
      g = await ensureGallery();
    } catch (err) {
      state = 'idle';                     // the gallery could not load: stay on the mosaic, nothing vanishes
      hero.classList.remove('is-portal-busy');
      return;
    }
    if (state !== 'opening' || !door) return;   // the visitor switched version meanwhile

    const { item, el, depth, camera, size } = door;
    main.inert = true;
    root.classList.add('is-gallery-open');
    prepareGallery(g);
    await frames(3);                      // let the browser draw every layer BEFORE anything moves
    if (state !== 'opening' || !door) { stopEngine(); return; }

    const W = hero.clientWidth;
    const H = hero.clientHeight;
    const fit = W / size.width;
    const cx = (item.p.x + item.p.w / 2) * fit;
    const cy = (item.p.y + item.p.h / 2) * fit;
    const intro = g.items.filter((i) => i.intro);

    if (reduceMotion()) {                 // no travel: a simple cross-fade
      gsap.set(g.items.map((i) => i.enter), { clearProps: 'transform,opacity,filter' });
      gsap.set(g.bar, { opacity: 1 });
      timeline = gsap.to(g.el, {
        opacity: 1, duration: 0.4, onComplete: () => finishOpen(g),
      });
      return;
    }

    // How far to travel: enough that the opening grows past every corner of the screen.
    const reach = Math.hypot(W / 2, H / 2);
    const inner = 0.36 * Math.min(item.p.w, item.p.h) * fit;
    const zoom = clamp(reach / inner, 3, 9);

    el.style.willChange = 'transform, opacity';
    gsap.set(camera, { transformOrigin: `${cx}px ${cy}px`, willChange: 'transform' });
    gsap.set(depth, { visibility: 'visible' });

    timeline = gsap.timeline({ onComplete: () => g.items.forEach((i) => gsap.set(i.enter, { clearProps: 'filter,willChange' })) });

    // 1. the tile vanishes, the deep space is there behind it
    timeline.to(el, { opacity: 0, scale: 0.93, duration: OPEN.doorOut, ease: 'power2.in' }, 0);
    // 2. the camera travels through the opening
    timeline.to(camera, { scale: zoom, x: W / 2 - cx, y: H / 2 - cy, duration: OPEN.zoom, ease: 'power3.inOut' }, OPEN.zoomAt);
    // 3. the gallery takes over the screen
    timeline.to(g.el, { opacity: 1, duration: OPEN.galleryFade, ease: 'sine.inOut' }, OPEN.galleryAt);
    timeline.call(() => { if (state === 'opening') finishOpen(g); }, null, OPEN.galleryAt + OPEN.galleryFade);
    // 4. the works on screen come out of the depth, centre first, edges last
    [...intro].sort((a, b) => a.dist - b.dist).forEach((i, n) => {
      timeline.to(i.enter, {
        x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, filter: 'blur(0px)',
        duration: OPEN.itemDur + rand(-0.15, 0.2),
        ease: 'power3.out',
        onComplete: () => { gsap.set(i.enter, { clearProps: 'filter' }); startFloat(g, i); },
      }, OPEN.itemsAt + n * OPEN.itemStagger);
    });
    timeline.to(g.bar, { opacity: 1, duration: 0.8, ease: 'sine.out' }, OPEN.barAt);
    timeline.to(g.hint, { opacity: 1, duration: 1, ease: 'sine.out' }, OPEN.itemsAt + intro.length * OPEN.itemStagger + 0.6);
  }

  function finishOpen(g) {
    state = 'open';
    hero.classList.remove('is-portal-busy');
    g.el.style.pointerEvents = 'auto';
    door.camera.style.visibility = 'hidden';      // fully covered now: no need to keep drawing it
    g.items.filter((i) => !i.intro).forEach((i) => startFloat(g, i));
    g.el.focus({ preventScroll: true });          // focus enters the gallery (no ring); Tab goes on to its links
  }

  async function close() {
    if (state !== 'open') return;
    state = 'closing';
    const g = gallery;
    if (timeline) { timeline.kill(); timeline = null; }
    stopFloats(g);
    g.el.style.pointerEvents = 'none';
    engine.target = engine.scroll;                // freeze the scroll where it is

    // What is on screen sinks back into the depth; the rest just fades with the gallery.
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    g.items.forEach((i) => {
      gsap.set(i.enter, { clearProps: 'transform,opacity,filter' });
      gsap.set(i.bob, { clearProps: 'transform' });
      const r = i.el.getBoundingClientRect();
      i.dx = vw / 2 - r.left;
      i.dy = vh / 2 - r.top;
      i.onScreen = r.top > -0.15 * vh && r.top < 1.15 * vh && r.left > -0.15 * vw && r.left < 1.15 * vw;
    });
    const leaving = g.items.filter((i) => i.onScreen);
    gsap.set(g.items.filter((i) => !i.onScreen).map((i) => i.el), { opacity: 0 });

    const out = gsap.timeline();
    out.to([g.bar, g.hint], { opacity: 0, duration: 0.3 }, 0);
    if (!reduceMotion()) {            // (with reduced motion the gallery just fades, below)
      out.to(leaving.map((i) => i.enter), {
        x: (n) => leaving[n].dx, y: (n) => leaving[n].dy, scale: 0.12, opacity: HIDDEN,
        filter: 'blur(14px)', duration: CLOSE.itemsDur, ease: 'power2.in',
        stagger: { each: CLOSE.itemStagger, from: 'edges' },
      }, 0);
    }
    await out;
    stopEngine();

    // the mosaic puts itself together again behind the gallery (this also undoes the camera zoom) ...
    await heroApi.show(PORTAL_VARIANT);
    // ... and the gallery fades away to show it
    await gsap.to(g.el, { opacity: 0, duration: CLOSE.fade, ease: 'sine.inOut' });
    gsap.set(g.el, { visibility: 'hidden' });
    leaveGallery();
    state = 'idle';
    if (door) door.el.focus({ preventScroll: true });
  }

  function leaveGallery() {
    if (gallery && gallery.box.open) gallery.box.close();
    if (gallery && gallery.detail) gallery.detail.reset();
    main.inert = false;
    root.classList.remove('is-gallery-open');
    hero.classList.remove('is-portal-busy');
  }

  /* The visitor picked another version of the mosaic while the portal was opening or open. */
  function abortToIdle() {
    if (timeline) { timeline.kill(); timeline = null; }
    stopEngine();
    if (gallery) {
      stopFloats(gallery);
      gsap.killTweensOf(gallery.items.map((i) => i.enter));
      gsap.set(gallery.el, { opacity: 0, visibility: 'hidden', pointerEvents: 'none' });
    }
    leaveGallery();
    state = 'idle';
  }
}
