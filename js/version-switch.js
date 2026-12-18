/* PRESENTATION TOOL — drives the slide switch in index.html.
   Clicking a side calls onChange(variantName) and keeps ?version=<name> in the address bar,
   so a link can open directly on one version, e.g. .../bellasite/?version=dark */

export function initVersionSwitch(root, { initial, onChange }) {
  if (!root) return;
  const buttons = [...root.querySelectorAll('[data-variant]')];

  root.style.setProperty('--count', buttons.length);

  function select(name) {
    root.dataset.active = name;
    root.style.setProperty('--index', Math.max(0, buttons.findIndex((b) => b.dataset.variant === name)));
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.variant === name)));
  }

  select(initial);

  buttons.forEach((button) => {
    button.addEventListener('click', () => {
      const name = button.dataset.variant;
      if (root.dataset.active === name) return;
      select(name);

      const url = new URL(window.location.href);
      url.searchParams.set('version', name);
      window.history.replaceState(null, '', url);

      onChange(name);
    });
  });
}
