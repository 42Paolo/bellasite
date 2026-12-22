import { gsap } from './vendor/gsap/index.js';
import { decodeWithRetry } from './hero.js';

/* THE DETAIL PAGE — what opens when a photo of the gallery is clicked.
 *
 * Layout: css/detail.css (measured on the client's mockup). Content: the "detail" block of each work in
 * assets/gallery/gallery.json (text, facts, which part of which photo goes where), so a non-developer can
 * change it without touching this file.
 *
 * Motion (same language as the rest of the site: power4 eases, things come out of the depth, clip reveals):
 *   open   the clicked photo itself flies from its place in the gallery to its place on the page while the
 *          page fades in behind it; then the header, the text and the other photographs come in one after the
 *          other. What is further down the page comes in when the visitor scrolls to it.
 *   close  the same in reverse: the page fades away and the photo flies back to its place in the gallery.
 *   other work (Related Works) the page changes in place: it fades out, the new one comes in.
 *
 * Nothing in here knows about the gallery's scrolling: js/portal.js gives it a few hooks (see createDetail).
 */

const OPEN = { fade: 0.7, fly: 1.15, headerAt: 0.7, textAt: 0.75, sideAt: 0.92, sideGap: 0.13 };
const CLOSE = { fade: 0.75, fly: 1.0, scrollTop: 0.5 };
const NOW_VISIBLE = { clipPath: 'inset(0% 0% 0% 0%)' };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const withBreaks = (s) => esc(s).replace(/\n/g, ' <br>');     // (a space first: on phones the <br> is hidden and the words must not stick together)

const ARROW = (dir) => `<svg viewBox="0 0 30 12" aria-hidden="true"><path d="${dir < 0 ? 'M29 6H1M6.5 .8L1 6l5.5 5.2' : 'M1 6h28M23.5 .8L29 6l-5.5 5.2'}" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>`;

/* The header of the page (also used by the Projects page, js/projects.js). */
export function barMarkup(nav, icon) {
  return `
    <header class="detail__bar"><div class="detail__bar-in">
      <a class="detail__brand" href="#top" data-back>
        <img src="${icon}" alt="">
        <span class="detail__brand-text"><b>Isabella&rsquo;s</b><i>Art Gallery</i></span>
      </a>
      <nav class="detail__nav" aria-label="Site">${nav.map((n, i) => `<button type="button" data-nav="${i}">${esc(n.label)}</button>`).join('')}</nav>
      <button class="detail__back" type="button" aria-label="Back"><span aria-hidden="true">&times;</span></button>
    </div></header>`;
}

/* options
 *   dir            folder of the gallery images (assets/gallery/)
 *   works          the works of gallery.json (each with .detail)
 *   nav            the buttons of the header: [{ label, ... }]; clicking one calls onNavigate(entry) once the page is closed
 *   icon           the vase icon (brand logo)
 *   reduceMotion   () => true when the visitor asked for less motion
 *   tileOf         (index) => the clickable photo (button) of that work in the gallery
 *   bringIntoView  (index) => scrolls the gallery (at once) so that work is on screen
 *   onShow/onHide  called when the page takes over / gives back the screen
 *   onNavigate     (navEntry) => what a header button does in the gallery
 *   related        (index) => the indexes of the works shown in "Related Works" (default: all the others) */
