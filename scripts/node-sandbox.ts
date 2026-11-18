// Runs student programs in Pyodide under Node with the same harness and 5s timeout as the browser.
import { Worker } from "node:worker_threads";
import { matchOutput } from "../src/lib/grading/match";
import type { RunResult, TestCase } from "../src/lib/types";

const WORKER = new URL("./node-sandbox-worker.mjs", import.meta.url);

interface RawRun {
  stdout: string;
  stderr: string;
  exception: RunResult["exception"];
  note: string | null;
  timed_out: boolean;
  duration_ms: number;
}

function spawn(): { worker: Worker; ready: Promise<void> } {
  const worker = new Worker(WORKER);
  const ready = new Promise<void>((resolve, reject) => {
    worker.once("message", (m) => (m.type === "ready" ? resolve() : reject(new Error("bad init"))));
    worker.once("error", reject);
  });
  return { worker, ready };
}

export async function runTestsNode(
  files: Record<string, string>,
  entry: string,
  tests: TestCase[],
  timeoutMs = 5000,
): Promise<RunResult[]> {
  let slot = spawn();
  const out: RunResult[] = [];
  for (const test of tests) {
    await slot.ready;
    const started = Date.now();
    const raw = await new Promise<RawRun>((resolve) => {
      const onMessage = (m: { result: Omit<RawRun, "timed_out"> }) => {
        clearTimeout(timer);
        resolve({ ...m.result, timed_out: false });
      };
      const timer = setTimeout(() => {
        slot.worker.off("message", onMessage);
        void slot.worker.terminate();
        slot = spawn();
        resolve({
          stdout: "",
          stderr: "",
          exception: null,
          note: "The program didn't finish within 5 seconds.",
          timed_out: true,
          duration_ms: Date.now() - started,
        });
      }, timeoutMs);
      slot.worker.once("message", onMessage);
      slot.worker.postMessage({ id: 1, files, entry, inputs: test.stdin_inputs });
    });
    const match = matchOutput(raw.stdout, test);
    out.push({ test_id: test.id, ...raw, passed: !raw.exception && !raw.timed_out && match.passed });
  }
  await slot.worker.terminate();
  return out;
}
