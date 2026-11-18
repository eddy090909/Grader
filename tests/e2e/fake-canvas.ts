// A tiny fake of the Canvas REST API for the Phase 3 end-to-end test.
import { readdirSync, readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";

export const FAKE_CANVAS_PORT = 4010;
export const FAKE_CANVAS_TOKEN = "test-canvas-token-1234";

const NAMES: Record<string, string> = {
  doejane: "Jane Doe",
  smithjohn: "John Smith",
  leeann: "Ann Lee",
  patelraj: "Raj Patel",
  kimsoo: "Soo Kim",
  nguyenlinh: "Linh Nguyen",
  brownalex: "Alex Brown",
  wilsonsam: "Sam Wilson",
};

interface FakeSub {
  id: number;
  user_id: number;
  late: boolean;
  workflow_state: string;
  user: { id: number; name: string };
  attachments: { id: number; filename: string; display_name: string; url: string }[];
}

export function startFakeCanvas() {
  const dir = path.join(process.cwd(), "seed", "submissions");
  const files = new Map<number, string>();
  const byUser = new Map<string, FakeSub>();
  let fileId = 1000;
  for (const f of readdirSync(dir).sort()) {
    const [key, ...rest] = f.split("_");
    const nums = rest.filter((p) => /^\d+$/.test(p));
    const uid = Number(nums[0]);
    const original = rest.filter((p) => !/^\d+$/.test(p) && p !== "LATE").join("_");
    const sub = byUser.get(key) ?? {
      id: uid + 5,
      user_id: uid,
      late: rest.includes("LATE"),
      workflow_state: "submitted",
      user: { id: uid, name: NAMES[key] ?? key },
      attachments: [],
    };
    const id = fileId++;
    files.set(id, readFileSync(path.join(dir, f), "utf8"));
    sub.attachments.push({ id, filename: original, display_name: original, url: `http://localhost:${FAKE_CANVAS_PORT}/files/${id}/download?verifier=x` });
    byUser.set(key, sub);
  }
  const subs = [...byUser.values()];
  subs.push({ id: 1, user_id: 999, late: false, workflow_state: "unsubmitted", user: { id: 999, name: "Never Submitted" }, attachments: [] });
  const posted: { userId: string; grade: string | null; comment: string | null }[] = [];

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://localhost:${FAKE_CANVAS_PORT}`);
    const json = (body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(200, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/__posted") return json(posted);
    if (url.pathname.startsWith("/files/")) {
      const id = Number(url.pathname.split("/")[2]);
      res.writeHead(200, { "content-type": "text/plain" });
      return res.end(files.get(id) ?? "");
    }
    if (req.headers.authorization !== `Bearer ${FAKE_CANVAS_TOKEN}`) {
      res.writeHead(401);
      return res.end();
    }
    if (url.pathname === "/api/v1/users/self") return json({ id: 1, name: "Test TA" });
    if (url.pathname === "/api/v1/courses") return json(url.searchParams.get("enrollment_type") === "ta" ? [{ id: 5, name: "CS 101 — Intro to Python" }] : []);
    if (url.pathname === "/api/v1/courses/5/assignments") return json([{ id: 9, name: "Lab 3: Positive / negative / zero", points_possible: 11, due_at: null }]);
    if (url.pathname === "/api/v1/courses/5/assignments/9/submissions") {
      const page = Number(url.searchParams.get("page") ?? "1");
      const per = 5;
      const slice = subs.slice((page - 1) * per, page * per);
      const hasNext = page * per < subs.length;
      return json(slice, hasNext ? { link: `<http://localhost:${FAKE_CANVAS_PORT}/api/v1/courses/5/assignments/9/submissions?include[]=user&per_page=${per}&page=${page + 1}>; rel="next"` } : {});
    }
    const m = url.pathname.match(/^\/api\/v1\/courses\/5\/assignments\/9\/submissions\/(\d+)$/);
    if (m && req.method === "PUT") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const p = new URLSearchParams(body);
        posted.push({ userId: m[1], grade: p.get("submission[posted_grade]"), comment: p.get("comment[text_comment]") });
        json({ id: 1 });
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  server.listen(FAKE_CANVAS_PORT);
  return { close: () => new Promise<void>((r) => server.close(() => r())), posted };
}
