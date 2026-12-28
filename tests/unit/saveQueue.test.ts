import { beforeEach, describe, expect, it, vi } from "vitest";

// Fake Supabase: records writes; each write resolves when the test releases it.
const writes: { id: string; patch: Record<string, unknown> }[] = [];
let release: (() => void)[] = [];
let fail = false;
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: () => ({
      update: (patch: Record<string, unknown>) => ({
        eq: (_col: string, id: string) =>
          new Promise((resolve) => {
            release.push(() => {
              writes.push({ id, patch });
              resolve({ error: fail ? { message: "offline" } : null });
            });
          }),
      }),
    }),
  }),
}));

const { saveGrade, getSaveState, retryFailedSaves } = await import("@/components/session/gradeOps");
const flush = async () => {
  for (let i = 0; i < 20 && release.length; i++) {
    const r = release.shift()!;
    r();
    await new Promise((x) => setTimeout(x, 0));
  }
};

beforeEach(() => {
  writes.length = 0;
  release = [];
  fail = false;
});

describe("saveGrade queue", () => {
  it("keeps one write in flight and merges edits made meanwhile, so the last value wins", async () => {
    const a = saveGrade("g1", { final_score: 1 });
    const b = saveGrade("g1", { final_score: 1.5 });
    const c = saveGrade("g1", { ta_comment: "ok" });
    expect(getSaveState().state).toBe("saving");
    await flush();
    await Promise.all([a, b, c]);
    expect(writes).toEqual([
      { id: "g1", patch: { final_score: 1 } },
      { id: "g1", patch: { final_score: 1.5, ta_comment: "ok" } },
    ]);
    expect(getSaveState().state).toBe("saved");
  });

  it("reports failures and resends them on retry", async () => {
    fail = true;
    const outcome = saveGrade("g2", { approved: true }).then(() => null, (e: Error) => e);
    await flush();
    expect((await outcome)?.message).toMatch(/Couldn't save/);
    expect(getSaveState().state).toBe("error");
    fail = false;
    retryFailedSaves();
    await flush();
    expect(writes.at(-1)).toEqual({ id: "g2", patch: { approved: true } });
    expect(getSaveState().state).toBe("saved");
  });
});
