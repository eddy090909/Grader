"use client";
import { useState } from "react";
import { Button, inputClass } from "../ui";

export interface RuleOfferState {
  tag: string | undefined;
  label: string; // plain-language name of the mistake
  rubricItemId: string;
  change: { points?: number; removed?: boolean };
  /** other submissions with the same mistake that the change could also apply to */
  similarCount: number;
}

export default function RuleOffer({
  offer,
  assignmentId,
  onApplyAll,
  onClose,
}: {
  offer: RuleOfferState;
  assignmentId: string;
  onApplyAll?: () => Promise<string | void>;
  onClose: () => void;
}) {
  const [match, setMatch] = useState(offer.label);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const action = offer.change.removed ? "never deduct" : `deduct ${offer.change.points} point${offer.change.points === 1 ? "" : "s"}`;

  async function applyAll() {
    if (!onApplyAll) return;
    setBusy("apply");
    const note = await onApplyAll();
    setBusy(null);
    setDone((d) => [...d, `Applied to ${offer.similarCount} more`]);
    if (note) setWarning(note);
  }

  async function saveRule() {
    setBusy("rule");
    setError(null);
    const res = await fetch(`/api/assignments/${assignmentId}/rules`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        offer.change.removed
          ? { match, action: "never deduct", rubric_item_id: offer.rubricItemId }
          : { match, points: offer.change.points, rubric_item_id: offer.rubricItemId },
      ),
    });
    setBusy(null);
    if (!res.ok) return setError((await res.json().catch(() => ({}))).error ?? "Couldn't save the rule.");
    setDone((d) => [...d, "Rule saved — every TA grading this assignment gets it"]);
  }

  return (
    <div className="fixed bottom-4 right-4 z-30 w-[380px] max-w-[calc(100vw-2rem)] rounded-lg border border-indigo-200 bg-white p-4 shadow-xl" role="dialog" aria-label="Apply to all similar" data-testid="rule-offer">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm font-semibold">Apply to all similar?</h3>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-700" aria-label="Close">✕</button>
      </div>
      <p className="mt-1 text-sm text-slate-600">
        You chose to <b>{action}</b> for “{offer.label}”.
      </p>
      {onApplyAll && offer.similarCount > 0 && (
        <Button className="mt-3 w-full" variant="primary" onClick={applyAll} disabled={busy !== null || done.some((d) => d.startsWith("Applied"))}>
          Apply to the {offer.similarCount} other student{offer.similarCount > 1 ? "s" : ""} with this mistake
        </Button>
      )}
      <div className="mt-3 rounded border border-slate-200 p-2">
        <label className="text-xs text-slate-500">
          Save as a rule for this assignment (future grading follows it)
          <input className={`${inputClass} mt-1 py-1`} value={match} onChange={(e) => setMatch(e.target.value)} aria-label="Rule matches" />
        </label>
        <div className="mt-2 flex items-center justify-between gap-2">
          <code className="truncate text-xs text-slate-500">{`{"match": "${match}", ${offer.change.removed ? '"action": "never deduct"' : `"points": ${offer.change.points}`}}`}</code>
          <Button size="sm" onClick={saveRule} disabled={busy !== null || !match.trim() || done.some((d) => d.startsWith("Rule"))} data-testid="save-rule">
            Save rule
          </Button>
        </div>
      </div>
      {done.map((d) => (
        <p key={d} className="mt-2 text-xs text-emerald-700">✓ {d}</p>
      ))}
      {warning && <p className="mt-2 text-xs text-amber-800" data-testid="rule-offer-drift">⚠ {warning}</p>}
      {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
    </div>
  );
}
