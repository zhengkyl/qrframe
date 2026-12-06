import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import jsQRModule from "jsqr";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";

// jsqr is CommonJS with a TS-style default export; Node gives us the function directly.
const jsQR = jsQRModule as unknown as typeof jsQRModule.default;

// zxing-wasm fetches its wasm from a CDN by default; load the bundled copy instead.
let zxingReady: Promise<unknown> | undefined;
function ensureZxing() {
  zxingReady ??= Promise.resolve(
    prepareZXingModule({
      overrides: {
        wasmBinary: readFileSync(
          fileURLToPath(import.meta.resolve("zxing-wasm/reader/zxing_reader.wasm")),
        ).buffer as ArrayBuffer,
      },
      fireImmediately: true,
    }),
  );
  return zxingReady;
}

export interface Raster {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

/** Rasterize an SVG to RGBA at the given width, on white. */
export function rasterize(svg: string, width: number): Raster {
  const img = new Resvg(svg, {
    fitTo: { mode: "width", value: Math.round(width) },
    background: "#ffffff",
  }).render();
  return { data: new Uint8ClampedArray(img.pixels), width: img.width, height: img.height };
}

export function toPng(svg: string, width: number): Buffer {
  return new Resvg(svg, {
    fitTo: { mode: "width", value: Math.round(width) },
    background: "#ffffff",
  })
    .render()
    .asPng();
}

// ---------------------------------------------------------------------------
// Perturbations
// ---------------------------------------------------------------------------

/** Place the image on a white page, as if printed with a border around it. */
function pad(img: Raster, border: number): Raster {
  const width = img.width + 2 * border;
  const height = img.height + 2 * border;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < img.height; y++) {
    data.set(
      img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4),
      ((y + border) * width + border) * 4,
    );
  }
  return { data, width, height };
}

function gaussianBlur(img: Raster, sigma: number): Raster {
  const radius = Math.ceil(sigma * 3);
  const kernel: number[] = [];
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel.push(v);
    sum += v;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;

  const { width, height } = img;
  const pass = (src: Uint8ClampedArray, horizontal: boolean) => {
    const out = new Uint8ClampedArray(src.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        for (let c = 0; c < 3; c++) {
          let acc = 0;
          for (let k = -radius; k <= radius; k++) {
            const sx = horizontal ? Math.min(width - 1, Math.max(0, x + k)) : x;
            const sy = horizontal ? y : Math.min(height - 1, Math.max(0, y + k));
            acc += src[(sy * width + sx) * 4 + c] * kernel[k + radius];
          }
          out[(y * width + x) * 4 + c] = acc;
        }
        out[(y * width + x) * 4 + 3] = 255;
      }
    }
    return out;
  };
  return { width, height, data: pass(pass(img.data, true), false) };
}

/** Squeeze the contrast toward mid-grey and add gaussian noise (deterministic). */
function degrade(img: Raster, contrast: number, noise: number): Raster {
  let seed = 12345;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
  const data = new Uint8ClampedArray(img.data.length);
  for (let i = 0; i < data.length; i += 4) {
    const n = noise * gauss();
    for (let c = 0; c < 3; c++) data[i + c] = 128 + (img.data[i + c] - 128) * contrast + n;
    data[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data };
}

// ---------------------------------------------------------------------------
// Decoding
// ---------------------------------------------------------------------------

interface Decoded {
  zxing: boolean;
  jsqr: boolean;
  /** zxing only read it with light modules on a dark background. */
  inverted: boolean;
}

async function decode(img: Raster, expected: string): Promise<Decoded> {
  await ensureZxing();
  const results = await readBarcodes(
    { data: img.data, width: img.width, height: img.height, colorSpace: "srgb" },
    { formats: ["QRCode"], tryInvert: true, tryHarder: true, maxNumberOfSymbols: 1 },
  );
  const hit = results.find((r) => r.isValid && r.text === expected);
  const js = jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" });
  return { zxing: !!hit, jsqr: js?.data === expected, inverted: !!hit?.isInverted };
}

export interface ScanCondition {
  name: string;
  detail: string;
  zxing: boolean;
  jsqr: boolean;
}

export interface ScanReport {
  /**
   * Judged on zxing, the decoder closest to phone cameras.
   * "reliable": reads under every condition. "fragile": reads cleanly but
   * fails a harder condition. "unreadable": fails even the clean renders.
   */
  verdict: "reliable" | "fragile" | "unreadable";
  zxingPassed: number;
  /** jsQR is much weaker; it measures compatibility with older and web-based scanners. */
  jsqrPassed: number;
  total: number;
  inverted: boolean;
  conditions: ScanCondition[];
}

/**
 * Render the SVG under several conditions and try to decode each one with two
 * decoders: zxing-cpp (strong, like a good phone camera app) and jsQR (weak,
 * like many web-based and older scanners).
 *
 * @param modules modules per side of the QR code, used to pick render sizes
 */
export async function scanCheck(
  svg: string,
  expected: string,
  modules: number,
): Promise<ScanReport> {
  // We don't know the preset's margin, so assume a typical 4 modules each side.
  const width = (ppm: number) => (modules + 8) * ppm;
  const cases: { name: string; detail: string; make: () => Raster }[] = [
    { name: "large", detail: "~8px per module", make: () => rasterize(svg, width(8)) },
    { name: "medium", detail: "~4px per module", make: () => rasterize(svg, width(4)) },
    {
      name: "small",
      detail: "~2px per module (far away or printed tiny)",
      make: () => rasterize(svg, width(2)),
    },
    {
      name: "blurred",
      detail: "~6px per module, gaussian blur of 0.4 modules (out of focus)",
      make: () => gaussianBlur(rasterize(svg, width(6)), 6 * 0.4),
    },
    {
      name: "dim and noisy",
      detail: "~6px per module, 50% contrast plus sensor noise (bad lighting)",
      make: () => degrade(rasterize(svg, width(6)), 0.5, 18),
    },
  ];

  const conditions: ScanCondition[] = [];
  let inverted = false;
  for (const c of cases) {
    const img = c.make();
    const result = await decode(pad(img, Math.round(img.width * 0.08)), expected);
    inverted ||= result.inverted;
    conditions.push({ name: c.name, detail: c.detail, zxing: result.zxing, jsqr: result.jsqr });
  }

  const zxingPassed = conditions.filter((c) => c.zxing).length;
  const jsqrPassed = conditions.filter((c) => c.jsqr).length;
  const total = conditions.length;
  const cleanPass = conditions.slice(0, 2).some((c) => c.zxing);
  const verdict = zxingPassed === total ? "reliable" : cleanPass ? "fragile" : "unreadable";
  return { verdict, zxingPassed, jsqrPassed, total, inverted, conditions };
}

export function formatReport(r: ScanReport): string {
  const mark = (ok: boolean) => (ok ? "pass" : "FAIL");
  let out = `Scan check: ${r.verdict} (zxing ${r.zxingPassed}/${r.total}, jsQR ${r.jsqrPassed}/${r.total})\n`;
  for (const c of r.conditions) {
    out += `- ${c.name} (${c.detail}): zxing ${mark(c.zxing)}, jsQR ${mark(c.jsqr)}\n`;
  }
  if (r.inverted) {
    out +=
      "Note: reads as light-on-dark (inverted). Many phone cameras handle this, but some scanners don't.\n";
  }
  out +=
    "The verdict is judged on zxing, a strong decoder close to a good phone camera app. jsQR is weak, closer to older or web-based scanners: failing it is a compatibility warning, not a dealbreaker. Neither replaces testing with real phones.";
  return out;
}
