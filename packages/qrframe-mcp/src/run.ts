import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Worker } from "node:worker_threads";
import type { PresetSource, WorkerInput, WorkerOutput } from "./worker.js";

const TIMEOUT_MS = Number(process.env.QRFRAME_RENDER_TIMEOUT_MS) || 10_000;

export type PresetRef = { preset: string } | { file: string } | { code: string };

function toSource(ref: PresetRef): PresetSource {
  if ("preset" in ref) return { kind: "builtin", id: ref.preset };
  if ("file" in ref) return { kind: "file", path: ref.file };
  // Write inline code to a file so stack traces have line numbers.
  const dir = join(tmpdir(), "qrframe-mcp");
  mkdirSync(dir, { recursive: true });
  const hash = createHash("sha256").update(ref.code).digest("hex").slice(0, 12);
  const path = join(dir, `preset-${hash}.mjs`);
  writeFileSync(path, ref.code);
  return { kind: "code", path };
}

export interface RunResult {
  output: WorkerOutput;
  /** Anything the preset printed with console.log/error. */
  logs: string;
}

/** Render a preset in a fresh worker with a time and memory limit. */
export function runPreset(ref: PresetRef, input: Omit<WorkerInput, "source">): Promise<RunResult> {
  if ("file" in ref && !existsSync(resolve(ref.file))) {
    return Promise.resolve({
      output: { ok: false, error: `No such file: ${resolve(ref.file)}` },
      logs: "",
    });
  }
  const workerData: WorkerInput = { ...input, source: toSource(ref) };
  return new Promise((resolve) => {
    const worker = new Worker(new URL("./worker.js", import.meta.url), {
      workerData,
      resourceLimits: { maxOldGenerationSizeMb: 512 },
      // Don't let preset output reach our stdout: that's the MCP channel.
      stdout: true,
      stderr: true,
    });
    let logs = "";
    worker.stdout.on("data", (d) => (logs += d));
    worker.stderr.on("data", (d) => (logs += d));

    let done = false;
    const finish = (output: WorkerOutput) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      void worker.terminate();
      resolve({ output, logs: logs.trim() });
    };
    const timer = setTimeout(
      () =>
        finish({
          ok: false,
          error: `Render took over ${TIMEOUT_MS / 1000}s and was stopped. Is there an infinite loop?`,
        }),
      TIMEOUT_MS,
    );
    // Wait for the worker to exit on its own after replying, so all of its
    // console output has arrived.
    let result: WorkerOutput | undefined;
    worker.on("message", (out: WorkerOutput) => (result = out));
    worker.on("error", (e) =>
      finish({
        ok: false,
        error:
          e.name === "ERR_WORKER_OUT_OF_MEMORY" || /memory/i.test(e.message)
            ? "Render ran out of memory (limit 512 MB)."
            : `${e.name}: ${e.message}`,
      }),
    );
    worker.on("exit", (code) =>
      finish(result ?? { ok: false, error: `Render exited unexpectedly (code ${code})` }),
    );
  });
}
