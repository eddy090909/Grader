import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { newId } from "@/lib/grading/validate";
import { createAdminClient } from "@/lib/supabase/server";
import type { Assignment, AssignmentRule } from "@/lib/types";

/**
 * Assignment rules come from TA overrides ("Apply to all similar?" → save as rule). Rules live on the
 * shared assignment, so any signed-in TA grading it may add one; they're included in every grading prompt.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as Partial<AssignmentRule>;
  const match = String(body.match ?? "").trim().slice(0, 120);
  if (!match) return NextResponse.json({ error: "Describe the mistake the rule applies to." }, { status: 400 });
  const neverDeduct = body.action === "never deduct";
  const points = Number(body.points);
  if (!neverDeduct && !(Number.isFinite(points) && points >= 0 && points <= 100)) {
    return NextResponse.json({ error: "Give the points to deduct, or choose never deduct." }, { status: 400 });
  }
  const { data: a } = await user.supabase.from("assignments").select("*").eq("id", id).maybeSingle<Assignment>();
  if (!a) return NextResponse.json({ error: "Assignment not found." }, { status: 404 });

  const rule: AssignmentRule = {
    id: newId("rule"),
    match,
    ...(neverDeduct ? { action: "never deduct" as const } : { points }),
    ...(body.rubric_item_id && a.rubric_items.some((r) => r.id === body.rubric_item_id) ? { rubric_item_id: body.rubric_item_id } : {}),
    ...(body.note ? { note: String(body.note).slice(0, 200) } : {}),
    created_by: user.user.id,
    created_at: new Date().toISOString(),
  };
  // Replace an existing rule for the same mistake rather than stacking contradictory ones.
  const rules = [...(a.rules ?? []).filter((r) => r.match.toLowerCase() !== match.toLowerCase()), rule];
  const { error } = await createAdminClient().from("assignments").update({ rules, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ rule, rules });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const { id } = await ctx.params;
  const ruleId = new URL(req.url).searchParams.get("ruleId");
  const { data: a } = await user.supabase.from("assignments").select("*").eq("id", id).maybeSingle<Assignment>();
  if (!a) return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
  const rule = a.rules.find((r) => r.id === ruleId);
  if (!rule) return NextResponse.json({ error: "Rule not found." }, { status: 404 });
  const allowed = rule.created_by === user.user.id || a.created_by === user.user.id || user.profile.role === "admin";
  if (!allowed) return NextResponse.json({ error: "Only the rule's author, the assignment's creator or an admin can remove it." }, { status: 403 });
  const rules = a.rules.filter((r) => r.id !== ruleId);
  await createAdminClient().from("assignments").update({ rules, updated_at: new Date().toISOString() }).eq("id", id);
  return NextResponse.json({ rules });
}
