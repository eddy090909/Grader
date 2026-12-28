import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { gradeStep } from "@/lib/grading/service";

export const maxDuration = 30;

/** Grade one submission: at most one AI call per request. Repeat while status === "continue". */
export async function POST(req: Request) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const body = (await req.json().catch(() => ({}))) as { submissionId?: string; forceEscalate?: boolean; reset?: boolean };
  if (!body.submissionId) return NextResponse.json({ error: "submissionId is required" }, { status: 400 });
  try {
    const result = await gradeStep(user, body.submissionId, { forceEscalate: body.forceEscalate, reset: body.reset });
    // Grading outcomes (including "error") are normal results for the client's retry logic.
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ status: "error", message: (e as Error).message, retryable: true }, { status: 500 });
  }
}
