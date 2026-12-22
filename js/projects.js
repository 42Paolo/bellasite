import { gsap } from './vendor/gsap/index.js';
import { createDetail, barMarkup } from './detail.js';
import { loadProjects, toWork, relatedOf, PROJECTS_DIR } from './catalog.js';

/* THE PROJECTS PAGE — opens from the "Projects" tile of the mosaic (with the same opening as the other
 * buttons: js/portal.js) and from the "Projects" button in the gallery's header (it then lies over the gallery).
 *
 * Every project of the shop's old website on one page, each one as big as it deserves: the most complex and
 * beautiful pieces are shown very big (size "xl"), the simple ones small ("s"). A click on a project opens its
 * detail page (js/detail.js, the same page as the gallery's photos).
 *
 * What is shown (names, sizes, order, texts, which photos) lives in assets/projects/projects.json, and the
 * photos in assets/projects/<project>/ , so it can be changed without touching this file.
 * Layout: css/projects.css.
 */

const ICON = 'assets/brand/vase-icon.png';        // the vase of the brand logo

// The header buttons are the same as on the gallery's detail page; here they only take you back to the top (placeholders).
const NAV = ['Ceramics', 'Vases', 'Sculpture', 'Collections', 'Studio', 'About'].map((label) => ({ label }));

