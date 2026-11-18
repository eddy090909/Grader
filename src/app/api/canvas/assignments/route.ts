import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { canvasErrorResponse, canvasFor } from "@/lib/canvas/server";

export const maxDuration = 30;

export async function GET(req: Request) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const courseId = new URL(req.url).searchParams.get("courseId");
  if (!courseId || !/^\d+$/.test(courseId)) return NextResponse.json({ error: "courseId is required" }, { status: 400 });
  try {
    const list = await (await canvasFor(user)).assignments(courseId);
    return NextResponse.json({
      assignments: list.map((a) => ({ id: String(a.id), name: a.name, points: a.points_possible, due_at: a.due_at })),
    });
  } catch (e) {
    return canvasErrorResponse(e);
  }
}
