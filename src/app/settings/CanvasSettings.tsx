"use client";
import { useEffect, useState } from "react";
import { Banner, Button, Card, Field, Spinner, inputClass } from "@/components/ui";

interface Status {
  enabled: boolean;
  connection: { base_url: string; token_last4: string; canvas_user_name: string | null; updated_at: string } | null;
}

export default function CanvasSettings() {
  const [status, setStatus] = useState<Status | null>(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => fetch("/api/canvas/credentials").then((r) => r.json()).then(setStatus);
  useEffect(() => {
    load();
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/canvas/credentials", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ baseUrl, token }) });
    const json = await res.json();
    setBusy(false);
    if (!res.ok) return setError(json.error);
    setToken("");
    load();
  }

  async function disconnect() {
    if (!confirm("Remove your Canvas token from this app?")) return;
    await fetch("/api/canvas/credentials", { method: "DELETE" });
    load();
  }

  if (!status) return <div className="flex items-center gap-2 text-sm text-slate-500"><Spinner /> Loading…</div>;
  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="font-medium">Canvas (optional)</h2>
        <p className="text-sm text-slate-600">
          Connect your Canvas account to pull submissions straight from an assignment (no zip) and to post approved grades to
          SpeedGrader after you confirm them. Your token is stored encrypted and only used by the server for your own requests.
        </p>
      </div>
      {!status.enabled && <Banner tone="warn">Canvas integration isn&apos;t enabled on this server (an admin needs to set CANVAS_TOKEN_ENCRYPTION_KEY).</Banner>}
      {status.connection ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm" data-testid="canvas-connected">
          <span>
            Connected to <b>{status.connection.base_url}</b>
            {status.connection.canvas_user_name && <> as <b>{status.connection.canvas_user_name}</b></>} · token …{status.connection.token_last4}
          </span>
          <Button size="sm" variant="danger" onClick={disconnect}>Disconnect</Button>
        </div>
      ) : null}
      {status.enabled && (
        <form onSubmit={save} className="space-y-3">
          <Field label="Canvas address" hint="e.g. https://yourschool.instructure.com">
            <input className={inputClass} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://yourschool.instructure.com" required />
          </Field>
          <Field label="Personal access token" hint="In Canvas: Account → Settings → “+ New Access Token”. Paste it here; we never show it again.">
            <input type="password" className={inputClass} value={token} onChange={(e) => setToken(e.target.value)} required autoComplete="off" />
          </Field>
          {error && <Banner tone="error">{error}</Banner>}
          <Button variant="primary" type="submit" disabled={busy}>
            {busy ? <Spinner /> : null} {status.connection ? "Replace token" : "Connect Canvas"}
          </Button>
        </form>
      )}
    </Card>
  );
}
