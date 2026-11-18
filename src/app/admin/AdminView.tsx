"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatUsd } from "@/config/pricing";
import { createClient } from "@/lib/supabase/client";
import { Badge, Button, Card, Spinner } from "@/components/ui";

interface Account {
  id: string;
  email: string | null;
  display_name: string | null;
  role: "ta" | "admin";
  monthly_cap: number | null;
  effective_cap: number;
  submissions_graded: number;
  escalations: number;
  estimated_cost_usd: number;
}
interface Overview {
  month: string;
  defaultCap: number;
  accounts: Account[];
  totals: { estimated_cost_usd: number; submissions_graded: number; escalations: number; escalation_rate: number };
}

export default function AdminView({ assignments: initial }: { assignments: { id: string; title: string; updated_at: string }[] }) {
  const [data, setData] = useState<Overview | null>(null);
  const [assignments, setAssignments] = useState(initial);
  const [caps, setCaps] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);

  const load = () => fetch("/api/admin/overview").then((r) => r.json()).then(setData);
  useEffect(() => {
    load();
  }, []);

  async function saveCap(a: Account) {
    const raw = caps[a.id];
    const value = raw === "" ? null : Number(raw);
    setSaving(a.id);
    const r = await fetch(`/api/admin/users/${a.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ monthly_cap: value }) });
    setSaving(null);
    if (!r.ok) alert((await r.json()).error);
    else {
      setCaps((c) => { const n = { ...c }; delete n[a.id]; return n; });
      load();
    }
  }

  async function del(id: string, title: string) {
    if (!confirm(`Delete “${title}” from the shared library?`)) return;
    const { error } = await createClient().from("assignments").delete().eq("id", id);
    if (error) alert(error.message);
    else setAssignments((as) => as.filter((a) => a.id !== id));
  }

  if (!data) return <div className="flex items-center gap-2 text-sm text-slate-500"><Spinner /> Loading…</div>;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4"><div className="text-xs uppercase text-slate-500">Estimated spend ({data.month})</div><div className="text-2xl font-semibold">{formatUsd(data.totals.estimated_cost_usd)}</div></Card>
        <Card className="p-4"><div className="text-xs uppercase text-slate-500">AI-graded submissions</div><div className="text-2xl font-semibold">{data.totals.submissions_graded}</div></Card>
        <Card className="p-4"><div className="text-xs uppercase text-slate-500">Escalation rate</div><div className="text-2xl font-semibold">{(data.totals.escalation_rate * 100).toFixed(1)}%</div><div className="text-xs text-slate-500">{data.totals.escalations} escalations</div></Card>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="px-3 py-2">Account</th><th className="px-3 py-2 text-right">Used this month</th><th className="px-3 py-2">Monthly cap</th><th className="px-3 py-2 text-right">Est. spend</th></tr>
          </thead>
          <tbody>
            {data.accounts.map((a) => (
              <tr key={a.id} className="border-t border-slate-100">
                <td className="px-3 py-2">{a.email} {a.role === "admin" && <Badge color="indigo">admin</Badge>}</td>
                <td className="px-3 py-2 text-right">{a.submissions_graded} / {a.effective_cap}</td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      className="w-24 rounded border border-slate-300 px-2 py-1"
                      placeholder={`${data.defaultCap} (default)`}
                      value={caps[a.id] ?? (a.monthly_cap ?? "")}
                      onChange={(e) => setCaps((c) => ({ ...c, [a.id]: e.target.value }))}
                      aria-label={`Cap for ${a.email}`}
                    />
                    {a.id in caps && <Button size="sm" variant="primary" onClick={() => saveCap(a)} disabled={saving === a.id}>Save</Button>}
                  </div>
                </td>
                <td className="px-3 py-2 text-right">{formatUsd(a.estimated_cost_usd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div>
        <h2 className="mb-2 font-medium">Library assignments</h2>
        <Card className="divide-y divide-slate-100">
          {assignments.map((a) => (
            <div key={a.id} className="flex items-center justify-between px-4 py-2 text-sm">
              <Link href={`/assignments/${a.id}`} className="hover:underline">{a.title}</Link>
              <div className="flex gap-2">
                <Link href={`/assignments/${a.id}/edit`} className="rounded border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-50">Edit</Link>
                <Button size="sm" variant="danger" onClick={() => del(a.id, a.title)}>Delete</Button>
              </div>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
