import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { pythonAttachments, canvasToGroups } from "@/lib/canvas/mapping";
import { canvasErrorResponse, canvasFor } from "@/lib/canvas/server";

export const maxDuration = 30;

/**
 * Pull one page of submissions (with their .py files) from a Canvas assignment. The browser calls this
 * page by page (passing `next`), so each request stays short.
 */
export async function POST(req: Request) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const { courseId, assignmentId, next } = (await req.json().catch(() => ({}))) as { courseId?: string; assignmentId?: string; next?: string | null };
  if (!courseId || !assignmentId || !/^\d+$/.test(courseId) || !/^\d+$/.test(assignmentId)) {
    return NextResponse.json({ error: "Pick a course and an assignment." }, { status: 400 });
  }
  try {
    const canvas = await canvasFor(user);
    const page = await canvas.submissionsPage(courseId, assignmentId, next ?? null);
    const contents: Record<number, string> = {};
    const downloads = page.items.flatMap((s) => (s.workflow_state === "unsubmitted" ? [] : pythonAttachments(s)));
    // limited parallelism to stay polite and inside the time limit
    for (let i = 0; i < downloads.length; i += 6) {
      await Promise.all(
        downloads.slice(i, i + 6).map(async (a) => {
          try {
            contents[a.id] = await canvas.downloadText(a.url);
          } catch {
            /* reported per file by canvasToGroups */
          }
        }),
      );
    }
    return NextResponse.json({ ...canvasToGroups(page.items, contents), next: page.next });
  } catch (e) {
    return canvasErrorResponse(e);
  }
}
