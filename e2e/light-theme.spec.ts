import { expect, test } from "@playwright/test";

test("light mode uses dark text across pages and persists after reload", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Switch to light mode" })).toBeVisible();
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  await expect(page.locator("html")).toHaveClass(/light/);
  await expect(page.locator("html")).toHaveCSS("font-size", "17px");
  await expect(page.locator("body")).toHaveCSS("color", "rgb(17, 17, 17)");
  await page.screenshot({ path: ".local-run/light-home.png", fullPage: true });

  for (const route of ["/projects", "/assistant", "/nmr-data", "/teams", "/docs"]) {
    await page.goto(route);
    await expect(page.locator("html")).toHaveClass(/light/);
    await expect(page.locator("body")).toHaveCSS("color", "rgb(17, 17, 17)");
  }

  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
});
