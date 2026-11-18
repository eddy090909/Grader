import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { canvasErrorResponse, canvasFor } from "@/lib/canvas/server";

export const maxDuration = 30;

export async function GET() {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  try {
    const courses = await (await canvasFor(user)).courses();
    return NextResponse.json({ courses: courses.map((c) => ({ id: String(c.id), name: c.name, code: c.course_code ?? null })) });
  } catch (e) {
    return canvasErrorResponse(e);
  }
}
