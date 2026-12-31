import { expect, type Page, test } from "@playwright/test";

const editor = (page: Page) => page.getByRole("textbox", { name: "Zapytanie SQL" });

async function answer(page: Page, sql: string) {
  await editor(page).fill(sql);
  await page.getByRole("button", { name: "Prześwietl", exact: true }).click();
}

async function open(page: Page, name: string) {
  await page.locator("details.tasks > summary").click();
  await page.getByRole("button", { name }).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("checks the answer and shows what differs", async ({ page }) => {
  await open(page, "2. Spoza Krakowa");
  const task = page.getByRole("region", { name: "Zadanie" });
  await expect(task).toContainText("nie mieszkają w Krakowie");
  await expect(editor(page)).toHaveText("");
  await expect(page.getByTestId("pipeline")).toHaveCount(0);

  await answer(page, "SELECT imie, nazwisko FROM uczniowie WHERE miasto <> 'Kraków'");
  const verdict = page.getByRole("status").filter({ hasText: "Jeszcze nie" });
  await expect(verdict).toContainText("Brakujące wiersze: 2, nadmiarowe: 0");
  await verdict.getByText("Pokaż różnice").click();
  await expect(verdict.locator("tbody tr")).toHaveCount(2);

  await answer(
    page,
    "SELECT imie, nazwisko FROM uczniowie WHERE miasto <> 'Kraków' OR miasto IS NULL",
  );
  await expect(page.getByRole("status")).toContainText("Dobrze!");
  await expect(page.locator("details.tasks")).toContainText("rozwiązane: 1 z 15");

  await task.getByRole("button", { name: "Następne zadanie" }).click();
  await expect(task).toContainText("Zadanie 3 z 15");
  await expect(editor(page)).toHaveText("");
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("does not count a task solved with the shown solution", async ({ page }) => {
  await open(page, "1. Rocznik w klasie");
  const task = page.getByRole("region", { name: "Zadanie" });
  await task.getByRole("button", { name: "Pokaż rozwiązanie" }).click();
  await task.getByRole("button", { name: "Prześwietl rozwiązanie" }).click();

  await expect(page.getByRole("status")).toContainText("nie zostaje oznaczone");
  await expect(page.locator("details.tasks")).toContainText("rozwiązane: 0 z 15");

  await task.getByRole("button", { name: "Zakończ" }).click();
  await expect(task).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveCount(0);
});
