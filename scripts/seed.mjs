// Upserts the sample assignment into the shared library (local or hosted Supabase).
// Usage: node scripts/seed.mjs   (reads .env.local)
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });
dotenv.config();
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (e.g. in .env.local).");
  process.exit(1);
}
const a = JSON.parse(readFileSync(new URL("../seed/assignment.json", import.meta.url), "utf8"));
const sb = createClient(url, key, { auth: { persistSession: false } });
const { error } = await sb.from("assignments").upsert({ ...a, created_by: null, updated_at: new Date().toISOString() });
if (error) {
  console.error(error.message);
  process.exit(1);
}
console.log(`Seeded "${a.title}". Sample submissions zip: seed/canvas-submissions.zip`);
