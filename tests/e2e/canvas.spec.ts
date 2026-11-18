import { expect, test } from "@playwright/test";
import { FAKE_CANVAS_PORT, FAKE_CANVAS_TOKEN, startFakeCanvas } from "./fake-canvas";
import { shot, signIn } from "./helpers";

let canvas: ReturnType<typeof startFakeCanvas>;
test.beforeAll(() => {
  canvas = startFakeCanvas();
});
test.afterAll(async () => {
  await canvas.close();
});

test("phase 3: connect Canvas, pull submissions, grade, and post approved grades after confirming", async ({ page }) => {
  await signIn(page, `ta3-${Date.now()}@example.org`);

  // Connect Canvas with a personal access token.
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Canvas address").fill(`http://localhost:${FAKE_CANVAS_PORT}`);
  await page.getByLabel("Personal access token").fill(FAKE_CANVAS_TOKEN);
  await page.getByRole("button", { name: "Connect Canvas" }).click();
  await expect(page.getByTestId("canvas-connected")).toContainText("Test TA");
  await expect(page.getByTestId("canvas-connected")).toContainText("…1234");

  // Pull submissions straight from a Canvas assignment (paged), no zip.
  await page.goto("/assignments/00000000-0000-4000-8000-000000000001");
  await page.getByRole("button", { name: "Grade a class →" }).click();
  await page.getByRole("tab", { name: "Pull from Canvas" }).click();
  await page.getByLabel("Canvas course").selectOption({ label: "CS 101 — Intro to Python" });
  await page.getByLabel("Canvas assignment").selectOption({ label: "Lab 3: Positive / negative / zero" });
  await page.getByTestId("canvas-load").click();
  await expect(page.getByTestId("group-row")).toHaveCount(8);
  await expect(page.getByText("from Canvas “Lab 3: Positive / negative / zero”")).toBeVisible();
  await expect(page.getByLabel("Student name").first()).toHaveValue("Alex Brown");
  await shot(page, "7-canvas-pull");
  await page.getByTestId("run-grade-all").click();
  await expect(page.getByTestId("class-cost")).toBeVisible({ timeout: 120_000 });

  // Approve everyone.
  await page.getByTestId("approve-green").click();
  await page.getByRole("button", { name: /^Students/ }).click();
  await page.getByRole("button", { name: "unapproved", exact: true }).click();
  await page.getByTestId("student-row").first().click();
  for (let i = 0; i < 8 && !(await page.getByText("8/8 approved").isVisible()); i++) {
    await page.getByTestId("approve").first().click();
    await page.waitForTimeout(300);
  }
  await expect(page.getByText("8/8 approved")).toBeVisible();

  // Post to Canvas: nothing is sent until the TA confirms the full list.
  await page.getByTestId("go-export").click();
  await page.getByTestId("open-post").click();
  await expect(page.getByTestId("post-row")).toHaveCount(8);
  await expect(page.getByTestId("do-post")).toBeDisabled();
  expect(canvas.posted).toHaveLength(0);
  await shot(page, "8-post-confirm");
  await page.getByTestId("confirm-post").check();
  await page.getByTestId("do-post").click();
  await expect(page.getByText("8 posted.")).toBeVisible();

  expect(canvas.posted).toHaveLength(8);
  const jane = canvas.posted.find((p) => p.userId === "123456")!;
  expect(jane.grade).toBe("11");
  expect(jane.comment).toMatch(/Great work/);
  const john = canvas.posted.find((p) => p.userId === "234567")!;
  expect(john.grade).toBe("9");
  expect(canvas.posted.every((p) => !/similar/i.test(p.comment ?? ""))).toBe(true);

  // Posting counts as exporting: offer to delete student data.
  await expect(page.getByTestId("delete-card")).toBeVisible();
});
