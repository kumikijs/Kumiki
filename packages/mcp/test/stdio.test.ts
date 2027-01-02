import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { expect, it } from "vitest";
import { call, useWorkdir } from "./helpers/client.ts";

const workdir = useWorkdir();

const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), "../src/server.ts");

const LOGS = `slot n : Int = 0
reducer told on=app.start do= emit log({level: "info", message: "from the app", data: {}})
tile Home = page(text(n.show))
app A
    caps   = [log.write]
    routes = {"/" -> Home}
    init   = []
`;

it("keeps what an app logs out of the protocol, and hands it to stderr", {
  timeout: 60_000,
}, async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER],
    stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", (chunk) => {
    stderr += chunk;
  });
  const client = new Client({ name: "test", version: "0" });
  const strays: Error[] = [];
  client.onerror = (e) => strays.push(e);
  await client.connect(transport);
  const path = join(workdir.path, "app.kumiki");
  writeFileSync(path, LOGS);
  try {
    const { body } = await call(client, "kumiki_smoke", { path });
    expect(body).toMatch(/^ok/);
    expect(strays).toEqual([]);
    expect(stderr).toContain("from the app");
  } finally {
    await client.close();
  }
});
