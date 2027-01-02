import { testFile } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { click, fill, find, mountSource, tick } from "./helpers/dom.ts";
import { writeSource } from "./helpers/load.ts";
import { MAP_KEYS } from "./helpers/map-keys.ts";
import { withApp } from "./helpers/source.ts";

const SOURCE = `
type Contact = {email: Text where email, age: Int where between(0, 120)}
type Post    = {words: Int where between(1, 500), title: Text where nonempty}

slot form  : Contact                        = {email: "nope", age: 999}
slot clean : Contact                        = {email: "a@b.co", age: 36}
slot draft : Option(Post)                   = Some({words: 0, title: ""})
slot fine  : Option(Post)                   = Some({words: 0, title: "ok"})
slot bad   : Result(Post, Text where email) = Err("nope")
slot ys    : List(Text where email)         = ["a@b.co", "nope"]
slot rows  : List(Contact)                  = [{email: "nope", age: 36}, {email: "a@b.co", age: 999},
                                               {email: "x", age: 1}]
slot book  : Map(Text, Contact)             = {"a": {email: "nope", age: 36}, "b": {email: "a@b.co", age: 999}}
slot ns    : Map(Int, Text where email)     = {1: "nope", 2: "a@b.co"}
slot flags : Map(Bool, Text where nonempty) = {true: "", false: "ok"}
slot opts  : List(Option(Post))             = [Some({words: 0, title: ""})]
slot maybe : Option(List(Text where email)) = Some(["a@b.co", "nope"])
slot grid  : List(List(Text where email))   = [["a@b.co", "nope"]]
slot count : Int                            = 0

reducer bump   on=ui.click(Bump)   do= count := count + 1
reducer shrink on=ui.click(Shrink) do= rows := []

tile Bump   = button(text="bump")
tile Shrink = button(text="shrink")

tile App = column(
    Bump, Shrink, text(count),
    input(bind=form.email, id="email"),
    input(bind=form.age, type="number", id="age"),
    input(bind=clean.email, id="clean-email"),
    error(field=form.email, when="always", id="form-email"),
    error(field=form.age, when="always", id="form-age"),
    error(field=form, when="always", id="form"),
    error(field=clean.email, when="always", id="clean-email-error"),
    error(field=clean.age, when="always", id="clean-age-error"),
    error(field=draft, id="draft"),
    error(field=draft.get.title, id="draft-title"),
    error(field=fine.get.title, id="fine-title"),
    error(field=bad, id="bad"),
    error(field=bad.get.title, id="bad-title"),
    error(field=ys[0], id="ys-0"),
    error(field=ys[1], id="ys-1"),
    error(field=rows[0], id="rows-0"),
    error(field=rows[1], id="rows-1"),
    error(field=rows[2].email, id="rows-2-email"),
    error(field=rows[2].age, id="rows-2-age"),
    error(field=book["b"], id="book-b"),
    error(field=book["b"].age, id="book-b-age"),
    error(field=ns[1], id="ns-1"),
    error(field=ns[2], id="ns-2"),
    error(field=flags[true], id="flags-true"),
    error(field=flags[false], id="flags-false"),
    error(field=opts[0].get.title, id="opts-0-title"),
    error(field=maybe.get[1], id="maybe-1"),
    error(field=grid[0][1], id="grid-0-1"))

app ErrorFieldPath
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

const ABSENT = `
type Post    = {title: Text where nonempty}
type Contact = {email: Text where email}

slot none : Option(Post)                   = None
slot ys   : List(Text where email)         = ["a@b.co", "nope"]
slot m    : Map(Text, Text where nonempty) = {"a": ""}
slot rows : List(Contact)                  = [{email: "nope"}]
slot i    : Int                            = 5
slot k    : Text                           = "zz"

tile App = column(
    error(field=none.get.title, id="none-title"),
    error(field=ys[5], id="ys-5"),
    error(field=ys[-1], id="ys-minus-1"),
    error(field=m["zz"], id="m-zz"),
    error(field=rows[i].email, id="rows-i-email"),
    error(field=m[k], id="m-k"))

app ErrorFieldAbsent
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

/** A page whose age input and its error tile follow `i`, the tile placed `where` the input. */
const moving = (where: "before" | "after"): string => {
  const input = `input(bind=rows[i].age, type="number", id="age")`;
  const error = `error(field=rows[i].age, when="always", id="row-age")`;
  return withApp(`
type Contact = {email: Text where email, age: Int where between(0, 120)}

slot rows : List(Contact) = [{email: "nope", age: 36}, {email: "a@b.co", age: 999}]
slot i    : Int           = 0

reducer next on=ui.click(Next) do= i := (i + 1) % rows.length

tile Next = button(text="next")

tile App = column(Next, ${where === "before" ? `${error}, ${input}` : `${input}, ${error}`})`);
};

