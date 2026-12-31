import { expect, type Page, test } from "@playwright/test";

const text = (name: string, content: string) => ({
  name,
  mimeType: "text/plain",
  buffer: Buffer.from(content, "utf8"),
});

const choose = (page: Page, ...files: ReturnType<typeof text>[]) =>
  page.getByLabel("Wczytaj pliki").setInputFiles(files);

const form = (page: Page) => page.getByRole("region", { name: "Import pliku" });

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("imports several files and queries them", async ({ page }) => {
  await choose(
    page,
    text("psy.txt", "id\timie\tdata\twaga\n1\tAzor\t14.03.2019\t12,5\n2\tBurek\t\t8\n"),
    text("rasy.csv", "kod;nazwa\n1;jamnik\n"),
  );

  await expect(form(page).getByLabel("Typ kolumny data")).toHaveValue("date");
  await expect(form(page).getByLabel("Typ kolumny waga")).toHaveValue("decimal");
  await form(page).getByRole("button", { name: "Dodaj tabelę" }).click();
  await form(page).getByRole("button", { name: "Dodaj tabelę" }).click();
  await expect(form(page)).toBeHidden();

  await expect(page.getByTestId("pipeline")).toHaveText("FROM: 2 → SELECT: 2");
  await page.getByRole("textbox", { name: "Zapytanie SQL" }).fill("SELECT nazwa FROM rasy");
  await page.getByRole("button", { name: "Prześwietl" }).click();
  await expect(page.getByRole("region", { name: "2. SELECT" }).locator("td")).toHaveText("jamnik");

  await page.getByRole("button", { name: "Usuń rasy" }).click();
  await expect(page.getByRole("alert")).toContainText("Nie ma tabeli");
  await page.getByRole("button", { name: "Usuń psy" }).click();
  await expect(page.getByTestId("pipeline")).toHaveText("FROM: 12 → WHERE: 4 → SELECT: 4");
});

test("decodes Windows-1250 and blocks a type that loses data", async ({ page }) => {
  // "miasto\nŁódź\n12" in Windows-1250.
  const bytes = [...Buffer.from("miasto\n"), 0xa3, 0xf3, 0x64, 0x9f, ...Buffer.from("\n12\n")];
  await choose(page, { name: "m.txt", mimeType: "text/plain", buffer: Buffer.from(bytes) });

  await expect(form(page).getByLabel("Kodowanie")).toHaveValue("windows-1250");
  await expect(form(page).getByRole("cell", { name: "Łódź" })).toBeVisible();

  await form(page).getByLabel("Typ kolumny miasto").selectOption("int");
  await expect(form(page).getByRole("alert")).toContainText("Łódź");
  await expect(form(page).getByRole("button", { name: "Dodaj tabelę" })).toBeDisabled();
});

test("shows long tables in pages", async ({ page }) => {
  const rows = Array.from({ length: 250 }, (_, index) => index + 1).join("\n");
  await choose(page, text("n.txt", `x\n${rows}\n`));
  await form(page).getByRole("button", { name: "Dodaj tabelę" }).click();

  const from = page.getByRole("region", { name: "1. FROM" });
  await expect(from.locator("tbody tr")).toHaveCount(100);
  await from.getByRole("button", { name: "Następne" }).click();
  await from.getByRole("button", { name: "Następne" }).click();
  await expect(from.locator("tbody tr")).toHaveCount(50);
  await expect(from.getByText("201–250 z 250")).toBeVisible();
});
