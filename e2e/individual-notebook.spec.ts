import { expect, test } from "@playwright/test";

const api = `http://127.0.0.1:${process.env.PLAYWRIGHT_BACKEND_PORT ?? "8017"}/api/v1`;

test("individual notebook hides collaboration and keeps local workflow editing", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "TEAMS & CHATS" })).toHaveCount(0);
  await expect((await request.get(`${api}/channels`)).status()).toBe(404);
  await expect((await request.get(`${api}/docs/teams-and-chat`)).status()).toBe(404);

  await page.goto("/teams");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("Unexpected Application Error!")).toHaveCount(0);

  await page.goto("/projects");
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
  await expect(page.getByText("PROJECT ACCESS")).toHaveCount(0);

  await page.goto("/standardized-workflows");
  await expect(page.getByText("MEMBERS / ACCESS")).toHaveCount(0);
  await expect(page.getByText("ACCESS", { exact: true })).toHaveCount(0);
});
