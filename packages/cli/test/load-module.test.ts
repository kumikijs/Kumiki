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

  // A runtime keeps the millisecond of the last id it minted and mints none below it, so a load
  // that shared another's runtime would mint at the later time whatever the clock says.
  it("runs each load on a runtime of its own", async () => {
    await ensureDom();
    const { mount } = await import("@kumikijs/runtime");
    const mintedAt = async (now: number, load = loadApp): Promise<number> => {
      vi.setSystemTime(now);
      const loaded = await load(MINTS_A_KEY);
      const root = document.createElement("div");
      document.body.append(root);
      const mounted = mount(loaded, root);
      try {
        root.querySelector("button")?.click();
        const key = loaded.live.key as { _tag: string; _0?: string };
        expect(key._tag).toBe("Some");
        // A UUIDv7 starts with the millisecond it was minted in, in 48 bits.
        return Number.parseInt((key._0 ?? "").replaceAll("-", "").slice(0, 12), 16);
      } finally {
        mounted.dispose();
        root.remove();
      }
    };
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      expect(await mintedAt(2_000_000_000_000)).toBe(2_000_000_000_000);
      expect(await mintedAt(1_000_000_000_000)).toBe(1_000_000_000_000);
      // A test runner that resets its modules evaluates the loader again; its loads still do not
      // share a runtime one of the loads before made.
      vi.resetModules();
      const again = await import("../src/load.ts");
      expect(await mintedAt(500_000_000_000, again.loadApp)).toBe(500_000_000_000);
    } finally {
      vi.useRealTimers();
    }
  });
});

const MINTS_A_KEY = `type Key = nominal Text where uuid
slot key : Option(Key) = None

reducer mint on=ui.click(MintBtn) do= key := Some(Key.fresh())

tile MintBtn = button(text="mint")
tile App = column(MintBtn)

app Mints
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;
