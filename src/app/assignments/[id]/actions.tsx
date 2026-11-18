"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui";
import type { AssignmentRule } from "@/lib/types";

export function StartGradingButton({ assignmentId, title, hasTests }: { assignmentId: string; title: string; hasTests: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function start() {
    setBusy(true);
    const sb = createClient();
    const { data: user } = await sb.auth.getUser();
    const { data, error } = await sb
      .from("grading_sessions")
      .insert({ ta_id: user.user!.id, assignment_id: assignmentId, assignment_title: title })
      .select("id")
      .single();
    if (error || !data) {
      setError(error?.message ?? "Couldn't start a session.");
      setBusy(false);
      return;
    }
    router.push(`/sessions/${data.id}`);
  }
  return (
    <div className="flex flex-col items-end">
      <Button variant="primary" onClick={start} disabled={busy || !hasTests} title={hasTests ? "" : "Add at least one test first"}>
        {busy ? "Starting…" : "Grade a class →"}
      </Button>
      {error && <span className="mt-1 text-xs text-red-600">{error}</span>}
    </div>
  );
}

export function DeleteAssignmentButton({ id }: { id: string }) {
  const router = useRouter();
  async function del() {
    if (!confirm("Delete this assignment from the shared library? Other TAs will lose it too.")) return;
    const { error } = await createClient().from("assignments").delete().eq("id", id);
    if (error) alert(error.message);
    else router.push("/");
  }
  return <Button variant="danger" onClick={del}>Delete</Button>;
}

export function RulesList({ assignmentId, rules: initial, canRemove }: { assignmentId: string; rules: AssignmentRule[]; canRemove: boolean[] }) {
  const [rules, setRules] = useState(initial);
  async function remove(id: string) {
    const res = await fetch(`/api/assignments/${assignmentId}/rules?ruleId=${encodeURIComponent(id)}`, { method: "DELETE" });
    const json = await res.json();
    if (!res.ok) return alert(json.error);
    setRules(json.rules);
  }
  return (
    <ul className="space-y-1 text-sm text-slate-700" data-testid="rules">
      {rules.map((r) => (
        <li key={r.id} className="flex items-center justify-between gap-2">
          <span>
            “{r.match}”: {r.action === "never deduct" ? "never deduct" : `deduct ${r.points} pt`}
          </span>
          {canRemove[initial.findIndex((x) => x.id === r.id)] && (
            <button onClick={() => remove(r.id)} className="text-xs text-slate-400 hover:text-red-600">remove</button>
          )}
        </li>
      ))}
    </ul>
  );
}
