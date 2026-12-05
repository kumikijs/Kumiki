import type { AppShape } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { loadApp } from "./helpers/module.ts";
import { withButtonApp } from "./helpers/programs.ts";

describe("a slot's modifier reaches the slot table the runtime reads", () => {
  it.each<[string, { transient?: boolean; volatile?: boolean }]>([
    ["no modifier", {}],
    ["transient", { transient: true }],
    ["volatile", { volatile: true }],
  ])("a slot with %s carries %o", async (modifier, flags) => {
    const declared = modifier === "no modifier" ? "Int" : `Int ${modifier}`;
    const app = await loadApp<AppShape>(withButtonApp(`slot s : ${declared} = 0`));
    const meta = app.slots.s;
    expect({ transient: meta?.transient, volatile: meta?.volatile }).toEqual(flags);
  });
});
