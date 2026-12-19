// Build the palettes: assets/tokens/palettes/<slug>.json → CSS.
//
// For each palette:
//   1. the scales (50 to 950) are completed around the colours given
//      (a coolors palette pins a few steps, the others are computed in OKLCH)
//   2. the semantic colour tokens of the design system are mapped on them,
//      from the roles (brand, accent, neutral, dark, light, highlight) plus the
//      overrides of the palette
//   3. the contrast of every text / background pair the themes use is
//      checked: one failure stops the build
//   4. assets/css/tokens/palettes/<slug>.css is written (:root), and every
//      palette goes into assets/css/palettes-demo.css (:root[data-palette])
//
// No dependency but @uncinq/design-tokens, for the primitives a palette may
// borrow (gray, yellow…). Run: npm run build

import fs from 'node:fs';
import path from 'node:path';

const SRC = 'assets/tokens/palettes';
const OUT = 'assets/css/tokens/palettes';
const DEMO = 'assets/css/palettes-demo.css';
const DOC = 'PALETTES.md';

const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

// Reference lightness of each step (OKLCH L, %): a generated step follows it,
// shifted to meet the pinned steps around it. The curve of the stone and
// forest scales, checked on every block of the theme 7 demo: a 600 dark
// enough for white text on a neutral block, card veil included.
const STD_L = {
  50: 97.6,
  100: 95,
  200: 90.5,
  300: 82,
  400: 70,
  500: 58,
  600: 47.5,
  700: 38,
  800: 31,
  900: 26.5,
  950: 21.5
};

// -------------------------------------------------------
// Colour maths (OKLCH ↔ sRGB, WCAG contrast)
// -------------------------------------------------------

const toLinear = (c) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

function hexToOklch(hex) {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) =>
    toLinear(parseInt(h.slice(i, i + 2), 16) / 255)
  );
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    l: L * 100,
    c: Math.hypot(A, B),
    h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360
  };
}

// Linear sRGB of an OKLCH colour, unclamped
function oklchToLinearRgb({ l, c, h }) {
  const L = l / 100;
  const A = c * Math.cos((h * Math.PI) / 180);
  const B = c * Math.sin((h * Math.PI) / 180);
  const l_ = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m_ = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s_ = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_
  ];
}

const inGamut = (col) =>
  oklchToLinearRgb(col).every((v) => v >= -0.0001 && v <= 1.0001);

// Lower the chroma until the colour fits sRGB (same lightness and hue)
function toGamut(col) {
  if (inGamut(col)) return col;
  let lo = 0;
  let hi = col.c;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut({ ...col, c: mid })) lo = mid;
    else hi = mid;
  }
  return { ...col, c: lo };
}

