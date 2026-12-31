import { expect, type Page, test } from "@playwright/test";
import { pickExample } from "./helpers";

async function runTyped(page: Page, sql: string) {
  await page.getByRole("textbox", { name: "Zapytanie SQL" }).fill(sql);
  await page.getByRole("button", { name: "Prześwietl" }).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("shows every stage with the rejected rows", async ({ page }) => {
  await expect(page.getByTestId("pipeline")).toHaveText("FROM: 12 → WHERE: 4 → SELECT: 4");

  const where = page.getByRole("region", { name: "2. WHERE" });
  await expect(where.locator("tbody tr")).toHaveCount(12);
  await where.getByLabel("odrzucone").check();
  await expect(where.locator("tbody tr")).toHaveCount(8);
});

test("warns about = NULL and marks rows as UNKNOWN", async ({ page }) => {
  await pickExample(page, "Pułapka: = NULL");

  await expect(page.getByRole("status")).toContainText("IS NULL");
  await expect(page.locator(".truth-unknown")).toHaveCount(12);
  await expect(page.getByTestId("pipeline")).toHaveText("FROM: 12 → WHERE: 0 → SELECT: 0");
});

test("runs a typed query and reports errors in Polish", async ({ page }) => {
  await runTyped(page, "SELECT imie FROM uczniowie WHERE id = 3");
  await expect(page.getByRole("region", { name: "3. SELECT" }).locator("td")).toHaveText("Zofia");

  await runTyped(page, "SELECT wiek FROM uczniowie");
  await expect(page.getByRole("alert")).toContainText("Nie ma kolumny");
});
