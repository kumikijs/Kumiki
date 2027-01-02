import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createServer, type ViteDevServer } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { kumiki } from "../src/index.ts";
import { APP_A } from "./helpers/plugin.ts";
import { scratchRoot } from "./helpers/scratch.ts";

const TMP = scratchRoot(import.meta.url);

const PROGRAM = `tile App = page(text("hello"))\n${APP_A}`;

const SHOWS_IT = `import App from "./app.kumiki";
import.meta.hot?.accept("./app.kumiki", () => {});
console.log(App);
`;
const SHOWS_IT_LATER = `addEventListener("click", () => import("./app.kumiki"));\n`;

let server: ViteDevServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

/**
 * What the pages of a project are sent when its program, `first` as a page with the script `main`
 * opened, is saved as `next`.
 */
async function sentAfter(first: string, next: string, main = SHOWS_IT): Promise<unknown[]> {
  const root = mkdtempSync(join(TMP, "project-"));
  const program = join(root, "app.kumiki");
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "p" }));
  writeFileSync(join(root, "main.ts"), main);
  writeFileSync(program, first);
  const updated = vi.fn();
  server = await createServer({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [kumiki(), { name: "after-it", hotUpdate: () => updated() }],
    server: { middlewareMode: true, ws: false },
  });
  const { client } = server.environments;
  const send = vi.spyOn(client.hot, "send");
  const isAskedFor = main === SHOWS_IT;
  await client.transformRequest("/main.ts");
  if (isAskedFor) await client.transformRequest("/app.kumiki").catch(() => undefined);
  await vi.waitFor(
    () => {
      writeFileSync(program, `${next}\n`);
      expect(updated).toHaveBeenCalled();
    },
    { timeout: 10_000, interval: 100 },
  );
  if (isAskedFor) await vi.waitFor(() => expect(send).toHaveBeenCalled());
  return send.mock.calls.map(([payload]) => payload);
}

describe("a save of a program that a page has open", () => {
  it("updates the page when the program has not compiled yet, so that it loads again", async () => {
    const sent = await sentAfter("app Half", PROGRAM);
    expect(sent[0]).toEqual({ type: "update", updates: [] });
  });

  it("is a hot update of the module alone once the program has compiled", async () => {
    const sent = await sentAfter(PROGRAM, PROGRAM.replace("hello", "again"));
    expect(sent[0]).toMatchObject({ type: "update", updates: [{ acceptedPath: "/app.kumiki" }] });
  });

  it("updates no page when none has asked for the program yet", async () => {
    expect(await sentAfter("app Half", PROGRAM, SHOWS_IT_LATER)).toEqual([]);
  });
});
