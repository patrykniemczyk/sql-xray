import { expect, test } from "@playwright/test";
import { pickExample as example } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("shows the join with unmatched and repeated rows", async ({ page }) => {
  await example(page, "Złączenie tabel");

  await expect(page.getByTestId("pipeline")).toHaveText("FROM: 12, 10 → JOIN: 9 → SELECT: 9");
  const join = page.getByRole("region", { name: "2. JOIN wypozyczenia" });
  await expect(join.locator(".sides")).toContainText("bez pary 6, z jedną parą 4, z kilkoma 2");
  await join.getByText("Wiersze bez pary z wypozyczenia").click();
  await expect(join.locator(".sides")).toContainText("Pan Tadeusz");
});

test("keeps wide tables of unmatched and repeated rows inside their box", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await example(page, "Złączenie tabel");

  const join = page.getByRole("region", { name: "2. JOIN wypozyczenia" });
  const side = join.locator(".sides > li").first();
  const width = async () => (await side.boundingBox())?.width ?? 0;
  const folded = await width();

  await side.getByText("Wiersze bez pary z uczniowie").click();
  await side.getByText("Wiersze z kilkoma parami z uczniowie").click();
  await expect(side.getByRole("table")).toHaveCount(2);
  expect(await width()).toBe(folded);
});

test("warns when WHERE undoes a LEFT JOIN", async ({ page }) => {
  await example(page, "Pułapka: LEFT JOIN i WHERE");

  await expect(page.getByRole("status")).toContainText("działa tu jak zwykłe JOIN");
  const join = page.getByRole("region", { name: "2. LEFT JOIN wypozyczenia AS w" });
  await expect(join.locator("tr.extended")).toHaveCount(6);
  await expect(page.getByTestId("pipeline")).toContainText("WHERE: 3");
});

test("warns about a missing join condition", async ({ page }) => {
  await example(page, "Pułapka: brak warunku");

  await expect(page.getByRole("status")).toContainText("Brakuje warunku");
  await expect(page.getByTestId("pipeline")).toHaveText("FROM: 12, 10 → JOIN: 120 → SELECT: 120");
});
