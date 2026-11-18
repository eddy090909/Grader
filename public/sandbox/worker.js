/* Pyodide sandbox worker. Runs one student program per "run" message.
 * The main thread enforces the per-test timeout by terminating this worker. */
/* global importScripts, loadPyodide */
importScripts("/pyodide/pyodide.js");


let pyodide = null;
let runStudent = null;

async function init() {
  const [py, harness] = await Promise.all([
    loadPyodide({ indexURL: "/pyodide/" }),
    fetch("/sandbox/harness.py").then((r) => r.text()),
  ]);
  pyodide = py;
  pyodide.runPython(harness);
  runStudent = pyodide.globals.get("run_student");
}

const ready = init().then(
  () => self.postMessage({ type: "ready" }),
  (e) => self.postMessage({ type: "init_error", message: String(e && e.message ? e.message : e) }),
);

self.onmessage = async (ev) => {
  const msg = ev.data;
  if (msg.type !== "run") return;
  await ready;
  try {
    const json = runStudent(JSON.stringify({ files: msg.files, entry: msg.entry, inputs: msg.inputs }));
    self.postMessage({ type: "result", id: msg.id, result: JSON.parse(json) });
  } catch (e) {
    self.postMessage({
      type: "result",
      id: msg.id,
      result: { stdout: "", stderr: String(e), exception: { type: "SandboxError", message: String(e).slice(0, 300), line: null }, note: null, duration_ms: 0 },
    });
  }
};
