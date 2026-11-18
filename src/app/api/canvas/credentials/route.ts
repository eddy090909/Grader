import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { CanvasClient, CanvasError, normalizeCanvasBaseUrl } from "@/lib/canvas/api";
import { encryptSecret, encryptionAvailable } from "@/lib/crypto";
import { createAdminClient } from "@/lib/supabase/server";

/** Connection status — never returns the token. */
export async function GET() {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  const { data } = await createAdminClient()
    .from("canvas_credentials")
    .select("base_url, token_last4, canvas_user_name, updated_at")
    .eq("ta_id", user.user.id)
    .maybeSingle();
  return NextResponse.json({ enabled: encryptionAvailable(), connection: data ?? null });
}

/** Save (or replace) the TA's Canvas personal access token, after checking it works. */
export async function PUT(req: Request) {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  if (!encryptionAvailable()) return NextResponse.json({ error: "Canvas integration isn't enabled on this server." }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { baseUrl?: string; token?: string };
  const token = (body.token ?? "").trim();
  if (token.length < 10) return NextResponse.json({ error: "Paste the full access token." }, { status: 400 });
  let baseUrl: string;
  try {
    baseUrl = normalizeCanvasBaseUrl(body.baseUrl ?? "");
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
  let me: { name: string };
  try {
    me = await new CanvasClient(baseUrl, token).self();
  } catch (e) {
    return NextResponse.json({ error: e instanceof CanvasError ? e.message : "Couldn't check the token." }, { status: 400 });
  }
  const { error } = await createAdminClient().from("canvas_credentials").upsert({
    ta_id: user.user.id,
    base_url: baseUrl,
    token_encrypted: encryptSecret(token),
    token_last4: token.slice(-4),
    canvas_user_name: me.name ?? null,
    updated_at: new Date().toISOString(),
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, name: me.name, baseUrl });
}

export async function DELETE() {
  const user = await requireUser();
  if (user instanceof NextResponse) return user;
  await createAdminClient().from("canvas_credentials").delete().eq("ta_id", user.user.id);
  return NextResponse.json({ ok: true });
}
