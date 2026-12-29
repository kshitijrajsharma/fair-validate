import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

type Point = { x: number; y: number };

test("the example can be zoomed, swiped, answered and downloaded", async ({
  page,
  baseURL,
}) => {
  await page.goto(`#/local?project=${baseURL}example/potholes.yaml`);
  await page.getByRole("link", { name: "Start" }).click();
  await page.getByRole("button", { name: "Got it" }).click();

  const counter = page.locator("#counter");
  const tile = page.locator("#tile");
  // The app ignores input until the next image has arrived.
  const shows = async (text: string) => {
    await expect(counter).toHaveText(text);
    await expect
      .poll(() =>
        tile.evaluate(
          (element) =>
            !element.querySelector(".stamp.show") &&
            getComputedStyle(element).opacity === "1" &&
            !element.getAnimations().length,
        ),
      )
      .toBe(true);
  };
  const outline = page.locator("#tile .leaflet-overlay-pane path").first();
  const width = async () => (await outline.boundingBox())?.width ?? 0;
  const box = await tile.boundingBox();
  if (!box) throw new Error("The image is not on the screen");
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  const touch = await page.context().newCDPSession(page);
  const drag = async (fingers: (step: number) => Point[]) => {
    const send = (type: "touchStart" | "touchMove", step: number) =>
      touch.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: fingers(step).map((point, id) => ({ ...point, id })),
      });
    await send("touchStart", 0);
    for (let step = 1; step <= 8; step++) await send("touchMove", step);
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  };
  const swipe = (x: number, y: number) =>
    drag((step) => [{ x: middle.x + x * step, y: middle.y + y * step }]);

  await shows("1 / 6");
  const before = await width();

  await drag((step) => [
    { x: middle.x - 30 - 8 * step, y: middle.y },
    { x: middle.x + 30 + 8 * step, y: middle.y },
  ]);
  await expect.poll(width).toBeGreaterThan(before * 1.5);
  await shows("1 / 6");

  await swipe(20, 0);
  await shows("2 / 6");
  await swipe(-20, 0);
  await shows("3 / 6");

  await swipe(0, -20);
  await shows("4 / 6");
  await swipe(0, 20);
  await shows("3 / 6");

  const start = await width();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(width).toBeGreaterThan(start * 1.5);
  await page.getByRole("button", { name: "Zoom out" }).click();
  await expect.poll(width).toBeLessThan(start * 1.1);

  for (const next of ["4 / 6", "5 / 6", "6 / 6"]) {
    await page.getByRole("button", { name: "Yes", exact: true }).click();
    await shows(next);
  }
  await page.getByRole("button", { name: "No", exact: true }).click();
  await expect(page.getByText("Your answers: 4 Yes, 2 No")).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download results" }).click();
  const { features } = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  expect(
    features.map(
      ({ properties }: { properties: { valid: boolean } }) => properties.valid,
    ),
  ).toEqual([true, false, true, true, true, false]);
});
