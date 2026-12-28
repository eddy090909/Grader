import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async rewrites() {
    // Dev-only preview mode: proxy the browser's Supabase calls through this app (see src/lib/supabase/devPreview.ts).
    if (process.env.NEXT_PUBLIC_DEV_PREVIEW !== "1" || !process.env.NEXT_PUBLIC_SUPABASE_URL) return [];
    return [{ source: "/sb/:path*", destination: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/:path*` }];
  },
};

export default nextConfig;
