import { NextResponse } from "next/server";
import { recordUsage, requireUser } from "@/lib/auth";
import { convertRubric } from "@/lib/ai";
import { config } from "@/lib/config";
import { newId } from "@/lib/grading/validate";
import type { RubricItem, TestCase } from "@/lib/types";

export const maxDuration = 30;

export async function POST(req: Request) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  if (!config.aiAvailable) return NextResponse.json({ error: "AI isn't set up on this server. Add rubric rows by hand." }, { status: 503 });
  const { text, tests } = (await req.json()) as { text: string; tests: TestCase[] };
  if (!text?.trim()) return NextResponse.json({ error: "Paste the rubric text first." }, { status: 400 });
  const r = await convertRubric(text.slice(0, 8000), tests ?? []);
  await recordUsage(user.user.id, { input: r.usage.input_tokens, output: r.usage.output_tokens, calls: 1, cost: r.costUsd });
  if (!r.output) return NextResponse.json({ error: r.error ?? "Couldn't convert the rubric." }, { status: 502 });
  const known = new Set((tests ?? []).map((t) => t.id));
  const items: RubricItem[] = (r.output.rubric_items ?? []).map((i) => ({
    id: newId("r"),
    description: String(i.description ?? "").trim(),
    points: Math.max(0, Number(i.points) || 0),
    severity: i.severity === "minor" ? "minor" : "implementation",
    linked_test_ids: (i.linked_test_ids ?? []).filter((id) => known.has(id)),
    partial_credit_allowed: Boolean(i.partial_credit_allowed),
  }));
  return NextResponse.json({ items });
}
