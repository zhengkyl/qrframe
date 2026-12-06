import { generate, Module, type Ecl, type Mask } from "furious-qr";

export { Module };

// ---------------------------------------------------------------------------
// QR codes
// ---------------------------------------------------------------------------

export type ErrorCorrection = "L" | "M" | "Q" | "H";
const ECL_LETTERS: ErrorCorrection[] = ["L", "M", "Q", "H"];

export interface QrOptions {
  /** Smallest version (1-40) to use. Default 1. */
  minVersion?: number;
  /** Largest version (1-40) to use. Default 40. */
  maxVersion?: number;
  /**
   * Lowest error correction to accept. Default "L". The encoder raises it as
   * far as it can without growing the code, so this is a floor, not a target.
   * Heavily decorated designs should ask for "Q" or "H".
   */
  minErrorCorrection?: ErrorCorrection;
  /** Highest error correction to allow. Default "H". */
  maxErrorCorrection?: ErrorCorrection;
  /** Mask pattern 0-7. Default 2. */
  mask?: number;
}

/** What a preset's `render` receives. */
export interface QrCode {
  /** The encoded text. */
  text: string;
  version: number;
  /** Modules per side: `version * 4 + 17`. The quiet zone is not included. */
  size: number;
  errorCorrection: ErrorCorrection;
  mask: number;
  /**
   * `size * size` modules in row-major order: `matrix[y * size + x]`.
   * Each entry is a bit set of {@link Module} flags; `& Module.ON` means dark.
   */
  matrix: Uint8Array;
}

export function generateQR(text: string, options: QrOptions = {}): QrCode {
  const ecl = (letter: ErrorCorrection | undefined, fallback: Ecl): Ecl => {
    if (letter === undefined) return fallback;
    const i = ECL_LETTERS.indexOf(letter);
    if (i < 0) throw new RangeError(`Unknown error correction "${letter}", expected L, M, Q or H`);
    return i as Ecl;
  };
  // furious-qr spreads options over its defaults, so leave unset keys out entirely
  const qr = generate(text, {
    minVersion: options.minVersion ?? 1,
    maxVersion: options.maxVersion ?? 40,
    minEcl: ecl(options.minErrorCorrection, 0),
    maxEcl: ecl(options.maxErrorCorrection, 3),
    ...(options.mask !== undefined && { mask: options.mask as Mask }),
  });
  return {
    text,
    version: qr.version,
    size: qr.version * 4 + 17,
    errorCorrection: ECL_LETTERS[qr.ecl],
    mask: qr.mask,
    matrix: qr.matrix,
  };
}

/** Top-left corners of the three finder patterns (each 7x7 modules). */
export function finderPositions(qr: Pick<QrCode, "size">): [number, number][] {
  return [
    [0, 0],
    [qr.size - 7, 0],
    [0, qr.size - 7],
  ];
}

// ---------------------------------------------------------------------------
// Params
// ---------------------------------------------------------------------------

interface ParamCommon {
  /** Shown in UIs. Defaults to the key, split into words ("radiusOffset" -> "Radius offset"). */
  label?: string;
  /** What the param does. Shown as help text, and read by AI agents. */
  description?: string;
}

export interface NumberParam extends ParamCommon {
  type: "number";
  default?: number;
  min?: number;
  max?: number;
  step?: number;
}
export interface BooleanParam extends ParamCommon {
  type: "boolean";
  default?: boolean;
}
/** A hex color: #rgb, #rgba, #rrggbb or #rrggbbaa. */
export interface ColorParam extends ParamCommon {
  type: "color";
  default?: string;
}
export interface SelectParam extends ParamCommon {
  type: "select";
  options: readonly string[];
  default?: string;
}
/** An image URL (https: or data:), or null for none. */
export interface ImageParam extends ParamCommon {
  type: "image";
  default?: string | null;
}
export type ScalarParam = NumberParam | BooleanParam | ColorParam | SelectParam | ImageParam;
export interface ArrayParam extends ParamCommon {
  type: "array";
  of: ScalarParam;
  default?: unknown[];
  minLength?: number;
  maxLength?: number;
}
export type ParamSpec = ScalarParam | ArrayParam;
export type ParamsSchema = Record<string, ParamSpec>;

type ScalarValue<P> = P extends NumberParam
  ? number
  : P extends BooleanParam
    ? boolean
    : P extends ColorParam
      ? string
      : P extends SelectParam
        ? P["options"][number]
        : P extends ImageParam
          ? string | null
          : never;
type ParamValue<P> = P extends ArrayParam ? ScalarValue<P["of"]>[] : ScalarValue<P>;
export type ParamValues<S extends ParamsSchema> = { [K in keyof S]: ParamValue<S[K]> };

export class ParamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ParamError";
  }
}

