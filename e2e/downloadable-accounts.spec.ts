import { expect, test } from "@playwright/test";

test("account creation, isolation, and login restore the right notebook", async ({ page }) => {
  test.skip(process.env.NMR_LAB_AUTH_BACKEND !== "local", "Run with local accounts");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await page.getByRole("textbox", { name: "Your name" }).fill("Adi Chandrasekaran");
  await page.getByRole("textbox", { name: "Email" }).fill("adi.chandrasekaran@gmail.com");
  await page.getByLabel("Password").fill("strong-legacy-password");
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByText("ANC2 Protein Purification").first()).toBeVisible();

  await page.getByRole("button", { name: "SIGN OUT" }).click();
  await page.getByRole("button", { name: "Create new account" }).click();
  await page.getByRole("textbox", { name: "Your name" }).fill("New Researcher");
  await page.getByRole("textbox", { name: "Email" }).fill("new@example.test");
  await page.getByLabel("Password").fill("strong-empty-password");
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("link", { name: "PROJECTS", exact: true })).toBeVisible();
  await expect(page.getByText("ANC2 Protein Purification")).toHaveCount(0);
  await page.goto("/projects");
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
  await expect(page.getByText("ANC2 Protein Purification")).toHaveCount(0);

  await page.getByRole("button", { name: "SIGN OUT" }).click();
  await page.getByRole("textbox", { name: "Email" }).fill("adi.chandrasekaran@gmail.com");
  await page.getByLabel("Password").fill("strong-legacy-password");
  await page.locator("form button").last().click();
  await expect(page.getByRole("link", { name: "PROJECTS", exact: true })).toBeVisible();
  await page.goto("/projects");
  await expect(page.getByText("ANC2 Protein Purification").first()).toBeVisible();
});
