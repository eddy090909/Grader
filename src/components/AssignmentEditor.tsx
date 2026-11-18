"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { getPool } from "@/lib/sandbox/pool";
import { runTests } from "@/lib/sandbox/runner";
import type { Assignment, MatchMode, RubricItem, RunResult, TestCase } from "@/lib/types";
import { Badge, Banner, Button, Card, Field, inputClass, Spinner } from "./ui";

const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 9)}`;

function emptyTest(): TestCase {
  return { id: uid("t"), name: "", stdin_inputs: [], expected: "", match: "contains", case_insensitive: true };
}
function emptyItem(): RubricItem {
  return { id: uid("r"), description: "", points: 1, severity: "implementation", linked_test_ids: [], partial_credit_allowed: true };
}

export default function AssignmentEditor({ initial, canEdit }: { initial?: Assignment; canEdit: boolean }) {
  const router = useRouter();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [instructions, setInstructions] = useState(initial?.instructions ?? "");
  const [entry, setEntry] = useState(initial?.entry_filename ?? "");
  const [tests, setTests] = useState<TestCase[]>(initial?.tests ?? []);
  const [items, setItems] = useState<RubricItem[]>(initial?.rubric_items ?? []);
  const [draftTests, setDraftTests] = useState<TestCase[]>([]);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [rubricPreview, setRubricPreview] = useState<RubricItem[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reference, setReference] = useState("");
  const [refResults, setRefResults] = useState<RunResult[] | null>(null);

  const total = useMemo(() => items.reduce((s, r) => s + (Number(r.points) || 0), 0), [items]);
  const refFailed = refResults?.some((r) => !r.passed);

  async function postJson<T>(url: string, body: unknown): Promise<T> {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
    return json as T;
  }

  async function draftWithAi() {
    setBusy("tests");
    setError(null);
    try {
      const r = await postJson<{ tests: TestCase[] }>("/api/ai/tests", { title, instructions });
      setDraftTests(r.tests);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function convertRubric() {
    setBusy("rubric");
    setError(null);
    try {
      const r = await postJson<{ items: RubricItem[] }>("/api/ai/rubric", { text: pasteText, tests });
      setRubricPreview(r.items);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function tryReference() {
    if (!tests.length) return setError("Add at least one test first.");
    setBusy("reference");
    setError(null);
    try {
      const file = entry.trim() || "main.py";
      setRefResults(await runTests(getPool(), { [file]: reference }, file, tests));
    } finally {
      setBusy(null);
    }
  }

  function validate(): string | null {
    if (!title.trim()) return "Give the assignment a title.";
    if (!tests.length) return "Add at least one test — grading needs tests.";
    if (tests.some((t) => !t.name.trim() || !t.expected.trim())) return "Every test needs a name and expected output.";
    if (!items.length) return "Add at least one rubric item.";
    if (items.some((r) => !r.description.trim())) return "Every rubric item needs a description.";
    if (draftTests.length) return "You have AI-drafted tests you haven't kept or discarded yet.";
    if (rubricPreview) return "Confirm or discard the converted rubric first.";
    for (const t of tests) {
      if (t.match === "regex") {
        try {
          new RegExp(t.expected);
        } catch {
          return `Test "${t.name}" has an invalid regex.`;
        }
      }
    }
    return null;
  }

  async function save(asCopy = false) {
    const v = validate();
    if (v) return setError(v);
    if (refFailed && !confirm("Some tests fail on your reference solution. Save anyway?")) return;
    setBusy("save");
    setError(null);
    const sb = createClient();
    const { data: u } = await sb.auth.getUser();
    const row = {
      title: title.trim() + (asCopy && initial ? " (copy)" : ""),
      instructions,
      entry_filename: entry.trim() || null,
      tests,
      rubric_items: items.map((r) => ({ ...r, points: Number(r.points) || 0, linked_test_ids: r.linked_test_ids.filter((id) => tests.some((t) => t.id === id)) })),
      updated_at: new Date().toISOString(),
    };
    // Rules are added from the review screen by any TA; never overwrite them from here.
    const res =
      initial && !asCopy
        ? await sb.from("assignments").update(row).eq("id", initial.id).select("id").single()
        : await sb.from("assignments").insert({ ...row, rules: asCopy ? (initial?.rules ?? []) : [], created_by: u.user!.id }).select("id").single();
    setBusy(null);
    if (res.error || !res.data) return setError(res.error?.message ?? "Couldn't save.");
    router.push(`/assignments/${res.data.id}`);
    router.refresh();
  }

  const updTest = (i: number, patch: Partial<TestCase>) => setTests((ts) => ts.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const updItem = (i: number, patch: Partial<RubricItem>) => setItems((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div className="space-y-6 pb-24">
      {!canEdit && (
        <Banner tone="info">Only the creator or an admin can change this shared assignment. You can save your own copy.</Banner>
      )}
      <Card className="space-y-4 p-5">
        <Field label="Title">
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Positive / negative / zero" />
        </Field>
        <Field label="Instructions" hint="What students were asked to do. Tests are drafted from this.">
          <textarea className={`${inputClass} min-h-32`} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
        </Field>
        <Field label="Entry file (optional)" hint="Which file to run, e.g. main.py. Leave blank to detect it automatically.">
          <input className={`${inputClass} max-w-xs font-mono`} value={entry} onChange={(e) => setEntry(e.target.value)} placeholder="main.py" />
        </Field>
      </Card>

      {/* Tests */}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-medium">Tests</h2>
            <p className="text-sm text-slate-500">Each test feeds inputs to the program and checks what it prints. Tests decide correctness.</p>
          </div>
          <div className="flex gap-2">
            <Button onClick={draftWithAi} disabled={busy === "tests"}>
              {busy === "tests" ? <Spinner /> : "✨"} Draft tests with AI
            </Button>
            <Button onClick={() => setTests((t) => [...t, emptyTest()])}>+ Add test</Button>
          </div>
        </div>

        {draftTests.length > 0 && (
          <div className="mb-4 rounded-md border border-indigo-200 bg-indigo-50 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium text-indigo-900">Suggested tests — edit after keeping them</span>
              <div className="flex gap-2">
                <Button size="sm" variant="primary" onClick={() => { setTests((t) => [...t, ...draftTests]); setDraftTests([]); }}>Keep all</Button>
                <Button size="sm" onClick={() => setDraftTests([])}>Discard all</Button>
              </div>
            </div>
            <ul className="space-y-1 text-sm">
              {draftTests.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 rounded bg-white px-2 py-1">
                  <span><b>{t.name}</b> — inputs {t.stdin_inputs.map((x) => JSON.stringify(x)).join(", ") || "none"} → {t.match} “{t.expected}”</span>
                  <span className="flex gap-1">
                    <Button size="sm" onClick={() => { setTests((ts) => [...ts, t]); setDraftTests((d) => d.filter((x) => x.id !== t.id)); }}>Keep</Button>
                    <Button size="sm" variant="ghost" onClick={() => setDraftTests((d) => d.filter((x) => x.id !== t.id))}>✕</Button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="space-y-3">
          {tests.map((t, i) => (
            <div key={t.id} className="grid gap-2 rounded-md border border-slate-200 p-3 md:grid-cols-[1fr_1fr_1fr_auto]" data-testid="test-row">
              <Field label="Name">
                <input className={inputClass} value={t.name} onChange={(e) => updTest(i, { name: e.target.value })} placeholder="zero input" />
              </Field>
              <Field label="Inputs (one per line)">
                <textarea
                  className={`${inputClass} min-h-16 font-mono`}
                  value={t.stdin_inputs.join("\n")}
                  onChange={(e) => updTest(i, { stdin_inputs: e.target.value === "" ? [] : e.target.value.split("\n") })}
                />
              </Field>
              <div className="space-y-2">
                <Field label="Expected output">
                  <input className={`${inputClass} font-mono`} value={t.expected} onChange={(e) => updTest(i, { expected: e.target.value })} />
                </Field>
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <select className="rounded border border-slate-300 px-2 py-1 text-sm" value={t.match} onChange={(e) => updTest(i, { match: e.target.value as MatchMode })}>
                    <option value="contains">contains</option>
                    <option value="exact_normalized">exact (ignore spacing)</option>
                    <option value="regex">regex</option>
                  </select>
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={t.case_insensitive} onChange={(e) => updTest(i, { case_insensitive: e.target.checked })} /> ignore case
                  </label>
                </div>
              </div>
              <Button variant="ghost" onClick={() => setTests((ts) => ts.filter((_, j) => j !== i))} title="Remove test">✕</Button>
            </div>
          ))}
          {!tests.length && <p className="text-sm text-slate-500">No tests yet. Draft them with AI or add one by hand.</p>}
        </div>
      </Card>

      {/* Rubric */}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-medium">Rubric <span className="text-sm font-normal text-slate-500">({total} pts)</span></h2>
            <p className="text-sm text-slate-500">Link items to tests so the tests decide them. Minor items are shown but not subtracted unless you choose.</p>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => setPasteOpen((o) => !o)}>Paste rubric</Button>
            <Button onClick={() => setItems((r) => [...r, emptyItem()])}>+ Add item</Button>
          </div>
        </div>

        {pasteOpen && (
          <div className="mb-4 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
            <textarea
              className={`${inputClass} min-h-28`}
              placeholder={"Paste your rubric, e.g.\n- Prints positive for positive numbers (2 pts)\n- Handles zero (2 pts)\n- Code style (1 pt)"}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
            />
            <Button variant="primary" onClick={convertRubric} disabled={busy === "rubric" || !pasteText.trim()}>
              {busy === "rubric" ? <Spinner /> : null} Convert to rows
            </Button>
          </div>
        )}

        {rubricPreview && (
          <div className="mb-4 rounded-md border border-indigo-200 bg-indigo-50 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium text-indigo-900">Converted rubric — check it, then use it</span>
              <div className="flex gap-2">
                <Button size="sm" variant="primary" onClick={() => { setItems(rubricPreview); setRubricPreview(null); setPasteOpen(false); }}>Replace rubric</Button>
                <Button size="sm" onClick={() => { setItems((r) => [...r, ...rubricPreview]); setRubricPreview(null); setPasteOpen(false); }}>Add to rubric</Button>
                <Button size="sm" variant="ghost" onClick={() => setRubricPreview(null)}>Discard</Button>
              </div>
            </div>
            <ul className="space-y-1 text-sm">
              {rubricPreview.map((r) => (
                <li key={r.id} className="rounded bg-white px-2 py-1">
                  {r.description} — <b>{r.points}</b> pts {r.severity === "minor" && <Badge>minor</Badge>}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="space-y-3">
          {items.map((r, i) => (
            <div key={r.id} className="rounded-md border border-slate-200 p-3" data-testid="rubric-row">
              <div className="grid gap-2 md:grid-cols-[1fr_90px_150px_auto]">
                <input className={inputClass} value={r.description} onChange={(e) => updItem(i, { description: e.target.value })} placeholder="What earns these points?" aria-label="Description" />
                <input type="number" min={0} step={0.5} className={inputClass} value={r.points} onChange={(e) => updItem(i, { points: Number(e.target.value) })} aria-label="Points" />
                <select className={inputClass} value={r.severity} onChange={(e) => updItem(i, { severity: e.target.value as RubricItem["severity"] })} aria-label="Severity">
                  <option value="implementation">implementation</option>
                  <option value="minor">minor (style)</option>
                </select>
                <Button variant="ghost" onClick={() => setItems((rs) => rs.filter((_, j) => j !== i))} title="Remove item">✕</Button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
                <span className="text-xs font-medium uppercase text-slate-400">Linked tests</span>
                {tests.map((t) => (
                  <label key={t.id} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={r.linked_test_ids.includes(t.id)}
                      onChange={(e) =>
                        updItem(i, { linked_test_ids: e.target.checked ? [...r.linked_test_ids, t.id] : r.linked_test_ids.filter((x) => x !== t.id) })
                      }
                    />
                    {t.name || "(unnamed)"}
                  </label>
                ))}
                {!tests.length && <span className="text-xs">add tests first</span>}
                <label className="ml-auto flex items-center gap-1">
                  <input type="checkbox" checked={r.partial_credit_allowed} onChange={(e) => updItem(i, { partial_credit_allowed: e.target.checked })} />
                  partial credit allowed
                </label>
              </div>
            </div>
          ))}
          {!items.length && <p className="text-sm text-slate-500">No rubric items yet.</p>}
        </div>
      </Card>

      {/* Reference solution */}
      <Card className="p-5">
        <h2 className="font-medium">Try on reference solution</h2>
        <p className="mb-3 text-sm text-slate-500">Paste a correct solution and run the tests. They should all pass before you save.</p>
        <textarea className={`${inputClass} min-h-40 font-mono`} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="# paste a correct solution here" spellCheck={false} />
        <div className="mt-2 flex items-center gap-3">
          <Button onClick={tryReference} disabled={!reference.trim() || busy === "reference"}>
            {busy === "reference" ? <><Spinner /> Running (first run loads Python)…</> : "Run tests"}
          </Button>
          {refResults && !refFailed && <Badge color="green">All {refResults.length} tests pass</Badge>}
        </div>
        {refResults && (
          <ul className="mt-3 space-y-1 text-sm">
            {refResults.map((r) => {
              const t = tests.find((x) => x.id === r.test_id);
              return (
                <li key={r.test_id} className={r.passed ? "text-emerald-700" : "text-red-700"}>
                  {r.passed ? "✓" : "✗"} {t?.name}
                  {!r.passed && (
                    <pre className="mt-1 max-h-32 overflow-auto rounded bg-slate-50 p-2 text-xs text-slate-700">
                      {r.timed_out ? "Timed out" : r.exception ? `${r.exception.type}: ${r.exception.message} (line ${r.exception.line ?? "?"})` : r.stdout || "(no output)"}
                    </pre>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {refFailed && <div className="mt-3"><Banner tone="warn">Some tests fail on the reference solution — check the expected output or the inputs.</Banner></div>}
      </Card>

      <div className="fixed inset-x-0 bottom-0 border-t border-slate-200 bg-white/95 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-end gap-3 px-4">
          {error && <span className="mr-auto text-sm text-red-700">{error}</span>}
          {initial && <Button onClick={() => save(true)} disabled={busy === "save"}>Save as my copy</Button>}
          {canEdit && (
            <Button variant="primary" onClick={() => save(false)} disabled={busy === "save"}>
              {busy === "save" ? "Saving…" : "Save assignment"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