const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const IMAGE_URL = /^(?:https?:|data:image\/)[^"'<>\s]*$/;

function scalarDefault(spec: ScalarParam): unknown {
  if (spec.default !== undefined) return spec.default;
  switch (spec.type) {
    case "number":
      return spec.min ?? 0;
    case "boolean":
      return false;
    case "color":
      return "#000000";
    case "select":
      return spec.options[0];
    case "image":
      return null;
  }
}

function checkScalar(spec: ScalarParam, value: unknown, path: string): unknown {
  switch (spec.type) {
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new ParamError(`${path} must be a finite number, got ${JSON.stringify(value)}`);
      }
      if (
        (spec.min !== undefined && value < spec.min) ||
        (spec.max !== undefined && value > spec.max)
      ) {
        throw new ParamError(
          `${path} must be between ${spec.min ?? "-∞"} and ${spec.max ?? "∞"}, got ${value}`,
        );
      }
      return value;
    }
    case "boolean":
      if (typeof value !== "boolean") throw new ParamError(`${path} must be true or false`);
      return value;
    case "color":
      if (typeof value !== "string" || !HEX_COLOR.test(value)) {
        throw new ParamError(
          `${path} must be a hex color like "#1a2b3c", got ${JSON.stringify(value)}`,
        );
      }
      return value;
    case "select":
      if (typeof value !== "string" || !spec.options.includes(value)) {
        throw new ParamError(
          `${path} must be one of ${spec.options.map((o) => JSON.stringify(o)).join(", ")}`,
        );
      }
      return value;
    case "image":
      if (value === null) return null;
      if (typeof value !== "string" || !IMAGE_URL.test(value)) {
        throw new ParamError(`${path} must be null, an https: URL or a data:image/ URL`);
      }
      return value;
  }
}

/** Every param at its default value. */
export function defaultParams<S extends ParamsSchema>(schema: S): ParamValues<S> {
  const out: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(schema)) {
    out[key] = spec.type === "array" ? [...(spec.default ?? [])] : scalarDefault(spec);
  }
  return out as ParamValues<S>;
}

/**
 * Fill in defaults and validate. Throws {@link ParamError} on unknown keys or
 * bad values, so a typo never silently falls back to the default.
 */
export function resolveParams<S extends ParamsSchema>(
  schema: S,
  input: Partial<Record<string, unknown>> = {},
): ParamValues<S> {
  const unknown = Object.keys(input).filter((k) => !(k in schema));
  if (unknown.length > 0) {
    throw new ParamError(
      `Unknown param${unknown.length > 1 ? "s" : ""} ${unknown.join(", ")}. Valid params: ${Object.keys(schema).join(", ")}`,
    );
  }
  const out = defaultParams(schema) as Record<string, unknown>;
  for (const [key, spec] of Object.entries(schema)) {
    const value = input[key];
    if (value === undefined) continue;
    if (spec.type === "array") {
      if (!Array.isArray(value)) throw new ParamError(`${key} must be an array`);
      if (spec.minLength !== undefined && value.length < spec.minLength) {
        throw new ParamError(`${key} needs at least ${spec.minLength} items`);
      }
      if (spec.maxLength !== undefined && value.length > spec.maxLength) {
        throw new ParamError(`${key} allows at most ${spec.maxLength} items`);
      }
      out[key] = value.map((v, i) => checkScalar(spec.of, v, `${key}[${i}]`));
    } else {
      out[key] = checkScalar(spec, value, key);
    }
  }
  return out as ParamValues<S>;
}

/** "radiusOffset" -> "Radius offset" */
export function paramLabel(key: string, spec: ParamSpec): string {
  if (spec.label) return spec.label;
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------

export interface Preset<S extends ParamsSchema = ParamsSchema> {
  name: string;
  /** One or two sentences on the look. Shown in galleries and read by AI agents. */
  description: string;
  params: S;
  /**
   * Draw the code as an SVG string. Must be synchronous and deterministic:
   * the same qr and params always give the same SVG. Use {@link seededRandom}
   * for randomness.
   */
  render(qr: QrCode, params: ParamValues<S>): string;
}

/** Identity function that gives `render` typed params. */
export function definePreset<S extends ParamsSchema>(preset: Preset<S>): Preset<S> {
  return preset;
}

/**
 * Render a preset to an SVG string.
 *
 * @param input the text to encode, or a code from {@link generateQR}
 * @param params any params to change from their defaults
 */
export function renderQR<S extends ParamsSchema>(
  preset: Preset<S>,
  input: string | QrCode,
  params: Partial<ParamValues<S>> = {},
  options: QrOptions = {},
): string {
  const qr = typeof input === "string" ? generateQR(input, options) : input;
  return preset.render(qr, resolveParams(preset.params, params));
}

// ---------------------------------------------------------------------------
// Helpers for writing presets
// ---------------------------------------------------------------------------

/** Deterministic PRNG (splitmix32). Returns a function giving floats in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x9e3779b9) | 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t = t ^ (t >>> 15);
    t = Math.imul(t, 0x735a2d97);
    return ((t = t ^ (t >>> 15)) >>> 0) / 4294967296;
  };
}

/** Format a number for SVG output: at most 2 decimals, no trailing zeros. */
export function fmt(n: number): string {
  return String(Math.round(n * 100) / 100);
}
