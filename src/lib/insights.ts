// Class insights: which mistakes were most common, so the teaching fellow knows what to re-teach.
import type { Deduction, MistakeGroup } from "./types";

export interface Insight {
  label: string;
  count: number;
  pct: number; // 0-100
}

export function classInsights(
  groups: MistakeGroup[],
  students: { deductions: Deduction[] }[],
): Insight[] {
  const total = students.length;
  if (!total) return [];
  return groups
    .map((g) => {
      const count = students.filter((s) => s.deductions.some((d) => !d.removed && d.issue_tag && g.tags.includes(d.issue_tag))).length;
      return { label: g.label, count, pct: Math.round((count / total) * 100) };
    })
    .filter((i) => i.count > 0)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** "60% missed the zero case; confused = and == (4 students)" */
export function insightSentence(insights: Insight[], max = 3): string {
  return insights
    .slice(0, max)
    .map((i, idx) =>
      idx === 0 || i.pct >= 25 ? `${i.pct}% ${lowerFirst(i.label)}` : `${lowerFirst(i.label)} (${i.count} student${i.count > 1 ? "s" : ""})`,
    )
    .join("; ");
}
