// Dev preview only: creates (or resets) a password account on the LOCAL Supabase stack
// so the app can be signed into from a preview pane without email.
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url || !/127\.0\.0\.1|localhost/.test(url)) {
  console.error("Refusing: dev preview accounts are only for a local Supabase stack.");
  process.exit(1);
}
const email = process.env.DEV_PREVIEW_EMAIL ?? "preview@example.org";
const password = process.env.DEV_PREVIEW_PASSWORD ?? "preview-password";
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: list } = await admin.auth.admin.listUsers();
const existing = list?.users.find((u) => u.email === email);
const res = existing
  ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
  : await admin.auth.admin.createUser({ email, password, email_confirm: true });
if (res.error) {
  console.error(res.error.message);
  process.exit(1);
}
console.log(`Dev preview account ready: ${email} / ${password}`);
