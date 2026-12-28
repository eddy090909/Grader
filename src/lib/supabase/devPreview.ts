// Dev-only preview mode (NEXT_PUBLIC_DEV_PREVIEW=1). Lets the app be opened from another device
// (e.g. a preview pane) when Supabase only listens on this machine: the browser talks to Supabase
// through this app at /sb (see next.config.ts), and every client uses the same auth cookie name.
// Never set it in production.

export const devPreview = process.env.NEXT_PUBLIC_DEV_PREVIEW === "1";

export const DEV_PREVIEW_PROXY_PATH = "/sb";

/** Cookie options shared by browser, server and middleware clients in preview mode. */
export const previewCookieOptions = devPreview ? { cookieOptions: { name: "sb-dev-preview-auth" } } : {};

/** The Supabase URL the browser should use. */
export function browserSupabaseUrl(): string {
  if (devPreview && typeof window !== "undefined") return `${window.location.origin}${DEV_PREVIEW_PROXY_PATH}`;
  return process.env.NEXT_PUBLIC_SUPABASE_URL!;
}