const luminance = (col) => {
  const [r, g, b] = oklchToLinearRgb(col).map((v) =>
    Math.min(1, Math.max(0, v))
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

function parseColor(value) {
  if (/^#[0-9a-f]{6}$/i.test(value))
    return { ...hexToOklch(value), hex: value.toLowerCase() };
  const m = /^oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)$/i.exec(value);
  if (m) return { l: +m[1], c: +m[2], h: +m[3] };
  throw new Error(`Unreadable colour: ${value} (use #rrggbb or oklch(L% C H))`);
}

const cssColor = (col) =>
  col.hex ??
  `oklch(${col.l.toFixed(1)}% ${+col.c.toFixed(3)} ${+col.h.toFixed(1)})`;

// -------------------------------------------------------
// Scales
// -------------------------------------------------------

// Chroma envelope: tints and shades carry less chroma than the middle steps
const envelope = (l) => Math.max(Math.sin((Math.PI * l) / 100), 0.05);

const lerp = (a, b, t) => a + (b - a) * t;

function lerpHue(a, b, t) {
  const d = ((b - a + 540) % 360) - 180;
  return (a + d * t + 360) % 360;
}

// A scale is either a hue and a peak chroma ({ hue, chroma }), or some steps
// pinned ({ "200": "#fcb9b2", "600": "#b23a48" }): every missing step is
// computed between and beyond them.
function buildScale(name, spec) {
  if (spec.hue !== undefined) {
    return Object.fromEntries(
      STEPS.map((s) => {
        const l = STD_L[s];
        return [
          s,
          toGamut({ l, c: (spec.chroma ?? 0) * envelope(l), h: spec.hue })
        ];
      })
    );
  }

  const pinned = STEPS.filter((s) => spec[s] !== undefined).map((s) => ({
    step: s,
    i: STEPS.indexOf(s),
    col: parseColor(spec[s])
  }));
  if (!pinned.length) throw new Error(`Scale ${name}: no step and no hue`);
  pinned.forEach((p) => {
    p.dl = p.col.l - STD_L[p.step];
    p.rc = p.col.c / envelope(p.col.l);
  });

  // The hue of an almost grey colour says little: take it from a stronger
  // pinned step when there is one
  const strongest = pinned.reduce((a, b) => (b.col.c > a.col.c ? b : a));
  const hueOf = (p) =>
    p.col.c < 0.015 && strongest.col.c >= 0.015 ? strongest.col.h : p.col.h;

  const scale = {};
  STEPS.forEach((s, i) => {
    const pin = pinned.find((p) => p.i === i);
    if (pin) {
      scale[s] = pin.col;
      return;
    }
    const before = [...pinned].reverse().find((p) => p.i < i);
    const after = pinned.find((p) => p.i > i);
    let dl;
    let rc;
    let h;
    if (before && after) {
      const t = (i - before.i) / (after.i - before.i);
      dl = lerp(before.dl, after.dl, t);
      rc = lerp(before.rc, after.rc, t);
      h = lerpHue(hueOf(before), hueOf(after), t);
    } else {
      // Beyond the last pinned step the shift fades out towards the end
      const p = before ?? after;
      const end = before ? STEPS.length - 1 : 0;
      dl = p.dl * (1 - Math.abs(i - p.i) / (Math.abs(end - p.i) + 1));
      rc = p.rc;
      h = hueOf(p);
    }
    const l = STD_L[s] + dl;
    // Beyond the pinned steps the chroma follows the envelope, but never
    // grows past 1.5 times the nearest pinned colour: a pale tint given alone
    // (a cream, a linen) must not turn into a saturated mid tone
    const nearest = before && after ? null : (before ?? after);
    const cap = nearest ? nearest.col.c * 1.5 : 0.37;
    scale[s] = toGamut({ l, c: Math.min(rc * envelope(l), cap, 0.37), h });
  });

  // Keep the steps in order: each one at least 1.5 point darker than the
  // previous, the pinned ones untouched
  for (let i = 1; i < STEPS.length; i++) {
    const prev = scale[STEPS[i - 1]];
    const cur = scale[STEPS[i]];
    if (!cur.hex && cur.l > prev.l - 1.5)
      scale[STEPS[i]] = toGamut({ ...cur, l: prev.l - 1.5 });
  }
  for (let i = STEPS.length - 2; i >= 0; i--) {
    const next = scale[STEPS[i + 1]];
    const cur = scale[STEPS[i]];
    if (!cur.hex && cur.l < next.l + 1.5)
      scale[STEPS[i]] = toGamut({ ...cur, l: next.l + 1.5 });
  }
  return scale;
}

// -------------------------------------------------------
// Design system primitives a palette may borrow (gray.100, yellow.100…)
// -------------------------------------------------------

const dsColors = (() => {
  const file =
    './node_modules/@uncinq/design-tokens/tokens/primitive/color.json';
  if (!fs.existsSync(file))
    throw new Error('Missing @uncinq/design-tokens: run npm install first.');
  const toCol = (v) => ({
    l: v.components[0] * 100,
    c: v.components[1],
    h: v.components[2]
  });
  const json = JSON.parse(fs.readFileSync(file, 'utf8')).color;
  const out = {};
  for (const [name, node] of Object.entries(json)) {
    if (node.$value) out[name] = toCol(node.$value);
    else
      for (const [step, t] of Object.entries(node))
        out[`${name}.${step}`] = toCol(t.$value);
  }
  return out;
})();

// -------------------------------------------------------
// Semantic tokens: the contract every palette fulfils
// -------------------------------------------------------

// The step the accent sits on when it shares the brand scale: the brand colour
// must differ from it.
function accentStep(src) {
  const [scale, step] = (src.tokens?.['accent.default'] ?? '').split('.');
  return scale === src.roles.accent ? +step : 600;
}

// The step of the brand scale for the brand colour: among the colours the
// palette pins on that scale (a coolors hex), the lightest one that carries
// white text at 4.5 and is not the accent's own colour; 700 when none does.
function brandStepOf(src) {
  const pins = Object.entries(src.scales?.[src.roles?.brand] ?? {})
    .filter(
      ([step, v]) =>
        typeof v === 'string' &&
        /^#[0-9a-f]{6}$/i.test(v) &&
        STEPS.includes(+step)
    )
    .map(([step, v]) => ({
      step: +step,
      ratio: contrast(parseColor(v), dsColors.white)
    }))
    .filter(
      (p) =>
        p.ratio >= 4.5 &&
        !(src.roles.accent === src.roles.brand && p.step === accentStep(src))
    )
    .sort((a, b) => a.ratio - b.ratio);
  return pins.length ? pins[0].step : 700;
}

// Default mapping from the roles: B brand, A accent, N neutral, D dark,
// L light, H highlight. A palette overrides any of them in "tokens".
//
// brandStep is the step of the brand scale the brand colour sits on, see
// brandStepOf(): the colour of the source palette itself when it can carry
// white text, 700 otherwise. The dark colour is the 900 step, or 950 when the
// brand already sits on 900 or more, so it is always darker than the brand.
const defaults = (
  { brand: B, accent: A, neutral: N, dark: D, light: L, highlight: H },
  brandStep = 700
) => {
  const darker = (step, n) =>
    STEPS[Math.min(STEPS.indexOf(step) + n, STEPS.length - 1)];
  const darkStep = D === B && brandStep >= 900 ? 950 : 900;
  return {
    'accent.default': `${A}.600`,
    'accent.hover': `${A}.700`,
    'accent.muted': `${A}.100`,
    'accent.strong': `${A}.800`,
    'accent.onDark': `${A}.200`,
    'accent.onLight': `${A}.700`,
    'background.default': `${N}.50`,
    'background.muted': `${N}.100`,
    'background.mutedHover': `${N}.200`,
    'background.surface': 'white',
    'background.media': `${N}.200`,
    'background.disabled': `${N}.100`,
    'border.default': `${N}.200`,
    'border.onMuted': `${N}.300`,
    'border.hover': `${N}.500`,
    'border.hoverOnMuted': `${N}.600`,
    'border.control': `${N}.500`,
    'brand.default': `${B}.${brandStep}`,
    'brand.hover': `${B}.${darker(brandStep, 1)}`,
    'brand.muted': `${B}.100`,
    'brand.strong': `${B}.${brandStep >= 900 ? 950 : 900}`,
    'dark.default': `${D}.${darkStep}`,
    'dark.hover': `${D}.${darkStep === 950 ? 900 : 950}`,
    'dark.muted': `${D}.${darkStep === 950 ? 900 : 800}`,
    'dark.strong': `${D}.950`,
    focus: `${A}.600`,
    heading: `${N}.950`,
    'highlight.default': `${H}.200`,
    'highlight.hover': `${H}.300`,
    'highlight.muted': `${H}.100`,
    'highlight.strong': `${H}.800`,
    'light.default': `${L}.100`,
    'light.hover': `${L}.200`,
    'light.muted': `${L}.100`,
    'light.strong': `${L}.700`,
    'neutral.default': `${N}.600`,
    'neutral.hover': `${N}.700`,
    'neutral.muted': `${N}.200`,
    'neutral.strong': `${N}.800`,
    onAccent: 'white',
    onBrand: 'white',
    onDark: 'white',
    onDarkSoft: `${D}.100`,
    onDarkMuted: `${D}.200`,
    onHighlight: `${N}.950`,
    onLight: `${N}.950`,
    onMuted: `${N}.950`,
    onNeutral: 'white',
    'text.default': `${N}.950`,
    'text.hover': `${N}.700`,
    'text.muted': `${N}.600`,
    'text.disabled': `${N}.400`
  };
};

// Text / background pairs to check: [foreground, background, minimum]
const CHECKS = [
  ['text.default', 'background.default', 4.5],
  ['text.default', 'background.muted', 4.5],
  ['text.muted', 'background.default', 4.5],
  ['text.muted', 'background.muted', 4.5],
  ['text.muted', 'background.surface', 4.5],
  ['accent.default', 'background.default', 4.5],
  ['accent.default', 'background.muted', 4.5],
  ['accent.default', 'background.surface', 4.5],
  ['onAccent', 'accent.default', 4.5],
  ['onAccent', 'accent.hover', 4.5],
  ['onBrand', 'brand.default', 4.5],
  ['onBrand', 'brand.hover', 4.5],
  ['onDark', 'dark.default', 4.5],
  ['onDarkSoft', 'dark.default', 4.5],
  ['onDarkMuted', 'dark.default', 4.5],
  ['accent.onDark', 'dark.default', 4.5],
  ['dark.default', 'brand.muted', 4.5],
  ['accent.onLight', 'light.default', 4.5],
  ['accent.onLight', 'highlight.default', 4.5],
  ['accent.onLight', 'background.surface', 4.5],
  ['onLight', 'light.default', 4.5],
  ['onHighlight', 'highlight.default', 4.5],
  // 5.5: the cards of a neutral block sit on a lighter veil of it
  ['onNeutral', 'neutral.default', 5.5],
  ['neutral.strong', 'neutral.muted', 4.5],
  ['light.strong', 'light.muted', 4.5],
  ['highlight.strong', 'highlight.muted', 4.5],
  ['border.control', 'background.surface', 3],
  ['border.control', 'background.default', 3],
  ['focus', 'background.default', 3]
];

// -------------------------------------------------------
// Naming: "accent.onDark" → --color-accent-on-dark
// -------------------------------------------------------

const kebab = (key) =>
  key
    .split('.')
    .filter((p) => p !== 'default')
    .map((p) => p.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase())
    .join('-');

const varName = (key) => `--color-${kebab(key)}`;
const scaleVar = (scale, step) => `--color-${scale}-${step}`;

// -------------------------------------------------------
// One palette
// -------------------------------------------------------

function buildPalette(file) {
  const slug = path.basename(file, '.json');
  const src = JSON.parse(fs.readFileSync(file, 'utf8'));
  const scales = Object.fromEntries(
    Object.entries(src.scales).map(([n, s]) => [n, buildScale(n, s)])
  );

  // A role names one of the palette's scales, or a scale of the design
  // system (gray, yellow…)
  for (const role of [
    'brand',
    'accent',
    'neutral',
    'dark',
    'light',
    'highlight'
  ]) {
    const r = src.roles?.[role];
    if (!scales[r] && !dsColors[`${r}.500`])
      throw new Error(`${slug}: role "${role}" must name a scale`);
  }
  const brandStep = brandStepOf(src);
  const tokens = { ...defaults(src.roles, brandStep), ...src.tokens };
  const unknown = Object.keys(src.tokens ?? {}).filter(
    (k) => !(k in defaults(src.roles, brandStep))
  );
  if (unknown.length)
    throw new Error(`${slug}: unknown token(s) ${unknown.join(', ')}`);

  // A token value: "scale.step" of the palette, a design system primitive
  // ("gray.100", "black"), or "white" / "black"
  const resolve = (ref) => {
    const [scale, step] = ref.split('.');
    if (scales[scale]?.[step])
      return { css: `var(${scaleVar(scale, step)})`, col: scales[scale][step] };
    if (dsColors[ref])
      return {
        css: `var(--color-${ref.replace('.', '-')})`,
        col: dsColors[ref]
      };
    throw new Error(`${slug}: unknown colour "${ref}"`);
  };
  const resolved = Object.fromEntries(
    Object.entries(tokens).map(([k, v]) => [k, resolve(v)])
  );

  const failures = [];
  const ratios = {};
  for (const [fg, bg, min] of CHECKS) {
    const r = contrast(resolved[fg].col, resolved[bg].col);
    ratios[`${fg} / ${bg}`] = r;
    if (r < min)
      failures.push(
        `${fg} (${tokens[fg]}) on ${bg} (${tokens[bg]}): ${r.toFixed(2)}, ${min} needed`
      );
  }

  const declarations = [
    ...Object.entries(scales).flatMap(([n, sc]) =>
      STEPS.map((s) => `${scaleVar(n, s)}: ${cssColor(sc[s])};`)
    ),
    ...Object.entries(resolved).map(([k, v]) => `${varName(k)}: ${v.css};`)
  ];

  return {
    slug,
    src,
    scales,
    tokens,
    resolved,
    ratios,
    failures,
    declarations
  };
}

// -------------------------------------------------------
// Build
// -------------------------------------------------------

const header =
  '/* Do not edit directly, this file was auto-generated by scripts/build.js. */';
const block = (selector, decls) =>
  `  ${selector} {\n${decls.map((d) => `    ${d}`).join('\n')}\n  }`;

const files = fs
  .readdirSync(SRC)
  .filter((f) => f.endsWith('.json'))
  .sort();
const palettes = files.map((f) => buildPalette(path.join(SRC, f)));

const failed = palettes.filter((p) => p.failures.length);
if (failed.length) {
  for (const p of failed)
    console.error(`✖ ${p.slug}\n  ${p.failures.join('\n  ')}`);
  console.error(
    '\nContrast below WCAG AA: fix the palette (a darker or lighter step in "tokens") and build again.'
  );
  process.exit(1);
}

// One stylesheet per palette, loaded by params.palette
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT))
  if (f.endsWith('.css')) fs.unlinkSync(path.join(OUT, f));
