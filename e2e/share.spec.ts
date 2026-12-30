import { readFile } from "node:fs/promises";

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";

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
        await route.fulfill({ body: `${yaml}\nanswers_dataset: me/answers\n` });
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
  const answersOf = (name: string) =>
    hub.rows().filter(({ person }) => person === name);
  const answerAndSend = async (page: Page, name: string) => {
    await page.getByRole("button", { name: "Yes", exact: true }).click();
    await shows(page, "2 / 6");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(() => answersOf(name).length).toBe(1);
  };

  const [ana, ben] = await Promise.all(
    ["ana", "ben"].map((name) => join(browser, baseURL, hub, name)),
  );
  await answerAndSend(ben, "ben");
  await answerAndSend(ana, "ana");

  for (const at of ["2 / 6", "3 / 6", "4 / 6", "5 / 6"]) {
    await shows(ana, at);
    await ana.getByRole("button", { name: "No", exact: true }).click();
  }
  await expect(ana.getByText("Your answers: 1 Yes, 4 No")).toBeVisible();

  const download = ana.waitForEvent("download");
  await ana.getByRole("button", { name: "Download results" }).click();
  const { features } = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  const votes = features.map(
    ({ properties }: { properties: { votes: object } }) => properties.votes,
  );
  expect(votes.filter(({ Yes }: { Yes: number }) => Yes === 1)).toHaveLength(2);
  expect(votes.filter(({ No }: { No: number }) => No === 1)).toHaveLength(4);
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