function errorText(root: HTMLElement, id: string): string {
  const el = find(root, `#${id}`);
  expect(el.dataset.kumikiTile).toBe("error");
  return el.textContent ?? "";
}

describe("error(field=<slot>.<field>) on a record whose fields both fail", () => {
  it("says each field's own message, and the slot's tile the first", async () => {
    const { root } = await mountSource(SOURCE);
    expect(errorText(root, "form-email")).toBe("Invalid email format");
    expect(errorText(root, "form-age")).toBe("Must be between 0 and 120");
    expect(errorText(root, "form")).toBe("Invalid email format");
  });

  it("drops a field's message once that field passes, and keeps its sibling's", async () => {
    const { app, root } = await mountSource(SOURCE);
    fill(root, "#email", "ada@example.com");
    expect((app.live?.form as { email: string }).email).toBe("ada@example.com");
    expect(errorText(root, "form-email")).toBe("");
    expect(errorText(root, "form-age")).toBe("Must be between 0 and 120");
    expect(errorText(root, "form")).toBe("Must be between 0 and 120");
  });

  it("speaks for a refused value where it is shown, and only there", async () => {
    const { root } = await mountSource(SOURCE);
    fill(root, "#clean-email", "nope");
    expect(errorText(root, "clean-email-error")).toBe("Invalid email format");
    expect(errorText(root, "clean-age-error")).toBe("");
  });

  it("names text an Int field cannot read on that field's tile, and on the slot's in its turn", async () => {
    const { root } = await mountSource(SOURCE);
    fill(root, "#age", "1.5");
    expect(errorText(root, "form-age")).toBe("Must be a whole number");
    expect(errorText(root, "form-email")).toBe("Invalid email format");
    expect(errorText(root, "form")).toBe("Invalid email format");
    fill(root, "#email", "ada@example.com");
    expect(errorText(root, "form")).toBe("Must be a whole number");
  });
});

describe("error(field=…) through .get", () => {
  it.each([
    ["the payload's field, not the payload's first failure", "draft-title", "Required"],
    ["the payload's first failure for the whole slot", "draft", "Must be between 1 and 500"],
    ["nothing for a payload field that passes beside one that fails", "fine-title", ""],
    ["nothing for an Ok payload's field when the slot holds an Err", "bad-title", ""],
    ["the Err payload's failure for the whole slot", "bad", "Invalid email format"],
  ])("says %s", async (_label, id, message) => {
    const { root } = await mountSource(SOURCE);
    expect(errorText(root, id)).toBe(message);
  });
});

describe("error(field=…) at a literal index", () => {
  // Each element fails a different field, so a message from the wrong element reads differently.
  it.each([
    ["the first List element's own failure", "rows-0", "Invalid email format"],
    ["a later List element's own failure", "rows-1", "Must be between 0 and 120"],
    ["nothing for an element that passes beside one that fails", "ys-0", ""],
    ["the failing element beside it", "ys-1", "Invalid email format"],
    [
      "a Map entry's own failure while another entry fails too",
      "book-b",
      "Must be between 0 and 120",
    ],
    ["a field through an element", "rows-2-email", "Invalid email format"],
    ["nothing for a passing field through the same element", "rows-2-age", ""],
    ["a field through a Map entry", "book-b-age", "Must be between 0 and 120"],
    ["an Int key's entry", "ns-1", "Invalid email format"],
    ["nothing for an Int key's entry that passes", "ns-2", ""],
    ["a Bool key's entry", "flags-true", "Required"],
    ["nothing for a Bool key's entry that passes", "flags-false", ""],
    ["an Option's payload field through an element", "opts-0-title", "Required"],
    ["an element through an Option's payload", "maybe-1", "Invalid email format"],
    ["an element of an element", "grid-0-1", "Invalid email format"],
  ])("says %s", async (_label, id, message) => {
    const { root } = await mountSource(SOURCE);
    expect(errorText(root, id)).toBe(message);
  });

  it("keeps each path's message when another slot's reducer re-renders the page", async () => {
    const { app, root } = await mountSource(SOURCE);
    click(root, "bump");
    await tick(0);
    expect(app.live?.count).toBe(1);
    expect(errorText(root, "rows-0")).toBe("Invalid email format");
    expect(errorText(root, "rows-1")).toBe("Must be between 0 and 120");
    expect(errorText(root, "rows-2-age")).toBe("");
  });

  it("renders nothing once the List shrinks below an indexed path", async () => {
    const { app, root } = await mountSource(SOURCE);
    click(root, "shrink");
    await tick(0);
    expect(app.live?.rows).toEqual([]);
    expect(errorText(root, "rows-1")).toBe("");
    expect(errorText(root, "rows-2-email")).toBe("");
  });
});

