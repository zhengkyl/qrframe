// Runs one preset render in a worker thread, so a slow or crashing preset
// can be killed, and so every render loads the preset's file afresh.
//
// This is NOT a security sandbox. It blocks network globals and any import
// other than "qrframe" and relative files, which stops accidents (a preset
// fetching from a CDN, pulling in node:fs). Code that sets out to escape can.

import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { extname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parentPort, workerData } from "node:worker_threads";
import { generateQR, resolveParams, type ParamsSchema, type Preset, type QrOptions } from "qrframe";

export type PresetSource =
  | { kind: "builtin"; id: string }
  | { kind: "file"; path: string }
  | { kind: "code"; path: string };

export interface WorkerInput {
  source: PresetSource;
  text: string;
  params: Record<string, unknown>;
  qrOptions: QrOptions;
}

export type WorkerOutput =
  | {
      ok: true;
      svg: string;
      name: string;
      description: string;
      params: Record<string, unknown>;
      qr: { version: number; size: number; errorCorrection: string; mask: number };
    }
  | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Import restrictions
// ---------------------------------------------------------------------------

const qrframeEntry = import.meta.resolve("qrframe");
// packages/qrframe/dist/index.js -> packages/qrframe/
const qrframeRoot = new URL("..", qrframeEntry).href;
const selfUrl = import.meta.url;

function trusted(parentURL: string | undefined) {
  return (
    parentURL === undefined ||
    parentURL === selfUrl ||
    parentURL.startsWith(qrframeRoot) ||
    parentURL.includes("/node_modules/")
  );
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (trusted(context.parentURL)) return nextResolve(specifier, context);
    if (specifier === "qrframe" || specifier.startsWith("qrframe/")) {
      // Always our copy, whatever the user's project has installed.
      return { url: import.meta.resolve(specifier), shortCircuit: true };
    }
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      const result = nextResolve(specifier, context);
      if (result.url.startsWith("file:")) return result;
    }
    throw new Error(
      `Presets can only import "qrframe" and relative files, so the same code works in any app. Blocked: import "${specifier}"`,
    );
  },
});

for (const name of ["fetch", "WebSocket", "XMLHttpRequest", "EventSource"]) {
  Object.defineProperty(globalThis, name, { value: undefined, configurable: true });
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

/** Image params may be given as local file paths; inline them as data URLs. */
function inlineImages(schema: ParamsSchema, params: Record<string, unknown>) {
  const inline = (value: unknown, key: string) => {
    if (typeof value !== "string" || /^(https?:|data:)/.test(value)) return value;
    const mime = MIME[extname(value).toLowerCase()];
    if (!mime)
      throw new Error(`${key}: unsupported image type "${value}" (use png, jpg, gif, webp or svg)`);
    const bytes = readFileSync(resolve(value));
    return `data:${mime};base64,${bytes.toString("base64")}`;
  };
  const out = { ...params };
  for (const [key, spec] of Object.entries(schema)) {
    if (!(key in out)) continue;
    if (spec.type === "image") out[key] = inline(out[key], key);
    if (spec.type === "array" && spec.of.type === "image" && Array.isArray(out[key])) {
      out[key] = (out[key] as unknown[]).map((v, i) => inline(v, `${key}[${i}]`));
    }
  }
  return out;
}

function checkPreset(mod: Record<string, unknown>): Preset {
  if ("renderSVG" in mod || "renderCanvas" in mod || "paramsSchema" in mod) {
    throw new Error(
      "This is the old qrframe format (paramsSchema + renderSVG). Presets are now `export default definePreset({ name, description, params, render })`. Read the authoring_guide tool.",
    );
  }
  const p = mod.default as Partial<Preset> | undefined;
  if (!p || typeof p !== "object")
    throw new Error("The module needs `export default definePreset({...})`");
  for (const [key, type] of [
    ["name", "string"],
    ["description", "string"],
    ["params", "object"],
    ["render", "function"],
  ] as const) {
    if (typeof p[key] !== type) throw new Error(`The preset's \`${key}\` must be a ${type}`);
  }
  return p as Preset;
}

async function run(input: WorkerInput): Promise<WorkerOutput> {
  const { source } = input;
  let url: string;
  if (source.kind === "builtin") {
    url = import.meta.resolve(`qrframe/presets/${source.id}`);
  } else {
    url = pathToFileURL(resolve(source.path)).href;
  }
  const preset = checkPreset(await import(url));
  const params = resolveParams(preset.params, inlineImages(preset.params, input.params));
  const qr = generateQR(input.text, input.qrOptions);
  const svg: unknown = preset.render(qr, params);
  if (svg instanceof Promise)
    throw new Error("render() must be synchronous and return a string, not a Promise");
  if (typeof svg !== "string" || !svg.trimStart().startsWith("<svg")) {
    throw new Error("render() must return an SVG string starting with <svg");
  }
  return {
    ok: true,
    svg,
    name: preset.name,
    description: preset.description,
    params,
    qr: { version: qr.version, size: qr.size, errorCorrection: qr.errorCorrection, mask: qr.mask },
  };
}

function describeError(e: unknown, source: PresetSource): string {
  if (!(e instanceof Error)) return String(e);
  if (e.name === "ParamError") return e.message;
  // Keep only stack frames from the preset itself.
  const file =
    source.kind === "builtin" ? "/presets/" : fileURLToPath(pathToFileURL(resolve(source.path)));
  const frames = (e.stack ?? "")
    .split("\n")
    .slice(1)
    .filter((l) => l.includes(file))
    .map((l) => l.replace(/file:\/\/[^\s)]*\//, ""));
  return [`${e.name}: ${e.message}`, ...frames].join("\n");
}

if (parentPort) {
  const input = workerData as WorkerInput;
  run(input)
    .catch((e): WorkerOutput => ({ ok: false, error: describeError(e, input.source) }))
    .then((out) => parentPort!.postMessage(out));
}
