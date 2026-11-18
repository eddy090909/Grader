"use client";
// A small pool of Pyodide workers. Each test runs in a worker; if it takes longer than the
// timeout the worker is terminated and replaced with a fresh one.

import type { ExceptionInfo } from "../types";

export interface RawRun {
  stdout: string;
  stderr: string;
  exception: ExceptionInfo | null;
  note: string | null;
  duration_ms: number;
  timed_out: boolean;
}

export interface RunJob {
  files: Record<string, string>;
  entry: string;
  inputs: string[];
}

interface Slot {
  worker: Worker;
  ready: Promise<void>;
  busy: boolean;
}

const WORKER_URL = "/sandbox/worker.js";

export class SandboxPool {
  private slots: Slot[] = [];
  private queue: { job: RunJob; resolve: (r: RawRun) => void }[] = [];
  private nextId = 1;
  private disposed = false;

  constructor(private size = 3, private timeoutMs = 5000) {
    for (let i = 0; i < size; i++) this.slots.push(this.spawn());
  }

  private spawn(): Slot {
    const worker = new Worker(WORKER_URL);
    const ready = new Promise<void>((resolve, reject) => {
      const onMsg = (ev: MessageEvent) => {
        if (ev.data?.type === "ready") {
          worker.removeEventListener("message", onMsg);
          resolve();
        } else if (ev.data?.type === "init_error") {
          worker.removeEventListener("message", onMsg);
          reject(new Error(ev.data.message));
        }
      };
      worker.addEventListener("message", onMsg);
      worker.addEventListener("error", (e) => reject(new Error(e.message || "Sandbox failed to start")));
    });
    ready.catch(() => {});
    return { worker, ready, busy: false };
  }

  run(job: RunJob): Promise<RawRun> {
    return new Promise((resolve) => {
      this.queue.push({ job, resolve });
      this.pump();
    });
  }

  private pump() {
    if (this.disposed) return;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot.busy || !this.queue.length) continue;
      const task = this.queue.shift()!;
      slot.busy = true;
      this.execute(i, task.job).then((r) => {
        task.resolve(r);
        this.pump();
      });
    }
  }

  private async execute(index: number, job: RunJob): Promise<RawRun> {
    let slot = this.slots[index];
    try {
      await slot.ready;
    } catch (e) {
      // Worker failed to start: replace it and report a sandbox error for this job.
      slot.worker.terminate();
      this.slots[index] = this.spawn();
      return {
        stdout: "",
        stderr: String(e),
        exception: { type: "SandboxError", message: "The Python sandbox failed to start.", line: null },
        note: null,
        duration_ms: 0,
        timed_out: false,
      };
    }
    const id = this.nextId++;
    const started = performance.now();
    const result = await new Promise<RawRun>((resolve) => {
      const timer = setTimeout(() => {
        slot.worker.removeEventListener("message", onMsg);
        slot.worker.terminate();
        this.slots[index] = this.spawn();
        slot = this.slots[index];
        resolve({
          stdout: "",
          stderr: "",
          exception: null,
          note: "The program didn't finish within 5 seconds.",
          duration_ms: Math.round(performance.now() - started),
          timed_out: true,
        });
      }, this.timeoutMs);
      const onMsg = (ev: MessageEvent) => {
        if (ev.data?.type !== "result" || ev.data.id !== id) return;
        clearTimeout(timer);
        slot.worker.removeEventListener("message", onMsg);
        resolve({ ...ev.data.result, timed_out: false });
      };
      slot.worker.addEventListener("message", onMsg);
      slot.worker.postMessage({ type: "run", id, files: job.files, entry: job.entry, inputs: job.inputs });
    });
    this.slots[index].busy = false;
    return result;
  }

  dispose() {
    this.disposed = true;
    for (const s of this.slots) s.worker.terminate();
    this.slots = [];
  }
}

let shared: SandboxPool | null = null;
/** One pool per page; 3 workers. */
export function getPool(): SandboxPool {
  if (!shared) shared = new SandboxPool(3, 5000);
  return shared;
}
