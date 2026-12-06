#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { paramLabel, type ParamSpec } from "qrframe";
import { presets } from "qrframe/presets";
import { GUIDE, INSTRUCTIONS } from "./guide.js";
import { runPreset, type PresetRef } from "./run.js";
import { formatReport, scanCheck, toPng } from "./scan.js";

// stdout is the MCP channel; keep stray logging off it.
console.log = console.error;

const server = new McpServer({ name: "qrframe", version: "0.1.0" }, { instructions: INSTRUCTIONS });

function describeParam(key: string, spec: ParamSpec) {
  const { label: _label, description, ...rest } = spec;
  return { key, label: paramLabel(key, spec), ...rest, ...(description && { description }) };
}

server.registerTool(
  "list_presets",
  {
    title: "List presets",
    description: "List the built-in QR designs with their descriptions and params.",
    annotations: { readOnlyHint: true },
  },
  async () => {
    const list = Object.entries(presets).map(([id, p]) => ({
      id,
      name: p.name,
      description: p.description,
      params: Object.entries(p.params).map(([k, s]) => describeParam(k, s)),
    }));
    return { content: [{ type: "text", text: JSON.stringify(list, null, 1) }] };
  },
);

server.registerTool(
  "get_preset",
  {
    title: "Get preset source",
    description: "Get the source code of a built-in preset, to learn from or to copy and modify.",
    inputSchema: { id: z.string().describe("Preset id from list_presets") },
    annotations: { readOnlyHint: true },
  },
  async ({ id }) => {
    if (!(id in presets)) {
      return error(`No preset "${id}". Built-in presets: ${Object.keys(presets).join(", ")}`);
    }
    const path = fileURLToPath(import.meta.resolve(`qrframe/presets/${id}`));
    return { content: [{ type: "text", text: readFileSync(path, "utf8") }] };
  },
);

server.registerTool(
  "authoring_guide",
  {
    title: "Preset authoring guide",
    description:
      "How to write a qrframe preset: the module format, the qr data, param types, and rules for keeping designs scannable. Read before writing or editing preset code.",
    annotations: { readOnlyHint: true },
  },
  async () => ({ content: [{ type: "text", text: GUIDE }] }),
);

server.registerTool(
  "render",
  {
    title: "Render QR design",
    description:
      "Render a QR design to an image and check that it scans. Give exactly one of preset (built-in id), file (path to a preset .js file) or code (preset source). Returns the image, the full params used, and a scan report from two decoders under several conditions.",
    inputSchema: {
      text: z.string().min(1).default("https://example.com").describe("The text or URL to encode"),
      preset: z.string().optional().describe("Built-in preset id"),
      file: z
        .string()
        .optional()
        .describe(
          "Path to a preset .js file. Re-read on every render, so edit it and render again.",
        ),
      code: z
        .string()
        .optional()
        .describe(
          "Preset source code, for quick experiments. Prefer file for anything you'll keep.",
        ),
      params: z
        .record(z.string(), z.unknown())
        .default({})
        .describe(
          "Params to change from their defaults. Image params also accept a local file path.",
        ),
      qr: z
        .object({
          minErrorCorrection: z.enum(["L", "M", "Q", "H"]).optional(),
          minVersion: z.number().int().min(1).max(40).optional(),
          mask: z.number().int().min(0).max(7).optional(),
        })
        .default({})
        .describe("QR encoding options. Raise minErrorCorrection for heavily decorated designs."),
      check: z.boolean().default(true).describe("Run the scan check (about a second)"),
      imageWidth: z
        .number()
        .int()
        .min(64)
        .max(2048)
        .default(512)
        .describe("Width of the returned image in px"),
      saveSvg: z.string().optional().describe("Also write the SVG to this path"),
      savePng: z.string().optional().describe("Also write the PNG (at imageWidth) to this path"),
    },
  },
  async (args) => {
    const refs = [
      args.preset !== undefined && { preset: args.preset },
      args.file !== undefined && { file: args.file },
      args.code !== undefined && { code: args.code },
    ].filter(Boolean) as PresetRef[];
    if (refs.length !== 1) return error("Give exactly one of preset, file or code.");
    const ref = refs[0];
    if ("preset" in ref && !(ref.preset in presets)) {
      return error(
        `No preset "${ref.preset}". Built-in presets: ${Object.keys(presets).join(", ")}`,
      );
    }

    const { output, logs } = await runPreset(ref, {
      text: args.text,
      params: args.params,
      qrOptions: args.qr,
    });
    const logText = logs ? `\n\nConsole output:\n${logs}` : "";
    if (!output.ok) return error(output.error + logText);

    let png: Buffer;
    try {
      png = toPng(output.svg, args.imageWidth);
    } catch (e) {
      return error(`render() returned SVG that couldn't be drawn: ${(e as Error).message}`);
    }

    const lines = [
      `${output.name}: ${args.text}`,
      `QR version ${output.qr.version} (${output.qr.size}x${output.qr.size} modules), error correction ${output.qr.errorCorrection}, mask ${output.qr.mask}. SVG ${(output.svg.length / 1024).toFixed(1)} KB.`,
      `Params: ${JSON.stringify(output.params, (_k, v) => (typeof v === "string" && v.length > 80 ? v.slice(0, 40) + "…" : v))}`,
    ];
    if (args.check) {
      lines.push("", formatReport(await scanCheck(output.svg, args.text, output.qr.size)));
    }
    if (args.saveSvg) {
      writeFileSync(resolve(args.saveSvg), output.svg);
      lines.push(`Saved SVG to ${resolve(args.saveSvg)}`);
    }
    if (args.savePng) {
      writeFileSync(resolve(args.savePng), png);
      lines.push(`Saved PNG to ${resolve(args.savePng)}`);
    }

    return {
      content: [
        { type: "image", data: png.toString("base64"), mimeType: "image/png" },
        { type: "text", text: lines.join("\n") + logText },
      ],
    };
  },
);

function error(text: string) {
  return { isError: true, content: [{ type: "text" as const, text }] };
}

await server.connect(new StdioServerTransport());
