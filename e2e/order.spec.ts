import { expect, type Page, test } from "@playwright/test";

const example = (page: Page, name: string) => page.getByRole("button", { name }).click();

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("shows the tie that LIMIT cuts through", async ({ page }) => {
  await example(page, "Pułapka: remis i LIMIT");

  await expect(page.getByTestId("pipeline")).toHaveText(
    "FROM: 12 → SELECT: 12 → ORDER BY: 12 → LIMIT: 3",
  );
  await expect(page.getByRole("status")).toContainText("remis");
  const limit = page.getByRole("region", { name: "4. LIMIT" });
  await expect(limit.locator("tbody tr.rejected")).toHaveCount(9);
  await expect(limit.locator("tbody tr.extended")).toHaveCount(2);
  await expect(page.getByRole("region", { name: "Wynik" }).locator("tbody tr")).toHaveCount(3);
});

test("shows what DISTINCT merged", async ({ page }) => {
  await example(page, "Bez powtórzeń");

  const distinct = page.getByRole("region", { name: "3. DISTINCT" });
  await distinct.getByRole("button", { name: "Wiersze scalone w: Kraków" }).click();
  await expect(distinct.locator(".group-rows tbody")).toContainText("kraków");
});

test("marks the sort keys and their direction", async ({ page }) => {
  await example(page, "Sortowanie");

  const order = page.getByRole("region", { name: "3. ORDER BY" });
  await expect(order.getByRole("columnheader", { name: "klasa ↑1" })).toBeVisible();
  await expect(order.getByRole("columnheader", { name: "srednia ↓2" })).toBeVisible();
});
