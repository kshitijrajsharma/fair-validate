import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";
import type { Feature } from "geojson";

import { pickReason, shows } from "./shows";

type Point = { x: number; y: number };

test("a project can name three answers of its own", async ({
  page,
  baseURL,
}) => {
  await page.route("**/potholes.yaml", async (route) => {
    const yaml = await (await route.fetch()).text();
    await route.fulfill({ body: `${yaml}\nanswers: [Yes, No, Not sure]\n` });
  });
  await page.goto(`#/local?project=${baseURL}example/potholes.yaml`);
  await page.getByRole("link", { name: "Start" }).click();
  await page.getByRole("button", { name: "Got it" }).click();
  await page.getByRole("button", { name: "Not sure" }).click();
  await expect(page.locator("#counter")).toHaveText("2 / 6");
  await page.getByRole("link", { name: "Back" }).click();
  await expect(
    page.getByText("Your answers: 0 Yes, 0 No, 1 Not sure"),
  ).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download results" }).click();
  const { features } = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  expect(features[0].properties.answer).toBe("Not sure");
  expect(features[1].properties.answer).toBeNull();
});

test("going back shows the recorded answer, and Latest returns to the item reached", async ({
  page,
  baseURL,
}) => {
  await page.route("**/potholes.yaml", async (route) => {
    const yaml = await (await route.fetch()).text();
    await route.fulfill({ body: `${yaml}\nanswers: [Yes, No, Not sure]\n` });
  });
  await page.goto(`#/local?project=${baseURL}example/potholes.yaml`);
  await page.getByRole("link", { name: "Start" }).click();
  await page.getByRole("button", { name: "Got it" }).click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const color = (name: string) =>
    button(name).evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );

  await shows(page, "1 / 6");
  const neutral = await color("Yes");
  for (const [at, name] of ["Yes", "No", "Not sure"].entries()) {
    await button(name).click();
    await shows(page, `${at + 2} / 6`);
  }
  for (const [at, recorded, far] of [
    ["3 / 6", "Not sure", false],
    ["2 / 6", "No", true],
    ["1 / 6", "Yes", true],
  ] as const) {
    await page.keyboard.press("ArrowDown");
    await shows(page, at);
    await expect(button("Latest feature")).toBeVisible({ visible: far });
    for (const name of ["Yes", "No", "Not sure"])
      await expect
        .poll(async () => (await color(name)) !== neutral)
        .toBe(name === recorded);
  }
  await button("Latest feature").click();
  await shows(page, "4 / 6");
  await expect(button("Latest feature")).toBeHidden();

  for (const next of ["5 / 6", "6 / 6"]) {
    await button("Yes").click();
    await shows(page, next);
  }
  await button("Yes").click();
  const end = page.getByText("All done. Thank you!");
  await expect(end).toBeVisible();
  // Retries, because the app ignores keys until the end screen has settled.
  await expect(async () => {
    await page.keyboard.press("ArrowDown");
    await expect(end).toBeHidden({ timeout: 500 });
  }).toPass({ timeout: 5000 });
  await shows(page, "6 / 6");
  await expect(button("Latest feature")).toBeHidden();
  await page.keyboard.press("ArrowDown");
  await shows(page, "5 / 6");
  await button("Latest feature").click();
  await expect(end).toBeVisible();
  await expect(
    page.getByText("Your answers: 4 Yes, 1 No, 1 Not sure"),
  ).toBeVisible();
});

test("one tap on a reason moves on, but a double tap on the answer picks none", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 800, height: 390 });
  await page.route("**/potholes.yaml", async (route) => {
    const yaml = await (await route.fetch()).text();
    await route.fulfill({
      body: `${yaml}\nreasons: [Not aligned, Bad imagery]\n`,
    });
  });
  await page.goto(`#/local?project=${baseURL}example/potholes.yaml`);
  await page.getByRole("link", { name: "Start" }).click();
  await page.getByRole("button", { name: "Got it" }).click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });

  await shows(page, "1 / 6");
  await button("No").dblclick();
  await expect(button("No reason")).toBeVisible();
  await expect(page.locator("#counter")).toHaveText("1 / 6");
  const reasons = ["Bad imagery", "Not aligned"];
  let picked = "";
  for (const next of [...reasons, "No reason"]) {
    if (picked) {
      await button("No").click();
      for (const reason of reasons)
        await expect(button(reason)).toHaveAttribute(
          "aria-pressed",
          String(reason === picked),
        );
    }
    await pickReason(page, next);
    await shows(page, "2 / 6");
    await page.keyboard.press("ArrowDown");
    await shows(page, "1 / 6");
    picked = next;
  }
  await button("No").click();
  for (const reason of reasons)
    await expect(button(reason)).toHaveAttribute("aria-pressed", "false");
});

