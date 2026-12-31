import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { pickExample } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await pickExample(page, "Tabele pomocnicze");
});

test("shows the tables of WITH before the main query and opens their stages", async ({ page }) => {
  await expect(page.getByTestId("pipeline")).toContainText("WITH liczby");
  const table = page.getByRole("region", { name: "WITH liczby" });
  await expect(table).toContainText("tabela pomocnicza");
  await expect(page.getByRole("heading", { name: "Zapytanie główne" })).toBeVisible();
  await expect(page.getByRole("region", { name: "1. FROM" })).toContainText("liczby (z WITH");

  await table.getByRole("button", { name: "Prześwietl tabelę liczby" }).click();
  await expect(page.getByRole("region", { name: "Etapy: liczby", exact: true })).toContainText(
    "GROUP BY",
  );
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`the tables of WITH are accessible (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.getByRole("button", { name: "Prześwietl tabelę liczby" }).click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
