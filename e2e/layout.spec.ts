import { expect, test } from "@playwright/test";
import { pickExample } from "./helpers";

test("keeps the query on screen while the results scroll", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");

  await page.mouse.wheel(0, 4000);
  await expect(page.getByRole("textbox", { name: "Zapytanie SQL" })).toBeInViewport();

  await pickExample(page, "Pułapka: grupa NULL");
  await expect(page.getByRole("status")).toContainText("data_zwrotu IS NOT NULL");
  await expect(page.getByRole("status")).toBeInViewport();
});

test("starts with equal columns that can be resized", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");

  const width = async (selector: string) =>
    (await page.locator(selector).boundingBox())?.width ?? 0;
  const difference = async () => (await width(".side")) - (await width(".results"));
  expect(Math.abs(await difference())).toBeLessThan(2);

  const splitter = page.getByRole("separator", { name: "Szerokość kolumn" });
  const box = await splitter.boundingBox();
  if (!box) throw new Error("The splitter is not visible");
  await page.mouse.move(box.x + box.width / 2, 300);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 150, 300);
  await page.mouse.up();
  expect(await difference()).toBeLessThan(-250);

  await splitter.press("ArrowRight");
  await expect(splitter).toHaveAttribute("aria-valuenow", "40");

  await splitter.dblclick();
  expect(Math.abs(await difference())).toBeLessThan(2);
});

test("keeps both columns inside the window", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await page.goto("/");

  for (const column of [".side", ".results"]) {
    const box = await page.locator(column).boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(700);
  }
  const hidden = await page.evaluate(
    () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
  );
  expect(hidden).toBe(0);
});

test("scrolls to a box unfolded at the bottom", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");

  await page.locator("details.help > summary").click();
  // The help is taller than what was left below its heading.
  await expect(page.getByRole("heading", { name: "Czego tu nie ma" })).toBeInViewport();
});

test("shows the results after a run on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");

  await page.getByRole("button", { name: "Prześwietl", exact: true }).click();
  await expect(page.getByTestId("pipeline")).toBeInViewport();
});

test("links to the source code", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("link", { name: "GitHub" })).toHaveAttribute(
    "href",
    "https://github.com/patrykniemczyk/sql-xray",
  );
});

test("fits a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  await expect(page.getByRole("separator", { name: "Szerokość kolumn" })).toBeHidden();
});
