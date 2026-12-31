import { expect, type Page, test } from "@playwright/test";

const example = (page: Page, name: string) => page.getByRole("button", { name }).click();

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("shows the groups, their rows and the rejected group", async ({ page }) => {
  await example(page, "WHERE i HAVING");

  await expect(page.getByTestId("pipeline")).toHaveText(
    "FROM: 12 → WHERE: 7 → GROUP BY: 3 → HAVING: 2 → SELECT: 2",
  );
  const group = page.getByRole("region", { name: "3. GROUP BY" });
  await group.getByRole("button", { name: "Wiersze grupy klasa = 4A" }).click();
  await expect(group.locator(".group-rows tbody tr")).toHaveCount(4);

  const having = page.getByRole("region", { name: "4. HAVING" });
  await having.getByLabel("odrzucone").check();
  await expect(having.locator("tbody tr")).toHaveCount(1);
  await expect(having.locator("tbody tr")).toContainText("4C");
  await having.getByRole("button", { name: "Wiersze grupy klasa = 4C" }).click();
  await expect(having.locator(".group-rows tbody tr")).toHaveCount(1);
});

test("warns that COUNT(*) counts students without loans", async ({ page }) => {
  await example(page, "Pułapka: COUNT(*)");

  await expect(page.getByRole("status")).toContainText("COUNT(w.id)");
});

test("warns that two surnames were merged", async ({ page }) => {
  await example(page, "Pułapka: grupowanie po nazwisku");

  await expect(page.getByRole("status")).toContainText("id = 3 i id = 4");
});
