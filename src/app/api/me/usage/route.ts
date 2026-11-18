import { NextResponse } from "next/server";
import { capFor, requireUser, usageThisMonth } from "@/lib/auth";
import { config } from "@/lib/config";

export async function GET() {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const usage = await usageThisMonth(user.user.id);
  const cap = capFor(user.profile);
  return NextResponse.json({
    used: usage.submissions_graded,
    cap,
    capReached: usage.submissions_graded >= cap,
    aiConfigured: config.aiAvailable,
    mock: config.mockAi,
    costThisMonth: usage.estimated_cost_usd,
  });
}
