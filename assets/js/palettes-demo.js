// Palette switcher of the theme demos (layouts/_partials/palettes/).
// Loaded in <head>: applies the palette chosen earlier before the first
// paint, then wires the <select> once the page is parsed.
(() => {
  const root = document.documentElement;
  const key = 'hugolify-palette';

  const read = () => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };

  const write = value => {
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch {
      // Storage blocked: the choice lasts for this page only
    }
  };

  const apply = value => {
    if (value) root.dataset.palette = value;
    else delete root.dataset.palette;
  };

  apply(read());

  // The text colour of the ground under the switcher: the first element
  // under its centre, the switcher aside, that paints a background. A block
  // or a hero sets the text colour of its own ground, so its computed color
  // reads on it.
  const follow = switcher => {
    const box = switcher.getBoundingClientRect();
    const under = document
      .elementsFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      .find(el => !switcher.contains(el));
    let el = under;
    while (el && el !== root) {
      const style = getComputedStyle(el);
      if (style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent') break;
      el = el.parentElement;
    }
    switcher.style.setProperty('--palette-switcher-color', getComputedStyle(el ?? document.body).color);
  };

  document.addEventListener('DOMContentLoaded', () => {
    const select = document.getElementById('palette-switcher');
    if (!select) return;

    const switcher = select.closest('.palette-switcher');
    let pending = false;
    const update = () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        follow(switcher);
      });
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    const fallback = select.dataset.default;
    const known = [...select.options].some(option => option.value === root.dataset.palette);
    if (!known) apply(null);
    select.value = root.dataset.palette || fallback;
    select.addEventListener('change', () => {
      // The site's own palette is already in main.css: no attribute for it
      const value = select.value === fallback ? null : select.value;
      apply(value);
      write(value);
      update();
    });
  });
})();
