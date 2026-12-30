import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { expect, test } from "@playwright/test";

test("the service worker sends requests with a range or a key itself", async ({
  page,
}) => {
  const server = createServer(({ headers }, response) =>
    response
      .writeHead(200, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Authorization, Range",
      })
      .end(`${headers.range} ${headers.authorization}`),
  );
  await new Promise<void>((ready) => server.listen(0, "localhost", ready));
  const { port } = server.address() as AddressInfo;

  const send = async (headers: Record<string, string>) => {
    const url = `http://localhost:${port}/${Object.keys(headers).join()}`;
    const response = page.waitForResponse(url);
    const received = await page.evaluate(
      async ([address, sent]) =>
        (await fetch(address, { headers: sent })).text(),
      [url, headers] as const,
    );
    return { received, byWorker: (await response).fromServiceWorker() };
  };

  try {
    await page.goto("");
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    expect(await send({ Range: "bytes=0-9" })).toEqual({
      received: "bytes=0-9 undefined",
      byWorker: true,
    });
    expect(await send({ Authorization: "Bearer key" })).toEqual({
      received: "undefined Bearer key",
      byWorker: true,
    });
    expect((await send({})).byWorker).toBe(false);
  } finally {
    server.close();
  }
});
