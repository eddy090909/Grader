import { NextResponse } from "next/server";
import { recordUsage, requireUser } from "@/lib/auth";
import { draftTests } from "@/lib/ai";
import { config } from "@/lib/config";
import { newId } from "@/lib/grading/validate";
import type { TestCase } from "@/lib/types";

export const maxDuration = 30;

export async function POST(req: Request) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  if (!config.aiAvailable) return NextResponse.json({ error: "AI isn't set up on this server. Add tests by hand." }, { status: 503 });
  const { title, instructions } = (await req.json()) as { title: string; instructions: string };
  if (!instructions?.trim()) return NextResponse.json({ error: "Write the instructions first — tests are drafted from them." }, { status: 400 });
  const r = await draftTests(title ?? "", instructions.slice(0, 8000));
  await recordUsage(user.user.id, { input: r.usage.input_tokens, output: r.usage.output_tokens, calls: 1, cost: r.costUsd });
  if (!r.output) return NextResponse.json({ error: r.error ?? "Couldn't draft tests." }, { status: 502 });
  const tests: TestCase[] = (r.output.tests ?? []).slice(0, 6).map((t) => ({
    id: newId("t"),
    name: String(t.name ?? "test").trim(),
    stdin_inputs: (t.stdin_inputs ?? []).map(String),
    expected: String(t.expected ?? ""),
    match: (["contains", "exact_normalized", "regex"] as const).includes(t.match) ? t.match : "contains",
    case_insensitive: t.case_insensitive !== false,
  }));
  return NextResponse.json({ tests });
}
