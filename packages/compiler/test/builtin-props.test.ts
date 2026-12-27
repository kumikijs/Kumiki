import { codegen, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { BUILTIN_PROP_ROWS, ownBuiltinProps } from "../src/builtin-props.ts";
import { BUILTIN_TILES } from "../src/builtins.ts";
import { LOADABLE } from "./helpers/module.ts";

/**
 * What a call of `tile` with one prop lowers to, unchecked, with a mark for the prop's name where it
 * is kept as data: under its name with `_` for `-` among the props, and as it is on `$el`.
 */
function lowered(tile: string, prop: string): string {
  const { js } = codegen(
    parse(
      lex(`slot s : Text = "x"
tile Probe = ${tile}(${prop}=s)
app A caps=[] routes={"/" -> Probe, "/404" -> Probe} init=[]
`),
    ),
    LOADABLE,
  );
  const head = `({ kind: "${tile}"`;
  const start = js.indexOf(head);
  if (start < 0) throw new Error(`${tile} lowers to no node of its kind`);
  const node = js.slice(start + head.length, js.indexOf("\n", start));
  // The style of a state is kept under a name of its own, which every renderer reads alike.
  const styled = `":${prop}": `;
  return (
    node
      .replaceAll(`"${prop}": `, "MARK: ")
      .replaceAll(node.includes(styled) ? styled : `${prop.replaceAll("-", "_")}: `, "MARK: ")
      // A prop its renderer shows is data all the same.
      .replaceAll('MARK: _s.show(_live["s"])', 'MARK: _live["s"]')
  );
}

const NAMES = [...new Set(BUILTIN_PROP_ROWS.flatMap((row) => row.props as readonly string[]))];

/** What the spec gives a builtin's call and codegen does not read. A prop it starts to read leaves. */
const UNREAD: Record<string, readonly string[]> = {
  button: ["auto-focus", "placeholder", "required"],
  input: ["max", "min", "pattern"],
  textarea: ["auto-focus", "required"],
  check: ["auto-focus", "placeholder", "required"],
  radio: ["auto-focus", "placeholder", "required"],
  select: ["auto-focus", "required"],
  slider: ["auto-focus", "placeholder", "required"],
  switch: ["auto-focus", "placeholder", "required"],
  editable: ["auto-focus", "placeholder", "required"],
  toast: ["duration"],
};

/** What each overlay's node carries for a host renderer put in its place, its own reading none of it. */
const CARRIED: Record<string, readonly string[]> = {
  modal: ["placement", "side"],
  drawer: ["placement"],
  popover: ["side"],
};

describe("the props a builtin reads off its call", () => {
  it.each([...BUILTIN_TILES])("are the ones listed for %s", (tile) => {
    const data = lowered(tile, "zz-zz");
    const read = NAMES.filter(
      (prop) => lowered(tile, prop) !== data && !CARRIED[tile]?.includes(prop),
    );
    const listed = ownBuiltinProps(tile, "call").filter((prop) => !UNREAD[tile]?.includes(prop));
    expect(read.sort()).toEqual(listed.sort());
  });
});
