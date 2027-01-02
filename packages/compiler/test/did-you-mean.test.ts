import { describe, expect, it } from "vitest";
import { checkSource, codesOf } from "./helpers/diagnostics.ts";
import { withApp, withRoot } from "./helpers/programs.ts";

const SLOTS = `type User = {name: Text, createdAt: Time}
type Stage = Idle | Busy(Int)
slot t : Text = "Ada"
slot xs : List(Int) = [1, 2]
slot m : Map(Text, Int) = {"a": 1}
slot s : Set(Int) = {}
slot o : Option(Int) = None
slot r : Result(Int, Text) = Ok(1)
slot n : Int = 1
slot f : Float = 1.5
slot u : User = {name: "Ada", createdAt: now}
slot k : Text = "a"`;

/** Each diagnostic of a page that reads `read`: its code, how its message ends, and its repair. */
function reportsOf(source: string): [code: string, hint: string, didYouMean?: readonly string[]][] {
  return checkSource(source).map((e) => {
    const hint = /(?: — |; )((?:did you mean|write) .*)$/.exec(e.message)?.[1] ?? "";
    return e.didYouMean === undefined ? [e.code, hint] : [e.code, hint, e.didYouMean];
  });
}

const reading = (read: string): string => withRoot(`text((${read}).show)`, SLOTS);

describe("a member another language has, by what it is called here", () => {
  it.each([
    ["t.toLowerCase()", "lower"],
    ["t.lowercase()", "lower"],
    ["t.to-lower()", "lower"],
    ["t.toLowerCase", "lower"],
    ["t.toUpperCase()", "upper"],
    ["t.startsWith(k)", "starts-with"],
    ["t.startswith(k)", "starts-with"],
    ["t.starts_with(k)", "starts-with"],
    ["t.hasPrefix(k)", "starts-with"],
    ["t.hasSuffix(k)", "ends-with"],
    ["t.strip()", "trim"],
    ["t.substring(0, 1)", "slice"],
    ["t.includes(k)", "contains"],
    ["t.toNumber()", ["parse-int", "parse-float"]],
    ["t.toInt()", "parse-int"],
    ["t.encodeURIComponent()", "url-encode"],
    ["n.toString()", "show"],
    ["n.to-string()", "show"],
    ["n.toFloat()", "to-float"],
    ["f.toInt()", "to-int"],
    ["xs.append(3)", "push"],
    ["xs.unshift(3)", "prepend"],
    ["xs.extend([3])", "concat"],
    ["xs.reduce(0, $1 + $2)", "fold"],
    ["xs.includes(1)", "contains"],
    ["xs.first", "head"],
    ["xs.distinct()", "unique"],
    ["xs.count", "length"],
    ["xs.size", "length"],
    ["xs.sortBy($1)", "sort-by"],
    ["m.set(k, 1)", "insert"],
    ["m.put(k, 1)", "insert"],
    ["m.includes(k)", "has"],
    ["m.delete(k)", "remove"],
    ["m.len", "size"],
    ["s.includes(1)", "has"],
    ["s.toArray()", "to-list"],
    ["s.intersection(s)", "intersect"],
    ["o.isSome", "is-some"],
    ["o.isPresent", "is-some"],
    ["o.unwrapOr(0)", "get-or"],
    ["o.andThen(Some($1))", "flat-map"],
    ["r.unwrapErr()", "get-err"],
  ])("%s", (read, meant) => {
    const names = [meant].flat();
    const hint = `did you mean ${names.map((name) => `".${name}"`).join(" or ")}?`;
    expect(reportsOf(reading(read))).toEqual([
      [expect.stringMatching(/^E0108|E0801$/), hint, names],
    ]);
  });

  it.each([
    ["xs.any($1 > 1)", 'write ".find(…).is-some"'],
    ["xs.some($1 > 1)", 'write ".find(…).is-some"'],
    ["xs.every($1 > 1)", 'write ".find(!(…)).is-none"'],
    ["xs.take(1)", 'write ".slice(0, n)"'],
    ["xs.skip(1)", 'write ".slice(n)"'],
    ["o.unwrap()", 'did you mean ".get-or(…)"?'],
  ])("says what to write for %s, which no one name replaces", (read, hint) => {
    expect(reportsOf(reading(read))).toEqual([["E0801", hint]]);
  });

  it("offers only what the receiver has", () => {
    expect(reportsOf(reading("n.any($1)"))).toEqual([["E0801", ""]]);
    expect(reportsOf(reading("xs.set(0, 1)"))).toEqual([["E0801", ""]]);
  });
});

