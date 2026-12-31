import type { Page } from "@playwright/test";

/** The examples are folded away until asked for. */
export async function pickExample(page: Page, name: string): Promise<void> {
  const examples = page.locator("details.examples");
  if ((await examples.getAttribute("open")) === null) await examples.locator("summary").click();
  await examples.getByRole("button", { name }).click();
}