for (const p of palettes) {
  fs.writeFileSync(
    path.join(OUT, `${p.slug}.css`),
    `${header}\n\n/* palettes/${p.slug}.css: ${p.src.name}${p.src.source ? `, ${p.src.source}` : ''} */\n@layer tokens {\n${block(':root', p.declarations)}\n}\n`
  );
  console.log(`✔︎ ${OUT}/${p.slug}.css`);
}

// Every palette, scoped, for the switcher of the theme demos. The layer
// order is restated as in the design system's main.css, so this sheet cannot
// set it differently whichever loads first.
const switcherCss = `
  /* Palette switcher (layouts/_partials/palettes/demo-switcher.html): a
     blurred glass over the page; js/palettes-demo.js sets its text colour to
     the one of the ground under it, block after block while scrolling */
  .palette-switcher {
    -webkit-backdrop-filter: blur(var(--drawer-backdrop-blur));
    align-items: center;
    backdrop-filter: blur(var(--drawer-backdrop-blur));
    border: var(--border-width-sm) solid color-mix(in srgb, currentColor 40%, transparent);
    bottom: var(--spacing-sm);
    color: var(--palette-switcher-color, var(--color-text));
    display: flex;
    font-size: var(--font-size-small);
    gap: var(--spacing-xs);
    inset-inline-start: var(--spacing-sm);
    padding: var(--spacing-xs) var(--spacing-sm);
    position: fixed;
    z-index: 1000;

    label {
      color: inherit;
      font-weight: var(--font-weight-bold);
      margin: 0;
    }

    /* The select keeps the design system's form styling */
    select {
      inline-size: auto;
    }
  }`;

