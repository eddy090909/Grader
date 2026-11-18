import type { Deduction, MistakeGroup } from "../types";
import { normalizeTag, newId } from "./validate";

/** Used when AI is unavailable: one group per normalized tag. */
export function fallbackGroups(tags: string[]): MistakeGroup[] {
  const map = new Map<string, string[]>();
  for (const t of tags) {
    const k = normalizeTag(t);
    map.set(k, [...(map.get(k) ?? []), t]);
  }
  return [...map.entries()].map(([k, ts]) => ({ id: newId("g"), label: k.charAt(0).toUpperCase() + k.slice(1), tags: ts }));
}

/** Which group (if any) a deduction belongs to. */
export function groupForDeduction(groups: MistakeGroup[], d: Deduction): MistakeGroup | undefined {
  if (!d.issue_tag) return undefined;
  return groups.find((g) => g.tags.includes(d.issue_tag!));
}
