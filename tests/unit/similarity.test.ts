import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findSimilarPairs, jaccard, normalizeTokens, shingles, similarity } from "@/lib/similarity";

const seed = (name: string) => readFileSync(`seed/submissions/${name}`, "utf8");

describe("normalizeTokens", () => {
  it("strips comments, replaces strings and renames identifiers by first appearance", () => {
    const a = normalizeTokens('# hi\ncount = 0\nprint("x", count)  # trailing');
    const b = normalizeTokens("tally = 0\nprint('totally different', tally)");
    expect(a).toEqual(b);
    expect(a).toEqual(["ID0", "=", "0", "print", "(", "STR", ",", "ID0", ")"]);
  });

  it("keeps keywords and builtins", () => {
    expect(normalizeTokens("while x < 10: x = int(input())")).toEqual(["while", "ID0", "<", "10", ":", "ID0", "=", "int", "(", "input", "(", ")", ")"]);
  });

  it("ignores a module docstring", () => {
    expect(normalizeTokens('"""Doc"""\nx = 1')).toEqual(["ID0", "=", "1"]);
  });
});

describe("jaccard / shingles", () => {
  it("computes Jaccard on 5-grams", () => {
    const a = shingles("a b c d e f".split(" "));
    expect(a.size).toBe(2);
    expect(jaccard(a, a)).toBe(1);
    expect(jaccard(a, shingles("x y z w v".split(" ")))).toBe(0);
    expect(jaccard(new Set(), new Set())).toBe(0);
  });
});

describe("similarity on the seed class", () => {
  it("flags the near-copy and nothing else", () => {
    expect(similarity({ "main.py": seed("doejane_123456_7890123_main.py") }, { "main.py": seed("wilsonsam_890123_4567890_main.py") })).toBeGreaterThan(0.9);

    const files = readdirSync("seed/submissions").filter((f) => f.endsWith(".py"));
    const byStudent = new Map<string, Record<string, string>>();
    for (const f of files) {
      const key = f.split("_")[0];
      byStudent.set(key, { ...(byStudent.get(key) ?? {}), [f]: seed(f) });
    }
    const subs = [...byStudent.entries()].map(([k, fs], i) => ({ id: k, anon_label: `Student ${i + 1}`, files: fs }));
    const pairs = findSimilarPairs(subs);
    expect([...pairs.keys()].sort()).toEqual(["doejane", "wilsonsam"]);
    expect(pairs.get("doejane")!.otherId).toBe("wilsonsam");
  });

  it("ignores very short programs", () => {
    const tiny = { "main.py": "print('hi')" };
    expect(findSimilarPairs([{ id: "a", anon_label: "A", files: tiny }, { id: "b", anon_label: "B", files: tiny }]).size).toBe(0);
  });
});
