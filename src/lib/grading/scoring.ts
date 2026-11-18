import type { Deduction, ItemScore, RubricItem } from "../types";

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** Points a deduction currently takes off, given TA review state. */
export function effectivePoints(d: Deduction): number {
  if (d.removed) return 0;
  if (d.severity === "minor" && !d.applied) return 0;
  const p = d.override_points ?? d.points;
  return Math.max(0, p);
}

/**
 * Per-item scores from deductions. Items listed in `unscored` (tests-only mode, non-test items)
 * get points_awarded = null — left for the TA.
 */
export function computeItemScores(
  rubric: RubricItem[],
  deductions: Deduction[],
  unscored: Set<string> = new Set(),
): ItemScore[] {
  return rubric.map((item) => {
    if (unscored.has(item.id)) {
      return { rubric_item_id: item.id, points_awarded: null, max_points: item.points };
    }
    const off = deductions
      .filter((d) => d.rubric_item_id === item.id)
      .reduce((sum, d) => sum + effectivePoints(d), 0);
    return {
      rubric_item_id: item.id,
      points_awarded: round2(Math.min(item.points, Math.max(0, item.points - off))),
      max_points: item.points,
    };
  });
}

export function maxScore(rubric: RubricItem[]): number {
  return round2(rubric.reduce((s, r) => s + r.points, 0));
}

export function totalScore(items: ItemScore[]): number {
  return round2(items.reduce((s, i) => s + (i.points_awarded ?? 0), 0));
}

/** Score as currently suggested, honoring TA overrides on deductions but not a typed final score. */
export function suggestedScore(rubric: RubricItem[], deductions: Deduction[], unscored?: Set<string>): number {
  return totalScore(computeItemScores(rubric, deductions, unscored));
}
