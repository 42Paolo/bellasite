import { gsap } from './vendor/gsap/index.js';
import { createDetail, barMarkup } from './detail.js';

/* THE PROJECTS PAGE — opens from the "Projects" tile of the mosaic.
 *
 * Every project of the shop's old website, on one page, each one as big as it deserves: the most complex and
 * beautiful pieces are shown very big (size "xl"), the simple ones small ("s"). A click on a project opens its
 * detail page (js/detail.js, the same page as the gallery's photos).
 *
 * What is shown (names, sizes, order, texts, which photos) lives in assets/projects/projects.json, and the
 * photos in assets/projects/<project>/ , so it can be changed without touching this file.
 * Layout: css/projects.css.
 */

const DATA = 'assets/projects/projects.json';
const DIR = 'assets/projects/';
const ICON = 'assets/brand/vase-icon.png';        // the vase of the brand logo
const RELATED = 8;                                 // how many other projects "Related Works" shows

// The header buttons are the same as on the gallery's detail page; here they only take you back to the top (placeholders).
const NAV = ['Ceramics', 'Vases', 'Sculpture', 'Collections', 'Studio', 'About'].map((label) => ({ label }));

async function fetchJson(url, tries = 3) {
  let last;
  for (let n = 0; n < tries; n++) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
      last = new Error(`Cannot load ${url} (${res.status})`);
    } catch (err) { last = err; }
    await new Promise((r) => setTimeout(r, 300 * (n + 1)));
  }
  throw last;
}

/* The detail page of a project, built from its list of photos: the first is the big one, the next ones fill
 * the side photos, the long strip and the picture beside "The Process"; if there are fewer, close-ups of the
 * same photos fill the gaps. */
function toWork(p) {
  const ph = p.photos.map((f) => `${p.slug}/${f}`);
  const L = ph.length;
  const at = (file, zoom = 1, origin = '50% 50%') => ({ file, zoom, origin });
  const second = ph[L > 1 ? 1 : 0];
  return {
    title: p.name,
    alt: p.name,
    file: `${p.slug}/thumb.webp`,                 // what flies out of the grid (already loaded there)
    detail: {
      year: 'Isabella',
      tagline: p.tagline,
      facts: p.facts,
      process: { title: 'The Process', text: p.process },
      images: {
        main: at(ph[0]),
        side: [L > 1 ? at(ph[1]) : at(ph[0], 2, '38% 36%'), L > 2 ? at(ph[2]) : at(ph[L > 1 ? 1 : 0], 2.1, '62% 66%')],
        wide: L > 3 ? at(ph[3], 1.15, '50% 55%') : at(second, 1.3, '50% 56%'),
        process: L > 4 ? at(ph[4]) : at(second, 1, '50% 55%'),
      },
    },
  };
}

