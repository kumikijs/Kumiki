import * as fs from "node:fs";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { app } from "@kumikijs/examples";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadApp } from "../src/load.ts";
import { loadProviders } from "../src/providers.ts";
import { tempDir } from "./helpers/files.ts";

const COUNTER = readFileSync(app("01-counter"), "utf8");

vi.mock("node:fs", async (importOriginal) => ({ ...(await importOriginal<typeof fs>()) }));

// The module the next compile hands back in place of the one it compiled, or null for its own.
const replaced = vi.hoisted(() => ({ js: null as string | null }));

vi.mock("@kumikijs/compiler", async (importOriginal) => {
  const compiler = await importOriginal<typeof import("@kumikijs/compiler")>();
  return {
    ...compiler,
    compile: (...args: Parameters<typeof compiler.compile>) => {
      const result = compiler.compile(...args);
      return replaced.js !== null && result.kind === "ok" ? { ...result, js: replaced.js } : result;
    },
  };
});

afterEach(() => {
  replaced.js = null;
  vi.restoreAllMocks();
});

describe("loadApp, when something past the compile fails", () => {
  it("hands back the app it loaded when its module cannot be removed", async () => {
    const removal = vi.spyOn(fs, "rmSync").mockImplementation(() => {
      throw Object.assign(new Error("EBUSY: resource busy or locked, rmdir"), { code: "EBUSY" });
    });
    const loaded = await loadApp(COUNTER, [], { moduleDir: tempDir() });
    expect(removal).toHaveBeenCalled();
    expect(loaded.slots).toHaveProperty("count");
  });

  it("hands back the providers it loaded when their module cannot be removed", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "kumiki.providers.js"), 'export default { "a.b": () => null };');
    const removal = vi.spyOn(fs, "rmSync").mockImplementation(() => {
      throw new Error("EBUSY: resource busy or locked, rmdir");
    });
    const providers = await loadProviders(join(dir, "app.kumiki"));
    expect(removal).toHaveBeenCalled();
    expect(providers).toHaveProperty(["a.b"]);
  });

  it("keeps a module that throws as it loads, and names it in the error", async () => {
    replaced.js = 'throw new Error("boom as it loads");';
    const failure = await loadApp(COUNTER, [], { moduleDir: tempDir() }).then(
      () => expect.unreachable("the load succeeded"),
      (e: unknown) => e as Error,
    );
    const named = /^(.+app\.mjs) threw as it loaded: boom as it loads$/.exec(failure.message);
    expect(named, failure.message).not.toBeNull();
    const file = named?.[1] ?? "";
    expect(existsSync(file)).toBe(true);
    expect(failure.cause).toEqual(new Error("boom as it loads"));
    rmSync(dirname(file), { recursive: true, force: true });
  });
});
