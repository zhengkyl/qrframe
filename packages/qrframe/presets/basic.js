import { Module, definePreset, finderPositions, fmt } from "qrframe";

export default definePreset({
  name: "Basic",
  description:
    "Classic square modules that can be rounded into circles (or diamonds into squircles), with optional corner brackets and a centered logo.",
  params: {
    margin: { type: "number", min: 0, max: 10, step: 0.1, default: 2 },
    foreground: { type: "color", default: "#000000" },
    background: { type: "color", default: "#ffffff" },
    shape: {
      type: "select",
      options: ["Square", "Diamond"],
      description:
        "Base module shape. Roundness turns squares into circles and diamonds into squircles.",
    },
    roundness: { type: "number", min: 0, max: 1, step: 0.01, default: 0 },
    moduleSize: {
      type: "number",
      min: 0.5,
      max: 1.5,
      step: 0.1,
      default: 1,
      description:
        "Size of each data module relative to the grid. Below 1 leaves gaps between modules.",
    },
    frame: { type: "select", options: ["None", "Corners"] },
    logo: { type: "image" },
    logoSize: {
      type: "number",
      min: 0,
      max: 1,
      step: 0.01,
      default: 0.25,
      description: "Logo width as a fraction of the whole image.",
    },
    dataBehindLogo: {
      type: "boolean",
      description: "Keep drawing modules under the logo instead of clearing space for it.",
    },
  },
  render(qr, p) {
    const rowLen = qr.size;
    const margin = p.margin;
    const fg = p.foreground;
    const square = p.shape === "Square";
    const roundness = p.roundness;

    const size = rowLen + 2 * margin;
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${fmt(-margin)} ${fmt(-margin)} ${fmt(size)} ${fmt(size)}">`;
    svg += `<rect x="${fmt(-margin)}" y="${fmt(-margin)}" width="${fmt(size)}" height="${fmt(size)}" fill="${p.background}"/>`;
    svg += `<g fill="${fg}">`;

    if (p.frame === "Corners") {
      const bracketRadius = 2.2 * roundness;
      const bracketStraight = 5 + margin / 2 - bracketRadius;
      svg += brackets(-margin / 2, -margin / 2, size - margin, bracketRadius, bracketStraight, fg);
    }

    svg += `<path d="`;
    const shape = square ? roundedRect : squircle;
    for (const [x, y] of finderPositions(qr)) {
      svg += shape(x, y, 7, 3.5 * roundness, true);
      svg += shape(x + 1, y + 1, 5, 2.5 * roundness, false);
      svg += shape(x + 2, y + 2, 3, 1.5 * roundness, true);
    }
    svg += `"/>`;

    const dataSize = p.moduleSize;
    const dataRadius = (roundness * dataSize) / 2;
    const dataOffset = (1 - dataSize) / 2;
    const useRects = square && roundness > 0;

    const logoInner = Math.floor(((1 - p.logoSize) * size) / 2 - margin);
    const logoUpper = rowLen - logoInner;
    const clearLogo = p.logo && !p.dataBehindLogo;

    if (!useRects) svg += `<path d="`;
    for (let y = 0; y < rowLen; y++) {
      for (let x = 0; x < rowLen; x++) {
        if (clearLogo && x >= logoInner && y >= logoInner && x < logoUpper && y < logoUpper) {
          continue;
        }
        const module = qr.matrix[y * rowLen + x];
        if (!(module & Module.ON) || module & Module.FINDER) continue;

        if (useRects) {
          svg += `<rect x="${fmt(x + dataOffset)}" y="${fmt(y + dataOffset)}" width="${fmt(dataSize)}" height="${fmt(dataSize)}" rx="${fmt(dataRadius)}"/>`;
        } else if (square) {
          svg += `M${fmt(x + dataOffset)},${fmt(y + dataOffset)}h${fmt(dataSize)}v${fmt(dataSize)}h${fmt(-dataSize)}z`;
        } else {
          svg += squircle(x + dataOffset, y + dataOffset, dataSize, dataRadius, true);
        }
      }
    }
    if (!useRects) svg += `"/>`;
    svg += `</g>`;

    if (p.logo) {
      const logoSize = fmt(p.logoSize * size);
      const logoOffset = fmt(((1 - p.logoSize) * size) / 2 - margin);
      svg += `<image x="${logoOffset}" y="${logoOffset}" width="${logoSize}" height="${logoSize}" href="${p.logo}"/>`;
    }

    svg += `</svg>`;
    return svg;
  },
});

function squircle(x, y, width, handle, cw) {
  const half = fmt(width / 2);
  const start = `M${fmt(x + width / 2)},${fmt(y)}`;

  if (handle === 0) {
    return cw
      ? `${start}l${half},${half}l-${half},${half}l-${half},-${half}z`
      : `${start}l-${half},${half}l${half},${half}l${half},-${half}z`;
  }

  const h = fmt(handle);
  const hInv1 = fmt(width / 2 - handle);
  const hInv2 = fmt(-(width / 2 - handle));
  return cw
    ? `${start}c${h},0 ${half},${hInv1} ${half},${half}s${hInv2},${half} -${half},${half}s-${half},${hInv2} -${half},-${half}s${hInv1},-${half} ${half},-${half}`
    : `${start}c-${h},0 -${half},${hInv1} -${half},${half}s${hInv1},${half} ${half},${half}s${half},${hInv2} ${half},-${half}s${hInv2},-${half} -${half},-${half}`;
}

function roundedRect(x, y, width, radius, cw) {
  if (radius === 0) {
    return cw
      ? `M${fmt(x)},${fmt(y)}h${width}v${width}h-${width}z`
      : `M${fmt(x)},${fmt(y)}v${width}h${width}v-${width}z`;
  }

  const r = fmt(radius);
  if (radius === width / 2) {
    const flag = cw ? "1" : "0";
    return `M${fmt(x + radius)},${fmt(y)}a${r},${r} 0,0,${flag} 0,${width}a${r},${r} 0,0,${flag} 0,-${width}`;
  }

  const side = fmt(width - 2 * radius);
  return cw
    ? `M${fmt(x + radius)},${fmt(y)}h${side}a${r},${r} 0,0,1 ${r},${r}v${side}a${r},${r} 0,0,1 -${r},${r}h-${side}a${r},${r} 0,0,1 -${r},-${r}v-${side}a${r},${r} 0,0,1 ${r},-${r}`
    : `M${fmt(x + radius)},${fmt(y)}a${r},${r} 0,0,0 -${r},${r}v${side}a${r},${r} 0,0,0 ${r},${r}h${side}a${r},${r} 0,0,0 ${r},-${r}v-${side}a${r},${r} 0,0,0 -${r},-${r}`;
}

function brackets(x, y, width, radius, straight, stroke) {
  const bracket = radius + straight;
  const side = fmt(width - 2 * bracket);
  const r = fmt(radius);
  const s = fmt(straight);
  const cap = radius === 0 ? "square" : "round";

  let svg = `<path fill="none" stroke="${stroke}" stroke-linecap="${cap}" d="`;
  svg += `M${fmt(x)},${fmt(y + bracket)}`;
  svg += `v-${s}a${r},${r} 0,0,1 ${r},-${r}h${s}m${side},0`;
  svg += `h${s}a${r},${r} 0,0,1 ${r},${r}v${s}m0,${side}`;
  svg += `v${s}a${r},${r} 0,0,1 -${r},${r}h-${s}m-${side},0`;
  svg += `h-${s}a${r},${r} 0,0,1 -${r},-${r}v-${s}`;
  svg += `"/>`;
  return svg;
}
