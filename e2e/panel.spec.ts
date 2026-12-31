import { expect, test } from "@playwright/test";
import { pickExample } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
});

test("keeps the examples folded below the data", async ({ page }) => {
  const examples = page.locator("details.examples");
  await expect(examples).not.toHaveAttribute("open");
  const data = await page.getByRole("region", { name: "Dane" }).boundingBox();
  const box = await examples.boundingBox();
  expect(box?.y).toBeGreaterThan((data?.y ?? 0) + (data?.height ?? 0) - 1);

  await pickExample(page, "Złączenie tabel");
  // The query the example set is in view again.
  await expect(page.getByRole("textbox", { name: "Zapytanie SQL" })).toBeInViewport();
});

test("previews the contents of a table", async ({ page }) => {
  const data = page.getByRole("region", { name: "Dane" });
  await expect(data.getByRole("table")).toHaveCount(0);

  const button = data.getByRole("button", { name: "Podgląd tabeli uczniowie" });
  await button.click();
  await expect(data.locator("tbody tr")).toHaveCount(12);
  await data.getByRole("button", { name: "Ukryj podgląd tabeli uczniowie" }).click();
  await expect(data.getByRole("table")).toHaveCount(0);
});

test("shows the rows that pass WHERE first, or in table order on demand", async ({ page }) => {
  const where = page.getByRole("region", { name: "2. WHERE" });
  const rows = where.locator("tbody tr");
  const rejected = () =>
    rows.evaluateAll((all) => all.map((row) => row.classList.contains("rejected")));

  const passedFirst = [...Array(4).fill(false), ...Array(8).fill(true)];
  expect(await rejected()).toEqual(passedFirst);

  await where.getByLabel("w kolejności z tabeli").check();
  const inTableOrder = await rejected();
  expect(inTableOrder).not.toEqual(passedFirst);
  expect(inTableOrder.filter(Boolean)).toHaveLength(8);
});
