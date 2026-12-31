import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const editor = (page: Page) => page.getByRole("textbox", { name: "Zapytanie SQL" });
const suggestion = (page: Page, name: string) =>
  page.getByRole("option", { name: new RegExp(`^${name}`) });

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await editor(page).fill("");
});

/** Types like a person, slowly enough for the list of suggestions to keep up. */
const type = (page: Page, text: string) => editor(page).pressSequentially(text, { delay: 30 });

/** The list ignores keys for a moment after it has appeared. */
async function accept(page: Page, name: string, key: "Enter" | "Tab") {
  await expect(suggestion(page, name)).toBeVisible();
  await page.waitForTimeout(150);
  await editor(page).press(key);
}

test("writes keywords in capitals, and undo brings the small letters back", async ({ page }) => {
  await type(page, "select ");
  await expect(editor(page)).toHaveText("SELECT ");

  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page)).toHaveText("select ");
});

test("leaves strings and comments as they were typed", async ({ page }) => {
  await type(page, "select 'from here' -- order by\n");
  await expect(editor(page).locator(".cm-line").first()).toHaveText(
    "SELECT 'from here' -- order by",
  );
});

test("suggests tables, then columns after an alias", async ({ page }) => {
  await type(page, "select * from ");
  await expect(page.getByRole("option")).toHaveText([/uczniowie/, /wypozyczenia/]);
  await accept(page, "uczniowie", "Enter");

  await type(page, " u where u.mia");
  await accept(page, "miasto", "Tab");
  await expect(editor(page)).toHaveText("SELECT * FROM uczniowie u WHERE u.miasto");
});

test("puts the cursor inside the parentheses of a function", async ({ page }) => {
  await type(page, "select cou");
  await accept(page, "COUNT", "Enter");
  await type(page, "*");
  await expect(editor(page)).toHaveText("SELECT COUNT(*)");
});

test("Enter after a finished word starts a new line", async ({ page }) => {
  await type(page, "select * from uczniowie");
  await editor(page).press("Enter");
  await type(page, "where id in");
  await editor(page).press("Enter");
  await expect(editor(page).locator(".cm-line")).toHaveText([
    "SELECT * FROM uczniowie",
    "WHERE id IN",
    "",
  ]);
});

test("suggests the tables of imported files, in backticks when needed", async ({ page }) => {
  await page.getByLabel("Wczytaj pliki").setInputFiles({
    name: "psy rasy.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("id\timie\n1\tAzor\n"),
  });
  await page.getByRole("button", { name: "Dodaj tabelę" }).click();
  await editor(page).fill("");
  await type(page, "select * from ps");
  await accept(page, "psy rasy", "Enter");
  await expect(editor(page)).toHaveText("SELECT * FROM `psy rasy`");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`the list of suggestions is accessible (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await type(page, "select * from ");
    await expect(suggestion(page, "uczniowie")).toBeVisible();
    // Whether axe can measure this contrast depends on the fonts of the system.
    await expect(page.locator("[aria-selected] .cm-completionDetail")).toHaveCSS("opacity", "1");
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
