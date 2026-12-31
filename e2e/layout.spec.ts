import { expect, test } from "@playwright/test";

test("keeps the query on screen while the results scroll", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");

  await page.mouse.wheel(0, 4000);
  await expect(page.getByRole("textbox", { name: "Zapytanie SQL" })).toBeInViewport();

  await page.getByRole("button", { name: "Pułapka: grupa NULL" }).click();
  await expect(page.getByRole("status")).toContainText("data_zwrotu IS NOT NULL");
  await expect(page.getByRole("status")).toBeInViewport();
});

test("fits a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});
