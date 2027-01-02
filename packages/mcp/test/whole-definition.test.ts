import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { call, withClient } from "./helpers/client.ts";

const SOURCE = "slot count : Int = 0\n\n# Adds one.\nfn next(n: Int) -> Int = n + 1\n";

let path: string;

beforeEach(() => {
  path = join(mkdtempSync(join(tmpdir(), "kumiki-mcp-whole-")), "app.kumiki");
  writeFileSync(path, SOURCE);
});

describe("a whole definition as the body", () => {
  it("that kumiki_view shows can be given back to kumiki_replace", async () => {
    await withClient(async (client) => {
      for (const name of ["slot.count", "fn.next"]) {
        const { body } = await call(client, "kumiki_view", { path, name });
        const res = await call(client, "kumiki_replace", { path, name, body: `${body}\n` });
        expect(res.isError, res.body).toBe(false);
      }
    });

    expect(readFileSync(path, "utf8")).toBe(SOURCE);
  });

  it("is added by kumiki_add as its body is", async () => {
    const res = await withClient((client) =>
      call(client, "kumiki_add", {
        path,
        layer: "slot",
        name: "step",
        body: "slot step : Int = 2\n",
      }),
    );

    expect(res.isError, res.body).toBe(false);
    expect(readFileSync(path, "utf8")).toBe(`${SOURCE}\nslot step : Int = 2\n`);
  });

  it.each([
    ["kumiki_replace", { name: "slot.count" }, "slot.count"],
    ["kumiki_add", { layer: "slot", name: "step" }, "slot.step"],
  ])("is refused by %s when it is another one's", async (tool, args, meant) => {
    const res = await withClient((client) =>
      call(client, tool, { path, ...args, body: "slot total : Int = 2" }),
    );

    expect(res.isError).toBe(true);
    expect(res.body).toContain(`the text is the definition of slot.total, not of ${meant}`);
    expect(readFileSync(path, "utf8")).toBe(SOURCE);
  });
});
