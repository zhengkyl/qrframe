export const INSTRUCTIONS = `qrframe renders QR code designs ("presets") and checks that they still scan.

Workflow:
1. list_presets to see the built-in designs and their params.
2. render with a preset and params. Look at the image AND the scan report: a design that doesn't scan is worthless however good it looks.
3. Adjust params (or the preset code) and render again.

To make a new design, read authoring_guide, write a preset as a .js file, and render it with \`file\`. Start from a built-in (get_preset) when one is close. A finished preset file is also the deliverable for developers: it runs in any JS app with \`npm i qrframe\`.`;

export const GUIDE = `# Writing a qrframe preset

A preset is one ES module. Its default export describes the params and draws the code as an SVG string.

\`\`\`js
import { Module, definePreset, finderPositions, fmt, seededRandom } from "qrframe";

export default definePreset({
  name: "Dots",
  description: "Round dots with solid square finders.",
  params: {
    margin: { type: "number", min: 0, max: 10, step: 0.5, default: 4 },
    dotSize: { type: "number", min: 0.3, max: 1, step: 0.05, default: 0.8, description: "Dot diameter in modules." },
    foreground: { type: "color", default: "#111111" },
    background: { type: "color", default: "#ffffff" },
  },
  render(qr, p) {
    const n = qr.size + 2 * p.margin;
    let svg = \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="\${-p.margin} \${-p.margin} \${n} \${n}">\`;
    svg += \`<rect x="\${-p.margin}" y="\${-p.margin}" width="\${n}" height="\${n}" fill="\${p.background}"/>\`;
    svg += \`<g fill="\${p.foreground}">\`;
    for (const [x, y] of finderPositions(qr)) {
      svg += \`<path fill-rule="evenodd" d="M\${x},\${y}h7v7h-7zM\${x + 1},\${y + 1}h5v5h-5zM\${x + 2},\${y + 2}h3v3h-3z"/>\`;
    }
    const r = fmt(p.dotSize / 2);
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) {
        const m = qr.matrix[y * qr.size + x];
        if (!(m & Module.ON) || m & Module.FINDER) continue;
        svg += \`<circle cx="\${x + 0.5}" cy="\${y + 0.5}" r="\${r}"/>\`;
      }
    }
    return svg + \`</g></svg>\`;
  },
});
\`\`\`

## The qr argument

- \`qr.size\`: modules per side (21 to 177). Module (x, y) covers the unit square from (x, y) to (x+1, y+1), so working in module units with a viewBox is easiest.
- \`qr.matrix[y * qr.size + x]\`: bit flags for each module.
  - \`Module.ON\`: dark. Everything else describes what the module is part of:
  - \`Module.DATA\` (data and error correction), \`Module.FINDER\` (the three 7x7 corner squares), \`Module.ALIGNMENT\` (smaller 5x5 squares, version 2+), \`Module.TIMING\` (dotted lines between finders), \`Module.FORMAT\`, \`Module.VERSION\` (version 7+).
  - \`Module.MODIFIER\`: marks the center of each finder and alignment pattern.
- \`qr.text\`, \`qr.version\`, \`qr.errorCorrection\` ("L", "M", "Q" or "H"), \`qr.mask\`.

## Params

Every key is a camelCase identifier; UIs show "dotSize" as "Dot size" unless you give a \`label\`. Always give a \`default\`, and a \`description\` when the name isn't obvious.

| type | value | options |
|---|---|---|
| number | number | min, max, step |
| boolean | boolean | |
| color | hex string "#rrggbb" (also #rgb, #rgba, #rrggbbaa) | |
| select | one of \`options\` | options: string[] |
| image | https: or data:image/ URL, or null | |
| array | array of \`of\` | of: one of the types above, minLength, maxLength |

Values are validated before render is called, so render can trust them.

## Rules

- Import only from "qrframe" (and relative files). No network, no DOM, no Node APIs: presets must run unchanged in browsers, servers and workers.
- render must be synchronous and deterministic. Use \`seededRandom(p.seed)\` for randomness, with a \`seed\` number param.
- Return a single <svg> with a viewBox. Leave width and height off so it scales.
- Make every aesthetic choice a param (sizes, colors, shapes, amounts) rather than a magic number. People tune designs with sliders; a hard-coded value is a dead end.
- Helpers: \`fmt(n)\` rounds to 2 decimals for compact output; \`finderPositions(qr)\` gives the three finders' top-left corners.

## Keeping it scannable

Scanners find the three finder patterns first, then sample the center of each module. So:
- Keep finders recognizable: a dark ring, a light ring and a dark 3x3 center in 1:1:3:1:1 proportions along every line through the middle. Rounding and recoloring are fine; breaking the ring or changing proportions is not.
- Keep the center of every module the right color. Shapes can be anything that covers the center (dots, diamonds, connected blobs) as long as dark modules stay clearly darker than light ones.
- Keep strong light/dark contrast. Colored designs fail when dark and light colors have similar brightness, even if the hues differ a lot.
- Keep a light gap of at least 1 module around each finder, and a quiet zone around the code (4 modules is the standard; 2 usually works).
- Decoration outside the code (or between modules) must stay well below module size or far from the code.
- Heavy decoration needs more error correction: render with qr.minErrorCorrection "Q" or "H" and keep that in the instructions you give users.
- Check every change with render's scan report. Aim for "reliable", accept "fragile" only if the user wants the look, and never ship "unreadable". If jsQR fails too, mention that some older scanners may not read it.
`;
