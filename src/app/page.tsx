import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import type { Assignment } from "@/lib/types";
import { Card } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const { q = "" } = await searchParams;
  let query = session.supabase.from("assignments").select("id, title, instructions, rubric_items, tests, updated_at").order("updated_at", { ascending: false }).limit(100);
  if (q.trim()) query = query.ilike("title", `%${q.trim()}%`);
  const { data: assignments } = await query;
  const { data: sessions } = await session.supabase
    .from("grading_sessions")
    .select("id, assignment_title, status, created_at")
    .neq("status", "purged")
    .order("created_at", { ascending: false })
    .limit(5);

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_280px]">
      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Assignment library</h1>
            <p className="text-sm text-slate-600">Shared by every TA. Open one to grade a class, or create a new one.</p>
          </div>
          <Link href="/assignments/new" className="rounded-md bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-700">
            + New assignment
          </Link>
        </div>
        <form className="mb-4">
          <input
            name="q"
            defaultValue={q}
            placeholder="Search assignments…"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none"
          />
        </form>
        <div className="space-y-2">
          {(assignments as Pick<Assignment, "id" | "title" | "instructions" | "rubric_items" | "tests" | "updated_at">[] | null)?.map((a) => (
            <Link key={a.id} href={`/assignments/${a.id}`} className="block">
              <Card className="p-4 transition hover:border-indigo-300 hover:shadow">
                <div className="flex items-baseline justify-between gap-4">
                  <h2 className="font-medium text-slate-900">{a.title}</h2>
                  <span className="shrink-0 text-xs text-slate-500">
                    {a.rubric_items.length} rubric items · {a.tests.length} tests
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-slate-600">{a.instructions}</p>
              </Card>
            </Link>
          ))}
          {!assignments?.length && (
            <Card className="p-8 text-center text-sm text-slate-500">
              {q ? "No assignments match your search." : "No assignments yet."}{" "}
              <Link href="/assignments/new" className="text-indigo-600 hover:underline">Create one</Link>
            </Card>
          )}
        </div>
      </section>
      <aside>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Your recent grading</h2>
        <div className="space-y-2">
          {sessions?.map((s) => (
            <Link key={s.id} href={`/sessions/${s.id}`} className="block rounded-md border border-slate-200 bg-white px-3 py-2 text-sm hover:border-indigo-300">
              <div className="font-medium">{s.assignment_title}</div>
              <div className="text-xs text-slate-500">
                {new Date(s.created_at).toLocaleDateString()} · {s.status}
              </div>
            </Link>
          ))}
          {!sessions?.length && <p className="text-sm text-slate-500">Nothing yet. Pick an assignment to start.</p>}
        </div>
      </aside>
    </div>
  );
}
