import { expect, test } from "@playwright/test";

const sampleImage = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAwAAAAMCAIAAADZF8uwAAAAF0lEQVR4nGNU3LaIgRBgIqhiVNEABAEAoRMBkZ/0npUAAAAASUVORK5CYII=",
  "base64",
);
const port = process.env.PLAYWRIGHT_BACKEND_PORT ?? "8017";
const api = `http://127.0.0.1:${port}/api/v1`;

test("one prompt prepares an atomic project and workflow for visible confirmation", async ({ page, request }) => {
  await request.put(`${api}/agent/hosted-consent`, { data: { allowed: false } });
  await page.goto("/assistant");
  await expect(page.getByRole("heading", { name: "What are you working on?" })).toBeVisible();
  await page.getByRole("button", { name: "Allow hosted AI", exact: true }).click();
  await page.getByRole("button", { name: "Plan a project" }).click();
  await page.getByRole("button", { name: "Ask assistant" }).click();

  const proposal = page.getByTestId("agent-change-set");
  await expect(proposal).toContainText("Prepare maintenance tracking");
  await expect(proposal).toContainText("pending");
  const before = await (await request.get(`${api}/projects`)).json();
  expect(before.some((item: { code: string }) => item.code === "BR-MAINT")).toBe(false);
  await proposal.getByRole("button", { name: "Review changes" }).click();
  await expect(proposal.getByText("Review the instrument log", { exact: false }).first()).toBeVisible();
  await proposal.getByRole("button", { name: "Confirm and apply" }).click();
  await expect(proposal).toContainText("applied");
  await proposal.getByRole("link", { name: "Open record" }).first().click();
  await expect(page.getByRole("heading", { name: "Maintenance Review" })).toBeVisible();

  await page.goto("/change-review");
  await expect(page.getByTestId("agent-change-set").filter({ hasText: "Prepare maintenance tracking" })).toContainText("applied");
  const after = await (await request.get(`${api}/projects`)).json();
  expect(after.filter((item: { code: string }) => item.code === "BR-MAINT")).toHaveLength(1);
});

test("file library upload, assistant attachment, and saved citation work in a narrow viewport", async ({ page, request }) => {
  await request.put(`${api}/agent/hosted-consent`, { data: { allowed: true } });
  await page.setViewportSize({ width: 420, height: 850 });
  await page.goto("/research-library");
  await page.getByLabel("Upload research file").setInputFiles({ name: "Instrument screenshot.png", mimeType: "image/png", buffer: sampleImage });
  await expect(page.getByRole("heading", { name: "Instrument screenshot.png" })).toBeVisible();
  await page.getByRole("link", { name: "Ask about file" }).click();
  await expect(page.getByRole("button", { name: "Remove Instrument screenshot.png" })).toBeVisible();
  await page.getByPlaceholder("Ask a question about your NMR data", { exact: false }).fill("Describe this image.");
  await page.getByRole("button", { name: "Ask assistant" }).click();
  const citation = page.getByRole("link", { name: "Instrument screenshot.png" });
  await expect(citation).toBeVisible();
  await page.reload();
  await expect(citation).toBeVisible();
  await expect.poll(() => page.locator("body").evaluate(body => body.scrollWidth <= innerWidth)).toBe(true);
});

test("keeps a saved failed turn visible in the current conversation", async ({ page, request }) => {
  await request.put(`${api}/agent/hosted-consent`, { data: { allowed: true } });
  const prompt = "List my saved spectra";
  const failure = "The provider could not complete this request.";
  const failedRun = {
    id: "failed-test-run", user_request: prompt, status: "failed",
    failure_detail: failure, tool_calls: [],
  };
  await page.route("**/api/v1/agent/conversations/*/runs", route => route.fulfill({ json: [failedRun] }));
  await page.route("**/api/v1/agent/conversations/*/runs/failed-test-run", route => route.fulfill({ json: failedRun }));
  await page.route("**/api/v1/agent/conversations/*/stream", route => route.fulfill({
    contentType: "text/event-stream",
    body: `event: error\ndata: ${JSON.stringify({ message: failure, run_id: failedRun.id })}\n\n`,
  }));

  await page.goto("/assistant");
  const composer = page.getByPlaceholder("Ask a question about your NMR data", { exact: false });
  await composer.fill(prompt);
  await page.getByRole("button", { name: "Ask assistant" }).click();

  const turn = page.getByTestId("agent-run");
  await expect(turn).toContainText(prompt);
  await expect(turn).toContainText(failure);
  await expect(composer).toHaveValue(prompt);
  await expect(page.getByRole("heading", { name: "What are you working on?" })).toHaveCount(0);
});