describe("error(field=…) at a computed index", () => {
  // Row 0 passes its age and row 1 fails it, so a message from the wrong row reads differently.
  it.each([
    "before",
    "after",
  ] as const)("drops text the input could not read once the index moves, with the tile %s the input", async (where) => {
    const { app, root } = await mountSource(moving(where));
    const age = () => find<HTMLInputElement>(root, "#age").value;
    fill(root, "#age", "1.5");
    expect(errorText(root, "row-age")).toBe("Must be a whole number");
    click(root, "next");
    await tick(0);
    expect(app.live?.i).toBe(1);
    expect(age()).toBe("999");
    expect(errorText(root, "row-age")).toBe("Must be between 0 and 120");
    click(root, "next");
    await tick(0);
    expect(age()).toBe("36");
    expect(errorText(root, "row-age")).toBe("");
  });
});

describe("error(field=…) through a Map, at each kind of key", () => {
  // The first entry passes and the second fails, so the whole slot's first failure is the second's.
  it.each(
    MAP_KEYS.map((k) => [k.kind, k] as const),
  )("says the failure of the entry a key of %s names, and nothing for another key", async (_kind, {
    decl,
    type,
    entry,
    index,
    other,
  }) => {
    const { root } = await mountSource(
      withApp(`type Row = {qty: Int where between(1, 9)}
${decl}
slot m : Map(${type}, Row) = {${other}: {qty: 1}, ${entry}: {qty: 50}}
tile App = column(error(field=m[${index}].qty, id="named"), error(field=m[${other}].qty, id="other"))`),
    );
    expect(errorText(root, "named")).toBe("Must be between 1 and 9");
    expect(errorText(root, "other")).toBe("");
  });
});

describe("error(field=…) whose key's own read panics", () => {
  // The key is read as any expression is, so its own read can panic, where a step that reaches
  // no value renders nothing.
  const page = (tile: string): string =>
    withApp(`
type Contact = {email: Text where email}

slot rows  : List(Contact) = [{email: "nope"}]
slot sel   : Option(Int)   = None
slot order : List(Int)     = []
slot i     : Int           = 0

tile App = column(text("[before]"), ${tile}, text("[after]"))`);

  it.each([
    ["error(field=rows[sel.get].email)", "get called on None"],
    ["input(bind=rows[sel.get].email)", "get called on None"],
    ["error(field=rows[order[i]].email)", "Index 0 is out of range for a List of length 0"],
    ["input(bind=rows[order[i]].email)", "Index 0 is out of range for a List of length 0"],
  ])("panics the render in %s", async (tile, panic) => {
    const { root } = await mountSource(page(tile));
    expect(root.textContent).toContain(panic);
    expect(root.textContent).not.toContain("[before]");
  });
});

describe("error(field=…) at a path that reaches nothing in the value", () => {
  it.each([
    "none-title",
    "ys-5",
    "ys-minus-1",
    "m-zz",
    "rows-i-email",
    "m-k",
  ])("renders no message at #%s, and the page renders", async (id) => {
    const { root } = await mountSource(ABSENT);
    expect(errorText(root, id)).toBe("");
  });
});

describe("a tile-test of error(field=form.email)", () => {
  const source = (expected: string): string => `
type Contact = {email: Text where email, age: Int where between(0, 120)}
slot form : Contact = {email: "", age: 0}
tile E = error(field=form.email)

app ErrorFieldTileTest
    caps   = []
    routes = {"/" -> E, "/404" -> E}
    init   = []

test shows =
    tile-test E
        given  = {slots: {form: {email: "", age: 0}}}
        expect = ${expected}`;

  it.each([
    ["passes", "the same path", "form.email", true],
    ["fails", "the whole slot", "form", false],
    ["fails", "a sibling's path", "form.age", false],
  ])("%s an expected error tile at %s", async (_verdict, _label, field, pass) => {
    const path = writeSource(`error-field-path/${field}`, source(`error(field=${field})`));
    const [result] = await testFile(path);
    expect(result?.pass).toBe(pass);
  });
});
