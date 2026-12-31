import { expect, test } from "@playwright/test";
import { pickExample } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("shows what a correlated subquery returned and opens its stages", async ({ page }) => {
  await pickExample(page, "Lepsi niż ich klasa");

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
  await pickExample(page, "Pułapka: NOT IN i NULL");

  await expect(page.getByRole("status")).toContainText("NOT EXISTS");
  await expect(page.getByTestId("pipeline")).toHaveText("FROM: 12 → WHERE: 0 → SELECT: 0");
  const where = page.getByRole("region", { name: "2. WHERE" });
  await expect(where.locator(".subqueries")).toContainText("NULL)");
  // The only subquery of the query is open from the start.
  const opened = where.getByRole("region", { name: "Etapy: podzapytanie", exact: true });
  await expect(opened).toBeVisible();
  await where.getByRole("button", { name: "Prześwietl podzapytanie" }).click();
  await expect(opened).toHaveCount(0);
});

test("shows from the start how the only subquery makes a table", async ({ page }) => {
  await pickExample(page, "Tabela z podzapytania");

  const opened = page.getByRole("region", { name: "Etapy: t", exact: true });
  await expect(opened.getByRole("region", { name: "2. GROUP BY" })).toBeVisible();
  await page.getByRole("button", { name: "Prześwietl podzapytanie t" }).click();
  await expect(opened).toHaveCount(0);
});

test("keeps several subqueries folded until asked for", async ({ page }) => {
  await page
    .getByRole("textbox", { name: "Zapytanie SQL" })
    .fill(
      "SELECT imie FROM uczniowie WHERE srednia > (SELECT AVG(srednia) FROM uczniowie) " +
        "AND id IN (SELECT id_ucznia FROM wypozyczenia)",
    );
  await page.getByRole("button", { name: "Prześwietl", exact: true }).click();

  const where = page.getByRole("region", { name: "2. WHERE" });
  await expect(where.locator(".subqueries > li")).toHaveCount(2);
  await expect(where.getByRole("region", { name: /^Etapy/ })).toHaveCount(0);
  await where.getByRole("button", { name: "Prześwietl podzapytanie 2" }).click();
  await expect(
    where.getByRole("region", { name: "Etapy: podzapytanie 2", exact: true }),
  ).toBeInViewport();
});
