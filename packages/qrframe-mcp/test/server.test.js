import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const serverPath = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "qrframe-mcp-test-"));
let client;

before(async () => {
  client = new Client({ name: "test", version: "0" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [serverPath],
      env: { ...process.env, QRFRAME_RENDER_TIMEOUT_MS: "2000" },
    }),
  );
});
after(() => client.close());

const text = (res) =>
  res.content
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");
const render = (args) => client.callTool({ name: "render", arguments: args });

test("lists tools and presets", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    "authoring_guide",
    "get_preset",
    "list_presets",
    "render",
  ]);
  const presets = JSON.parse(text(await client.callTool({ name: "list_presets", arguments: {} })));
  assert.deepEqual(
    presets.map((p) => p.id),
    ["basic", "circle", "neon", "blocks", "bubbles"],
  );
  assert.ok(presets[0].params.find((p) => p.key === "moduleSize" && p.label === "Module size"));
});

test("get_preset returns source", async () => {
  const res = await client.callTool({ name: "get_preset", arguments: { id: "neon" } });
  assert.match(text(res), /definePreset/);
});

test("renders every built-in preset", async () => {
  for (const preset of ["basic", "circle", "neon", "blocks", "bubbles"]) {
    const res = await render({ preset, text: "https://example.com/hello" });
    assert.ok(!res.isError, text(res));
    const image = res.content.find((c) => c.type === "image");
    assert.equal(Buffer.from(image.data, "base64").subarray(1, 4).toString(), "PNG");
    assert.match(text(res), /Scan check: (reliable|fragile|unreadable)/);
    console.log(preset, text(res).match(/Scan check: .*/)[0]);
  }
});

test("plain basic preset scans reliably", async () => {
  const res = await render({ preset: "basic", text: "https://example.com/hello" });
  assert.match(text(res), /Scan check: reliable/);
});

test("renders from a file and saves output", async () => {
  const file = join(dir, "mine.js");
  writeFileSync(
    file,
    `import { definePreset, Module } from "qrframe";
export default definePreset({
  name: "Mine", description: "test", params: { color: { type: "color", default: "#000000" } },
  render(qr, p) {
    console.log("hello from preset");
    let d = "";
    for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++)
      if (qr.matrix[y * qr.size + x] & Module.ON) d += "M" + x + "," + y + "h1v1h-1z";
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ' + (qr.size + 8) + " " + (qr.size + 8) + '"><rect x="-4" y="-4" width="100%" height="100%" fill="#fff"/><path fill="' + p.color + '" d="' + d + '"/></svg>';
  },
});`,
  );
  const svgPath = join(dir, "out.svg");
  const res = await render({ file, params: { color: "#223344" }, saveSvg: svgPath, check: false });
  assert.ok(!res.isError, text(res));
  assert.match(readFileSync(svgPath, "utf8"), /#223344/);
  assert.match(text(res), /hello from preset/);
});

test("rejects bad params with the valid keys", async () => {
  const res = await render({ preset: "basic", params: { colour: "#000" } });
  assert.ok(res.isError);
  assert.match(text(res), /Unknown param colour\. Valid params: margin, foreground/);
  const res2 = await render({ preset: "basic", params: { foreground: "red" } });
  assert.match(text(res2), /must be a hex color/);
});

test("blocks imports other than qrframe", async () => {
  const res = await render({
    code: `import fs from "node:fs"; export default { name: "x", description: "x", params: {}, render: () => "<svg/>" };`,
  });
  assert.ok(res.isError);
  assert.match(text(res), /Blocked: import "node:fs"/);
});

test("explains the old preset format", async () => {
  const res = await render({
    code: `export const paramsSchema = {}; export function renderSVG() { return "<svg/>"; }`,
  });
  assert.match(text(res), /old qrframe format/);
});

test("stops infinite loops", async () => {
  const res = await render({
    code: `export default { name: "x", description: "x", params: {}, render() { for (;;) {} } };`,
  });
  assert.ok(res.isError);
  assert.match(text(res), /was stopped/);
});

test("reports errors with the preset's line number", async () => {
  const res = await render({
    code: `export default { name: "x", description: "x", params: {},\n  render(qr) {\n    return qr.nope.boom;\n  } };`,
  });
  assert.ok(res.isError);
  assert.match(text(res), /TypeError.*\n.*preset-\w+\.mjs:3/);
});
