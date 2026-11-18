import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import Papa from "papaparse";

const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
const SEED_ZIP = path.join(process.cwd(), "seed", "canvas-submissions.zip");

async function magicLinkFor(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const json = (await res.json()) as { messages?: { ID: string }[] };
    const id = json.messages?.[0]?.ID;
    if (id) {
      const msg = (await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json()) as { HTML: string; Text: string };
      const m = (msg.HTML || msg.Text).match(/https?:\/\/[^"'\s<>]+verify\?[^"'\s<>]+/);
      if (m) return m[0].replace(/&amp;/g, "&");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No magic link email for ${email}`);
}

const shot = async (page: Page, name: string) => {
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, `${name}.png`), fullPage: true });
};

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();
  await page.goto(await magicLinkFor(email));
  await expect(page.getByRole("heading", { name: "Assignment library" })).toBeVisible();
}

test("sign in, grade the sample class with mocked AI, approve all, export CSV", async ({ page }) => {
  const email = `ta-${Date.now()}@example.org`;
  await signIn(page, email);

  // Open the sample assignment and start a session.
  await page.getByPlaceholder("Search assignments…").fill("Positive");
  await page.getByPlaceholder("Search assignments…").press("Enter");
  await page.getByRole("link", { name: /Positive \/ negative \/ zero/ }).first().click();
  await page.getByRole("button", { name: "Grade a class →" }).click();

  // Upload the Canvas zip and check the grouping preview.
  await expect(page.getByText("Student names are never sent to the AI")).toBeVisible();
  await page.getByTestId("zip-input").setInputFiles(SEED_ZIP);
  await expect(page.getByTestId("group-row")).toHaveCount(8);
  await expect(page.getByText("Ignored 1 non-Python file")).toBeVisible();
  await expect(page.getByText("LATE", { exact: true })).toBeVisible();
  await shot(page, "1-grouping");
  await page.getByTestId("run-grade-all").click();

  // Running + grading happen in the browser and one request per submission.
  await expect(page.getByTestId("class-cost")).toBeVisible({ timeout: 150_000 });
  await expect(page.getByTestId("progress")).toHaveCount(0);

  // Mistake groups view is the default.
  await expect(page.getByRole("heading", { name: /Missed the zero case \(1 student\)/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Crashes on non-numeric input/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /infinite loop/i })).toBeVisible();

  await shot(page, "2-groups");
  await page.getByRole("button", { name: /^Students/ }).click();
  await expect(page.getByTestId("student-row")).toHaveCount(8);
  await page.getByTestId("student-row").filter({ hasText: "smithjohn" }).click();
  await expect(page.getByTestId("student-detail")).toBeVisible();
  await shot(page, "3-student");
  await page.getByTestId("student-row").filter({ hasText: "smithjohn" }).click();

  // Approve all green, then approve the rest one by one (Approve opens the next unapproved student).
  await page.getByTestId("approve-green").click();
  await expect(page.getByText(/[1-9] ?\/8 approved/)).toBeVisible();
  await page.getByRole("button", { name: "unapproved", exact: true }).click();
  await page.getByTestId("student-row").first().click();
  for (let i = 0; i < 8; i++) {
    const approved = await page.getByText("8/8 approved").isVisible();
    if (approved) break;
    await page.getByTestId("approve").first().click();
    await page.waitForTimeout(300);
  }
  await expect(page.getByText("8/8 approved")).toBeVisible();

  // Export the simple CSV.
  await page.getByTestId("go-export").click();
  await expect(page.getByRole("heading", { name: "Export grades" })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-simple").click()]);
  const csv = readFileSync((await download.path())!, "utf8");
  const rows = Papa.parse<string[]>(csv.trim()).data;
  expect(rows[0]).toEqual(["Student name", "Canvas user ID", "Final score", "TA comment", "Student comment"]);
  expect(rows).toHaveLength(9);
  const byName = Object.fromEntries(rows.slice(1).map((r) => [r[0], r]));
  expect(byName["doejane"].slice(1, 3)).toEqual(["123456", "11"]); // fully correct
  expect(Number(byName["smithjohn"][2])).toBe(9); // missed the zero case
  expect(Number(byName["patelraj"][2])).toBe(9); // loop runs 9 times
  expect(Number(byName["kimsoo"][2])).toBe(11); // style-only: minor deduction not subtracted
  expect(Number(byName["brownalex"][2])).toBeLessThan(11); // infinite loop
  expect(byName["smithjohn"][4]).toMatch(/exactly 0/);
  expect(csv).not.toContain("Similar to another submission");

  // Delete student data now (default yes).
  await expect(page.getByTestId("delete-card")).toBeVisible();
  await page.getByTestId("finish-export").click();
  await expect(page.getByRole("heading", { name: "My grading" })).toBeVisible();
  await expect(page.getByText("data deleted").first()).toBeVisible();
});

test("admin sees usage and can edit a cap", async ({ page }) => {
  await signIn(page, "admin@example.org");
  await page.getByRole("link", { name: "Admin" }).click();
  await expect(page.getByRole("heading", { name: "Admin" })).toBeVisible();
  await expect(page.getByText("Escalation rate")).toBeVisible();
  const cap = page.getByLabel("Cap for admin@example.org");
  const value = String(300 + Math.floor(Math.random() * 600));
  await cap.fill(value);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Cap for admin@example.org")).toHaveValue(value);
  await expect(page.getByText("Positive / negative / zero, repeat 10 times").first()).toBeVisible();
});

test("phase 2: calibration, insights, private similarity note, rules from overrides, comment tone", async ({ page }) => {
  await signIn(page, `ta2-${Date.now()}@example.org`);
  await page.goto("/assignments/00000000-0000-4000-8000-000000000001");
  await page.getByRole("button", { name: "Grade a class →" }).click();
  await page.getByTestId("zip-input").setInputFiles(SEED_ZIP);
  await expect(page.getByTestId("group-row")).toHaveCount(8);
  await page.getByTestId("calibrate-toggle").check();
  await page.getByTestId("run-grade-all").click();

  // Grade 2 yourself first.
  await expect(page.getByTestId("calibration")).toBeVisible({ timeout: 120_000 });
  await shot(page, "4-calibration");
  await page.getByTestId("save-calibration").click();
  await expect(page.getByTestId("class-cost")).toBeVisible({ timeout: 120_000 });

  // Class insights.
  await expect(page.getByTestId("insights")).toContainText("missed the zero case");
  await shot(page, "5-insights");

  // Private, neutral similarity note on the near-copy.
  await page.getByRole("button", { name: /^Students/ }).click();
  await page.getByTestId("student-row").filter({ hasText: "wilsonsam" }).click();
  await expect(page.getByTestId("student-detail")).toContainText("Similar to another submission");
  await expect(page.getByTestId("student-detail")).toContainText("doejane");

  // Override → "Apply to all similar?" → save as a rule.
  await page.getByTestId("student-row").filter({ hasText: "kimsoo" }).click();
  await page.getByTestId("student-detail").getByRole("button", { name: "remove" }).first().click();
  await expect(page.getByTestId("rule-offer")).toBeVisible();
  await expect(page.getByTestId("rule-offer")).toContainText("never deduct");
  await shot(page, "6-rule-offer");
  await page.getByTestId("save-rule").click();
  await expect(page.getByTestId("rule-offer")).toContainText("Rule saved");
  await page.getByRole("button", { name: "Close" }).click();

  // Tone toggle changes suggested comments.
  await page.getByTestId("student-row").filter({ hasText: "smithjohn" }).click();
  await expect(page.getByTestId("student-comment")).toHaveValue(/Good start/);
  await page.getByRole("group", { name: "Comment tone" }).getByRole("button", { name: "brief" }).click();
  await expect(page.getByTestId("student-comment")).not.toHaveValue(/Good start/);

  // Export: the similarity note never leaves the app.
  await page.getByTestId("go-export").click();
  await page.getByRole("button", { name: "Export anyway" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-simple").click()]);
  const csv = readFileSync((await download.path())!, "utf8");
  expect(csv).not.toMatch(/similar/i);
  expect(csv).not.toContain("Good start"); // brief tone

  // The rule is on the shared assignment; remove it so the seed stays clean for the next run.
  await page.goto("/assignments/00000000-0000-4000-8000-000000000001");
  const rules = page.getByTestId("rules");
  await expect(rules).toContainText("never deduct");
  await rules.getByRole("button", { name: "remove" }).first().click();
  await expect(rules).not.toContainText("never deduct");
});
