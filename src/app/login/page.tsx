"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Banner, Button, Card, inputClass } from "@/components/ui";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const next = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("next") ?? "/" : "/";
  const redirectTo = () => `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  async function sendLink(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await createClient().auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo() } });
    setBusy(false);
    if (error) setError(error.message);
    else setSent(true);
  }

  async function google() {
    const { error } = await createClient().auth.signInWithOAuth({ provider: "google", options: { redirectTo: redirectTo() } });
    if (error) setError(error.message);
  }

  return (
    <div className="mx-auto mt-12 max-w-sm">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Sign in or create an account</h1>
      <p className="mb-6 text-sm text-slate-600">For TAs grading intro Python. Anyone can sign up.</p>
      <Card className="space-y-4 p-5">
        <Button variant="secondary" className="w-full" onClick={google}>
          Continue with Google
        </Button>
        <div className="flex items-center gap-3 text-xs text-slate-400">
          <span className="h-px flex-1 bg-slate-200" />or<span className="h-px flex-1 bg-slate-200" />
        </div>
        {sent ? (
          <Banner tone="success">Check your email — we sent a sign-in link to <b>{email}</b>.</Banner>
        ) : (
          <form onSubmit={sendLink} className="space-y-3">
            <input type="email" required placeholder="you@school.edu" className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" />
            <Button type="submit" variant="primary" className="w-full" disabled={busy}>
              {busy ? "Sending…" : "Email me a sign-in link"}
            </Button>
          </form>
        )}
        {error && <Banner tone="error">{error}</Banner>}
      </Card>
    </div>
  );
}
