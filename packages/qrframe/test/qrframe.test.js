import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Module,
  ParamError,
  defaultParams,
  generateQR,
  paramLabel,
  renderQR,
  resolveParams,
  seededRandom,
} from "qrframe";
import { presets } from "qrframe/presets";

const schema = {
  size: { type: "number", min: 0, max: 2, default: 1 },
  color: { type: "color", default: "#123456" },
  shape: { type: "select", options: ["Square", "Circle"] },
  logo: { type: "image" },
  palette: { type: "array", of: { type: "color" }, default: ["#000"], minLength: 1 },
  flag: { type: "boolean" },
};

test("generateQR", () => {
  const qr = generateQR("hello");
  assert.equal(qr.text, "hello");
  assert.equal(qr.size, qr.version * 4 + 17);
  assert.equal(qr.matrix.length, qr.size * qr.size);
  assert.ok(qr.matrix[0] & Module.ON && qr.matrix[0] & Module.FINDER);
  assert.equal(generateQR("hello", { minErrorCorrection: "H" }).errorCorrection, "H");
  assert.ok(generateQR("hello", { minVersion: 5 }).version >= 5);
  assert.throws(() => generateQR("hello", { minErrorCorrection: "X" }), RangeError);
});

test("defaults", () => {
  assert.deepEqual(defaultParams(schema), {
    size: 1,
    color: "#123456",
    shape: "Square",
    logo: null,
    palette: ["#000"],
    flag: false,
  });
});

test("resolveParams validates", () => {
  assert.equal(resolveParams(schema, { size: 2 }).size, 2);
  assert.throws(
    () => resolveParams(schema, { sise: 1 }),
    /Unknown param sise\. Valid params: size, color/,
  );
  assert.throws(() => resolveParams(schema, { size: 3 }), ParamError);
  assert.throws(() => resolveParams(schema, { size: NaN }), ParamError);
  assert.throws(() => resolveParams(schema, { color: 'red" onload="x' }), /hex color/);
  assert.throws(() => resolveParams(schema, { shape: "Star" }), /one of "Square", "Circle"/);
  assert.throws(() => resolveParams(schema, { logo: "javascript:alert(1)" }), ParamError);
  assert.throws(
    () => resolveParams(schema, { logo: 'https://x.com/a.png"/><script>' }),
    ParamError,
  );
  assert.equal(resolveParams(schema, { logo: "https://x.com/a.png" }).logo, "https://x.com/a.png");
  assert.throws(() => resolveParams(schema, { palette: [] }), /at least 1/);
  assert.throws(() => resolveParams(schema, { palette: ["#fff", "nope"] }), /palette\[1\]/);
});

test("paramLabel", () => {
  assert.equal(paramLabel("radiusOffset", { type: "number" }), "Radius offset");
  assert.equal(paramLabel("x", { type: "number", label: "Custom" }), "Custom");
});

test("seededRandom is deterministic", () => {
  const a = seededRandom(7);
  const b = seededRandom(7);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});

test("every preset renders deterministically with its defaults", () => {
  for (const [id, preset] of Object.entries(presets)) {
    const svg = renderQR(preset, "https://example.com");
    assert.match(svg, /^<svg [^>]*viewBox=/, id);
    assert.equal(svg, renderQR(preset, "https://example.com"), id);
  }
});
