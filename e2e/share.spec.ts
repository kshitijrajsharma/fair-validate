import { readFile } from "node:fs/promises";

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import jsQR from "jsqr";

import { shows } from "./shows";

type Row = { feature: number; person: string; answer: string };

function fakeHub() {
  let version = 0;
  let rows: Row[] = [];
  let refusing = false;
  return {
    rows: () => rows,
    refuse: () => (refusing = true),
    async serve(context: BrowserContext) {
      await context.route("https://huggingface.co/**", async (route) => {
        const request = route.request();
        const headers = { "Access-Control-Allow-Origin": "*" };
        if (request.url().includes("/revision/"))
          return route.fulfill({ headers, json: { sha: `v${version}` } });
        if (request.url().includes("/resolve/"))
          return version
            ? route.fulfill({ headers, json: rows })
            : route.fulfill({ headers, status: 404 });
        if (refusing) return route.fulfill({ headers, status: 403 });
        const [header, file] = (request.postData() ?? "")
          .split("\n")
          .map((line) => JSON.parse(line).value);
        const status = header.parentCommit === `v${version}` ? 200 : 412;
        if (status === 200) {
          version++;
          rows = JSON.parse(Buffer.from(file.content, "base64").toString());
        }
        return route.fulfill({ headers, status, json: {} });
      });
      await context.route("**/potholes.yaml", async (route) => {
        const yaml = await (await route.fetch()).text();
        await route.fulfill({
          body: `${yaml}\nanswers_dataset: me/answers\nreasons: [Not aligned, Bad imagery]\n`,
        });
      });
    },
  };
}

async function join(
  browser: Browser,
  baseURL: string | undefined,
  hub: ReturnType<typeof fakeHub>,
  name: string,
) {
  // Playwright cannot answer requests that a service worker makes.
  const context = await browser.newContext({ serviceWorkers: "block" });
  await hub.serve(context);
  await context.addInitScript(
    (id) => localStorage.setItem("fair-validate-guest", id),
    name,
  );
  const page = await context.newPage();
  await page.goto(
    `${baseURL}#/local?project=${baseURL}example/potholes.yaml&key=hf_test`,
  );
  await expect(page.getByText("6 features left")).toBeVisible();
  expect(page.url()).not.toContain("hf_test");
  await page.getByRole("link", { name: "Start" }).click();
  await page.getByRole("button", { name: "Got it" }).click();
  return page;
}

test("people share one project, skip each other's answers and download them all", async ({
  browser,
  baseURL,
}) => {
  const hub = fakeHub();
  const send = async (page: Page, name: string, answers: number) => {
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect
      .poll(() => hub.rows().filter(({ person }) => person === name).length)
      .toBe(answers);
  };
  const answer = (page: Page, name: string) =>
    page.getByRole("button", { name, exact: true }).click();

  const [ana, ben] = await Promise.all(
    ["ana", "ben"].map((name) => join(browser, baseURL, hub, name)),
  );
  for (let at = 1; at <= 6; at++) {
    await shows(ben, `${at} / 6`);
    await answer(ben, "Yes");
  }
  await send(ben, "ben", 6);

  await shows(ana, "1 / 6");
  await answer(ana, "Yes");
  await shows(ana, "2 / 6");
  await send(ana, "ana", 1);
  await answer(ana, "No");
  await answer(ana, "Bad imagery");
  await answer(ana, "Next");
  await expect(ana.getByText("Your answers: 1 Yes, 1 No")).toBeVisible();

  const download = ana.waitForEvent("download");
  await ana.getByRole("button", { name: "Download results" }).click();
  const { features } = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  const votes = features.map(
    ({
      properties: { votes, reasons },
    }: {
      properties: Record<"votes" | "reasons", Record<string, number>>;
    }) =>
      `${votes.Yes} Yes, ${votes.No} No, ${reasons["Bad imagery"]} Bad imagery`,
  );
  expect(votes.sort()).toEqual([
    ...Array(4).fill("1 Yes, 0 No, 0 Bad imagery"),
    "1 Yes, 1 No, 1 Bad imagery",
    "2 Yes, 0 No, 0 Bad imagery",
  ]);
});

test("the share button gives the project's link with its key, as a QR code and a copy", async ({
  browser,
  baseURL,
}) => {
  const page = await join(browser, baseURL, fakeHub(), "ana");
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "Share" }).click();
  const png = await page
    .getByRole("img", { name: "QR code" })
    .screenshot({ scale: "css" });
  const { data, width, height } = await page.evaluate(async (base64) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${base64}`;
    await picture.decode();
    const canvas = new OffscreenCanvas(picture.width, picture.height);
    const context = canvas.getContext(
      "2d",
    ) as OffscreenCanvasRenderingContext2D;
    context.drawImage(picture, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    return {
      data: [...pixels.data],
      width: canvas.width,
      height: canvas.height,
    };
  }, png.toString("base64"));
  const link = `${baseURL}#/local?project=${encodeURIComponent(`${baseURL}example/potholes.yaml`)}&key=hf_test`;
  expect(jsQR(new Uint8ClampedArray(data), width, height)?.data).toBe(link);

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByRole("button", { name: "Link copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

  await page.evaluate(() => {
    navigator.clipboard.writeText = () =>
      Promise.reject(new DOMException("blocked", "NotAllowedError"));
  });
  await page.getByRole("button", { name: "Link copied" }).click();
  await expect(
    page.getByRole("button", { name: "Copying is blocked here" }),
  ).toBeVisible();
});

test("a refused key is reported, also on an end screen that scrolls, and keeps the answers", async ({
  browser,
  baseURL,
}) => {
  const hub = fakeHub();
  hub.refuse();
  const page = await join(browser, baseURL, hub, "ana");
  for (let at = 1; at <= 6; at++) {
    await shows(page, `${at} / 6`);
    await page.getByRole("button", { name: "Yes", exact: true }).click();
  }
  const problem = page.getByText(
    "This link can't save answers. Tell the person who sent it. Your answers wait on this device.",
  );
  await expect(problem).toBeVisible();
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(
    page.getByRole("link", { name: "Back to projects" }),
  ).toBeInViewport({ ratio: 1 });

  await page.setViewportSize({ width: 320, height: 480 });
  const end = page.locator(".end-body");
  const box = await end.boundingBox();
  if (!box) throw new Error("The end screen is not shown");
  const drawn = await end.locator("h2").elementHandle();
  const touch = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2;
  for (let step = 0; step <= 10; step++)
    await touch.send("Input.dispatchTouchEvent", {
      type: step ? "touchMove" : "touchStart",
      touchPoints: [{ x, y: box.y + box.height - 20 - 12 * step }],
    });
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect
    .poll(() => end.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(50);
  expect(await drawn?.evaluate((title) => title.isConnected)).toBe(true);
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(problem).toBeVisible();
});
