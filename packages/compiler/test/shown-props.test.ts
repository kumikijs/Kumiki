import { _stdlibCore } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { loadApp } from "./helpers/module.ts";
import { withApp } from "./helpers/programs.ts";

type Props = Record<string, unknown> & {
  aria?: Record<string, unknown>;
  el?: Record<string, unknown>;
};

/** The props of the node the program `defs` completes renders at `/`. */
async function rootProps(defs: string): Promise<Props> {
  const app = await loadApp<{ routes: { tile: () => { props?: Props } }[] }>(
    withApp(defs),
    "shown-props",
  );
  const props = app.routes[0]?.tile().props;
  if (!props) expect.fail("the app renders no props at `/`");
  return props;
}

const HI = 'Bytes.from-text("hi")';
const HI_SHOWN = _stdlibCore.show(new TextEncoder().encode("hi"));

const BOX = 'tile Box = check(value=false) {label: "x"}';

describe("a caption or an ARIA value is handed to the renderer as its show", () => {
  it.each([
    {
      name: "a check's label",
      defs: `tile App = check(value=false) {label: ${HI}}`,
      read: (p: Props) => p.label,
      want: HI_SHOWN,
    },
    {
      name: "a radio's label written as a named argument",
      defs: `tile App = radio(group="g", value="a", label=${HI})`,
      read: (p: Props) => p.label,
      want: HI_SHOWN,
    },
    {
      name: "a fieldset's legend",
      defs: `tile App = fieldset(text("x")) {legend: ${HI}}`,
      read: (p: Props) => p.legend,
      want: HI_SHOWN,
    },
    {
      name: "a value of the aria map",
      defs: `tile App = column(text("x")) {aria: {label: ${HI}}}`,
      read: (p: Props) => p.aria?.label,
      want: HI_SHOWN,
    },
    {
      name: "an aria-* written on its own",
      defs: `tile App = column(text("x")) {aria-description: ${HI}}`,
      read: (p: Props) => p.aria?.["aria-description"],
      want: HI_SHOWN,
    },
    {
      name: "a Bool aria value, as the attribute ARIA reads",
      defs: 'slot open : Bool = true\ntile App = column(text("x")) {aria: {expanded: open}}',
      read: (p: Props) => p.aria?.expanded,
      want: "true",
    },
    {
      name: "a variant label, as its tag",
      defs: "type Size = Small | Large\ntile App = check(value=false) {label: Large}",
      read: (p: Props) => p.label,
      want: "Large",
    },
    {
      name: "a tuple label, by the shape its type gives it",
      defs: 'tile App = check(value=false) {label: (1, "a")}',
      read: (p: Props) => p.label,
      want: '(1, "a")',
    },
    {
      name: "a tuple field of an aria record, by the record's shape",
      defs: 'tile App = column(text("x")) {aria: {label: (1, 2)}}',
      read: (p: Props) => p.aria?.label,
      want: "(1, 2)",
    },
    {
      name: "a tuple value of an aria Map, by the Map's shape",
      defs: `slot m : Map(Text, Tuple(Int, Int)) = {"label": (1, 2)}
tile App = column(text("x")) {aria: m}`,
      read: (p: Props) => p.aria?.label,
      want: "(1, 2)",
    },
    {
      name: "a label a user tile's call site writes over its root's",
      defs: `${BOX}\ntile App = Box {label: ${HI}}`,
      read: (p: Props) => p.label,
      want: HI_SHOWN,
    },
    {
      name: "a tuple label a user tile's call site writes, by its type's shape",
      defs: `${BOX}\ntile App = Box(label=(1, 2))`,
      read: (p: Props) => p.label,
      want: "(1, 2)",
    },
    {
      name: "a tuple aria-* a user tile's call site writes, by its type's shape",
      defs: `${BOX}\ntile App = Box {aria-description: (1, 2)}`,
      read: (p: Props) => p.aria?.["aria-description"],
      want: "(1, 2)",
    },
  ])("$name", async ({ defs, read, want }) => {
    expect(read(await rootProps(defs))).toBe(want);
  });

  it("leaves $el holding the values as they were written", async () => {
    const props = await rootProps(
      "tile App = check(value=false) {label: 7, aria: {level: 2}, aria-hidden: true}",
    );
    expect([props.label, props.aria]).toEqual(["7", { level: "2", "aria-hidden": "true" }]);
    expect([props.el?.label, props.el?.aria]).toEqual([7, { level: 2, "aria-hidden": true }]);
  });
});
