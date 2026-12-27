import { describe, expect, it } from "vitest";
import { renderedRoot } from "./helpers/module.ts";
import { withRoot } from "./helpers/programs.ts";

/** A reducer every tile under `App` is wired for, so each carries the payload it would read. */
const HOVERED = "slot n : Int = 0\nreducer hovered on=ui.hover(App) do= n := n + 1";

/** The props of the tile `call` renders in the root column, and of the element payload it carries. */
async function propsOf(call: string): Promise<{ props: object; el: object }> {
  const column = await renderedRoot<{ children: { props: { el: object } }[] }>(
    withRoot(call, `${HOVERED}\ntile Card = text("c")`),
    { prefix: "block-proto" },
  );
  const props = column.children[0]?.props;
  if (!props) throw new Error(`no props on the tile ${call} renders`);
  return { props, el: props.el };
}

/** The prop `key` that `props` holds as its own, and the prototype it was built with. */
const ownProp = (props: object, key: string): { own: unknown; prototype: unknown } => ({
  own: Object.getOwnPropertyDescriptor(props, key)?.value ?? "no own prop",
  prototype: Object.getPrototypeOf(props),
});

// A record value, unlike a Text, is one a plain `__proto__:` key would make the prototype, and the
// tile would then read its fields as props of its own. `_-proto__` and `_-proto-_` are JavaScript's
// `__proto__` too, while the element payload keeps the name as written.
describe.each<[string, string, string, unknown]>([
  ["__proto__", "a Text", '"x"', "x"],
  ["__proto__", "a record", '{pad: "lg"}', { pad: "lg" }],
  ["_-proto__", "a record", '{pad: "lg"}', { pad: "lg" }],
  ["_-proto-_", "a record", '{pad: "lg"}', { pad: "lg" }],
])("a prop written %s, of %s, is a prop like any other", (name, _, value, held) => {
  it.each<[string, string]>([
    ["in a built-in tile's block", `text("k") {${name}: ${value}}`],
    ["as a built-in tile's named argument", `text("k", ${name}=${value})`],
    ["in a user tile's block", `Card {${name}: ${value}}`],
    ["as a user tile's named argument", `Card(${name}=${value})`],
  ])("%s", async (_, call) => {
    const { props, el } = await propsOf(call);
    const asProp = { own: held, prototype: Object.prototype };
    expect({ props: ownProp(props, "__proto__"), el: ownProp(el, name) }).toEqual({
      props: asProp,
      el: asProp,
    });
  });
});
