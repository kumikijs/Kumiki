import type { STYLE_PROP_NAMES } from "@kumikijs/compiler";
import type { MountedApp } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { find, mountSource, served, stubViewport } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

type Row = { tile?: string; base: string; md: string; css: string };

// A `style` block holds CSS, whose values are texts and numbers.
type StyleProp = Exclude<(typeof STYLE_PROP_NAMES)[number], "style">;

const STYLE_PROPS: Record<StyleProp, Row> = {
  bg: { base: '"surface"', md: '"#abc"', css: "background" },
  color: { base: '"danger"', md: '"primary"', css: "color" },
  pad: { base: '"sm"', md: '"xl"', css: "padding" },
  "pad-x": { base: '"sm"', md: '"xl"', css: "padding-left" },
  "pad-y": { base: '"sm"', md: '"xl"', css: "padding-top" },
  gap: { base: '"sm"', md: '"xl"', css: "gap" },
  "gap-x": { base: '"sm"', md: '"xl"', css: "column-gap" },
  "gap-y": { base: '"sm"', md: '"xl"', css: "row-gap" },
  radius: { base: '"sm"', md: '"pill"', css: "border-radius" },
  shadow: { base: '"sm"', md: '"lg"', css: "box-shadow" },
  size: { base: '"sm"', md: '"xl"', css: "font-size" },
  weight: { base: '"normal"', md: "650", css: "font-weight" },
  strike: { base: "true", md: "false", css: "text-decoration" },
  align: { base: '"start"', md: '"end"', css: "align-items" },
  justify: { base: '"start"', md: '"between"', css: "justify-content" },
  wrap: { base: "true", md: "false", css: "flex-wrap" },
  w: { base: '"full"', md: "300", css: "width" },
  h: { base: "20", md: '"50vh"', css: "height" },
  "min-w": { base: "20", md: "300", css: "min-width" },
  "min-h": { base: "20", md: "300", css: "min-height" },
  "max-w": { base: "20", md: "300", css: "max-width" },
  "max-h": { base: "20", md: "300", css: "max-height" },
  aspect: { base: '"1/1"', md: '"16/9"', css: "aspect-ratio" },
};

const OF_SOME_TILES: Record<string, Row> = {
  bold: { tile: 'text("a")', base: "true", md: "false", css: "font-weight" },
  italic: { tile: 'text("a")', base: "false", md: "true", css: "font-style" },
  cols: { tile: 'grid(text("a"))', base: "1", md: "3", css: "grid-template-columns" },
  rows: { tile: 'grid(text("a"))', base: "1", md: '"80px"', css: "grid-template-rows" },
  "max-height": { tile: 'scroll(text("a"))', base: "20", md: "300", css: "max-height" },
};

const rows = Object.entries({ ...STYLE_PROPS, ...OF_SOME_TILES }).map(([prop, row]) => ({
  prop,
  tile: 'row(text("a"))',
  ...row,
}));

const program = (tile: string, prop: string, value: string): string =>
  withApp(`tile App = ${tile} {${prop}: ${value}, id: "it"}`);

async function mounted(source: string, width: number, css: string): Promise<string> {
  stubViewport(width);
  const { root } = await mountSource(source);
  return find(root, "#it").style.getPropertyValue(css);
}

describe("a style prop takes a map of breakpoints", () => {
  it.each(rows)("$prop", async ({ tile, prop, base, md, css }) => {
    const map = program(tile, prop, `{base: ${base}, md: ${md}}`);
    const [narrow, wide] = [program(tile, prop, base), program(tile, prop, md)];
    const expected = [await mounted(narrow, 400, css), await mounted(wide, 800, css)];
    expect(expected[0]).not.toBe(expected[1]);
    expect([await mounted(map, 400, css), await mounted(map, 800, css)]).toEqual(expected);
    const page = await served(await loadSource(map));
    expect(find(page, "#it").style.getPropertyValue(css)).toBe(expected[0]);
  });

  it.each(rows)("$prop, whose value for another width goes with the next render", async (row) => {
    const { tile, prop, base, md, css } = row;
    const source = withApp(`slot n : Int = 0
tile App = ${tile} {${prop}: {base: ${base}, md: ${md}}, id: "it", class: "at-" + n.show}`);
    for (const [from, to] of [
      [400, 800],
      [800, 400],
    ] as const) {
      stubViewport(from);
      const { root, app } = await mountSource(source);
      stubViewport(to);
      (app as MountedApp)._setSlot("n", 1);
      expect(find(root, ".at-1").style.getPropertyValue(css)).toBe(await mounted(source, to, css));
    }
  });
});
