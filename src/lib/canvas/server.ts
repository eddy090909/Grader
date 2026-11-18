import "server-only";
import type { SessionUser } from "../auth";
import { decryptSecret, encryptionAvailable } from "../crypto";
import { createAdminClient } from "../supabase/server";
import { CanvasClient, CanvasError } from "./api";

export { CanvasError };

/** The signed-in TA's Canvas client, or a CanvasError explaining what's missing. */
export async function canvasFor(user: SessionUser): Promise<CanvasClient> {
  if (!encryptionAvailable()) throw new CanvasError("Canvas integration isn't enabled on this server.");
  const { data } = await createAdminClient().from("canvas_credentials").select("*").eq("ta_id", user.user.id).maybeSingle();
  if (!data) throw new CanvasError("Connect your Canvas account first (Settings → Canvas).");
  return new CanvasClient(data.base_url, decryptSecret(data.token_encrypted));
}

export function canvasErrorResponse(e: unknown) {
  const status = e instanceof CanvasError ? (e.status && e.status < 500 ? 400 : 502) : 500;
  return Response.json({ error: e instanceof Error ? e.message : "Canvas error" }, { status });
}
