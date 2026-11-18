import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { purgeSession } from "@/lib/purge";
import { createAdminClient } from "@/lib/supabase/server";

/** "Delete student data now" after export. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const { id } = await ctx.params;
  // Ownership check under RLS.
  const { data: session } = await user.supabase.from("grading_sessions").select("id").eq("id", id).maybeSingle();
  if (!session) return NextResponse.json({ error: "Session not found." }, { status: 404 });
  const r = await purgeSession(createAdminClient(), id);
  return NextResponse.json(r);
}
