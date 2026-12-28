"use client";
import { useSyncExternalStore } from "react";
import { getSaveState, retryFailedSaves, subscribeSaveState } from "./gradeOps";

/** Small "Saving… / Saved / Not saved — Retry" status for review edits. */
export default function SaveIndicator() {
  const s = useSyncExternalStore(subscribeSaveState, getSaveState, getSaveState);
  if (s.state === "idle") return null;
  if (s.state === "saving") return <span className="text-xs text-slate-500" role="status">Saving…</span>;
  if (s.state === "saved") return <span className="text-xs text-emerald-700" role="status">✓ All changes saved</span>;
  return (
    <span className="flex items-center gap-2 rounded-md bg-red-50 px-2 py-1 text-xs text-red-800" role="alert">
      {s.message}
      <button className="font-medium underline" onClick={retryFailedSaves}>Retry</button>
    </span>
  );
}
