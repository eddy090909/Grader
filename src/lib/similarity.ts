// Code similarity for a private, neutral TA note. Never an accusation, never exported.
// Normalize: strip comments and whitespace, replace string literals, rename identifiers to placeholders
// (by order of first appearance), then Jaccard similarity on token 5-grams.

const KEYWORDS = new Set([
  "False", "None", "True", "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del",
  "elif", "else", "except", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "nonlocal",
  "not", "or", "pass", "raise", "return", "try", "while", "with", "yield", "match", "case",
]);

// Builtins keep their names: renaming print/input/int would hide real structure.
const BUILTINS = new Set([
  "print", "input", "int", "float", "str", "len", "range", "list", "dict", "set", "tuple", "abs", "min", "max",
  "sum", "round", "sorted", "enumerate", "zip", "open", "type", "isinstance", "bool", "ValueError", "Exception",
  "TypeError", "ZeroDivisionError", "KeyError", "IndexError", "EOFError", "append", "split", "strip", "lower",
  "upper", "isdigit", "format", "join", "__name__", "__main__",
]);

const TOKEN_RE =
  /("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[^\n]*|[A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d+)?|==|!=|<=|>=|\/\/|\*\*|[+\-*/%=<>()[\]{}:,.])/g;

export function normalizeTokens(code: string): string[] {
  const out: string[] = [];
  const names = new Map<string, string>();
  let prevSignificant = "";
  for (const m of code.matchAll(TOKEN_RE)) {
    const tok = m[0];
    if (tok.startsWith("#")) continue; // comment
    if (/^("""|''')/.test(tok)) {
      // docstring as a standalone statement: treat like a comment
      if (prevSignificant === "" || prevSignificant === ":" ) continue;
      out.push("STR");
      prevSignificant = "STR";
      continue;
    }
    if (tok.startsWith('"') || tok.startsWith("'")) {
      out.push("STR");
      prevSignificant = "STR";
      continue;
    }
    if (/^[A-Za-z_]/.test(tok) && !KEYWORDS.has(tok) && !BUILTINS.has(tok)) {
      if (!names.has(tok)) names.set(tok, `ID${names.size}`);
      out.push(names.get(tok)!);
    } else {
      out.push(tok);
    }
    prevSignificant = tok;
  }
  return out;
}

export function shingles(tokens: string[], n = 5): Set<string> {
  const s = new Set<string>();
  if (tokens.length < n) {
    if (tokens.length) s.add(tokens.join(" "));
    return s;
  }
  for (let i = 0; i <= tokens.length - n; i++) s.add(tokens.slice(i, i + n).join(" "));
  return s;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size && !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** All of a submission's files, in a stable order. */
export function submissionTokens(files: Record<string, string>): string[] {
  return Object.keys(files)
    .sort()
    .flatMap((f) => normalizeTokens(files[f]));
}

export function similarity(a: Record<string, string>, b: Record<string, string>): number {
  return jaccard(shingles(submissionTokens(a)), shingles(submissionTokens(b)));
}

export const SIMILARITY_THRESHOLD = 0.9;
/** Very short programs are too similar by nature to say anything. */
const MIN_TOKENS = 25;

/** For each submission id, the most similar other submission above the threshold. */
export function findSimilarPairs(
  subs: { id: string; anon_label: string; files: Record<string, string> }[],
  threshold = SIMILARITY_THRESHOLD,
): Map<string, { otherId: string; otherLabel: string; score: number }> {
  const prepared = subs.map((s) => {
    const tokens = submissionTokens(s.files);
    return { ...s, size: tokens.length, sh: shingles(tokens) };
  });
  const best = new Map<string, { otherId: string; otherLabel: string; score: number }>();
  for (let i = 0; i < prepared.length; i++) {
    for (let j = i + 1; j < prepared.length; j++) {
      const a = prepared[i];
      const b = prepared[j];
      if (a.size < MIN_TOKENS || b.size < MIN_TOKENS) continue;
      const score = jaccard(a.sh, b.sh);
      if (score <= threshold) continue;
      if (!best.has(a.id) || best.get(a.id)!.score < score) best.set(a.id, { otherId: b.id, otherLabel: b.anon_label, score });
      if (!best.has(b.id) || best.get(b.id)!.score < score) best.set(b.id, { otherId: a.id, otherLabel: a.anon_label, score });
    }
  }
  return best;
}
