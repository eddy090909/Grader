import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin();
  if (user instanceof NextResponse) return user;
  const { id } = await ctx.params;
  const body = (await req.json()) as { monthly_cap?: number | null; role?: "ta" | "admin" };
  const patch: Record<string, unknown> = {};
  if ("monthly_cap" in body) {
    if (body.monthly_cap !== null && (!Number.isInteger(body.monthly_cap) || body.monthly_cap! < 0 || body.monthly_cap! > 100000)) {
      return NextResponse.json({ error: "Cap must be a whole number between 0 and 100000." }, { status: 400 });
    }
    patch.monthly_cap = body.monthly_cap;
  }
  if (body.role === "ta" || body.role === "admin") patch.role = body.role;
  const { error } = await createAdminClient().from("profiles").update(patch).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