export function initProjects(portal) {
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let el = null;            // the page (built the first time it is needed)
  let detail = null;
  const tiles = [];         // { fig, btn, img }
  let built = null;
  let isOpen = false;
  let mode = null;          // 'door' (opened by the mosaic's tile) | 'over' (laid over the gallery)
  let busy = false;
  let waiting = [];         // tiles not yet shown (they come in as the visitor scrolls to them)

  /* ---------- building ---------- */

  function ensureBuilt() {
    if (!built) {
      built = (async () => {
        const projects = await loadProjects();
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
        const grid = el.querySelector('.projects__grid');
        projects.forEach((p, n) => {
          const fig = document.createElement('figure');
          fig.className = `projects__tile projects__tile--${p.size}`;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'projects__open';
          btn.setAttribute('aria-label', p.name);
          const img = new Image();
          img.src = `${PROJECTS_DIR}${p.slug}/thumb.webp`;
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
          dir: PROJECTS_DIR,
          works,
          nav: NAV,
          icon: ICON,
          reduceMotion,
          related: relatedOf(works.length),
          tileOf: (i) => tiles[i].btn,
          bringIntoView: (i) => {                        // instantly, if the tile is not on screen
            const r = tiles[i].btn.getBoundingClientRect();
            const cy = (r.top + r.bottom) / 2;
            if (cy > 0 && cy < window.innerHeight) return;
            el.scrollTop += cy - window.innerHeight / 2;
          },
          onShow: () => { el.inert = true; },
          onHide: () => { el.inert = false; el.focus({ preventScroll: true }); },
          onNavigate: toTop,
        });
        document.body.append(detail.el);

        el.addEventListener('click', (e) => {
          if (!isOpen || e.target.closest('.projects__open')) return;
          if (e.target.closest('[data-back]') || e.target.closest('.detail__back')) { e.preventDefault(); requestClose(); return; }
          if (e.target.closest('[data-nav]') && !busy) toTop();
        });
      })();
      built.catch((err) => { built = null; console.warn('[projects] could not be loaded:', err); });
    }
    return built;
  }

  const toTop = () => gsap.to(el, { scrollTop: 0, duration: 0.9, ease: 'power3.inOut' });

  /* ---------- motion ---------- */

  const head = () => [...el.querySelectorAll('.projects__head [data-r]')];
  const bar = () => el.querySelector('.detail__bar');
  const hideText = (nodes) => gsap.set(nodes, { opacity: 0, y: 26 });
  const showText = (nodes) => gsap.to(nodes, { opacity: 1, y: 0, duration: 0.95, ease: 'power4.out', stagger: 0.07, clearProps: 'transform,opacity' });
  const caption = (t) => t.fig.querySelector('figcaption');

  const hideTile = (t) => {
    gsap.set(t.btn, { clipPath: 'inset(100% 0% 0% 0%)' });
    gsap.set(t.img, { scale: 1.22 });
    gsap.set(caption(t), { opacity: 0 });
  };
  const showTile = (t, delay) => {
    gsap.timeline({ delay })
      .to(t.btn, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.1, ease: 'power4.out', clearProps: 'clipPath' }, 0)
      .to(t.img, { scale: 1, duration: 1.5, ease: 'power3.out', clearProps: 'transform' }, 0)
      .to(caption(t), { opacity: 1, duration: 0.8, ease: 'power2.out', clearProps: 'opacity' }, 0.45);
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

  function stopReveal() {
    el.removeEventListener('scroll', check);
    waiting = [];
  }

  /* ---------- the page, as the portal and the gallery's nav use it ---------- */

  function prepare() {
    isOpen = true;
    el.scrollTop = 0;
    gsap.set(el, { visibility: 'visible', opacity: 0.01, pointerEvents: 'none' });
    if (!reduceMotion()) {
      hideText(head());
      gsap.set(bar(), { opacity: 0, y: -16 });
      waiting = tiles.slice();
      waiting.forEach(hideTile);
      el.addEventListener('scroll', check, { passive: true });
    }
  }

  function playIn(tl, at, fast) {
    if (fast || reduceMotion()) return;
    tl.to(bar(), { opacity: 1, y: 0, duration: 0.9, ease: 'power4.out', clearProps: 'transform,opacity' }, at + 0.7);
    tl.add(() => showText(head()), at);
    tl.call(check, null, at + 0.5);
  }

  function opened() {
    busy = false;
    gsap.set(el, { pointerEvents: 'auto' });
    document.addEventListener('keydown', onKey);
    el.focus({ preventScroll: true });
  }

  function closeStart() {
    document.removeEventListener('keydown', onKey);
    gsap.set(el, { pointerEvents: 'none' });
    isOpen = false;
  }

  function cleanup() {
    stopReveal();
    gsap.set(el, { visibility: 'hidden', opacity: 0, pointerEvents: 'none' });
    tiles.forEach((t) => gsap.set([t.btn, t.img, caption(t)], { clearProps: 'clipPath,transform,opacity' }));
    gsap.set([bar(), ...head()], { clearProps: 'transform,opacity' });
    isOpen = false;
    busy = false;
    mode = null;
  }

  // laid over the open gallery (its "Projects" button): its own fade
  async function openOver() {
    if (isOpen || busy) return;
    busy = true;
    try { await ensureBuilt(); } catch (err) { busy = false; return; }
    mode = 'over';
    portal.setOverlay(true);
    prepare();
    const tl = gsap.timeline({ onComplete: opened });
    tl.to(el, { opacity: 1, duration: reduceMotion() ? 0.3 : 0.7, ease: 'sine.inOut' }, 0);
    playIn(tl, 0.45);
  }

  function closeOver() {
    if (busy || !isOpen) return;
    busy = true;
    closeStart();
    gsap.to(el, {
      opacity: 0, duration: reduceMotion() ? 0.25 : 0.6, ease: 'sine.inOut',
      onComplete: () => { cleanup(); portal.setOverlay(false); },
    });
  }

  function requestClose() {
    if (detail && detail.isOpen) return;
    if (mode === 'over') closeOver();
    else portal.closePage();                          // opened by the mosaic: back to the mosaic
  }

  function onKey(e) {
    if (e.key !== 'Escape' || !isOpen || detail.isOpen) return;
    e.preventDefault();
    requestClose();
  }

  portal.registerPage('projects', {
    get el() { return el; },
    load: ensureBuilt,
    prepare() { mode = 'door'; busy = true; prepare(); },
    playIn,
    opened,
    closeStart,
    cleanup,
    openOver,
  });
}
