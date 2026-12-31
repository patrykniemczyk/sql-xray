import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { pickExample } from "./helpers";

/** Rules broken on the page, with the elements that break them. */
async function violations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.map(
    ({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(" ")).join(", ")}`,
  );
}

async function openAll(page: Page) {
  for (const box of ["details.tasks", "details.examples", "details.help"]) {
    await page.locator(`${box} > summary`).click();
  }
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme });

    test.beforeEach(async ({ page }) => {
      await page.goto("/");
    });

    test("the start page with everything unfolded", async ({ page }) => {
      await openAll(page);
      await page.getByRole("button", { name: "Podgląd tabeli uczniowie" }).click();
      expect(await violations(page)).toEqual([]);
    });

    test("joins, groups and subqueries", async ({ page }) => {
      await pickExample(page, "Pułapka: LEFT JOIN i WHERE");
      expect(await violations(page)).toEqual([]);

      await pickExample(page, "WHERE i HAVING");
      await page.getByRole("button", { name: "Wiersze grupy klasa = 4A" }).first().click();
      expect(await violations(page)).toEqual([]);

      await pickExample(page, "Lepsi niż ich klasa");
      await page
        .getByRole("button", { name: "Prześwietl podzapytanie, wiersz 1", exact: true })
        .click();
      expect(await violations(page)).toEqual([]);
    });

    test("a task with a wrong and a right answer", async ({ page }) => {
      await page.locator("details.tasks > summary").click();
      await page.getByRole("button", { name: "1. Rocznik w klasie" }).click();
      await page.getByRole("textbox", { name: "Zapytanie SQL" }).fill("SELECT 1 FROM uczniowie");
      await page.getByRole("button", { name: "Prześwietl", exact: true }).click();
      expect(await violations(page)).toEqual([]);

      await page.getByRole("button", { name: "Pokaż rozwiązanie" }).click();
      await page.getByRole("button", { name: "Prześwietl rozwiązanie" }).click();
      expect(await violations(page)).toEqual([]);
    });

    test("the import form and an error", async ({ page }) => {
      await page.getByLabel("Wczytaj pliki").setInputFiles({
        name: "psy.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("id\timie\n1\tAzor\n"),
      });
      await page.getByRole("textbox", { name: "Zapytanie SQL" }).fill("SELECT wiek FROM uczniowie");
      await page.getByRole("button", { name: "Prześwietl", exact: true }).click();
      expect(await violations(page)).toEqual([]);
    });
  });
}
