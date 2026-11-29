import { readdirSync, readFileSync } from "node:fs";
import { app } from "@kumikijs/examples";
import { describe, expect, it, vi } from "vitest";
import { ensureDom, loadApp } from "../src/load.ts";
import { tempDir } from "./helpers/files.ts";

const COUNTER = readFileSync(app("01-counter"), "utf8");

describe("loadApp", () => {
  it("leaves no module behind in the directory it was given", async () => {
    const dir = tempDir();
    await loadApp(COUNTER, [], { moduleDir: dir });
    expect(readdirSync(dir)).toEqual([]);
  });

  it("leaves no module behind in the OS temp directory by default", async () => {
    const dir = tempDir();
    // Every variable os.tmpdir() reads, so the default lands in `dir` on any platform.
    for (const name of ["TMPDIR", "TEMP", "TMP"]) vi.stubEnv(name, dir);
    await loadApp(COUNTER);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("gives each load an app of its own, with slots of its own", async () => {
    await ensureDom();
    const first = await loadApp(COUNTER);
    const second = await loadApp(COUNTER);
    expect(second).not.toBe(first);
    const root = document.createElement("div");
    const other = document.createElement("div");
    document.body.append(root, other);
    const { mount } = await import("@kumikijs/runtime");
    const a = mount(first, root);
    const b = mount(second, other);
    try {
      const plus = [...root.querySelectorAll("button")].find((el) => el.textContent === "+");
      plus?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(root.textContent).toContain("Count: 1");
      expect(other.textContent).toContain("Count: 0");
    } finally {
      a.dispose();
      b.dispose();
      root.remove();
      other.remove();
    }
  });
});
