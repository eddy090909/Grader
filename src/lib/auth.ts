import "server-only";
import { NextResponse } from "next/server";
import { config, monthKey } from "./config";
import { createAdminClient, createClient } from "./supabase/server";

export interface Profile {
  id: string;
  email: string | null;
  display_name: string | null;
  role: "ta" | "admin";
  monthly_cap: number | null;
}

/**
 * Current user + profile. Promotes accounts listed in ADMIN_EMAILS to admin.
 * Returns null when signed out.
 */
export async function getSessionUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  let { data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle<Profile>();
  const admin = createAdminClient();
  if (!profile) {
    // Trigger normally creates it; be resilient if it didn't.
    const { data } = await admin
      .from("profiles")
      .upsert({ id: user.id, email: user.email, display_name: user.email?.split("@")[0] })
      .select("*")
      .single<Profile>();
    profile = data;
  }
  const email = (user.email ?? "").toLowerCase();
  if (profile && profile.role !== "admin" && config.adminEmails.includes(email)) {
    await admin.from("profiles").update({ role: "admin" }).eq("id", user.id);
    profile = { ...profile, role: "admin" };
  }
  return { supabase, user, profile: profile as Profile };
}

export type SessionUser = NonNullable<Awaited<ReturnType<typeof getSessionUser>>>;

/** For route handlers: returns the user or a 401 response. */
export async function requireUser(): Promise<SessionUser | NextResponse> {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  return s;
}

export async function requireAdmin(): Promise<SessionUser | NextResponse> {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (s.profile.role !== "admin") return NextResponse.json({ error: "Admins only." }, { status: 403 });
  return s;
}

export function capFor(profile: Pick<Profile, "monthly_cap">): number {
  return profile.monthly_cap ?? config.defaultMonthlyCap;
}

export async function usageThisMonth(taId: string) {
  const admin = createAdminClient();
  const { data } = await admin.from("usage").select("*").eq("ta_id", taId).eq("month", monthKey()).maybeSingle();
  return {
    submissions_graded: data?.submissions_graded ?? 0,
    input_tokens: Number(data?.input_tokens ?? 0),
    output_tokens: Number(data?.output_tokens ?? 0),
    escalations: data?.escalations ?? 0,
    ai_calls: data?.ai_calls ?? 0,
    estimated_cost_usd: Number(data?.estimated_cost_usd ?? 0),
  };
}

export async function recordUsage(
  taId: string,
  delta: { graded?: number; input?: number; output?: number; escalations?: number; calls?: number; cost?: number },
) {
  const admin = createAdminClient();
  await admin.rpc("increment_usage", {
    p_ta: taId,
    p_month: monthKey(),
    p_graded: delta.graded ?? 0,
    p_input: delta.input ?? 0,
    p_output: delta.output ?? 0,
    p_escalations: delta.escalations ?? 0,
    p_calls: delta.calls ?? 0,
    p_cost: delta.cost ?? 0,
  });
}

/**
 * Reserve this submission's slot in the monthly cap before an AI call (atomic, idempotent per
 * submission). Returns false when the cap is reached. Exact under parallel grading.
 */
export async function reserveUsageSlot(taId: string, submissionId: string, cap: number): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("reserve_usage_slot", {
    p_ta: taId,
    p_month: monthKey(),
    p_submission: submissionId,
    p_cap: cap,
  });
  if (error) throw new Error(`Couldn't check the monthly limit: ${error.message}`);
  return data === true;
}

/** Undo a reservation when the AI call failed outright (no output), so outages don't use up the month. */
export async function releaseUsageSlot(taId: string, submissionId: string) {
  await createAdminClient().rpc("release_usage_slot", { p_ta: taId, p_month: monthKey(), p_submission: submissionId });
}