export function initProjects(hero, main) {
  const root = document.documentElement;
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let el = null;            // the page (built the first time it is opened)
  let page = null;
  let detail = null;
  let data = null;
  let tiles = [];           // { fig, btn, img }
  let built = null;
  let isOpen = false;
  let busy = false;
  let opener = null;
  let timeline = null;
  let waiting = [];         // tiles not yet shown (they come in as the visitor scrolls to them)

  /* ---------- building ---------- */

  function ensureBuilt() {
    if (!built) {
      built = (async () => {
        data = await fetchJson(DATA);
        const projects = data.projects;
        el = document.createElement('div');
        el.className = 'projects';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-modal', 'true');
        el.setAttribute('aria-label', 'Projects');
        el.tabIndex = -1;
        el.innerHTML = `${barMarkup(NAV, ICON)}
          <main class="projects__page">
            <header class="projects__head">
              <p class="projects__count" data-r>(${projects.length} pieces)</p>
              <h2 class="projects__title" data-r>Projects</h2>
            </header>
            <div class="projects__grid"></div>
          </main>`;
        page = el.querySelector('.projects__page');
        const grid = el.querySelector('.projects__grid');
        projects.forEach((p, n) => {
          const fig = document.createElement('figure');
          fig.className = `projects__tile projects__tile--${p.size}`;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'projects__open';
          btn.setAttribute('aria-label', p.name);
          const img = new Image();
          img.src = `${DIR}${p.slug}/thumb.webp`;
          img.alt = '';
          img.loading = 'lazy';
          img.decoding = 'async';
          img.draggable = false;
          btn.append(img);
          const cap = document.createElement('figcaption');
          cap.textContent = p.name;
          fig.append(btn, cap);
          grid.append(fig);
          btn.addEventListener('click', () => detail.open(n, btn));
          tiles.push({ fig, btn, img });
        });
        document.body.append(el);

        const works = projects.map(toWork);
        detail = createDetail({
          dir: DIR,
          works,
          nav: NAV,
          icon: ICON,
          reduceMotion,
          related: (i) => Array.from({ length: Math.min(RELATED, works.length - 1) }, (_, k) => (i + 1 + k) % works.length),
          tileOf: (i) => tiles[i].btn,
          bringIntoView: (i) => {                        // instantly, if the tile is not on screen
            const r = tiles[i].btn.getBoundingClientRect();
            const cy = (r.top + r.bottom) / 2;
            if (cy > 0 && cy < window.innerHeight) return;
            el.scrollTop += cy - window.innerHeight / 2;
          },
          onShow: () => { el.inert = true; },
          onHide: () => { el.inert = false; el.focus({ preventScroll: true }); },
          onNavigate: () => gsap.to(el, { scrollTop: 0, duration: 0.9, ease: 'power3.inOut' }),
        });
        document.body.append(detail.el);

        el.addEventListener('click', (e) => {
          if (!isOpen || e.target.closest('.projects__open')) return;
          if (e.target.closest('[data-back]') || e.target.closest('.detail__back')) { e.preventDefault(); close(); return; }
          if (e.target.closest('[data-nav]') && !busy) gsap.to(el, { scrollTop: 0, duration: 0.9, ease: 'power3.inOut' });
        });
      })();
      built.catch((err) => { built = null; console.warn('[projects] could not be loaded:', err); });
    }
    return built;
  }

  /* ---------- motion ---------- */

  const hideText = (nodes) => gsap.set(nodes, { opacity: 0, y: 26 });
  const showText = (nodes, delay = 0) => gsap.to(nodes, { opacity: 1, y: 0, duration: 0.95, ease: 'power4.out', stagger: 0.07, delay, clearProps: 'transform,opacity' });

  const hideTile = (t) => {
    gsap.set(t.btn, { clipPath: 'inset(100% 0% 0% 0%)' });
    gsap.set(t.img, { scale: 1.22 });
    gsap.set(t.fig.querySelector('figcaption'), { opacity: 0 });
  };
  const showTile = (t, delay) => {
    gsap.timeline({ delay })
      .to(t.btn, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.1, ease: 'power4.out', clearProps: 'clipPath' }, 0)
      .to(t.img, { scale: 1, duration: 1.5, ease: 'power3.out', clearProps: 'transform' }, 0)
      .to(t.fig.querySelector('figcaption'), { opacity: 1, duration: 0.8, ease: 'power2.out', clearProps: 'opacity' }, 0.45);
  };

  // tiles come in as they are scrolled to (watched by hand: see the note in js/detail.js)
  function check() {
    const edge = el.clientHeight * 0.94;
    let n = 0;
    waiting = waiting.filter((t) => {
      const r = t.fig.getBoundingClientRect();
      if (r.top < edge && r.bottom > 0) { showTile(t, n++ * 0.07); return false; }
      return true;
    });
    if (!waiting.length) el.removeEventListener('scroll', check);
  }

  function arm() {
    if (reduceMotion()) return;
    waiting = tiles.slice();
    waiting.forEach(hideTile);
    el.addEventListener('scroll', check, { passive: true });
  }

  /* ---------- open / close ---------- */

  async function open(from) {
    if (isOpen || busy) return;
    busy = true;
    isOpen = true;
    opener = from;
    try { await ensureBuilt(); } catch (err) { isOpen = false; busy = false; return; }
    const slow = !reduceMotion();
    main.inert = true;
    root.classList.add('is-projects-open');
    el.scrollTop = 0;
    gsap.set(el, { visibility: 'visible', opacity: 0, pointerEvents: 'auto' });
    const bar = el.querySelector('.detail__bar');
    const head = [...el.querySelectorAll('.projects__head [data-r]')];
    document.addEventListener('keydown', onKey);
    el.focus({ preventScroll: true });
    if (slow) {
      hideText(head);
      gsap.set(bar, { opacity: 0, y: -16 });
      arm();
    }
    timeline = gsap.timeline({ onComplete: () => { timeline = null; busy = false; } });
    timeline.to(el, { opacity: 1, duration: slow ? 0.7 : 0.3, ease: 'sine.inOut' }, 0);
    if (slow) {
      timeline
        .to(bar, { opacity: 1, y: 0, duration: 0.9, ease: 'power4.out', clearProps: 'transform,opacity' }, 0.4)
        .add(showText(head), 0.45)
        .call(check, null, 0.55);
    }
  }

  function finish() {
    el.removeEventListener('scroll', check);
    gsap.set(el, { visibility: 'hidden', opacity: 0, pointerEvents: 'none' });
    tiles.forEach((t) => { gsap.set([t.btn, t.img, t.fig.querySelector('figcaption')], { clearProps: 'clipPath,transform,opacity' }); });
    waiting = [];
    main.inert = false;
    root.classList.remove('is-projects-open');
    document.removeEventListener('keydown', onKey);
    isOpen = false;
    busy = false;
    timeline = null;
    if (opener) opener.focus({ preventScroll: true });
  }

  function close() {
    if (!isOpen || busy || detail.isOpen) return;
    busy = true;
    timeline = gsap.timeline({ onComplete: finish });
    timeline.to(el, { opacity: 0, duration: reduceMotion() ? 0.25 : 0.7, ease: 'sine.inOut' });
  }

  function onKey(e) {
    if (e.key !== 'Escape' || !isOpen || detail.isOpen) return;
    e.preventDefault();
    close();
  }

  /* The "Projects" tile of the mosaic (its link is #projects). */
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href="#projects"]');
    if (!a || !hero.contains(a)) return;
    e.preventDefault();
    if (hero.classList.contains('is-portal-busy')) return;
    open(a);
  }, true);
}
