import { notFound, redirect } from "next/navigation";
import SessionWorkspace from "@/components/session/SessionWorkspace";
import { getSessionUser } from "@/lib/auth";
import type { Assignment } from "@/lib/types";
import { Banner } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const { id } = await params;
  const { data: gs } = await session.supabase.from("grading_sessions").select("*").eq("id", id).maybeSingle();
  if (!gs) notFound();
  const { data: assignment } = gs.assignment_id
    ? await session.supabase.from("assignments").select("*").eq("id", gs.assignment_id).maybeSingle<Assignment>()
    : { data: null };
  if (!assignment) return <Banner tone="error">The assignment for this session was deleted from the library.</Banner>;
  return <SessionWorkspace sessionId={id} assignment={assignment} />;
}
