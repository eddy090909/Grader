"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui";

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
