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
