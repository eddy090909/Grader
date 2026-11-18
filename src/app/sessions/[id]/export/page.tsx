import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import type { Assignment } from "@/lib/types";
import ExportView from "./ExportView";

export const dynamic = "force-dynamic";

export default async function ExportPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const { id } = await params;
  const { data: gs } = await session.supabase.from("grading_sessions").select("assignment_id").eq("id", id).maybeSingle();
  if (!gs) notFound();
  const { data: assignment } = await session.supabase.from("assignments").select("*").eq("id", gs.assignment_id).maybeSingle<Assignment>();
  if (!assignment) notFound();
  return <ExportView sessionId={id} assignment={assignment} />;
}
