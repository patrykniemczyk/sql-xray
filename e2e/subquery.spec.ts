import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("shows what a correlated subquery returned and opens its stages", async ({ page }) => {
  await page.getByRole("button", { name: "Lepsi niż ich klasa" }).click();

  const where = page.getByRole("region", { name: "2. WHERE" });
  await expect(where.locator("tbody tr")).toHaveCount(12);
  await where
    .getByRole("button", { name: "Prześwietl podzapytanie, wiersz 1", exact: true })
    .click();

  const opened = where.getByRole("region", { name: /^Dla wiersza: u\.klasa = / });
  await expect(opened.locator("pre")).toContainText("WHERE klasa = '4");
  await expect(opened.getByRole("region", { name: "2. WHERE" })).toBeVisible();

  // The filters of the subquery and of the query around it do not affect each other.
  await opened.getByRole("region", { name: "2. WHERE" }).getByLabel("odrzucone").check();
  await expect(where.getByLabel("wszystkie").first()).toBeChecked();
});

test("warns about NOT IN with NULL and shows the list once", async ({ page }) => {
  await page.getByRole("button", { name: "Pułapka: NOT IN i NULL" }).click();

  await expect(page.getByRole("status")).toContainText("NOT EXISTS");
  await expect(page.getByTestId("pipeline")).toHaveText("FROM: 12 → WHERE: 0 → SELECT: 0");
  const where = page.getByRole("region", { name: "2. WHERE" });
  await expect(where.locator(".subqueries")).toContainText("NULL)");
  await where.getByRole("button", { name: "Prześwietl podzapytanie" }).click();
  await expect(where.getByRole("region", { name: "Etapy: podzapytanie" })).toBeVisible();
});

test("opens the subquery that makes a table", async ({ page }) => {
  await page.getByRole("button", { name: "Tabela z podzapytania" }).click();

  await page.getByRole("button", { name: "Prześwietl podzapytanie t" }).click();
  const opened = page.getByRole("region", { name: "Etapy: t" });
  await expect(opened.getByRole("region", { name: "2. GROUP BY" })).toBeVisible();
});
