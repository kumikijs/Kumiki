import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { type BuiltinIcons, resolveBuiltinIcons } from "@kumikijs/compiler/node";
import { ALL_ICONS } from "@kumikijs/icons";
import { describe, expect, it } from "vitest";
import { scratchRoot } from "./helpers/scratch.ts";

const TMP = scratchRoot(import.meta.url);

const PLUS = `tile App = icon(name="plus")`;

/** The path of a program whose project has an `@kumikijs/icons` that reads `module`. */
function programBeside(module: string): string {
  // A space, which a URL spells another way than a path.
  const dir = mkdtempSync(join(TMP, "icons -"));
  const own = join(dir, "node_modules", "@kumikijs", "icons");
  mkdirSync(own, { recursive: true });
  writeFileSync(
    join(own, "package.json"),
    JSON.stringify({ name: "@kumikijs/icons", type: "module", exports: "./index.js" }),
  );
  writeFileSync(join(own, "index.js"), module);
  return join(dir, "app.kumiki");
}

const missingFrom = (resolved: BuiltinIcons): string =>
  "iconSetMissing" in resolved ? resolved.iconSetMissing : "";

describe("resolveBuiltinIcons", () => {
  it("is the set this toolchain came with, where it is asked for no program", async () => {
    expect(await resolveBuiltinIcons(PLUS)).toEqual({
      icons: ALL_ICONS,
      iconNames: Object.keys(ALL_ICONS),
    });
  });

  it("is the set the program's project has, however the program's path is written", async () => {
    const program = programBeside(`export const ALL_ICONS = { plus: "M1 2", count: 3 };`);
    const own = { icons: { plus: "M1 2" }, iconNames: ["plus"] };
    expect(await resolveBuiltinIcons(PLUS, program)).toEqual(own);
    expect(await resolveBuiltinIcons(PLUS, relative(process.cwd(), program))).toEqual(own);
  });

  it.each([
    {
      set: "throws as it loads",
      module: `throw new Error("no icons today");`,
      why: "no icons today",
    },
    { set: "exports no icons", module: "export {};", why: "it exports no ALL_ICONS" },
  ])("says which set of the project it could not read, where that $set", async ({
    module,
    why,
  }) => {
    const program = programBeside(module);
    const reason = missingFrom(await resolveBuiltinIcons(PLUS, program));
    expect(reason).toContain(why);
    expect(reason).toContain(join(dirname(program), "node_modules", "@kumikijs", "icons"));
  });

  it("does not stand in for a set the project has whose file is not there", async () => {
    const program = programBeside("");
    const own = join(dirname(program), "node_modules", "@kumikijs", "icons");
    rmSync(join(own, "index.js"));
    const reason = missingFrom(await resolveBuiltinIcons(PLUS, program));
    expect(reason).toMatch(/Cannot find module/);
    expect(reason.startsWith(`${own}: `), reason).toBe(true);
    expect(reason).not.toContain("\n");
  });

  it.each([
    ["no icon", `tile App = text("plus")`],
    ["an icon by a value", `slot s : Text = "plus"\ntile App = icon(name=s)`],
    ["only icons its theme has", `theme T = {icons: {plus: "M0 0"}}\n${PLUS}`],
    ["an icon, in text that does not parse", `${PLUS} =`],
  ])("reads no set for a program that names %s", async (_, source) => {
    const program = programBeside(`throw new Error("it ran");`);
    expect(await resolveBuiltinIcons(source, program)).toEqual({ icons: {}, iconNames: [] });
  });
});
