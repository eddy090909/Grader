import { describe, expect, it } from "vitest";
import { selectSessionsToPurge } from "@/lib/cleanup";

const now = new Date("2026-11-18T12:00:00Z");
const s = (id: string, expires: string, extra: Partial<{ status: string; purged_at: string | null }> = {}) => ({
  id,
  status: "reviewing",
  expires_at: expires,
  purged_at: null,
  ...extra,
});

describe("selectSessionsToPurge", () => {
  it("selects sessions past their expiry", () => {
    const out = selectSessionsToPurge(
      [s("old", "2026-11-01T00:00:00Z"), s("edge", "2026-11-18T12:00:00Z"), s("fresh", "2026-12-01T00:00:00Z")],
      now,
    );
    expect(out.map((x) => x.id)).toEqual(["old", "edge"]);
  });

  it("skips sessions already purged", () => {
    expect(selectSessionsToPurge([s("done", "2026-10-01T00:00:00Z", { purged_at: "2026-10-02T00:00:00Z" })], now)).toEqual([]);
  });

  it("keeps exported sessions whose TA chose to keep the data until expiry", () => {
    expect(selectSessionsToPurge([s("kept", "2026-12-01T00:00:00Z", { status: "exported" })], now)).toEqual([]);
    expect(selectSessionsToPurge([s("kept-old", "2026-11-01T00:00:00Z", { status: "exported" })], now)).toHaveLength(1);
  });
});
