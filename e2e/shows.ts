import { expect, type Page } from "@playwright/test";

/** Waits for the counter and for the next image, because the app ignores input until it has arrived. */
export async function shows(page: Page, text: string): Promise<void> {
  await expect(page.locator("#counter")).toHaveText(text);
  await expect
    .poll(() =>
      page
        .locator("#tile")
        .evaluate(
          (element) =>
            !element.querySelector(".stamp.show") &&
            getComputedStyle(element).opacity === "1" &&
            !element.getAnimations().length,
        ),
    )
    .toBe(true);
}

/** Retries, because the app ignores a tap this soon after the answer as a double tap. */
export async function pickReason(page: Page, name: string): Promise<void> {
  const reason = page.getByRole("button", { name, exact: true });
  await expect(async () => {
    await reason.click({ timeout: 500 });
    await expect(reason).toBeHidden({ timeout: 500 });
  }).toPass({ timeout: 5000 });
}
