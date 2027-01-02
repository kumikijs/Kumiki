// A headless page is handed a whole response, has no socket and no second tab, so only here do the
// streams of an app meet the browser's own.

import { readFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { compile } from "@kumikijs/compiler";
import { nodeRuntimeBundleReader } from "@kumikijs/compiler/node";
import { feature } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

let close: () => void = () => {};
test.afterEach(() => close());

/** The address the example `name` is served at, where `answer` takes every request but the page's. */
async function served(
  name: string,
  answer: (response: ServerResponse) => void = (response) => response.writeHead(404).end(),
): Promise<string> {
  const built = compile(readFileSync(feature(name), "utf8"), {
    runtimeSpecifier: "",
    bundle: true,
    readRuntimeBundle: nodeRuntimeBundleReader,
  });
  if (built.kind !== "ok") throw new Error(JSON.stringify(built.errors));
  const js = built.js.replaceAll(/<\/script/gi, "<\\/script");
  const html = `<!doctype html><div id="root"></div><script type="module">${js}</script>`;
  const server = createServer((request, response) => {
    if (request.url !== "/") return answer(response);
    response.writeHead(200, { "content-type": "text/html" }).end(html);
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  close = () => {
    server.closeAllConnections();
    server.close();
  };
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
}

const press = (page: Page, name: string) => page.getByRole("button", { name }).click();

test.describe("a streamed response", () => {
  /** The response the page waits on, once it has asked. */
  async function asked(page: Page): Promise<ServerResponse> {
    let answer: (response: ServerResponse) => void = () => {};
    const answering = new Promise<ServerResponse>((resolve) => {
      answer = resolve;
    });
    await page.goto(await served("108-streamed-answer", (response) => answer(response)));
    await press(page, "Ask");
    const response = await answering;
    response.writeHead(200, { "content-type": "text/event-stream" });
    return response;
  }

  const say = (response: ServerResponse, text: string) =>
    response.write(`data: ${JSON.stringify({ text })}\n\n`);

  test("is shown piece by piece, while the server is still writing it", async ({ page }) => {
    const response = await asked(page);

    say(response, "Ada ");
    await expect(page.locator("#answer")).toHaveText("Ada");
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();

    say(response, "Lovelace");
    await expect(page.locator("#answer")).toHaveText("Ada Lovelace");
    response.end("data: [DONE]\n\n");
    await expect(page.getByRole("button", { name: "Stop" })).toBeHidden();
  });

  test("is let go of by Stop, which the server sees", async ({ page }) => {
    const response = await asked(page);
    const left = new Promise((gone) => response.on("close", gone));
    say(response, "Ada ");
    await expect(page.locator("#answer")).toHaveText("Ada");

    await press(page, "Stop");

    await left;
    await expect(page.locator("#answer")).toHaveText("Ada");
    await expect(page.getByText("The answer broke off")).toBeHidden();
  });

  test("says that it broke off, where the connection is lost", async ({ page }) => {
    const response = await asked(page);
    say(response, "Ada ");
    await expect(page.locator("#answer")).toHaveText("Ada");

    response.destroy();

    await expect(page.getByText("The answer broke off")).toBeVisible();
    await expect(page.locator("#answer")).toHaveText("Ada");
  });
});

test.describe("storage.watch", () => {
  test("keeps the list of one tab in step with another", async ({ page, context }) => {
    const url = await served("109-two-tabs-in-step");
    const other = await context.newPage();
    for (const tab of [page, other]) await tab.goto(url);

    await page.getByLabel("What to buy").fill("milk");
    await press(page, "Add");
    await expect(other.getByText("milk")).toBeVisible();

    await other.getByLabel("What to buy").fill("tea");
    await press(other, "Add");
    await expect(page.getByText("tea")).toBeVisible();

    await press(page, "Clear");
    await expect(other.getByText("milk")).toBeHidden();
    await expect(other.getByText("tea")).toBeHidden();
  });
});

test.describe("a WebSocket", () => {
  test("says and hears, and is opened again once it is lost", async ({ page }) => {
    let connections = 0;
    await page.routeWebSocket("**/rooms/lobby", (socket) => {
      connections += 1;
      const visit = connections;
      socket.onMessage((message) => {
        const { text } = JSON.parse(String(message)) as { text: string };
        socket.send(JSON.stringify({ from: `visit ${visit}`, text }));
        if (text === "bye") socket.close({ code: 1011, reason: "restarting" });
      });
    });
    await page.goto(await served("110-live-room"));
    const sayIt = async (text: string): Promise<void> => {
      await page.getByLabel("Message").fill(text);
      await press(page, "Send");
    };

    await sayIt("hello");
    await expect(page.getByText("visit 1: hello")).toBeVisible();

    await sayIt("bye");
    await expect(page.getByText("visit 1: bye")).toBeVisible();
    await expect.poll(() => connections).toBe(2);

    await sayIt("back");
    await expect(page.getByText("visit 2: back")).toBeVisible();
  });
});
