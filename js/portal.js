import { gsap } from './vendor/gsap/index.js';
import { wait, decodeWithRetry } from './hero.js';
import { createDetail } from './detail.js';
import { fetchJson, loadProjects, ceramicsGallery, relatedOf, PROJECTS_DIR } from './catalog.js';

/* PORTAL ZOOM — only on the "Scomposto" mosaic.
 *
 * Every button of the mosaic is a door: the central tile (ISABELLAKAI), Ceramics, Prints and Projects.
 *   1. hover  -> the tile lights up slightly (CSS: .hero__piece.is-lit, see css/portal.css)
 *   2. click  -> the tile vanishes and a deep white space shows where it was
 *   3. the camera moves towards that opening and passes through the mosaic
 *   4. what is behind appears: the photographs come out of the depth into their own spaces
 *   5. a gallery scrolls for ever (wheel, drag or arrow keys): works with captions and shards of the
 *      mosaic float at different depths (nearer = faster, blurrier, turning), as in the reference page the
 *      client chose. When the last piece has gone by, the first comes round again.
 * The same opening for every door; what is behind it changes:
 *   - ISABELLAKAI and Ceramics: the Ceramics gallery (the 53 projects, assets/projects/projects.json; their
 *     places are worked out by js/catalog.js, bigger = more complex);
 *   - Prints: the Prints gallery (assets/gallery/gallery.json: for now the 9 sample works);
 *   - Projects: the Projects page (js/projects.js), which registers itself here.
 *
 * What is shown (photos, shards, where they sit, how far apart) lives in the JSON files above,
 * so it can be changed without touching this file.
 *
 * How it hooks in: js/hero.js fires 'hero:shown' / 'hero:leave' on the hero element and sets
 * hero.dataset.assembled once the mosaic is at rest. Nothing here runs on the other versions.
 */

const PORTAL_VARIANT = 'scomposto';
const BRAND_LABEL = 'Enter the gallery';        // the central tile (svg/Isabellakai.svg)

const GALLERY_DATA = 'assets/gallery/gallery.json';
const GALLERY_DIR = 'assets/gallery/';

// What each door opens. 'section' = a gallery; 'page' = a page registered by another file (registerPage).
const DOORS = {
  brand: { section: 'ceramics', label: BRAND_LABEL },
  ceramics: { section: 'ceramics' },
  prints: { section: 'prints' },
  projects: { page: 'projects' },
};

// The galleries. `data` gives the same format as assets/gallery/gallery.json; `dir` is where its works' pictures are.
const SECTIONS = {
  ceramics: {
    dir: PROJECTS_DIR,
    detailPreload: 3,                             // (53 projects: only the first detail pages are fetched in advance)
    async load() {
      const [projects, base] = await Promise.all([loadProjects(), fetchJson(GALLERY_DATA)]);
      return ceramicsGallery(projects, base.shards);       // the shards of the mosaic float here too, for now
    },
  },
  prints: {
    dir: GALLERY_DIR,
    detailPreload: Infinity,
    load: () => fetchJson(GALLERY_DATA),          // TO DECIDE (client): the pieces that float in Prints; for now the same as Ceramics
  },
};

