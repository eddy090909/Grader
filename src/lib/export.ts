import Papa from "papaparse";

export interface ExportRow {
  student_name: string;
  canvas_user_id: string | null;
  final_score: number | null;
  ta_comment: string | null;
  student_comment: string | null;
}

export function simpleCsv(rows: ExportRow[]): string {
  return Papa.unparse({
    fields: ["Student name", "Canvas user ID", "Final score", "TA comment", "Student comment"],
    data: rows.map((r) => [r.student_name, r.canvas_user_id ?? "", r.final_score ?? "", r.ta_comment ?? "", r.student_comment ?? ""]),
  });
}

export interface Gradebook {
  headers: string[];
  rows: string[][];
  idColumn: number;
  /** columns that look like assignments: "Title (12345)" */
  assignmentColumns: { index: number; name: string }[];
}

const FIXED = new Set(["student", "id", "sis user id", "sis login id", "section", "integration id", "root account"]);

export function parseGradebook(csv: string): Gradebook | { error: string } {
  const parsed = Papa.parse<string[]>(csv.replace(/^﻿/, ""), { skipEmptyLines: true });
  const all = parsed.data;
  if (!all.length) return { error: "The file is empty." };
  const headers = all[0].map((h) => h.trim());
  const idColumn = headers.findIndex((h) => h.toLowerCase() === "id");
  if (idColumn < 0) return { error: "Couldn't find the \"ID\" column. Export the gradebook from Canvas (Grades → Export → CSV) and upload it unchanged." };
  const assignmentColumns = headers
    .map((name, index) => ({ name, index }))
    .filter(({ name }) => !FIXED.has(name.toLowerCase()) && /\(\d+\)\s*$/.test(name));
  return { headers, rows: all.slice(1), idColumn, assignmentColumns };
}

export interface FillResult {
  csv: string;
  matched: number;
  unmatchedSubmissions: string[]; // student names with no row in the gradebook
}

/**
 * Write final scores into the chosen assignment column, matched by Canvas user ID.
 * Rows like "Points Possible" and students not in this class are left untouched.
 */
export function fillGradebook(gb: Gradebook, column: number, rows: ExportRow[]): FillResult {
  const byId = new Map(rows.filter((r) => r.canvas_user_id).map((r) => [String(r.canvas_user_id).trim(), r]));
  const used = new Set<string>();
  const out = gb.rows.map((row) => {
    const id = (row[gb.idColumn] ?? "").trim();
    const r = byId.get(id);
    if (!r || r.final_score === null) return row;
    used.add(id);
    const copy = [...row];
    while (copy.length <= column) copy.push("");
    copy[column] = String(r.final_score);
    return copy;
  });
  const unmatched = rows.filter((r) => !r.canvas_user_id || !used.has(String(r.canvas_user_id).trim())).map((r) => r.student_name);
  return { csv: Papa.unparse({ fields: gb.headers, data: out }), matched: used.size, unmatchedSubmissions: unmatched };
}
