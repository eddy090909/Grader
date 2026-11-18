import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { Badge, Card } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function SessionsPage() {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const { data } = await session.supabase
    .from("grading_sessions")
    .select("id, assignment_title, status, created_at, expires_at, submissions(count)")
    .order("created_at", { ascending: false })
    .limit(100);
  return (
    <div>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">My grading</h1>
      <p className="mb-4 text-sm text-slate-600">Only you can see these. Student data is deleted on export or after 30 days.</p>
      <Card className="divide-y divide-slate-100">
        {data?.map((s) => {
          const n = (s.submissions as unknown as { count: number }[])?.[0]?.count ?? 0;
          return (
            <Link key={s.id} href={`/sessions/${s.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50">
              <div>
                <div className="font-medium">{s.assignment_title}</div>
                <div className="text-xs text-slate-500">
                  {new Date(s.created_at).toLocaleString()} · {n} submissions
                  {s.status !== "purged" && ` · deleted by ${new Date(s.expires_at).toLocaleDateString()}`}
                </div>
              </div>
              <Badge color={s.status === "purged" ? "slate" : s.status === "exported" ? "green" : "indigo"}>{s.status === "purged" ? "data deleted" : s.status}</Badge>
            </Link>
          );
        })}
        {!data?.length && <p className="p-6 text-center text-sm text-slate-500">No grading sessions yet.</p>}
      </Card>
    </div>
  );
}
