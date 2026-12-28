"use client";
import { createBrowserClient } from "@supabase/ssr";
import { browserSupabaseUrl, previewCookieOptions } from "./devPreview";

export function createClient() {
  return createBrowserClient(browserSupabaseUrl(), process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, previewCookieOptions);
}
