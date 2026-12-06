import { Module, definePreset, finderPositions, fmt, seededRandom } from "qrframe";

export default definePreset({
  name: "Circle",
  description:
    "Round dots inside a circular badge: random decorative dots fill the circle around the square code, with an optional ring frame.",
  params: {
    margin: { type: "number", min: 0, max: 20, step: 0.1, default: 8 },
    radiusOffset: {
      type: "number",
      min: -10,
      max: 10,
      default: 0,
      description: "Grow or shrink the circle of decorative dots, in modules.",
    },
    foreground: { type: "color", default: "#000000" },
    background: { type: "color", default: "#ffffff" },
    frameThickness: { type: "number", min: 0, max: 10, step: 0.1, default: 0 },
    finderPattern: { type: "select", options: ["Default", "Circle", "Square"] },
    alignmentPattern: { type: "select", options: ["Default", "Circle", "Square"] },
    sizeVariation: {
      type: "select",
      options: ["None", "Center", "Edge", "Random"],
      description: "Make dots bigger toward the center, toward the edge, or randomly.",
    },
    logo: { type: "image" },
    logoSize: { type: "number", min: 0, max: 1, step: 0.01, default: 0.25 },
    dataBehindLogo: { type: "boolean" },
    seed: { type: "number", min: 1, max: 100, default: 1 },
  },
  render(qr, p) {
    const rowLen = qr.size;
    const margin = p.margin;
    const fg = p.foreground;
    const bg = p.background;
    const rOffset = p.radiusOffset;
    const rand = seededRandom(p.seed);
    const range = (min, max) => rand() * (max - min) + min;

    const size = rowLen + 2 * margin;
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${fmt(-margin)} ${fmt(-margin)} ${fmt(size)} ${fmt(size)}">`;
    svg += `<rect x="${fmt(-margin)}" y="${fmt(-margin)}" width="${fmt(size)}" height="${fmt(size)}" fill="${bg}"/>`;

    // nearest odd number
    let diameter = Math.round(Math.sqrt(2) * rowLen) + 2 * rOffset;
    if (!(diameter & 1)) diameter += 1;

    const frameThick = p.frameThickness;
    if (frameThick) {
      const c = rowLen / 2;
      const frameR = diameter / 2 + 1 + frameThick / 2;
      svg += `<circle cx="${fmt(c)}" cy="${fmt(c)}" r="${fmt(frameR)}" fill="none" stroke="${fg}" stroke-width="${fmt(frameThick)}"/>`;
      if (rOffset < -1) {
        // the frame would cut through the finder patterns, so punch holes for them
        const offset = (frameR * Math.sqrt(2)) / 2;
        const r = fmt((-rOffset + 1) * Math.max(frameThick / 2, 1));
        const holes = [
          [c - offset, c - offset],
          [c + offset, c - offset],
          [c - offset, c + offset],
        ];
        if (rOffset < -2) holes.push([c + offset, c + offset]);
        for (const [hx, hy] of holes) {
          svg += `<circle cx="${fmt(hx)}" cy="${fmt(hy)}" r="${r}" fill="${bg}"/>`;
        }
      }
    }

    if (p.finderPattern !== "Default") {
      for (const [x, y] of finderPositions(qr)) {
        if (p.finderPattern === "Circle") {
          svg += `<circle cx="${x + 3.5}" cy="${y + 3.5}" r="3" fill="none" stroke="${fg}" stroke-width="1"/>`;
          svg += `<circle cx="${x + 3.5}" cy="${y + 3.5}" r="1.5" fill="${fg}"/>`;
        } else {
          svg += `<path fill="${fg}" d="M${x},${y}h7v7h-7zM${x + 1},${y + 1}v5h5v-5zM${x + 2},${y + 2}h3v3h-3z"/>`;
        }
      }
    }
    svg += `<path fill="${fg}" d="`;

    const maxDist = Math.sqrt(2) * (rowLen / 2);
    const lower = Math.min(-(diameter - rowLen) / 2, 0);
    const upper = Math.max(diameter - lower, rowLen);

    const logoInner = Math.floor(((1 - p.logoSize) * size) / 2 - margin);
    const logoUpper = rowLen - logoInner;
    const clearLogo = p.logo && !p.dataBehindLogo;

    for (let y = lower; y < upper; y++) {
      for (let x = lower; x < upper; x++) {
        if (clearLogo && x >= logoInner && y >= logoInner && x < logoUpper && y < logoUpper) {
          continue;
        }

        // keep a 1-module quiet zone around the finder patterns
        const xRange1 = x >= -1 && x < 8;
        const yRange1 = y >= -1 && y < 8;
        const yRange2 = y > rowLen - 9 && y <= rowLen;
        const xRange2 = x > rowLen - 9 && x <= rowLen;
        if (
          (x === -1 && (yRange1 || yRange2)) ||
          (y === -1 && (xRange1 || xRange2)) ||
          (x === rowLen && yRange1) ||
          (y === rowLen && xRange1)
        ) {
          continue;
        }

        const dx = x - (rowLen - 1) / 2;
        const dy = y - (rowLen - 1) / 2;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (x >= 0 && x < rowLen && y >= 0 && y < rowLen) {
          const module = qr.matrix[y * rowLen + x];
          if (!(module & Module.ON)) continue;

          if (p.finderPattern !== "Default" && module & Module.FINDER) continue;
          if (p.alignmentPattern !== "Default" && module & Module.ALIGNMENT) {
            // MODIFIER marks the center module of each alignment pattern
            if (module & Module.MODIFIER) {
              if (p.alignmentPattern === "Circle") {
                svg += `M${x + 0.5},${y - 2}a2.5,2.5 0,0,0 0,5a2.5,2.5 0,0,0 0,-5`;
                svg += `M${x + 0.5},${y - 1}a1.5,1.5 0,0,1 0,3a1.5,1.5 0,0,1 0,-3`;
                svg += `M${x + 0.5},${y}a.5,.5 0,0,0 0,1a.5,.5 0,0,0 0,-1`;
              } else {
                svg += `M${x - 2},${y - 2}h5v5h-5zM${x - 1},${y - 1}v3h3v-3zM${x},${y}h1v1h-1z`;
              }
            }
            continue;
          }
        } else if (dist > diameter / 2) {
          continue;
        } else if (rand() > 0.5) {
          continue;
        }

        let ratio;
        switch (p.sizeVariation) {
          case "Center":
            ratio = 1 - dist / maxDist + 0.8;
            break;
          case "Edge":
            ratio = dist / maxDist + 0.8;
            break;
          case "Random":
            ratio = range(0.8, 1.2);
            break;
          default:
            ratio = 1;
        }

        const r = 0.5 * ratio;
        svg += `M${x + 0.5},${fmt(y + 0.5 - r)}a${fmt(r)},${fmt(r)} 0,0,0 0,${fmt(2 * r)}a${fmt(r)},${fmt(r)} 0,0,0 0,${fmt(-2 * r)}`;
      }
    }
    svg += `"/>`;

    if (p.logo) {
      const logoSize = fmt(p.logoSize * size);
      const logoOffset = fmt(((1 - p.logoSize) * size) / 2 - margin);
      svg += `<image x="${logoOffset}" y="${logoOffset}" width="${logoSize}" height="${logoSize}" href="${p.logo}"/>`;
    }
    svg += `</svg>`;
    return svg;
  },
});
