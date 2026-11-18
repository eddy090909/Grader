import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { canvasErrorResponse, canvasFor } from "@/lib/canvas/server";
import { createAdminClient } from "@/lib/supabase/server";

export const maxDuration = 30;

/**
 * Post ONE approved grade (and comment) to SpeedGrader. Only called after the TA confirms the full list
 * of students and scores in the "Post to Canvas" dialog. Unapproved grades are refused.
 */
export async function POST(req: Request) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const { submissionId, comment, confirmed } = (await req.json().catch(() => ({}))) as {
    submissionId?: string;
    comment?: string;
    confirmed?: boolean;
  };
  if (!confirmed) return NextResponse.json({ error: "Posting needs explicit confirmation." }, { status: 400 });
  if (!submissionId) return NextResponse.json({ error: "submissionId is required" }, { status: 400 });

  // RLS: only the TA's own submissions are visible.
  const { data: sub } = await user.supabase
    .from("submissions")
    .select("id, canvas_user_id, session_id, grades(id, approved, final_score)")
    .eq("id", submissionId)
    .maybeSingle();
  if (!sub) return NextResponse.json({ error: "Submission not found." }, { status: 404 });
  const grade = Array.isArray(sub.grades) ? sub.grades[0] : sub.grades;
  if (!grade?.approved || grade.final_score === null) return NextResponse.json({ error: "Only approved grades can be posted." }, { status: 400 });
  if (!sub.canvas_user_id) return NextResponse.json({ error: "No Canvas user ID for this student." }, { status: 400 });
  const { data: session } = await user.supabase
    .from("grading_sessions")
    .select("canvas_course_id, canvas_assignment_id")
    .eq("id", sub.session_id)
    .single();
  if (!session?.canvas_course_id || !session.canvas_assignment_id) {
    return NextResponse.json({ error: "Choose the Canvas course and assignment first." }, { status: 400 });
  }
  try {
    const canvas = await canvasFor(user);
    await canvas.postGrade(session.canvas_course_id, session.canvas_assignment_id, sub.canvas_user_id, Number(grade.final_score), comment);
    await createAdminClient().from("grades").update({ canvas_posted_at: new Date().toISOString() }).eq("id", grade.id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return canvasErrorResponse(e);
  }
}
