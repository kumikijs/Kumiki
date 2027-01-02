import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createServer, type ViteDevServer } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { kumiki } from "../src/index.ts";
import { APP_A } from "./helpers/plugin.ts";
import { scratchRoot } from "./helpers/scratch.ts";

const TMP = scratchRoot(import.meta.url);

const PROGRAM = `tile App = page(text("hello"))\n${APP_A}`;

let server: ViteDevServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

/** What the page of a project is sent when its program, `first` as the page opened, is saved as `next`. */
async function sentAfter(first: string, next: string): Promise<unknown[]> {
  const root = mkdtempSync(join(TMP, "project-"));
  const program = join(root, "app.kumiki");
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "p" }));
  writeFileSync(
    join(root, "main.ts"),
    `import App from "./app.kumiki";\nimport.meta.hot?.accept("./app.kumiki", () => {});\nconsole.log(App);\n`,
  );
  writeFileSync(program, first);
  server = await createServer({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [kumiki()],
    server: { middlewareMode: true, ws: false },
  });
  const { client } = server.environments;
  const send = vi.spyOn(client.hot, "send");
  await client.transformRequest("/main.ts");
  await client.transformRequest("/app.kumiki").catch(() => undefined);
  await vi.waitFor(
    () => {
      writeFileSync(program, `${next}\n`);
      expect(send).toHaveBeenCalled();
    },
    { timeout: 10_000, interval: 100 },
  );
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
});
