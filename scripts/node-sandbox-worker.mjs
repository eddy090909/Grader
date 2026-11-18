// worker_threads twin of public/sandbox/worker.js, used by scripts/eval-models.ts.
import { parentPort } from "node:worker_threads";
import { readFileSync } from "node:fs";
import { loadPyodide } from "pyodide";

const harness = readFileSync(new URL("../public/sandbox/harness.py", import.meta.url), "utf8");
const pyodide = await loadPyodide();
pyodide.runPython(harness);
const runStudent = pyodide.globals.get("run_student");
parentPort.postMessage({ type: "ready" });
parentPort.on("message", (msg) => {
  const json = runStudent(JSON.stringify({ files: msg.files, entry: msg.entry, inputs: msg.inputs }));
  parentPort.postMessage({ type: "result", id: msg.id, result: JSON.parse(json) });
});
