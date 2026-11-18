import { notFound, redirect } from "next/navigation";
import AssignmentEditor from "@/components/AssignmentEditor";
import { getSessionUser } from "@/lib/auth";
import type { Assignment } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function EditAssignmentPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const { id } = await params;
  const { data } = await session.supabase.from("assignments").select("*").eq("id", id).maybeSingle<Assignment>();
  if (!data) notFound();
  const canEdit = data.created_by === session.user.id || session.profile.role === "admin";
  return (
    <div>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">{canEdit ? "Edit" : "View"} assignment</h1>
      <AssignmentEditor initial={data} canEdit={canEdit} />
    </div>
  );
}