describe("a member misspelt", () => {
  it.each([
    ["xs.lenght", "length"],
    ["xs.fitler($1 > 1)", "filter"],
    ["t.uper", "upper"],
    ["u.nmae", "name"],
    ["u.created-at", "createdAt"],
    ["u.Name", "name"],
  ])("%s", (read, meant) => {
    expect(reportsOf(reading(read))).toEqual([
      [expect.stringMatching(/^E0108|E0801$/), `did you mean ".${meant}"?`, [meant]],
    ]);
  });

  it.each([
    "u.age",
    "xs.sum",
    "xs.filter($1 > 1).tally()",
    "t.is-some",
  ])("offers nothing for %s, which is near nothing", (read) => {
    const [report, ...rest] = reportsOf(reading(read));
    expect(rest).toEqual([]);
    expect(report?.slice(1)).toEqual([""]);
  });

  it("offers no other name of one letter, which is as far from any", () => {
    const src = withRoot("text(p.z.show)", "slot p : {x: Int, y: Int} = {x: 1, y: 2}");
    expect(reportsOf(src)).toEqual([["E0108", ""]]);
  });

  it("offers what a union has", () => {
    const src = (read: string) =>
      withRoot(`text(stage.${read}.show)`, `${SLOTS}\nslot stage : Stage = Idle`);
    expect(reportsOf(src("shwo"))).toEqual([["E0108", 'did you mean ".show"?', ["show"]]]);
  });

  it("says no such method, and nothing of the `$1` in its arguments", () => {
    expect(checkSource(reading("xs.sumBy($1 + $2)")).map((e) => e.message)).toEqual([
      'There is no method ".sumBy"',
    ]);
  });
});

describe("a type another language has, by what it is called here", () => {
  it.each([
    ["String", "Text"],
    ["Boolean", "Bool"],
    ["Integer", "Int"],
    ["Double", "Float"],
    ["Number", ["Int", "Float"]],
    ["Void", "Unit"],
    ["unit", "Unit"],
    ["text", "Text"],
    ["DateTime", "Time"],
    ["Array(Int)", "List"],
    ["Dictionary(Text, Int)", "Map"],
    ["Maybe(Int)", "Option"],
    ["Uesr", "User"],
    ["user", "User"],
  ])("%s", (type, meant) => {
    const names = [meant].flat();
    const src = withRoot("text(t)", `${SLOTS}\ntype Row = {it: ${type}}`);
    const hint = `did you mean ${names.map((name) => `"${name}"`).join(" or ")}?`;
    expect(reportsOf(src)).toEqual([["E0117", hint, names]]);
  });

  it("offers a type parameter in scope", () => {
    const src = withRoot("text(t)", `${SLOTS}\ntype Box(Item) = {it: Itme}`);
    expect(reportsOf(src)).toEqual([["E0117", 'did you mean "Item"?', ["Item"]]]);
  });
});

describe("a tile another language has, by what it is called here", () => {
  const BUILTINS: [written: string, meant: string][] = [
    ["checkbox(bind=agree)", "check"],
    ['div(text("a"))', "box"],
    ['container(text("a"))', "box"],
    ["textfield(bind=t)", "input"],
    ["textField(bind=t)", "input"],
    ['span("a")', "text"],
    ['h1("a")', "heading"],
    ['img(src="/a")', "image"],
    ['btn(text="a")', "button"],
    ['dropdown(bind=t, options=["a"])', "select"],
    ["toggle(bind=agree)", "switch"],
    ["hr()", "divider"],
    ['dialog(text("a"))', "modal"],
    ['colum(text("a"))', "column"],
    ["text-area(bind=t)", "textarea"],
  ];
  const defs = `${SLOTS}\nslot agree : Bool = false`;

  it.each(BUILTINS)("%s, in a container", (written, meant) => {
    const hint = `did you mean "${meant}"?`;
    expect(reportsOf(withRoot(written, defs))).toEqual([["E0105", hint, [meant]]]);
  });

  it.each(BUILTINS)("%s, as the body of a tile", (written, meant) => {
    const hint = `did you mean "${meant}"?`;
    expect(reportsOf(withApp(`${defs}\ntile App = ${written}`))).toEqual([
      ["E0105", hint, [meant]],
    ]);
  });

  it("offers a builtin's call where its bare name would be a value", () => {
    const hint = 'did you mean "divider()"?';
    expect(reportsOf(withRoot("dividr", defs))).toEqual([["E0105", hint, ["divider()"]]]);
    expect(reportsOf(withRoot("when(agree, dividr)", defs))).toEqual([
      ["E0105", 'did you mean "divider"?', ["divider"]],
    ]);
  });

  it("offers the program's tile before a builtin, and alone where a route names one", () => {
    const own = `${defs}\ntile Checkbox = check(bind=agree)`;
    expect(reportsOf(withRoot("checkbox()", own))).toEqual([
      ["E0105", 'did you mean "Checkbox"?', ["Checkbox"]],
    ]);
    const src = withRoot("text(t)", own).replace('"/404" -> App', '"/404" -> Txt');
    expect(reportsOf(src)).toEqual([["E0105", ""]]);
  });

  it("still takes a declared fn's call for the value it is", () => {
    const fn = `${defs}\nfn label-of(x: Int) -> Text = x.show`;
    expect(codesOf(withRoot("label-of(n)", fn))).toEqual(["E0128"]);
  });
});

describe("a value another language has, by what it is called here", () => {
  it.each([
    ["none", "None"],
    ["nothing", "None"],
    ["idle", "Idle"],
  ])("%s", (written, meant) => {
    const src = withRoot("text(t)", `${SLOTS}\nslot stage : Stage = ${written}`);
    expect(reportsOf(src)).toEqual([["E0103", `did you mean "${meant}"?`, [meant]]]);
  });
});
