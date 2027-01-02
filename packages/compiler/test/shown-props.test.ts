import { _stdlib } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { renderedRoot } from "./helpers/module.ts";
import { withApp } from "./helpers/programs.ts";

type Props = Record<string, unknown> & {
  aria?: Record<string, unknown>;
  "data-*"?: Record<string, unknown>;
  el?: Record<string, unknown>;
};

/** The props of the node the program `defs` completes renders at `/`, its slots as `live` says. */
async function rootProps(defs: string, live?: Record<string, unknown>): Promise<Props> {
  const node = await renderedRoot<{ props?: Props }>(withApp(defs), {
    prefix: "shown-props",
    ...(live ? { live } : {}),
  });
  if (!node.props) expect.fail("the app renders no props at `/`");
  return node.props;
}

const HI = 'Bytes.from-text("hi")';
const HI_SHOWN = _stdlib.show(new TextEncoder().encode("hi"));

const BOX = 'tile Box = check(value=false) {label: "x"}';

/** A reducer on the root tile, whose `$el` is what that tile's props carry as `el`. */
const TOGGLED =
  "slot ticked : Bool = false\nreducer toggle on=ui.click(App) do= ticked := not ticked";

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
      name: "a table's caption",
      defs: `tile App = table(table-body(), caption=${HI})`,
      read: (p: Props) => p.caption,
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
      name: "a data-* attribute",
      defs: `tile App = column(text("x")) {data-raw: ${HI}}`,
      read: (p: Props) => p["data-*"]?.["data-raw"],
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

  it.each([
    {
      name: "in the block",
      defs: "tile App = check(value=false) {label: 7, aria: {level: 2}, aria-hidden: true}",
      aria: { level: 2, "aria-hidden": true },
    },
    {
      name: "as a named argument",
      defs: "tile App = check(value=false, label=7, aria-hidden=true)",
      aria: { "aria-hidden": true },
    },
    {
      name: "at a user tile's call site",
      defs: `${BOX}\ntile App = Box(label=7, aria-hidden=true)`,
      aria: { "aria-hidden": true },
    },
  ])("leaves the el a reducer reads holding the values as written $name", async ({
    defs,
    aria,
  }) => {
    const props = await rootProps(`${TOGGLED}\n${defs}`);
    expect(props.label).toBe("7");
    expect([props.el?.label, props.el?.aria]).toEqual([7, aria]);
  });
});

describe("a nullish ARIA value stays nullish, which writes no attribute", () => {
  // No literal is nullish: a value a provider hands back is, where an HTTP JSON body omits a field.
  const OPEN = "slot open : Bool = true";
  const ROOT = 'tile Box = check(value=false) {aria: {label: "root"}, aria-describedby: "root"}';

  it.each([
    {
      name: "an aria-* written on its own",
      defs: `${OPEN}\ntile App = column(text("x")) {aria-expanded: open}`,
      read: (p: Props) => p.aria,
      want: { "aria-expanded": null },
    },
    {
      name: "a value of the aria map",
      defs: `${OPEN}\ntile App = column(text("x")) {aria: {expanded: open}}`,
      read: (p: Props) => p.aria,
      want: { expanded: null },
    },
    {
      name: "a call site's aria value, over its root's",
      defs: `${OPEN}\n${ROOT}\ntile App = Box {aria: {label: open}}`,
      read: (p: Props) => p.aria?.label,
      want: null,
    },
    {
      name: "a call site's aria-*, over its root's",
      defs: `${OPEN}\n${ROOT}\ntile App = Box {aria-describedby: open}`,
      read: (p: Props) => p.aria?.["aria-describedby"],
      want: null,
    },
  ])("$name", async ({ defs, read, want }) => {
    expect(read(await rootProps(defs, { open: null }))).toStrictEqual(want);
  });
});
