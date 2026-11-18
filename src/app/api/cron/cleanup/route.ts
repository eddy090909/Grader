import { NextResponse } from "next/server";
import { selectSessionsToPurge } from "@/lib/cleanup";
import { config } from "@/lib/config";
import { purgeSession } from "@/lib/purge";
import { createAdminClient } from "@/lib/supabase/server";

export const maxDuration = 60;

/** Daily Vercel Cron: delete student data from sessions past their 30-day expiry. */
export async function GET(req: Request) {
  const secret = config.cronSecret;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const admin = createAdminClient();
  const { data } = await admin
    .from("grading_sessions")
    .select("id, status, expires_at, purged_at")
    .is("purged_at", null)
    .lte("expires_at", new Date().toISOString())
    .limit(200);
  const due = selectSessionsToPurge(data ?? []);
  let deleted = 0;
  for (const s of due) deleted += (await purgeSession(admin, s.id)).deleted;
  return NextResponse.json({ sessions: due.length, submissionsDeleted: deleted });
}