const ABOUT_TEXT = 'Handmade ceramics and botanical prints.';     // placeholder, like the nav links
// The nav of the gallery: what each button does.
const NAV = [
  { label: 'Ceramics', section: 'ceramics' },
  { label: 'Prints', section: 'prints' },
  { label: 'Projects', page: 'projects' },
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

export function initPortal(hero, heroApi) {
  const root = document.documentElement;
  const main = hero.closest('main');
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let doors = [];             // the mosaic's buttons while the portal's mosaic is on screen
  let active = null;          // the door that was used to get in
  let state = 'idle';         // idle | opening | open | switching | closing
  let timeline = null;
  const galleries = {};       // section name -> promise of its built gallery
  let gallery = null;         // the gallery on screen (null on a page)
  let page = null;            // the page on screen (Projects), when a door opened a page
  const pages = {};           // pages registered by other files (see registerPage)
  let overlay = 0;            // > 0 while a page lies on top of the open gallery (Projects, from the gallery's nav)

  /* ---------- the doors ---------- */

  function enable({ items, size, camera }) {
    disable();
    items.forEach((item) => {
      const spec = DOORS[item.role];
      if (!spec) return;
      const el = item.el;
      el.classList.add('is-door');
      if (spec.label) {
        el.setAttribute('role', 'button');
        el.setAttribute('tabindex', '0');
        el.setAttribute('aria-label', spec.label);
        el.removeAttribute('aria-hidden');
      }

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

      const d = { item, el, depth, camera, size, spec };
      doors.push(d);

      // Every door is a button (hover light, click area = its whole picture): js/hero.js does the
      // hit-testing, and calls these.
      item.button = true;
      item.enabled = ready;
      item.activate = () => open(d);
    });

    // Start loading the main gallery in the background, once the mosaic has settled; then the other one.
    const first = doors[0];
    if (first) {
      wait(2500).then(async () => {
        if (!doors.length || doors[0] !== first) return;
        await ensureGallery('ceramics').catch(() => {});
        await wait(800);
        if (doors.length) ensureGallery('prints').catch(() => {});
      });
    }
  }

  function disable() {
    doors.forEach(({ item, el, depth, spec }) => {
      item.button = false;
      delete item.enabled;
      delete item.activate;
      depth.remove();
      el.classList.remove('is-door', 'is-lit');
      if (spec.label) {
        el.removeAttribute('role');
        el.removeAttribute('tabindex');
        el.removeAttribute('aria-label');
        el.setAttribute('aria-hidden', 'true');
      }
    });
    doors = [];
  }

  const ready = () => doors.length > 0 && state === 'idle' && hero.dataset.assembled === 'true';
  const doorOf = (el) => doors.find((d) => d.el === el || d.el.contains(el));

  // From the keyboard (Enter / Space on the focused tile; a link's Enter arrives as a click with no position).
  hero.addEventListener('keydown', (e) => {
    const d = doorOf(e.target);
    if (d && d.spec.label && (e.key === 'Enter' || e.key === ' ') && ready()) {
      e.preventDefault();
      open(d);
    }
  });
  hero.addEventListener('click', (e) => {
    if (e.detail !== 0) return;
    const d = doorOf(e.target);
    if (!d || d.spec.label) return;
    e.preventDefault();
    if (ready()) open(d);
  }, true);
  // The doors light up for keyboard users too (see :focus-visible in css/portal.css).

  hero.addEventListener('hero:shown', (e) => {
    if (e.detail.name === PORTAL_VARIANT) enable(e.detail);
    else disable();
  });
  hero.addEventListener('hero:leave', () => {
    if (state === 'closing') return;      // our own close() is re-assembling the mosaic
    disable();
    if (state !== 'idle') abortToIdle();  // the visitor picked another version while inside the gallery
  });

  /* ---------- the galleries ---------- */

  function ensureGallery(key) {
    if (!galleries[key]) {
      galleries[key] = buildGallery(key);
      galleries[key].catch((err) => {
        delete galleries[key];            // not remembered: the next click tries again
        console.warn(`[portal] gallery "${key}" could not be loaded:`, err);
      });
    }
    return galleries[key];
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

  async function buildGallery(key) {
    const section = SECTIONS[key];
    const data = await section.load();

    const el = document.createElement('div');
    el.className = 'gallery';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', key === 'prints' ? 'Prints' : 'Ceramics');
    el.tabIndex = -1;
    el.innerHTML = `
      <div class="gallery__scene"></div>
      <header class="gallery__bar">
        <a class="gallery__brand" href="#top" data-gallery-back>Isabellakai</a>
        <nav class="gallery__nav" aria-label="Gallery">
          ${NAV.map((n, i) => `<button type="button" data-nav="${i}"${n.section === key ? ' aria-current="page"' : ''}>${n.label}</button>`).join('')}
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
      const img = makeImage(`${section.dir}${w.file}`, w.title);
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
      const spec = {
        depth: s.depth,
        wide: { x: s.x, y: s.y, w: s.w },
        tall: s.tall ? { x: s.tall[0], y: s.tall[1], w: s.tall[2] } : { x: s.x < 50 ? 8 : 92, y: s.y * 1.68, w: s.w * 1.3 },
      };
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

    const g = { key, el, scene, bar, back, hint, box, boxBody, data, works, shards, items, floats: [], loop: 0, hintShown: false };
    g.detail = createDetail({
      dir: section.dir,
      works: data.works,
      related: key === 'ceramics' ? relatedOf(data.works.length) : undefined,
      nav: DETAIL_NAV,
      icon: DETAIL_ICON,
      reduceMotion,
      tileOf: (i) => works[i].el.querySelector('.gallery__work-open'),
      bringIntoView: (i) => bringIntoView(g, i),
      onShow: () => { g.el.inert = true; g.floats.forEach((f) => f.pause()); },
      onHide: () => { g.el.inert = false; g.floats.forEach((f) => f.resume()); g.el.focus({ preventScroll: true }); },
      onNavigate: (entry) => { if (entry.about) openBox(g, { about: true }); else goTo(g, entry.top ? null : entry.work); },
    });
    document.body.append(g.detail.el);
    attachScrollInput(g);
    el.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => {
      const n = NAV[b.dataset.nav];
      if (n.about) openBox(g, { about: true });
      else if (n.page) openPageOver(n.page);
      else if (n.section !== g.key) switchSection(n.section);
      else goTo(g, null);
    }));
    hint.addEventListener('click', () => goTo(g, layoutKey() === 'tall' ? null : 3));

    // Every picture decoded before the gallery can ever open, so nothing pops in.
    await Promise.all(items.map((i) => decodeWithRetry(i.img, i.img.getAttribute('src'))));
    g.detail.preload(section.detailPreload);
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
      if (state !== 'open' || overlay || g.box.open) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
      push(g, e.deltaY * unit);
    }, { passive: false });

    // Drag with a finger or the mouse: the gallery follows exactly, then glides on a little. Dragging
    // only starts after a few pixels, so a plain click on a work still opens it.
    let drag = null;
    g.el.addEventListener('pointerdown', (e) => {
      if (state !== 'open' || overlay || g.box.open || e.target.closest('.gallery__bar, .gallery__hint')) return;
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
    if (state !== 'open' || overlay || !gallery || gallery.box.open || gallery.detail.isOpen) return;     // (Esc closes the enlarged view / the detail page first)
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

  /* The works (and shards) that are on screen come out of the depth, centre first, edges last. */
  function playItems(g, tl, at) {
    const intro = g.items.filter((i) => i.intro);
    [...intro].sort((a, b) => a.dist - b.dist).forEach((i, n) => {
      tl.to(i.enter, {
        x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, filter: 'blur(0px)',
        duration: OPEN.itemDur + rand(-0.15, 0.2),
        ease: 'power3.out',
        onComplete: () => { gsap.set(i.enter, { clearProps: 'filter' }); startFloat(g, i); },
      }, at + n * OPEN.itemStagger);
    });
    return intro.length;
  }

  /* ---------- open / close ---------- */

  const targetEl = () => (page ? page.el : gallery.el);

  async function open(d) {
    if (state !== 'idle' || !doors.includes(d)) return;
    state = 'opening';
    active = d;
    hero.classList.add('is-portal-busy');

    let g = null;
    let pg = null;
    try {
      if (d.spec.page) {
        pg = pages[d.spec.page];
        if (!pg) throw new Error(`page "${d.spec.page}" is not registered`);
        await pg.load();
      } else {
        g = await ensureGallery(d.spec.section);
      }
    } catch (err) {
      state = 'idle';                     // it could not load: stay on the mosaic, nothing vanishes
      active = null;
      hero.classList.remove('is-portal-busy');
      console.warn('[portal]', err);
      return;
    }
    if (state !== 'opening' || !doors.includes(d)) return;   // the visitor switched version meanwhile

    const { item, el, depth, camera, size } = d;
    main.inert = true;
    root.classList.add('is-gallery-open');
    if (g) { gallery = g; page = null; prepareGallery(g); } else { page = pg; gallery = null; pg.prepare(); }
    await frames(3);                      // let the browser draw every layer BEFORE anything moves
    if (state !== 'opening' || !doors.includes(d)) { stopEngine(); return; }

    const W = hero.clientWidth;
    const H = hero.clientHeight;
    const fit = W / size.width;
    const cx = (item.p.x + item.p.w / 2) * fit;
    const cy = (item.p.y + item.p.h / 2) * fit;

    if (reduceMotion()) {                 // no travel: a simple cross-fade
      if (g) {
        gsap.set(g.items.map((i) => i.enter), { clearProps: 'transform,opacity,filter' });
        gsap.set(g.bar, { opacity: 1 });
      } else {
        pg.playIn(gsap.timeline(), 0, true);
      }
      timeline = gsap.to(targetEl(), {
        opacity: 1, duration: 0.4, onComplete: () => finishOpen(),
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

    timeline = gsap.timeline({ onComplete: () => g && g.items.forEach((i) => gsap.set(i.enter, { clearProps: 'filter,willChange' })) });

    // 1. the tile vanishes, the deep space is there behind it
    timeline.to(el, { opacity: 0, scale: 0.93, duration: OPEN.doorOut, ease: 'power2.in' }, 0);
    // 2. the camera travels through the opening
    timeline.to(camera, { scale: zoom, x: W / 2 - cx, y: H / 2 - cy, duration: OPEN.zoom, ease: 'power3.inOut' }, OPEN.zoomAt);
    // 3. what is behind takes over the screen
    timeline.to(targetEl(), { opacity: 1, duration: OPEN.galleryFade, ease: 'sine.inOut' }, OPEN.galleryAt);
    timeline.call(() => { if (state === 'opening') finishOpen(); }, null, OPEN.galleryAt + OPEN.galleryFade);
    if (g) {
      // 4. the works on screen come out of the depth
      const n = playItems(g, timeline, OPEN.itemsAt);
      timeline.to(g.bar, { opacity: 1, duration: 0.8, ease: 'sine.out' }, OPEN.barAt);
      timeline.to(g.hint, { opacity: 1, duration: 1, ease: 'sine.out' }, OPEN.itemsAt + n * OPEN.itemStagger + 0.6);
    } else {
      pg.playIn(timeline, OPEN.itemsAt);
    }
  }

  function finishOpen() {
    state = 'open';
    hero.classList.remove('is-portal-busy');
    if (active) active.camera.style.visibility = 'hidden';      // fully covered now: no need to keep drawing it
    if (page) { page.opened(); return; }
    const g = gallery;
    g.el.style.pointerEvents = 'auto';
    g.items.filter((i) => !i.intro).forEach((i) => startFloat(g, i));
    g.el.focus({ preventScroll: true });          // focus enters the gallery (no ring); Tab goes on to its links
  }

  /* Another gallery (Ceramics <-> Prints) from the gallery's own nav: this one fades out, the other's works come out of the depth. */
  async function switchSection(key) {
    if (state !== 'open' || overlay || !gallery || gallery.key === key) return;
    state = 'switching';
    let to;
    try { to = await ensureGallery(key); } catch (err) { state = 'open'; return; }
    const from = gallery;
    if (from.box.open) from.box.close();
    from.detail.reset();
    stopFloats(from);
    from.el.style.pointerEvents = 'none';
    engine.target = engine.scroll;
    await gsap.to(from.el, { opacity: 0, duration: reduceMotion() ? 0.2 : 0.55, ease: 'sine.inOut' });
    gsap.set(from.el, { visibility: 'hidden' });
    stopEngine();
    gsap.set(from.items.map((i) => i.enter), { clearProps: 'transform,opacity,filter' });

    gallery = to;
    prepareGallery(to);
    await frames(3);
    if (state !== 'switching') return;
    const tl = gsap.timeline({ onComplete: () => { state = 'open'; finishSwitch(to); } });
    timeline = tl;
    tl.to(to.el, { opacity: 1, duration: 0.5, ease: 'sine.inOut' }, 0);
    if (reduceMotion()) {
      gsap.set(to.items.map((i) => i.enter), { clearProps: 'transform,opacity,filter' });
      gsap.set(to.bar, { opacity: 1 });
    } else {
      const n = playItems(to, tl, 0.2);
      tl.to(to.bar, { opacity: 1, duration: 0.6, ease: 'sine.out' }, 0.2);
      tl.to(to.hint, { opacity: 1, duration: 1, ease: 'sine.out' }, 0.2 + n * OPEN.itemStagger + 0.4);
    }
  }

  function finishSwitch(g) {
    timeline = null;
    g.el.style.pointerEvents = 'auto';
    g.items.filter((i) => !i.intro).forEach((i) => startFloat(g, i));
    g.el.focus({ preventScroll: true });
  }

  /* A page (Projects) laid over the open gallery, from the gallery's nav: it has its own fade (see js/projects.js). */
  function openPageOver(name) {
    const pg = pages[name];
    if (!pg || state !== 'open' || overlay || !gallery) return;
    pg.openOver();
  }

  async function close() {
    if (state !== 'open' || overlay) return;
    state = 'closing';
    const g = gallery;
    if (timeline) { timeline.kill(); timeline = null; }
    const out = gsap.timeline();

    if (page) {                                   // a page: its contents leave with it, then the mosaic comes back
      page.closeStart();
      await frames(1);
    } else {
      stopFloats(g);
      g.el.style.pointerEvents = 'none';
      engine.target = engine.scroll;              // freeze the scroll where it is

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
    }

    // the mosaic puts itself together again behind it (this also undoes the camera zoom) ...
    await heroApi.show(PORTAL_VARIANT);
    // ... and it fades away to show it
    const el = targetEl();
    await gsap.to(el, { opacity: 0, duration: CLOSE.fade, ease: 'sine.inOut' });
    gsap.set(el, { visibility: 'hidden' });
    leaveGallery();
    const back = active;
    state = 'idle';
    active = null;
    const door = back && doors.find((d) => d.item.role === back.item.role);   // (the mosaic was rebuilt: look the tile up again)
    if (door) door.el.focus({ preventScroll: true });
  }

  function leaveGallery() {
    if (gallery && gallery.box.open) gallery.box.close();
    if (gallery && gallery.detail) gallery.detail.reset();
    if (page) page.cleanup();
    gallery = null;
    page = null;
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
    if (page) { page.closeStart(); gsap.set(page.el, { opacity: 0, visibility: 'hidden', pointerEvents: 'none' }); }
    leaveGallery();
    overlay = 0;
    state = 'idle';
    active = null;
  }

  /* What other files can ask of the portal. */
  return {
    /* A page (Projects) that a door of the mosaic opens. It must have:
     *   el                  its root element (a fixed layer above the gallery)
     *   load()              promise, resolved when it can be shown
     *   prepare()           make it ready behind the camera (visible, still transparent; the portal fades `el`)
     *   playIn(tl, at, fast) add the motion of its contents to the timeline, starting at `at` (fast = no motion)
     *   opened()            it is now fully shown
     *   closeStart()        the visitor is leaving: stop its key handling and clicks
     *   cleanup()           it is hidden again: put everything back
     *   openOver()          open it over the gallery (from the gallery's nav), with its own fade */
    registerPage(name, definition) { pages[name] = definition; },
    /* Leave the page and go back to the mosaic (the × / Esc of a page opened through a door). */
    closePage() { return close(); },
    /* True when the page was opened by a door of the mosaic (otherwise it lies over a gallery). */
    isPageOpen: () => state === 'open' && Boolean(page),
    /* A page lying over the gallery tells the portal (so the gallery's own keys and drag pause). */
    setOverlay(on) {
      overlay = Math.max(0, overlay + (on ? 1 : -1));
      if (gallery) gallery.el.inert = overlay > 0;
    },
  };
}
