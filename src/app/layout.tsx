import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { getSessionUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "TA Grading Assistant",
  description: "Run, grade and review intro Python assignments.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionUser();
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
            <Link href="/" className="whitespace-nowrap font-semibold tracking-tight text-slate-900">
              <span className="mr-1.5 inline-block rounded bg-indigo-600 px-1.5 py-0.5 text-xs font-bold text-white">TA</span>
              Grading Assistant
            </Link>
            {session && (
              <nav className="order-last flex w-full items-center gap-4 overflow-x-auto whitespace-nowrap text-sm text-slate-600 sm:order-none sm:w-auto">
                <Link href="/" className="hover:text-slate-900">Library</Link>
                <Link href="/sessions" className="hover:text-slate-900">My grading</Link>
                <Link href="/settings" className="hover:text-slate-900">Settings</Link>
                {session.profile.role === "admin" && (
                  <Link href="/admin" className="hover:text-slate-900">Admin</Link>
                )}
              </nav>
            )}
            <div className="ml-auto flex items-center gap-3 text-sm text-slate-500">
              {session ? (
                <>
                  <span className="hidden sm:inline">{session.user.email}</span>
                  <form action="/auth/signout" method="post">
                    <button className="rounded px-2 py-1 hover:bg-slate-100 hover:text-slate-900">Sign out</button>
                  </form>
                </>
              ) : null}
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
