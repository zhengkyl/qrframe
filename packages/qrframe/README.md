# qrframe

Define a QR code design once as a small JS module (a "preset"), then render it to SVG anywhere: browsers, servers, workers, build scripts.

```sh
npm i qrframe
```

## Use a built-in preset

```js
import { renderQR } from "qrframe";
import { basic } from "qrframe/presets";

const svg = renderQR(basic, "https://example.com", { roundness: 0.5, foreground: "#1d3557" });
```

Built-in presets: `basic`, `circle`, `neon`, `blocks`, `bubbles`. Each one is also importable on its own, e.g. `qrframe/presets/neon`.

`renderQR(preset, text, params?, qrOptions?)` fills in defaults for any params you leave out. It throws a `ParamError` on unknown params or invalid values, so a typo never silently falls back to the default.

`qrOptions` controls encoding: `minErrorCorrection` (`"L"`, `"M"`, `"Q"` or `"H"`), `minVersion`, `maxVersion` and `mask`. Heavily decorated designs should use `"Q"` or `"H"`.

## Write a preset

A preset is one module whose default export describes its params and draws the code:

```js
import { Module, definePreset, finderPositions } from "qrframe";

export default definePreset({
  name: "Dots",
  description: "Round dots with solid square finders.",
  params: {
    dotSize: { type: "number", min: 0.3, max: 1, step: 0.05, default: 0.8 },
    color: { type: "color", default: "#111111" },
  },
  render(qr, p) {
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ${qr.size + 8} ${qr.size + 8}">`;
    svg += `<rect x="-4" y="-4" width="${qr.size + 8}" height="${qr.size + 8}" fill="#fff"/>`;
    svg += `<g fill="${p.color}">`;
    for (const [x, y] of finderPositions(qr)) {
      svg += `<path fill-rule="evenodd" d="M${x},${y}h7v7h-7zM${x + 1},${y + 1}h5v5h-5zM${x + 2},${y + 2}h3v3h-3z"/>`;
    }
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) {
        const m = qr.matrix[y * qr.size + x];
        if (m & Module.ON && !(m & Module.FINDER)) {
          svg += `<circle cx="${x + 0.5}" cy="${y + 0.5}" r="${p.dotSize / 2}"/>`;
        }
      }
    }
    return svg + `</g></svg>`;
  },
});
```

Rules:

- Import only from `qrframe`, so the preset runs unchanged in any environment.
- `render` must be synchronous and deterministic. Use `seededRandom(seed)` for randomness.
- Every aesthetic choice should be a param with a sensible default.

Param types are `number` (min, max, step), `boolean`, `color` (hex), `select` (options), `image` (an https: or data: URL, or null) and `array` (of one of the others). Keys are camelCase; `paramLabel(key, spec)` turns `radiusOffset` into "Radius offset" for UIs.

## API

| Export                                                   |                                                                                                                   |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `renderQR(preset, text \| qr, params?, qrOptions?)`      | Render to an SVG string                                                                                           |
| `generateQR(text, qrOptions?)`                           | Encode text into the `QrCode` that presets receive                                                                |
| `definePreset(preset)`                                   | Identity function that types `render`'s params                                                                    |
| `resolveParams(schema, input)` / `defaultParams(schema)` | Validate and fill params                                                                                          |
| `Module`                                                 | Bit flags for `qr.matrix` entries: `ON`, `DATA`, `FINDER`, `ALIGNMENT`, `TIMING`, `FORMAT`, `VERSION`, `MODIFIER` |
| `finderPositions(qr)`, `seededRandom(seed)`, `fmt(n)`    | Helpers for writing presets                                                                                       |

## Changes from the qrframe website's preset format

The website at the repository root still uses the old format. Presets written for it need these changes:

- `export const paramsSchema` and `export function renderSVG` became `export default definePreset({ name, description, params, render })`.
- Param keys are identifiers (`logoSize`), not labels (`"Logo size"`). Use `label` to override the displayed name.
- `render` must be synchronous and return SVG. Canvas rendering (`renderCanvas`) is gone.
- The `file` param type became `image`, which holds a URL instead of a `File`.
- `array` params use `of` instead of `props`.
- `getSeededRand` is now `seededRandom`.
- `qr.size` is provided (no more `qr.version * 4 + 17`), and `qr.errorCorrection` is a letter.
