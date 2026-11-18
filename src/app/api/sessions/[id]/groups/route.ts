import { NextResponse } from "next/server";
import { recordUsage, requireUser } from "@/lib/auth";
import { mergeIssueGroups } from "@/lib/ai";
import { config } from "@/lib/config";
import { fallbackGroups } from "@/lib/grading/groups";
import { newId } from "@/lib/grading/validate";
import { createAdminClient } from "@/lib/supabase/server";
import { findSimilarPairs } from "@/lib/similarity";
import type { Assignment, Flag, MistakeGroup } from "@/lib/types";

export const maxDuration = 30;

/** One AI call per session: merge issue tags across submissions into canonical mistake groups. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const { id } = await ctx.params;
  const { data: session } = await user.supabase.from("grading_sessions").select("*").eq("id", id).maybeSingle();
  if (!session) return NextResponse.json({ error: "Session not found." }, { status: 404 });
  const { data: assignment } = await user.supabase.from("assignments").select("*").eq("id", session.assignment_id).maybeSingle<Assignment>();
  const { data: subs } = await user.supabase
    .from("submissions")
    .select("id, anon_label, files, grades(id, issue_tags, flags)")
    .eq("session_id", id);

  const counts = new Map<string, number>();
  for (const s of subs ?? []) {
    const g = Array.isArray(s.grades) ? s.grades[0] : s.grades;
    for (const t of new Set<string>((g?.issue_tags as string[]) ?? [])) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  const tags = [...counts.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count);

  let groups: MistakeGroup[] = [];
  let cost = 0;
  if (tags.length) {
    if (config.aiAvailable) {
      const r = await mergeIssueGroups(tags.slice(0, 150), assignment?.rubric_items ?? []);
      cost = r.costUsd;
      await recordUsage(user.user.id, { input: r.usage.input_tokens, output: r.usage.output_tokens, calls: 1, cost });
      if (r.output?.groups) {
        const valid = new Set(tags.map((t) => t.tag));
        const seen = new Set<string>();
        groups = r.output.groups
          .map((g) => ({ id: newId("g"), label: String(g.label).trim(), tags: (g.tags ?? []).filter((t) => valid.has(t) && !seen.has(t) && seen.add(t)) }))
          .filter((g) => g.label && g.tags.length);
        // any tag the model forgot gets its own group
        for (const t of tags) if (!seen.has(t.tag)) groups.push({ id: newId("g"), label: t.tag.charAt(0).toUpperCase() + t.tag.slice(1), tags: [t.tag] });
      }
    }
    if (!groups.length) groups = fallbackGroups(tags.map((t) => t.tag));
  }

  const admin = createAdminClient();

  // Private, neutral similarity note (TA-only; never exported or sent to students).
  const pairs = findSimilarPairs((subs ?? []).map((s) => ({ id: s.id, anon_label: s.anon_label, files: s.files as Record<string, string> })));
  await Promise.all(
    (subs ?? []).map(async (s) => {
      const g = Array.isArray(s.grades) ? s.grades[0] : s.grades;
      if (!g) return;
      const flags = ((g.flags as Flag[]) ?? []).filter((f) => f.type !== "similar");
      const p = pairs.get(s.id);
      if (p) flags.push({ type: "similar", private: true, message: `Similar to another submission (${p.otherLabel}).` });
      const before = JSON.stringify(g.flags ?? []);
      if (JSON.stringify(flags) !== before) await admin.from("grades").update({ flags }).eq("id", g.id);
    }),
  );

  await admin
    .from("grading_sessions")
    .update({ mistake_groups: groups, session_cost_usd: Number(session.session_cost_usd ?? 0) + cost, status: session.status === "grading" ? "reviewing" : session.status })
    .eq("id", id);
  return NextResponse.json({ groups });
}
