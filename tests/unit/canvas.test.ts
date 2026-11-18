import { beforeAll, describe, expect, it } from "vitest";
import { CanvasClient, CanvasError, nextLink, normalizeCanvasBaseUrl, type CanvasSubmission } from "@/lib/canvas/api";
import { canvasToGroups } from "@/lib/canvas/mapping";
import { decryptSecret, encryptSecret } from "@/lib/crypto";

describe("token encryption", () => {
  beforeAll(() => {
    process.env.CANVAS_TOKEN_ENCRYPTION_KEY = "unit-test-passphrase";
  });
  it("round-trips and never stores the plain token", () => {
    const blob = encryptSecret("1234~abcdefTOKEN");
    expect(blob).not.toContain("abcdef");
    expect(decryptSecret(blob)).toBe("1234~abcdefTOKEN");
    expect(encryptSecret("x")).not.toBe(encryptSecret("x")); // random IV
  });
  it("detects tampering", () => {
    const buf = Buffer.from(encryptSecret("secret-token"), "base64");
    buf[buf.length - 1] ^= 1;
    expect(() => decryptSecret(buf.toString("base64"))).toThrow();
  });
});

describe("normalizeCanvasBaseUrl", () => {
  it("accepts https Canvas hosts and normalizes to the origin", () => {
    expect(normalizeCanvasBaseUrl("https://school.instructure.com/courses/1")).toBe("https://school.instructure.com");
    expect(normalizeCanvasBaseUrl("school.instructure.com")).toBe("https://school.instructure.com");
  });
  it("rejects http, IPs and bare hostnames", () => {
    expect(() => normalizeCanvasBaseUrl("http://school.instructure.com")).toThrow(CanvasError);
    expect(() => normalizeCanvasBaseUrl("https://10.0.0.5")).toThrow(CanvasError);
    expect(() => normalizeCanvasBaseUrl("https://intranet")).toThrow(CanvasError);
    expect(() => normalizeCanvasBaseUrl("http://localhost:4000", false)).toThrow(CanvasError);
    expect(normalizeCanvasBaseUrl("http://localhost:4000", true)).toBe("http://localhost:4000");
  });
});

describe("nextLink", () => {
  it("finds rel=next in a Canvas Link header", () => {
    const h = '<https://x.instructure.com/api/v1/a?page=1>; rel="current",<https://x.instructure.com/api/v1/a?page=2>; rel="next",<https://x.instructure.com/api/v1/a?page=5>; rel="last"';
    expect(nextLink(h)).toBe("https://x.instructure.com/api/v1/a?page=2");
    expect(nextLink('<https://x/a?page=5>; rel="last"')).toBeNull();
    expect(nextLink(null)).toBeNull();
  });
});

describe("canvasToGroups", () => {
  const subs: CanvasSubmission[] = [
    { id: 11, user_id: 101, late: true, workflow_state: "submitted", user: { id: 101, name: "Jane Doe" }, attachments: [
      { id: 1, filename: "main.py", display_name: "main-1.py", url: "u1" },
      { id: 2, filename: "notes.txt", display_name: "notes.txt", url: "u2" },
    ] },
    { id: 12, user_id: 102, workflow_state: "submitted", user: { id: 102, name: "Al Smith" }, attachments: [{ id: 3, filename: "a.docx", display_name: "a.docx", url: "u3" }] },
    { id: 13, user_id: 103, workflow_state: "unsubmitted", user: { id: 103, name: "No Show" } },
    { id: 14, user_id: 104, workflow_state: "graded", user: { id: 104, name: "Bo Lee" }, attachments: [{ id: 4, filename: "main.py", display_name: "main.py", url: "u4" }] },
  ];
  it("maps submissions to student groups with real names, ids and late flags", () => {
    const r = canvasToGroups(subs, { 1: "print(1)" });
    expect(r.students.map((s) => s.studentName)).toEqual(["Bo Lee", "Jane Doe"]);
    const jane = r.students.find((s) => s.studentName === "Jane Doe")!;
    expect(jane).toMatchObject({ canvasUserId: "101", canvasSubmissionId: "11", isLate: true, files: { "main.py": "print(1)" } });
    expect(r.ignored).toEqual(["Jane Doe: notes.txt", "Al Smith: a.docx"]);
    expect(r.noFiles).toEqual(["Al Smith"]);
    const bo = r.students.find((s) => s.studentName === "Bo Lee")!;
    expect(bo.flags.some((f) => f.includes("Couldn't download"))).toBe(true);
  });
});

describe("CanvasClient", () => {
  function fakeFetch(log: { url: string; init?: RequestInit }[], respond: (url: string) => Response) {
    return (async (url: string | URL, init?: RequestInit) => {
      log.push({ url: String(url), init });
      return respond(String(url));
    }) as typeof fetch;
  }

  it("posts the grade and comment as form fields", async () => {
    const log: { url: string; init?: RequestInit }[] = [];
    const c = new CanvasClient("https://x.instructure.com", "tok", fakeFetch(log, () => new Response("{}")));
    await c.postGrade("5", "9", "101", 8.5, "  Nice work  ");
    expect(log[0].url).toBe("https://x.instructure.com/api/v1/courses/5/assignments/9/submissions/101");
    expect(log[0].init?.method).toBe("PUT");
    const body = new URLSearchParams(String(log[0].init?.body));
    expect(body.get("submission[posted_grade]")).toBe("8.5");
    expect(body.get("comment[text_comment]")).toBe("Nice work");
    expect((log[0].init?.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });

  it("refuses to send the token to another origin", async () => {
    const log: { url: string; init?: RequestInit }[] = [];
    const c = new CanvasClient("https://x.instructure.com", "tok", fakeFetch(log, () => new Response("print(1)")));
    await expect(c.submissionsPage("1", "2", "https://evil.example.com/api")).rejects.toThrow(CanvasError);
    expect(log).toHaveLength(0);
    // file downloads from a different https host go without the token
    expect(await c.downloadText("https://files.instructure.com/f/1?verifier=abc")).toBe("print(1)");
    expect((log[0].init?.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it("explains auth failures in plain language", async () => {
    const c = new CanvasClient("https://x.instructure.com", "tok", fakeFetch([], () => new Response("", { status: 401 })));
    await expect(c.self()).rejects.toThrow(/rejected the token/);
  });
});