fs.writeFileSync(
  DEMO,
  `${header}\n\n/* palettes-demo.css: every palette under :root[data-palette], for theme demos only */\n` +
    '@layer reset, tokens, libs, base, vendors, layouts, components, pages, utilities;\n\n' +
    `@layer tokens {\n${palettes.map((p) => block(`:root[data-palette="${p.slug}"]`, p.declarations)).join('\n\n')}\n}\n\n` +
    `@layer components {${switcherCss}\n}\n`
);
console.log(`✔︎ ${DEMO}`);

// Documentation: the palettes and their key ratios
const KEY = [
  ['text.default / background.default', 'Text'],
  ['accent.default / background.default', 'Accent'],
  ['onAccent / accent.default', 'On accent'],
  ['onBrand / brand.default', 'On brand'],
  ['accent.onDark / dark.default', 'Accent on dark'],
  ['accent.onLight / highlight.default', 'Accent on highlight']
];
const hexOf = (col) => {
  const [r, g, b] = oklchToLinearRgb(col).map((v) => {
    const c = Math.min(1, Math.max(0, v));
    return Math.round(
      (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255
    );
  });
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
};
const doc = [
  '# Palettes',
  '',
  '<!-- Generated by scripts/build.js: do not edit, edit assets/tokens/palettes/*.json -->',
  '',
  'Every palette passes the contrast checks of `scripts/build.js` (WCAG AA). Key ratios:',
  '',
  `| Palette | Brand | Accent | Light | Highlight | ${KEY.map((k) => k[1]).join(' | ')} |`,
  `|---|---|---|---|---|${KEY.map(() => '---').join('|')}|`,
  ...palettes.map((p) => {
    const sw = (k) => `\`${hexOf(p.resolved[k].col)}\``;
    return `| [${p.src.name}](#${p.slug}) | ${sw('brand.default')} | ${sw('accent.default')} | ${sw('light.default')} | ${sw('highlight.default')} | ${KEY.map((k) => p.ratios[k[0]].toFixed(1)).join(' | ')} |`;
  }),
  '',
  ...palettes.flatMap((p) => [
    `## ${p.src.name}`,
    '',
    `\`params.palette: ${p.slug}\``,
    '',
    p.src.description ?? '',
    '',
    ...(p.src.source ? [`From ${p.src.source}`, ''] : []),
    `Roles: brand \`${p.src.roles.brand}\`, accent \`${p.src.roles.accent}\`, neutral \`${p.src.roles.neutral}\`, dark \`${p.src.roles.dark}\`, light \`${p.src.roles.light}\`, highlight \`${p.src.roles.highlight}\`.`,
    ''
  ])
].join('\n');
fs.writeFileSync(DOC, doc);
console.log(`✔︎ ${DOC}`);
