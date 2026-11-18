// npm run eval:models — grade the seed submissions with BOTH the default and the escalation model
// and compare. Run once with real keys before launch: it decides whether the default model is good enough.
//   ANTHROPIC_API_KEY=... npm run eval:models
//   MOCK_AI=1 npm run eval:models        (dry run of the script itself, no spend)
import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

import { readdirSync, readFileSync } from "node:fs";
import { gradeSubmission } from "../src/lib/ai";
import { lineCounts, scrubName } from "../src/lib/ai/prompt";
import { groupSubmissions } from "../src/lib/canvas/filenames";
import { config } from "../src/lib/config";
import { detectEntryFile } from "../src/lib/grading/entry";
import { computeItemScores, totalScore } from "../src/lib/grading/scoring";
import { gradeFromTests, judgmentItems, planGrading } from "../src/lib/grading/tiers";
import { validateAiOutput } from "../src/lib/grading/validate";
import type { Assignment, Deduction } from "../src/lib/types";
import { runTestsNode } from "./node-sandbox";

interface ModelRun {
  score: number | null;
  deductions: Deduction[];
  cost: number;
  error?: string;
}

const pad = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s.padEnd(n));

async function main() {
  if (!config.aiAvailable) {
    console.error("Set ANTHROPIC_API_KEY (or MOCK_AI=1 for a dry run).");
    process.exit(1);
  }
  const assignment = JSON.parse(readFileSync("seed/assignment.json", "utf8")) as Assignment;
  const dir = "seed/submissions";
  const entries = readdirSync(dir).map((f) => ({ path: f, content: f.endsWith(".py") ? readFileSync(`${dir}/${f}`, "utf8") : "" }));
  const { students } = groupSubmissions(entries);
  const models = [config.modelDefault, config.modelEscalation];
  console.log(`Comparing ${models.join(" vs ")} on ${students.length} seed submissions (running tests first)…\n`);

  const rows: { name: string; mode: string; runs: ModelRun[] }[] = [];
  for (const [i, s] of students.entries()) {
    const entry = detectEntryFile(s.files, assignment.entry_filename).entry ?? Object.keys(s.files).sort()[0];
    const results = await runTestsNode(s.files, entry, assignment.tests);
    const plan = planGrading({ rubric: assignment.rubric_items, results, aiAvailable: true });
    if (plan.mode === "deterministic" || plan.mode === "tests_only") {
      const t = gradeFromTests(assignment.rubric_items, assignment.tests, results, "deterministic");
      const score = totalScore(computeItemScores(assignment.rubric_items, t.deductions));
      rows.push({ name: s.key, mode: "no AI", runs: models.map(() => ({ score, deductions: t.deductions, cost: 0 })) });
      continue;
    }
    const styleItems = plan.mode === "style_only" ? judgmentItems(assignment.rubric_items) : undefined;
    const runs: ModelRun[] = [];
    for (const model of models) {
      const call = await gradeSubmission({
        model,
        assignment,
        anonLabel: `Student ${i + 1}`,
        files: Object.fromEntries(Object.entries(s.files).map(([k, v]) => [k, scrubName(v, s.studentName)])),
        entryFile: entry,
        results,
        mode: plan.mode,
        styleItems,
        escalated: model === config.modelEscalation,
      });
      if (!call.output) {
        runs.push({ score: null, deductions: [], cost: call.costUsd, error: call.error });
        continue;
      }
      const v = validateAiOutput(call.output, {
        rubric: assignment.rubric_items,
        tests: assignment.tests,
        results,
        lineCounts: lineCounts(s.files),
        itemsInScope: styleItems ? new Set(styleItems.map((x) => x.id)) : undefined,
      });
      if (!v.ok) {
        runs.push({ score: null, deductions: [], cost: call.costUsd, error: `invalid: ${v.error}` });
        continue;
      }
      runs.push({
        score: totalScore(computeItemScores(assignment.rubric_items, v.value.deductions)),
        deductions: v.value.deductions,
        cost: call.costUsd,
      });
    }
    rows.push({ name: s.key, mode: plan.mode, runs });
  }

  const fmt = (r: ModelRun) => (r.score === null ? `err (${r.error})` : String(r.score));
  const header = `${pad("submission", 13)}${pad("mode", 11)}${pad(models[0], 19)}${pad(models[1], 19)}${pad("diff", 6)}${pad("deductions agree", 46)}flag`;
  console.log(header);
  console.log("-".repeat(header.length + 6));
  let flagged = 0;
  for (const r of rows) {
    const [a, b] = r.runs;
    const diff = a.score !== null && b.score !== null ? Math.round((a.score - b.score) * 100) / 100 : null;
    const key = (d: Deduction) => `${d.rubric_item_id}${d.severity === "minor" ? "(minor)" : ""}`;
    const ia = new Set(a.deductions.map(key));
    const ib = new Set(b.deductions.map(key));
    const both = [...ia].filter((x) => ib.has(x));
    const onlyA = [...ia].filter((x) => !ib.has(x));
    const onlyB = [...ib].filter((x) => !ia.has(x));
    const agree =
      !onlyA.length && !onlyB.length
        ? `yes${both.length ? ` (${both.join(", ")})` : " (none)"}`
        : `no: default only [${onlyA.join(", ")}], strong only [${onlyB.join(", ")}]`;
    const flag = diff === null || Math.abs(diff) > 1;
    if (flag) flagged++;
    console.log(
      `${pad(r.name, 13)}${pad(r.mode, 11)}${pad(fmt(a), 19)}${pad(fmt(b), 19)}${pad(diff === null ? "?" : String(diff), 6)}${pad(agree, 46)}${flag ? "⚠ >1 pt" : ""}`,
    );
  }
  const costA = rows.reduce((s, r) => s + r.runs[0].cost, 0);
  const costB = rows.reduce((s, r) => s + r.runs[1].cost, 0);
  console.log(`\nCost for ${rows.length} submissions: ${models[0]} $${costA.toFixed(4)} · ${models[1]} $${costB.toFixed(4)}`);
  console.log(
    flagged
      ? `\n${flagged} submission(s) differ by more than 1 point — review them before relying on the default model.`
      : "\nNo submission differs by more than 1 point: the default model looks good enough.",
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
