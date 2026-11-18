// Minimal Canvas LMS REST client (server-side; the TA's token never reaches the browser).

export class CanvasError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

/**
 * Only https Canvas hosts (or localhost when CANVAS_ALLOW_HTTP=1, for tests). Returns the normalized origin.
 * Keeps the server from being pointed at arbitrary internal URLs.
 */
export function normalizeCanvasBaseUrl(input: string, allowHttpLocalhost = process.env.CANVAS_ALLOW_HTTP === "1"): string {
  let url: URL;
  try {
    url = new URL(input.trim().startsWith("http") ? input.trim() : `https://${input.trim()}`);
  } catch {
    throw new CanvasError("That doesn't look like a Canvas address, e.g. https://school.instructure.com");
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(allowHttpLocalhost && local && url.protocol === "http:")) {
    throw new CanvasError("Use your school's https:// Canvas address.");
  }
  if (!local && (/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname) || url.hostname.includes(":") || !url.hostname.includes("."))) {
    throw new CanvasError("Use your school's Canvas web address (a domain name, not an IP).");
  }
  return url.origin;
}

/** Parse Canvas's RFC 5988 Link header and return the rel="next" URL. */
export function nextLink(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(",")) {
    const m = part.match(/<([^>]+)>\s*;\s*rel="?next"?/);
    if (m) return m[1];
  }
  return null;
}

export interface CanvasCourse {
  id: number;
  name: string;
  course_code?: string;
}
export interface CanvasAssignment {
  id: number;
  name: string;
  points_possible: number | null;
  due_at: string | null;
}
export interface CanvasAttachment {
  id: number;
  filename: string;
  display_name: string;
  url: string;
  size?: number;
}
export interface CanvasSubmission {
  id: number;
  user_id: number;
  late?: boolean;
  workflow_state: string;
  attachments?: CanvasAttachment[];
  user?: { id: number; name: string; sortable_name?: string };
}

export class CanvasClient {
  constructor(private baseUrl: string, private token: string, private fetchImpl: typeof fetch = fetch) {}

  private assertSameOrigin(url: string) {
    if (new URL(url).origin !== this.baseUrl) throw new CanvasError("Unexpected Canvas URL.");
  }

  private async request(pathOrUrl: string, init: RequestInit = {}): Promise<Response> {
    const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${this.baseUrl}${pathOrUrl}`;
    this.assertSameOrigin(url);
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        ...init,
        headers: { Authorization: `Bearer ${this.token}`, Accept: "application/json", ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new CanvasError("Couldn't reach Canvas. Check the address and try again.");
    }
    if (res.status === 401) throw new CanvasError("Canvas rejected the token. Create a new one in Canvas → Account → Settings.", 401);
    if (res.status === 403) throw new CanvasError("Your Canvas account doesn't have permission for that.", 403);
    if (res.status === 404) throw new CanvasError("Not found in Canvas.", 404);
    if (!res.ok) throw new CanvasError(`Canvas error (${res.status}).`, res.status);
    return res;
  }

  private async getAll<T>(path: string, maxPages = 10): Promise<T[]> {
    const out: T[] = [];
    let url: string | null = path;
    for (let i = 0; url && i < maxPages; i++) {
      const res = await this.request(url);
      out.push(...((await res.json()) as T[]));
      url = nextLink(res.headers.get("link"));
    }
    return out;
  }

  async self(): Promise<{ id: number; name: string }> {
    return (await this.request("/api/v1/users/self")).json();
  }

  async courses(): Promise<CanvasCourse[]> {
    const [ta, teacher] = await Promise.all([
      this.getAll<CanvasCourse>("/api/v1/courses?enrollment_type=ta&enrollment_state=active&per_page=100"),
      this.getAll<CanvasCourse>("/api/v1/courses?enrollment_type=teacher&enrollment_state=active&per_page=100"),
    ]);
    const seen = new Set<number>();
    return [...ta, ...teacher].filter((c) => c.name && !seen.has(c.id) && seen.add(c.id));
  }

  async assignments(courseId: string): Promise<CanvasAssignment[]> {
    return this.getAll<CanvasAssignment>(`/api/v1/courses/${encodeURIComponent(courseId)}/assignments?per_page=100&order_by=due_at`);
  }

  /** One page of submissions (with users). Pass the previous page's `next` to continue. */
  async submissionsPage(courseId: string, assignmentId: string, pageUrl?: string | null, perPage = 25) {
    const res = await this.request(
      pageUrl ??
        `/api/v1/courses/${encodeURIComponent(courseId)}/assignments/${encodeURIComponent(assignmentId)}/submissions?include[]=user&per_page=${perPage}`,
    );
    return { items: (await res.json()) as CanvasSubmission[], next: nextLink(res.headers.get("link")) };
  }

  /**
   * Download an attachment's text. The URL comes from the Canvas API response; it may use the school's
   * canonical Canvas domain and redirect to a file host. The token is only sent to the configured origin
   * (other hosts authenticate with the URL's verifier).
   */
  async downloadText(url: string, maxBytes = 200_000): Promise<string> {
    const u = new URL(url);
    const sameOrigin = u.origin === this.baseUrl;
    if (!sameOrigin && u.protocol !== "https:") throw new CanvasError("Unexpected file URL from Canvas.");
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        headers: sameOrigin ? { Authorization: `Bearer ${this.token}` } : {},
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new CanvasError("Couldn't download a file from Canvas.");
    }
    if (!res.ok) throw new CanvasError(`Couldn't download a file from Canvas (${res.status}).`, res.status);
    const text = await res.text();
    return text.length > maxBytes ? text.slice(0, maxBytes) : text;
  }

  /** Set the grade (and optionally add a comment) for one student in SpeedGrader. */
  async postGrade(courseId: string, assignmentId: string, userId: string, grade: number, comment?: string) {
    const body = new URLSearchParams({ "submission[posted_grade]": String(grade) });
    if (comment?.trim()) body.set("comment[text_comment]", comment.trim());
    await this.request(
      `/api/v1/courses/${encodeURIComponent(courseId)}/assignments/${encodeURIComponent(assignmentId)}/submissions/${encodeURIComponent(userId)}`,
      { method: "PUT", body, headers: { "Content-Type": "application/x-www-form-urlencoded" } },
    );
  }
}
