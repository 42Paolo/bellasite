/* THE CATALOGUE — the 53 projects of the old shop (assets/projects/projects.json).
 *
 * Two pages show them:
 *   - the Ceramics gallery (js/portal.js): the infinite-scroll layout. Where each project sits is worked out
 *     here from its place in the list and its size, so nothing needs to be positioned by hand;
 *   - the Projects page (js/projects.js): the grid.
 * Both open the same detail page (js/detail.js), built by toWork().
 */

export const PROJECTS_DATA = 'assets/projects/projects.json';
export const PROJECTS_DIR = 'assets/projects/';

export async function fetchJson(url, tries = 3) {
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

export const loadProjects = () => fetchJson(PROJECTS_DATA).then((d) => d.projects);

/* The detail page of a project, built from its list of photos: the first is the big one, the next ones fill
 * the side photos, the long strip and the picture beside "The Process"; if there are fewer, close-ups of the
 * same photos fill the gaps. */
export function toWork(p) {
  const ph = p.photos.map((f) => `${p.slug}/${f}`);
  const L = ph.length;
  const at = (file, zoom = 1, origin = '50% 50%') => ({ file, zoom, origin });
  const second = ph[L > 1 ? 1 : 0];
  return {
    title: p.name,
    alt: p.name,
    file: `${p.slug}/thumb.webp`,                 // what flies out of the grid / gallery (already loaded there)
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

/* "Related Works" of a project: the next ones in the list. */
export const RELATED = 8;
export const relatedOf = (total) => (i) => Array.from({ length: Math.min(RELATED, total - 1) }, (_, k) => (i + 1 + k) % total);

/* ---------- the Ceramics gallery layout ----------
 * Same format as assets/gallery/gallery.json (see its _help): x = centre, % of the screen width; y = centre,
 * in screen heights x 100; w = width in % of the screen width; depth = how fast it moves against the page.
 *
 * Projects are laid out like bricks in 3 columns (2 on phones): each goes to the column that is free
 * first, so the page never has holes. The size of the project (xl / l / m / s) sets its width: the
 * complex, beautiful pieces come out big, the simple ones small. The list's order is the order of the page. */

const FRAME = 0.8;                                    // every picture is shown in a frame 4 : 5
const WIDE = { cols: [19, 50, 81], tops: [34, 14, 24], gap: 11, aspect: 1.72, w: { xl: 26, l: 21, m: 16, s: 11 }, jitter: { xl: 1, l: 2, m: 2.5, s: 3 } };
const TALL = { cols: [27, 73], tops: [26, 34], gap: 9, aspect: 0.5, w: { xl: 84, l: 41, m: 37, s: 29 }, jitter: { xl: 0, l: 1.5, m: 2.5, s: 3 } };
const CAPTION = 4.5;                                  // space the caption takes under a picture (screen heights x 100)
const DEPTHS = [1, 0.96, 1.04, 0.98, 1.05, 0.95];     // a little parallax between neighbours, not enough to make them touch
const SHARD_PERIOD = 305;                             // the loop of the shards in gallery.json (they are repeated along the page)

function bricks(projects, cfg, canSpan) {
  const tops = cfg.tops.slice();
  const bottoms = tops.slice();
  const out = [];
  projects.forEach((p, n) => {
    const w = cfg.w[p.size] || cfg.w.m;
    const h = (w * cfg.aspect) / FRAME;
    const j = cfg.jitter[p.size] ?? 2;
    const wobble = ((n * 37) % 11) / 10 - 0.5;        // -0.5 .. 0.5, always the same for the same place in the list
    let col;
    let x;
    let top;
    if (canSpan && w > 60) {                          // a full-width picture (phones): below everything
      top = Math.max(...bottoms);
      x = 50;
      bottoms.fill(top + h + CAPTION + cfg.gap);
    } else {
      col = n === 0 ? 1 % cfg.cols.length : bottoms.indexOf(Math.min(...bottoms));
      top = bottoms[col];
      x = cfg.cols[col] + wobble * 2 * j;
      bottoms[col] = top + h + CAPTION + cfg.gap;
    }
    out.push({ x: +x.toFixed(1), y: +(top + h / 2).toFixed(1), w, depth: DEPTHS[n % DEPTHS.length] });
  });
  const loop = Math.ceil(Math.max(...bottoms.map((b, c) => b - tops[c])));
  return { out, loop };
}

export function ceramicsGallery(projects, shards) {
  const wide = bricks(projects, WIDE, false);
  const tall = bricks(projects, TALL, true);

  // The shards of the mosaic are repeated along the whole page (alternately mirrored, and with the pictures
  // shuffled a little) so there are always some floating by.
  const rounds = Math.max(1, Math.round(wide.loop / SHARD_PERIOD));
  const pw = wide.loop / rounds;
  const pt = tall.loop / rounds;
  const floating = [];
  for (let k = 0; k < rounds; k++) {
    shards.forEach((s, i) => {
      const x = k % 2 ? 100 - s.x : s.x;
      floating.push({
        file: shards[(i + k * 5) % shards.length].file,
        x, y: +((s.y / SHARD_PERIOD) * pw + k * pw).toFixed(1), w: s.w, depth: s.depth, blur: s.blur,
        tall: [x < 50 ? 8 : 92, +((s.y / SHARD_PERIOD) * pt + k * pt).toFixed(1), +(s.w * 1.3).toFixed(1)],
      });
    });
  }

  const works = projects.map((p, n) => ({
    ...toWork(p),
    wide: [wide.out[n].x, wide.out[n].y, wide.out[n].w, wide.out[n].depth],
    tall: [tall.out[n].x, tall.out[n].y, tall.out[n].w],
    crop: { ratio: FRAME, zoom: 1, origin: '50% 50%' },
  }));

  return { loop: { wide: wide.loop, tall: tall.loop }, works, shards: floating };
}
