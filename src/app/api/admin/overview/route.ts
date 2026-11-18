import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { config, monthKey } from "@/lib/config";
import { createAdminClient } from "@/lib/supabase/server";

export async function GET() {
  const user = await requireAdmin();
  if (user instanceof NextResponse) return user;
  const admin = createAdminClient();
  const month = monthKey();
  const [{ data: profiles }, { data: usage }] = await Promise.all([
    admin.from("profiles").select("id, email, display_name, role, monthly_cap, created_at").order("created_at"),
    admin.from("usage").select("*").eq("month", month),
  ]);
  const byTa = new Map((usage ?? []).map((u) => [u.ta_id, u]));
  const accounts = (profiles ?? []).map((p) => {
    const u = byTa.get(p.id);
    return {
      ...p,
      effective_cap: p.monthly_cap ?? config.defaultMonthlyCap,
      submissions_graded: u?.submissions_graded ?? 0,
      escalations: u?.escalations ?? 0,
      estimated_cost_usd: Number(u?.estimated_cost_usd ?? 0),
    };
  });
  const totalGraded = accounts.reduce((s, a) => s + a.submissions_graded, 0);
  const totalEsc = accounts.reduce((s, a) => s + a.escalations, 0);
  return NextResponse.json({
    month,
    defaultCap: config.defaultMonthlyCap,
    accounts,
    totals: {
      estimated_cost_usd: accounts.reduce((s, a) => s + a.estimated_cost_usd, 0),
      submissions_graded: totalGraded,
      escalations: totalEsc,
      escalation_rate: totalGraded ? totalEsc / totalGraded : 0,
    },
  });
}
