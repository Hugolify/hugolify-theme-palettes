# Hugolify theme palettes

<img width="1280" height="640" alt="share-hugolify-theme-palettes" src="https://github.com/user-attachments/assets/e63dc913-31c6-44c3-afeb-bacb6b906ce7" />

Colour palettes for Hugolify sites styled by **hugolify-theme-design-system**: one parameter recolours the site, with or without a theme on top (hugolify-theme-5, hugolify-theme-6 and hugolify-theme-7 take their colours from it).

A palette sets the colour tokens only: the scales and the semantic colours of the design system (`--color-brand`, `--color-accent`, `--color-dark`, `--color-light`, `--color-highlight`, `--color-text`…). Typography, radius, spacing and layout stay with the theme. Every palette passes the contrast checks of the build (WCAG AA), see [PALETTES.md](PALETTES.md).

## Install

Edit `config/_default/module.yaml`, before the design system:

```yml
imports:
  - path: github.com/hugolify/hugolify-theme-palettes

  # Core theme
  - path: github.com/hugolify/hugolify-theme/v2

  # Styling
  - path: github.com/hugolify/hugolify-theme-design-system
```

A theme that already imports it (hugolify-theme-5, hugolify-theme-6, hugolify-theme-7) needs nothing more.

Then pick a palette in `config/_default/params.yaml`:

```yml
palette: orchid
```

Without `palette`, the site keeps the colours of its theme, or of the design system. A name with no palette behind it warns at build time and changes nothing.

**Minimum versions:** a hugolify-theme-design-system whose `assets/css/main.css` imports `tokens/palettes/{{ params.palette }}.css` between `tokens/theme.css` and `tokens/site.css`.

### Order of the colour tokens

1. the design system (`@uncinq/design-tokens`)
2. the theme (`tokens/theme.css`)
3. the palette (`tokens/palettes/<palette>.css`)
4. the site (`tokens/site.css`): a site still overrides one colour of its palette there

## Palettes

Candy, Cobalt, Coral, Dusk, Electric, Ember, Espresso, Forest, Khaki, Lagoon, Meadow, Midnight, Mono, Navy, Orchid, Pastel, Saffron, Sage, Sand, Wine: colours and contrast ratios in [PALETTES.md](PALETTES.md).

## The contract

Every palette defines the same tokens, so it works on any theme that reads only semantic colours (no `--color-gray-200` or `--color-wine-600` in its CSS). They are the semantic colours of [@uncinq/design-tokens](https://github.com/uncinq/design-tokens), which gives each of them a default (`-on-dark`, `-on-light`, `-control`, `-on-dark-soft` and `-on-dark-muted` from the release after 1.11.0): a site without a palette still has them all.

| Group | Tokens |
|---|---|
| accent | `--color-accent`, `-hover`, `-muted`, `-strong`, `-on-dark` (accent on dark surfaces), `-on-light` (accent on light and highlight surfaces) |
| background | `--color-background`, `-muted`, `-muted-hover`, `-surface`, `-media`, `-disabled` |
| border | `--color-border`, `-on-muted`, `-hover`, `-hover-on-muted`, `-control` (form fields, 3:1) |
| brand, dark | `--color-brand`, `--color-dark` and their `-hover`, `-muted`, `-strong` |
| light, highlight, neutral | the grounds of the themed blocks and heroes, with `-hover`, `-muted`, `-strong` |
| text | `--color-text`, `-hover`, `-muted`, `-disabled`, `--color-heading`, `--color-focus` |
| on | `--color-on-accent`, `-on-brand`, `-on-dark`, `-on-dark-soft`, `-on-dark-muted` (footer text), `-on-highlight`, `-on-light`, `-on-muted`, `-on-neutral` |

## Adding a palette

A palette is one JSON file in `assets/tokens/palettes/`; its name is the file name. From a coolors URL, the five colours go into scales:

```json
{
  "name": "Orchid",
  "description": "Petrol blue and night indigo, violet accent, orchid pinks.",
  "source": "https://coolors.co/012a36-29274c-7e52a0-d295bf-e6bccd",
  "scales": {
    "petrol": { "900": "#012a36" },
    "violet": { "600": "#7e52a0" },
    "rose": { "400": "#d295bf", "300": "#e6bccd" },
    "slate": { "hue": 222, "chroma": 0.015 }
  },
  "roles": { "brand": "petrol", "accent": "violet", "neutral": "slate", "dark": "petrol", "light": "rose", "highlight": "violet" },
  "tokens": { "accent.onDark": "rose.400", "light.default": "rose.300" }
}
```

- `scales`: each colour pinned on the step (50 to 950) its lightness is closest to; the build computes the other steps in OKLCH around them. `{ "hue", "chroma" }` builds a whole scale, for the greys a palette does not give. A scale may also list all eleven steps (`oklch(52.5% 0.155 17.6)` or `#rrggbb`), they are kept as they are
- `roles`: the scales the semantic tokens map on by default (accent 600, neutral 50 to 950, light 100, highlight 200…, see `defaults` in `scripts/build.js`). The brand sits on the colour the palette pins on its scale, the lightest one that carries white text (4.5) and is not the accent's own colour, 700 when none does; the dark is the 900 step of its scale, 950 when the brand already sits on 900 or more, so it is always darker than the brand. A role can also name a scale of the design system (`yellow`, `gray`)
- `tokens`: any semantic token moved to another step, a design system colour (`gray.100`, `yellow.100`) or `white` / `black`

Then:

```sh
npm install
npm run build
```

The build writes `assets/css/tokens/palettes/<name>.css`, `assets/css/palettes-demo.css` and `PALETTES.md`, and checks the contrast of every pair the themes use (text on the backgrounds, white on accent, brand and neutral, accent on dark, light and highlight, form borders and focus). One pair under WCAG AA stops it and names the pair: move that token to a darker or lighter step and build again.

The generated CSS is committed: sites do not run the build.

### A palette for one site only

No need to release the module: the site ships its own `assets/css/tokens/palettes/<name>.css` (a copy of a generated one, edited) and sets `palette: <name>`.

## Theme demos: the palette switcher

A `<select>` that recolours the page with every palette of the module, remembered between pages. For demo sites only: a client site never loads it, the module calls nothing by itself.

In the demo site, fill the two empty hooks of hugolify-theme:

```go-html-template
{{/* layouts/_partials/head/scripts.html */}}
{{ partial "palettes/demo-head.html" . }}
```

```go-html-template
{{/* layouts/_partials/footer/scripts.html */}}
{{ partial "palettes/demo-switcher.html" . }}
```

`palettes/demo-head.html` loads `css/palettes-demo.css` (every palette under `:root[data-palette="<name>"]`) and `js/palettes-demo.js` (applies the stored choice before the first paint); `palettes/demo-switcher.html` renders the control, the site's `palette` as default.

## Releasing

```sh
npx release-it
```

A new palette is a minor release, a change to an existing one a patch: it recolours every site that uses it at its next update, keep published palettes stable.

## Licensing

Hugolify is free for personal or commercial projects (MIT license)
