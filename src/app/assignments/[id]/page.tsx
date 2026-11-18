import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import type { Assignment } from "@/lib/types";
import { Badge, Card } from "@/components/ui";
import { StartGradingButton, DeleteAssignmentButton } from "./actions";

export const dynamic = "force-dynamic";

export default async function AssignmentPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const { id } = await params;
  const { data: a } = await session.supabase.from("assignments").select("*").eq("id", id).maybeSingle<Assignment>();
  if (!a) notFound();
  const canEdit = a.created_by === session.user.id || session.profile.role === "admin";
  const total = a.rubric_items.reduce((s, r) => s + r.points, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/" className="text-sm text-slate-500 hover:underline">← Library</Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{a.title}</h1>
          {a.entry_filename && <p className="text-sm text-slate-500">Runs <code>{a.entry_filename}</code></p>}
        </div>
        <div className="flex gap-2">
          <Link href={`/assignments/${a.id}/edit`} className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium hover:bg-slate-50">
            {canEdit ? "Edit" : "View setup"}
          </Link>
          {canEdit && <DeleteAssignmentButton id={a.id} />}
          <StartGradingButton assignmentId={a.id} title={a.title} hasTests={a.tests.length > 0} />
        </div>
      </div>
      {a.tests.length === 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          This assignment has no tests yet. Add at least one test before grading — tests decide correctness.
        </div>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-2 font-medium">Instructions</h2>
          <p className="whitespace-pre-wrap text-sm text-slate-700">{a.instructions || "—"}</p>
        </Card>
        <Card className="p-5">
          <h2 className="mb-2 font-medium">Rubric <span className="text-sm font-normal text-slate-500">({total} pts)</span></h2>
          <ul className="space-y-2 text-sm">
            {a.rubric_items.map((r) => (
              <li key={r.id} className="flex items-start justify-between gap-3">
                <span>{r.description}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {r.severity === "minor" && <Badge>minor</Badge>}
                  <span className="font-medium">{r.points}</span>
                </span>
              </li>
            ))}
          </ul>
          <h2 className="mb-2 mt-5 font-medium">Tests</h2>
          <ul className="space-y-1 text-sm text-slate-700">
            {a.tests.map((t) => (
              <li key={t.id}>
                <b>{t.name}</b> — inputs {t.stdin_inputs.length ? t.stdin_inputs.map((i) => JSON.stringify(i)).join(", ") : "none"}; expects{" "}
                <code className="rounded bg-slate-100 px-1">{t.expected}</code>
              </li>
            ))}
          </ul>
          {a.rules.length > 0 && (
            <>
              <h2 className="mb-2 mt-5 font-medium">Rules from TA decisions</h2>
              <ul className="list-disc pl-5 text-sm text-slate-700">
                {a.rules.map((r) => (
                  <li key={r.id}>“{r.match}”: {r.action === "never deduct" ? "never deduct" : `deduct ${r.points} pt`}</li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