export function createDetail({ dir, works, nav, icon, reduceMotion, tileOf, bringIntoView, onShow, onHide, onNavigate, related: relatedOf }) {
  const el = document.createElement('div');
  el.className = 'detail';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.tabIndex = -1;
  el.innerHTML = `${barMarkup(nav, icon)}
    <main class="detail__page"></main>`;
  const bar = el.querySelector('.detail__bar');
  const page = el.querySelector('.detail__page');

  let isOpen = false;
  let busy = false;
  let current = -1;
  let tile = null;          // the clickable photo of the current work in the gallery (hidden while the page is open)
  let flyer = null;
  let observer = null;
  let timeline = null;
  let refs = null;

  /* ---------- building the page of one work ---------- */

  function frame(spec, className, alt = '') {
    const f = document.createElement('figure');
    f.className = `detail__frame ${className}`;
    const img = new Image();
    img.src = dir + spec.file;
    img.alt = alt;
    img.decoding = 'async';
    img.draggable = false;
    gsap.set(img, { scale: spec.zoom || 1, transformOrigin: spec.origin || '50% 50%' });
    f.append(img);
    f.img = img;
    f.spec = spec;
    return f;
  }

  function build(index) {
    const w = works[index];
    const d = w.detail;
    const im = d.images;
    const r = { index, work: w };

    const hero = document.createElement('section');
    hero.className = 'detail__hero';
    hero.setAttribute('aria-label', w.title);
    const facts = d.facts.map(([label, value]) => `<div class="detail__fact" data-r><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`)
      .join('<div class="detail__rule" data-r aria-hidden="true"></div>');
    hero.innerHTML = `
      <div class="detail__info">
        <div class="detail__head">
          ${d.year ? `<p class="detail__year" data-r>(${esc(d.year)})</p>` : ''}
          <h2 class="detail__title" data-r>${esc(w.title)}</h2>
          ${d.tagline ? `<p class="detail__tag" data-r>${withBreaks(d.tagline)}</p>` : ''}
        </div>
        <dl class="detail__facts">${facts}</dl>
      </div>`;
    r.main = frame(im.main, 'detail__main', w.alt || w.title);
    const side = document.createElement('div');
    side.className = 'detail__side';
    r.side = im.side.map((s) => frame(s, '', ''));
    side.append(...r.side);
    hero.append(r.main, side);
    r.text = [...hero.querySelectorAll('[data-r]')];

    r.wide = frame(im.wide, 'detail__wide', '');

    const process = document.createElement('section');
    process.className = 'detail__process';
    r.processImage = frame(im.process, 'detail__process-image', '');
    const processText = document.createElement('div');
    processText.className = 'detail__process-text';
    processText.innerHTML = `<h3 class="detail__h" data-r>${esc(d.process.title)}</h3><p data-r>${withBreaks(d.process.text)}</p><div class="detail__rule" data-r aria-hidden="true"></div>`;
    process.append(r.processImage, processText);
    r.processText = [...processText.querySelectorAll('[data-r]')];

    const related = document.createElement('section');
    related.className = 'detail__related';
    related.setAttribute('aria-label', 'Related works');
    related.innerHTML = `
      <div class="detail__related-head">
        <h3 class="detail__h" data-r>Related Works</h3>
        <div class="detail__arrows" data-r>
          <button class="detail__arrow" type="button" data-dir="-1" aria-label="Previous works">${ARROW(-1)}</button>
          <button class="detail__arrow" type="button" data-dir="1" aria-label="Next works">${ARROW(1)}</button>
        </div>
      </div>
      <div class="detail__track"><div class="detail__track-in"></div></div>`;
    const trackIn = related.querySelector('.detail__track-in');
    r.tiles = [];
    (relatedOf ? relatedOf(index) : works.map((_, j) => j).filter((j) => j !== index)).forEach((j) => {
      const other = works[j];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'detail__tile';
      b.dataset.work = j;
      const f = frame(other.detail.images.process, '', '');
      const t = document.createElement('span');
      t.textContent = other.title;
      b.append(f, t);
      trackIn.append(b);
      r.tiles.push(b);
    });
    r.related = related;
    r.relatedText = [...related.querySelectorAll('[data-r]')];
    r.trackIn = trackIn;
    r.track = related.querySelector('.detail__track');
    r.arrows = [...related.querySelectorAll('.detail__arrow')];

    page.replaceChildren(hero, r.wide, process, related);
    strip = 0;
    fitTitle(hero);
    el.setAttribute('aria-label', w.title);
    r.frames = [r.main, ...r.side, r.wide, r.processImage, ...r.tiles.map((b) => b.firstElementChild)];
    return r;
  }

  // A long name must not run under the big photo: it gets smaller until it fits its column (never below half).
  function fitTitle(hero) {
    const t = hero.querySelector('.detail__title');
    if (!t) return;
    t.style.fontSize = '';
    t.style.whiteSpace = '';
    if (getComputedStyle(t).whiteSpace !== 'nowrap') return;             // (on phones the name just wraps)
    const room = t.parentElement.clientWidth - 36;
    const need = t.scrollWidth;
    if (room <= 0 || need <= room) return;
    const k = room / need;
    if (k < 0.5) t.style.whiteSpace = 'normal';
    t.style.fontSize = `calc(var(--u) * ${(70.8 * Math.max(0.5, k)).toFixed(1)})`;
  }

  window.addEventListener('resize', () => {                              // e.g. a phone turned sideways
    const hero = page.querySelector('.detail__title')?.closest('section, div');
    if (hero && el.isConnected) fitTitle(hero);
  });

  function imagesOf(frames) {
    return Promise.all(frames.map((f) => decodeWithRetry(f.img, f.img.getAttribute('src')).catch(() => {})));
  }

  /* ---------- the motion of the page's parts ---------- */

  const hideText = (nodes) => gsap.set(nodes, { opacity: 0, y: 26 });
  const showText = (nodes, delay = 0) => gsap.to(nodes, { opacity: 1, y: 0, duration: 0.95, ease: 'power4.out', stagger: 0.07, delay, clearProps: 'transform,opacity' });
  const hideFrame = (f) => {
    gsap.set(f, { clipPath: 'inset(100% 0% 0% 0%)' });
    gsap.set(f.img, { scale: (f.spec.zoom || 1) * 1.22 });
  };
  const showFrame = (f, delay = 0) => gsap.timeline({ delay })
    .to(f, { ...NOW_VISIBLE, duration: 1.1, ease: 'power4.out', clearProps: 'clipPath' }, 0)
    .to(f.img, { scale: f.spec.zoom || 1, duration: 1.5, ease: 'power3.out' }, 0);

  /* What is below the first screen waits, hidden, until the visitor scrolls to it. */
  function armBelowTheFold(r) {
    const groups = [
      { node: r.wide, hide: () => hideFrame(r.wide), show: () => showFrame(r.wide) },
      { node: r.processImage, hide: () => hideFrame(r.processImage), show: () => showFrame(r.processImage) },
      { node: r.processText[0], hide: () => hideText(r.processText), show: () => showText(r.processText, 0.15) },
      { node: r.relatedText[0], hide: () => hideText(r.relatedText), show: () => showText(r.relatedText) },
      { node: r.track, hide: () => r.tiles.forEach((b) => hideFrame(b.firstElementChild)), show: () => r.tiles.forEach((b, n) => showFrame(b.firstElementChild, n * 0.09)) },
    ];
    groups.forEach((g) => g.hide());
    // (watching the scroll by hand: an IntersectionObserver ignores an element whose own clip-path hides it)
    let waiting = groups;
    const check = () => {
      const edge = el.clientHeight * 0.92;
      waiting = waiting.filter((g) => {
        const r = g.node.getBoundingClientRect();
        if (r.top < edge && r.bottom > 0) { g.show(); return false; }
        return true;
      });
      if (!waiting.length) stopObserving();
    };
    el.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    observer = { disconnect: () => { el.removeEventListener('scroll', check); window.removeEventListener('resize', check); } };
    requestAnimationFrame(check);
  }

  function stopObserving() {
    if (observer) { observer.disconnect(); observer = null; }
  }

  /* ---------- the photograph that flies ---------- */

  function makeFlyer(file, rect, zoom, origin) {
    const f = document.createElement('div');
    f.className = 'detail__flyer';
    Object.assign(f.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    const img = new Image();
    img.src = dir + file;
    img.alt = '';
    img.draggable = false;
    gsap.set(img, { scale: zoom, transformOrigin: origin });
    f.append(img);
    document.body.append(f);
    flyer = { el: f, img };
    return flyer;
  }

  const rectTo = (r) => ({ left: r.left, top: r.top, width: r.width, height: r.height });

  function removeFlyer() {
    if (flyer) { flyer.el.remove(); flyer = null; }
  }

  // how the clicked photo looks in the gallery right now (a photo being pointed at is a little bigger)
  function tileLook(index) {
    const b = tileOf(index);
    const img = b.querySelector('img');
    return { rect: b.getBoundingClientRect(), zoom: parseFloat(getComputedStyle(img).scale) || 1, origin: works[index].crop?.origin || '50% 50%', file: works[index].file };
  }

  const hideTile = (b) => { if (b) b.closest('figure').style.visibility = 'hidden'; };
  const showTile = (b) => { if (b) b.closest('figure').style.visibility = ''; };

  /* ---------- open ---------- */

  async function open(index, fromTile) {
    if (isOpen || busy) return;
    busy = true;
    isOpen = true;
    current = index;
    tile = fromTile;
    const look = tileLook(index);
    refs = build(index);
    await imagesOf([refs.main, ...refs.side]);

    const slow = !reduceMotion();
    el.scrollTop = 0;
    gsap.set(el, { visibility: 'visible', opacity: 0, pointerEvents: 'auto' });
    onShow();
    document.addEventListener('keydown', onKey);
    el.focus({ preventScroll: true });

    updateArrows();
    const to = refs.main.getBoundingClientRect();
    if (slow) {
      hideText(refs.text);
      refs.side.forEach(hideFrame);
      gsap.set(bar, { opacity: 0, y: -16 });
      refs.main.style.visibility = 'hidden';
      armBelowTheFold(refs);
      const fly = makeFlyer(look.file, look.rect, look.zoom, look.origin);
      hideTile(tile);
      const mainZoom = refs.main.spec.zoom || 1;
      timeline = gsap.timeline({ onComplete: () => { timeline = null; busy = false; } });
      timeline
        .to(el, { opacity: 1, duration: OPEN.fade, ease: 'sine.inOut' }, 0)
        .to(fly.el, { ...rectTo(to), duration: OPEN.fly, ease: 'power4.inOut' }, 0)
        .to(fly.img, { scale: mainZoom, transformOrigin: refs.main.spec.origin || '50% 50%', duration: OPEN.fly, ease: 'power4.inOut' }, 0)
        .call(() => { refs.main.style.visibility = ''; removeFlyer(); }, null, OPEN.fly)
        .to(bar, { opacity: 1, y: 0, duration: 0.9, ease: 'power4.out', clearProps: 'transform,opacity' }, OPEN.headerAt)
        .add(showText(refs.text, 0), OPEN.textAt)
        .add(showFrame(refs.side[0]), OPEN.sideAt)
        .add(showFrame(refs.side[1]), OPEN.sideAt + OPEN.sideGap);
    } else {
      hideTile(tile);
      timeline = gsap.timeline({ onComplete: () => { timeline = null; busy = false; } });
      timeline.to(el, { opacity: 1, duration: 0.3 });
    }
  }

  /* ---------- close ---------- */

  function finishClose() {
    removeFlyer();
    stopObserving();
    showTile(tile);
    gsap.set(el, { visibility: 'hidden', opacity: 0, pointerEvents: 'none' });
    gsap.set(bar, { clearProps: 'transform,opacity' });
    page.replaceChildren();
    document.removeEventListener('keydown', onKey);
    const back = tile;
    tile = null;
    refs = null;
    isOpen = false;
    busy = false;
    timeline = null;
    onHide();
    if (back) back.focus({ preventScroll: true });
  }

  /* fly: the photo goes back to its place in the gallery (the normal way); otherwise the page just fades. */
  async function close({ fly = true } = {}) {
    if (!isOpen || busy) return;
    busy = true;
    stopObserving();
    const r = refs;
    let flight = fly && !reduceMotion();
    let finished;                                     // resolves when the page is gone (the caller may want to go on from there)
    const done = new Promise((resolve) => { finished = resolve; });
    const end = () => { finishClose(); finished(); };

    if (flight && el.scrollTop > 2) {                 // the photo sits at the top of the page: go back up first
      await gsap.to(el, { scrollTop: 0, duration: CLOSE.scrollTop, ease: 'power3.inOut' });
    }
    if (flight) {
      bringIntoView(r.index);
      const look = tileLook(r.index);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const onScreen = look.rect.right > 0 && look.rect.left < vw && look.rect.bottom > 0 && look.rect.top < vh;
      if (!onScreen) flight = false;
      else {
        el.style.pointerEvents = 'none';
        const from = r.main.getBoundingClientRect();
        const fl = makeFlyer(r.main.spec.file, from, r.main.spec.zoom || 1, r.main.spec.origin || '50% 50%');
        r.main.style.visibility = 'hidden';
        // the photo belongs to the work it comes back to (the page may have moved on to another work)
        if (tile !== tileOf(r.index)) { showTile(tile); tile = tileOf(r.index); }
        hideTile(tile);
        timeline = gsap.timeline({ onComplete: end });
        timeline
          .to(el, { opacity: 0, duration: CLOSE.fade, ease: 'sine.inOut' }, 0.05)
          .to(fl.el, { ...rectTo(look.rect), duration: CLOSE.fly, ease: 'power4.inOut' }, 0)
          .to(fl.img, { scale: look.zoom, transformOrigin: look.origin, duration: CLOSE.fly, ease: 'power4.inOut' }, 0);
        return done;
      }
    }
    // no flight: the page fades (the gallery already shows the photo, wherever it is)
    el.style.pointerEvents = 'none';
    bringIntoView(r.index);
    timeline = gsap.timeline({ onComplete: end });
    timeline.to(el, { opacity: 0, duration: reduceMotion() ? 0.25 : 0.6, ease: 'sine.inOut' });
    return done;
  }

  /* ---------- the page moves on to another work ---------- */

  async function swap(index) {
    if (!isOpen || busy || index === current) return;
    busy = true;
    stopObserving();
    const slow = !reduceMotion();
    await gsap.to(page, { opacity: 0, y: slow ? 14 : 0, duration: slow ? 0.4 : 0.15, ease: 'power2.in' });
    showTile(tile);
    tile = tileOf(index);
    hideTile(tile);
    current = index;
    refs = build(index);
    await imagesOf([refs.main, ...refs.side]);
    el.scrollTop = 0;
    updateArrows();
    if (slow) {
      hideText(refs.text);
      [refs.main, ...refs.side].forEach(hideFrame);
      armBelowTheFold(refs);
    }
    gsap.set(page, { opacity: 1, y: 0 });
    if (slow) {
      timeline = gsap.timeline({ onComplete: () => { timeline = null; busy = false; } });
      timeline
        .add(showFrame(refs.main), 0)
        .add(showText(refs.text, 0), 0.12)
        .add(showFrame(refs.side[0]), 0.3)
        .add(showFrame(refs.side[1]), 0.43);
    } else busy = false;
  }

  /* ---------- the related works strip ---------- */

  let strip = 0;                                       // how far the strip is moved, in px (computers; on phones the strip scrolls by hand)
  function moveStrip(dir) {
    const r = refs;
    const tileEl = r.tiles[0];
    const pitch = tileEl.getBoundingClientRect().width + parseFloat(getComputedStyle(r.trackIn).columnGap || 0);
    const max = Math.max(0, r.trackIn.scrollWidth - r.track.clientWidth);
    strip = Math.min(max, Math.max(0, strip + dir * pitch));
    gsap.to(r.trackIn, { x: -strip, duration: 0.85, ease: 'power3.inOut', overwrite: true });
    updateArrows(max);
  }

  function updateArrows(max) {
    const r = refs;
    if (max === undefined) max = Math.max(0, r.trackIn.scrollWidth - r.track.clientWidth);
    r.arrows[0].disabled = strip <= 1;
    r.arrows[1].disabled = strip >= max - 1;
  }

  /* ---------- the visitor's actions ---------- */

  el.addEventListener('click', (e) => {
    if (!isOpen) return;
    const t = e.target;
    if (t.closest('[data-back]')) { e.preventDefault(); close(); return; }
    if (t.closest('.detail__back')) { close(); return; }
    const n = t.closest('[data-nav]');
    if (n) { if (!busy) { const entry = nav[n.dataset.nav]; close({ fly: false }).then(() => onNavigate(entry)); } return; }
    const a = t.closest('.detail__arrow');
    if (a) { if (!busy) moveStrip(Number(a.dataset.dir)); return; }
    const w = t.closest('.detail__tile');
    if (w) swap(Number(w.dataset.work));
  });

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  }

  /* Instantly, without any motion (the visitor left the gallery in the middle of it). */
  function reset() {
    if (timeline) { timeline.kill(); timeline = null; }
    gsap.killTweensOf([el, page, bar]);
    if (!isOpen && !flyer) return;
    finishClose();
  }

  // every picture that belongs only to the detail pages is fetched quietly in the background
  function preload(limit = Infinity) {                  // (only the first `limit` works: with many projects the rest load when opened)
    const files = new Set();
    works.slice(0, limit).forEach((w) => {
      const im = w.detail.images;
      [im.main, ...im.side, im.wide, im.process].forEach((s) => files.add(s.file));
    });
    files.forEach((f) => { const i = new Image(); i.src = dir + f; i.decoding = 'async'; });
  }

  return {
    el,
    get isOpen() { return isOpen; },
    open, close, reset, preload,
  };
}