test("the whole picture stays above the reasons, and gets its size back", async ({
  page,
  baseURL,
}) => {
  await page.route("**/potholes.yaml", async (route) => {
    const yaml = await (await route.fetch()).text();
    await route.fulfill({
      body: `${yaml}\nreasons: [Not aligned, Bad imagery]\n`,
    });
  });
  await page.goto(`#/local?project=${baseURL}example/potholes.yaml`);
  await page.getByRole("link", { name: "Start" }).click();
  await page.getByRole("button", { name: "Got it" }).click();
  await shows(page, "1 / 6");
  const bounds = async (selector: string) => {
    const box = await page.locator(selector).boundingBox();
    if (!box) throw new Error(`${selector} is not shown`);
    return { top: box.y, bottom: box.y + box.height };
  };
  const before = await bounds("#tile");
  const start = page.viewportSize()!;

  await page.getByRole("button", { name: "No", exact: true }).click();
  for (const [width, height] of [
    [320, 568],
    [800, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(async () => {
      const picture = await bounds("#tile");
      expect(picture.top).toBeGreaterThanOrEqual((await bounds(".bar")).bottom);
      expect(picture.bottom).toBeLessThanOrEqual((await bounds("#why")).top);
    }).toPass({ timeout: 5000 });
  }

  await page.setViewportSize(start);
  await page.getByRole("button", { name: "Close" }).click();
  await expect(async () => {
    expect(await bounds("#tile")).toEqual(before);
  }).toPass({ timeout: 5000 });
});

test("people check what a model says, and correct it", async ({
  page,
  baseURL,
}) => {
  await page.route("**/potholes.yaml", async (route) => {
    const yaml = await (await route.fetch()).text();
    await route.fulfill({
      body: `${yaml}
answers: [Right, Wrong]
reasons: [Not aligned, Bad imagery, Too small]
multiple_reasons: true
model_answer: problems
model_areas: boxes
`,
    });
  });
  await page.route("**/potholes.parquet", (route) =>
    route.fulfill({ path: "src/fixtures/suggestions.parquet" }),
  );
  await page.goto(`#/local?project=${baseURL}example/potholes.yaml`);
  await page.getByRole("link", { name: "Start" }).click();
  await page.getByRole("button", { name: "Got it" }).click();
  await shows(page, "1 / 2");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const picked = page.locator('.reasons [aria-pressed="true"]');
  const box = page.locator('#tile path[stroke="#ffffff"]');

  await expect(page.locator("#suggestion")).toHaveText(
    "Not aligned, Bad imagery",
  );
  await expect(box).toHaveCount(1);
  await button("Hide the outlines").click();
  await expect(box).toHaveCount(0);
  await button("Hide the outlines").click();
  await expect(box).toHaveCount(1);
  await button("Wrong").click();
  await expect(page.getByText("What is right?")).toBeVisible();
  await expect(picked).toHaveText(["Not aligned", "Bad imagery"]);
  await button("Not aligned").click();
  await button("Next").click();

  await shows(page, "2 / 2");
  await expect(page.locator("#suggestion")).toHaveText("No problem found");
  await expect(box).toHaveCount(0);
  await button("Wrong").click();
  await expect(button("None of these")).toBeVisible();
  await expect(picked).toHaveCount(0);
  await button("Close").click();

  await page.keyboard.press("ArrowDown");
  await shows(page, "1 / 2");
  await button("Wrong").click();
  await expect(picked).toHaveText(["Bad imagery"]);
  await button("Close").click();
  await page.getByRole("link", { name: "Back" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download results" }).click();
  const { features } = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  expect(features[0].properties).toMatchObject({
    problems: "Not aligned, Bad imagery",
    answer: "Wrong",
    reasons: { "Not aligned": 0, "Bad imagery": 1, "Too small": 0 },
  });
});

test("a second answer asks why, and can be taken back or left without a reason", async ({
  page,
  baseURL,
}) => {
  await page.route("**/potholes.yaml", async (route) => {
    const yaml = await (await route.fetch()).text();
    await route.fulfill({
      body: `${yaml}\nreasons: [Not aligned, Bad imagery, No object there]\nmultiple_reasons: true\n`,
    });
  });
  await page.goto(`#/local?project=${baseURL}example/potholes.yaml`);
  await page.getByRole("link", { name: "Start" }).click();
  await page.getByRole("button", { name: "Got it" }).click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const why = page.getByRole("group", { name: "Why?" });

  await shows(page, "1 / 6");
  await page.keyboard.press("ArrowLeft");
  await expect(why).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(why).toBeHidden();
  await expect(page.locator("#counter")).toHaveText("1 / 6");

  await button("No").click();
  await page.keyboard.press("Escape");
  await expect(why).toBeHidden();
  await expect(button("No")).toBeFocused();
  await button("No").click();
  for (const place of ["#tile", "#why-title"]) {
    await page.locator(place).hover({ position: { x: 5, y: 5 } });
    await page.mouse.wheel(0, 200);
  }
  await page.mouse.down();
  await page.mouse.move(380, 700, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator("#counter")).toHaveText("1 / 6");
  await button("Not aligned").click();
  await button("Bad imagery").click();
  await why.getByRole("button", { name: "Next" }).click();
  await shows(page, "2 / 6");
  await expect(why).toBeHidden();

  await button("No").click();
  await button("Close").click();
  await expect(why).toBeHidden();
  const no = await button("No").boundingBox();
  if (!no) throw new Error("The No button is not shown");
  await page.mouse.dblclick(no.x + no.width / 2, no.y + no.height / 2);
  await expect(why).toBeVisible();
  await expect(async () => {
    await button("No reason").click({ timeout: 500 });
    await expect(why).toBeHidden({ timeout: 500 });
  }).toPass();
  await shows(page, "3 / 6");
  await button("No").click();
  await page.keyboard.press("ArrowRight");
  await shows(page, "4 / 6");

  for (const at of ["3 / 6", "2 / 6", "1 / 6"]) {
    await page.keyboard.press("ArrowDown");
    await shows(page, at);
  }
  await button("No").click();
  await expect(button("Not aligned")).toHaveAttribute("aria-pressed", "true");
  await button("Not aligned").click();
  await why.getByRole("button", { name: "Next" }).click();
  await shows(page, "2 / 6");

  await page.getByRole("link", { name: "Back", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download results" }).click();
  const { features } = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  const none = { "Not aligned": 0, "Bad imagery": 0, "No object there": 0 };
  expect(
    features
      .slice(0, 3)
      .map(({ properties }: Feature) => [
        properties?.valid,
        properties?.reasons,
      ]),
  ).toEqual([
    [false, { ...none, "Bad imagery": 1 }],
    [false, none],
    [true, none],
  ]);
});

test("the example can be zoomed, swiped, answered and downloaded", async ({
  page,
  baseURL,
}) => {
  await page.goto(`#/local?project=${baseURL}example/potholes.yaml`);
  await page.getByRole("link", { name: "Start" }).click();
  await page.getByRole("button", { name: "Got it" }).click();

  const tile = page.locator("#tile");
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

  await shows(page, "1 / 6");
  const before = await width();

  await drag((step) => [
    { x: middle.x - 30 - 8 * step, y: middle.y },
    { x: middle.x + 30 + 8 * step, y: middle.y },
  ]);
  await expect.poll(width).toBeGreaterThan(before * 1.5);
  await shows(page, "1 / 6");

  await swipe(20, 0);
  await shows(page, "2 / 6");
  await swipe(-20, 0);
  await shows(page, "3 / 6");

  await swipe(0, -20);
  await shows(page, "4 / 6");
  await swipe(0, 20);
  await shows(page, "3 / 6");

  const start = await width();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(width).toBeGreaterThan(start * 1.5);
  await page.getByRole("button", { name: "Zoom out" }).click();
  await expect.poll(width).toBeLessThan(start * 1.1);

  for (const next of ["4 / 6", "5 / 6", "6 / 6"]) {
    await page.getByRole("button", { name: "Yes", exact: true }).click();
    await shows(page, next);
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

test("a feature with little margin fills the frame", async ({
  page,
  baseURL,
}) => {
  await page.route("**/potholes.yaml", async (route) => {
    const yaml = await (await route.fetch()).text();
    await route.fulfill({
      body: yaml.replace("margin_meters: 3", "margin_meters: 0.1"),
    });
  });
  await page.goto(`#/local?project=${baseURL}example/potholes.yaml`);
  await page.getByRole("link", { name: "Start" }).click();
  await shows(page, "1 / 6");
  const outline = page.locator(".leaflet-overlay-pane path").first();
  const frame = (await page.locator(".leaflet-container").boundingBox())!;
  await expect
    .poll(async () => (await outline.boundingBox())!.width / frame.width)
    .toBeGreaterThan(0.9);
  const shape = (await outline.boundingBox())!;
  expect(shape.width).toBeLessThan(frame.width);
  expect(shape.height).toBeLessThan(frame.height);
});

test("a tile project shows one tile at a time and keeps the tiles it loaded", async ({
  page,
  baseURL,
}) => {
  await page.route("**/potholes.yaml", async (route) => {
    const yaml = await (await route.fetch()).text();
    await route.fulfill({ body: `${yaml}\nreview_by: tile\n` });
  });
  await page.route("**/potholes.parquet", (route) =>
    route.fulfill({ path: "src/fixtures/tiles.parquet" }),
  );
  await page.goto(`#/local?project=${baseURL}example/potholes.yaml`);
  await expect(page.getByText("3 tiles left")).toBeVisible();
  await page.getByRole("link", { name: "Start" }).click();
  await page.getByRole("button", { name: "Got it" }).click();
  await shows(page, "1 / 3");

  const outlines = page.locator(".leaflet-overlay-pane path");
  const frame = page.locator(".leaflet-container");
  const shape = (await frame.boundingBox())!;
  expect(shape.width).toBeCloseTo(shape.height, 0);
  const seen = () =>
    page.locator("img.leaflet-tile-loaded").evaluateAll((images) => {
      const box = document
        .querySelector(".leaflet-container")!
        .getBoundingClientRect();
      return images.filter((image) => {
        const { left, right, top, bottom } = image.getBoundingClientRect();
        return (
          right > box.left + 2 &&
          left < box.right - 2 &&
          bottom > box.top + 2 &&
          top < box.bottom - 2
        );
      }).length;
    });
  await expect.poll(seen).toBe(4);
  await expect(outlines).toHaveCount(1);

  await page.getByRole("button", { name: "Yes" }).click();
  await shows(page, "2 / 3");
  await expect(outlines).toHaveCount(0);
  await page.getByRole("button", { name: "No" }).click();
  await shows(page, "3 / 3");
  await expect.poll(seen).toBe(4);

  const ranges: string[] = [];
  page.on("request", (request) => {
    const { range } = request.headers();
    if (range) ranges.push(range);
  });
  await page.reload();
  await shows(page, "3 / 3");
  await expect.poll(seen).toBe(4);
  expect(ranges).toEqual(["bytes=0-16383"]);
});

test("a photo project shows each whole photo with its credit", async ({
  page,
  baseURL,
}) => {
  await page.route("**/potholes.yaml", async (route) => {
    const yaml = await (await route.fetch()).text();
    await route.fulfill({
      body: `${yaml}\nphotos: photos.json\ncredit: Everyone\n`,
    });
  });
  await page.route("**/potholes.parquet", (route) =>
    route.fulfill({ path: "src/fixtures/photos.parquet" }),
  );
  const archive = await readFile("src/fixtures/photos.pmtiles");
  await page.route("**/potholes.pmtiles", (route) => {
    const [from, to] = (route.request().headers().range ?? "bytes=0-")
      .slice("bytes=".length)
      .split("-");
    return route.fulfill({
      status: 206,
      body: archive.subarray(Number(from), Number(to || archive.length) + 1),
    });
  });
  await page.goto(`#/local?project=${baseURL}example/potholes.yaml`);
  await expect(page.getByText("2 photos left")).toBeVisible();
  await page.getByRole("link", { name: "Start" }).click();
  await expect(page.getByText("Hold to hide the outlines")).toHaveCount(0);
  await page.getByRole("button", { name: "Got it" }).click();
  await shows(page, "1 / 2");

  const photo = page.locator(".leaflet-image-layer");
  const sizes = async () => {
    const frame = (await page.locator(".leaflet-container").boundingBox())!;
    const { x, y, width, height } = (await photo.boundingBox())!;
    expect(x).toBeGreaterThanOrEqual(frame.x - 1);
    expect(y).toBeGreaterThanOrEqual(frame.y - 1);
    expect(x + width).toBeLessThanOrEqual(frame.x + frame.width + 1);
    expect(y + height).toBeLessThanOrEqual(frame.y + frame.height + 1);
    expect(Math.min(frame.width - width, frame.height - height)).toBeLessThan(
      2,
    );
    return width / height;
  };
  expect(await sizes()).toBeCloseTo(800 / 300, 1);
  const credit = page.getByRole("link", { name: "Ana" });
  await expect(credit).toHaveAttribute("href", "https://example.org/a");
  await expect(credit).toHaveAttribute("target", "_blank");
  await expect(
    page.getByRole("button", { name: "Hide the outlines" }),
  ).toHaveCount(0);
  const { width } = (await photo.boundingBox())!;
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect
    .poll(async () => (await photo.boundingBox())!.width)
    .toBeCloseTo(2 * width, 0);

  await page.getByRole("button", { name: "Yes" }).click();
  await shows(page, "2 / 2");
  expect(await sizes()).toBeCloseTo(300 / 600, 1);
  await page.setViewportSize({ width: 390, height: 600 });
  await expect(async () => {
    expect(await sizes()).toBeCloseTo(300 / 600, 1);
    expect(
      await photo.evaluate((image: HTMLImageElement) => image.naturalWidth),
    ).toBe(300);
  }).toPass({ timeout: 5000 });
  await expect(page.locator("#credit")).toHaveText("Everyone");
  await page.getByRole("button", { name: "No", exact: true }).click();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download results" }).click();
  const { features } = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  expect(features).toMatchObject([
    { geometry: null, properties: { id: "a", valid: true } },
    { geometry: null, properties: { id: "b", valid: false } },
  ]);
});
