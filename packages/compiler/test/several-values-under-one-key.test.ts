import { describe, expect, it } from "vitest";
import { pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const DEFS = `type Tags = List(Text)
slot named : Tags = []
type Filter = {sort: Text, tags: List(Text), files: List(File)}
slot tags  : List(Text)   = []
slot from  : Option(Route) = None
fn one(s: Text) -> Map(Text, Text) = {"sort": s}
fn each(t: List(Text)) -> Map(Text, List(Text)) = {"tag": t}
fn counts(n: Int) -> Map(Text, Int) = {"n": n}
`;

const of = (def: string) =>
  pointedDiagnosticsOf(withApp(`${DEFS}${def}`, { caps: "http.post, nav.push" }));

const request = (fields: string) =>
  of(
    `effect run cap=http.post in=Filter out=Result(Unit, HttpError) map-request={url: "/x", ${fields}, decode: Decoder.None}\ntile App = text("x")`,
  );
const tile = (body: string) => of(`tile App = ${body}`);
const reducer = (body: string) =>
  of(`tile Go = button(text="Go")\ntile App = Go\nreducer go on=ui.click(Go) do= ${body}`);

const at = (text: string) => ({ asymmetricMatch: (s: unknown) => String(s).startsWith(text) });
const mismatch = (message: string, text: string) => [{ code: "E0201", message, text: at(text) }];

const GIVEN: readonly (readonly [name: string, query: string])[] = [
  ["a list beside one value", '{"sort": $1.sort, "tag": $1.tags}'],
  ["a list written out", '{"tag": ["a", "b"]}'],
  ["an empty list", '{"tag": []}'],
  ["a map of one value each", "one($1.sort)"],
  ["a map of lists", "each($1.tags)"],
  ["a list for one of two cases", '{"tag": if $1.sort == "" then $1.tags else $1.sort}'],
  ["a list a method answers", '{"tag": $1.tags.map($1 + "!")}'],
];

describe("a key with several values", () => {
  it.each(GIVEN)("is sent in a query and in a form: %s", (_, query) => {
    expect(request(`query: ${query}`)).toEqual([]);
    expect(request(`body: Form(${query})`)).toEqual([]);
  });

  it("is a list by its alias too", () => {
    expect(request('query: {"tag": named}')).toEqual([]);
    expect(reducer('emit navigate({path: "/", query: {"tag": named}})')).toEqual([]);
  });

  it("is read back from a navigation as from a route", () => {
    const refused = (value: string) =>
      of(
        `slot note : Text = ""\ntile App = text(note)\nreducer refused on=navigate.err(_, $to) do= note := ${value}`,
      );
    expect(refused('$to.query.get-or("tag", "")')).toEqual([]);
    expect(refused('$to.query-all.get-or("tag", []).join(",")')).toEqual([]);
  });

  it("is sent in a multipart body", () => {
    expect(
      request('body: Multipart({"title": TextV($1.sort), "photos": $1.files.map(FileV($1))})'),
    ).toEqual([]);
    expect(request('body: Multipart({"tag": [TextV("a"), NumberV(1)]})')).toEqual([]);
  });

  it("is in the query of a link and of a navigation", () => {
    expect(tile('link(to="/", query={"tag": tags, "q": "x"}, text="x")')).toEqual([]);
    expect(tile('link(to="/", query=route.query-all, text="x")')).toEqual([]);
    expect(reducer('emit navigate({path: "/", query: {"tag": tags, "q": "x"}})')).toEqual([]);
    expect(reducer('emit navigate({path: "/", query: route.query-all})')).toEqual([]);
  });

  it.each([
    ['query: {"tag": [1]}', "Text", "Int", "1"],
    ['query: {"tag": 1}', "Text", "Int", "1"],
    ['query: {"tag": $1.files}', "List(Text)", "List(File)", "$1.files"],
    ["query: counts(1)", "Map(Text, Text or List(Text))", "Map(Text, Int)", "counts(1)"],
    ['headers: {"x": ["a"]}', "Text", "List(Text)", '["a"]'],
    ['params: {"x": ["a"]}', "Text", "List(Text)", '["a"]'],
  ])("holds values of its type alone: %s", (fields, declared, actual, text) => {
    expect(request(fields)).toEqual(mismatch(`Expected ${declared} but got ${actual}`, text));
  });
});

describe("a body a program declares", () => {
  const body = (value: string) =>
    of(`fn b(t: List(Text)) -> HttpBody(Unit) = ${value}\ntile App = text("x")`);

  it("holds several values under one key", () => {
    expect(body('Form({"tag": t, "q": "x"})')).toEqual([]);
    expect(body('Multipart({"tag": t.map(TextV($1)), "q": TextV("x")})')).toEqual([]);
  });

  it("holds values of its type alone", () => {
    expect(body('Form({"tag": [1]})')).toEqual(mismatch("Expected Text but got Int", "1"));
    expect(body('Multipart({"tag": t})')).toEqual(
      mismatch("Expected List(FormValue) but got List(Text)", "t"),
    );
  });
});

describe("`query-all`", () => {
  it("is every value of each key", () => {
    expect(tile('column(for t in route.query-all.get-or("tag", []) text(t))')).toEqual([]);
    expect(tile('text(route.query-all.get-or("tag", ""))')[0]?.code).toBe("E0201");
  });

  const SEEN = '{path: "/", pattern: "/", params: {}, query: {"tag": "a"}, hash: None}';

  it("may be left out of a route a program writes", () => {
    expect(reducer(`from := Some(${SEEN})`)).toEqual([]);
  });

  it.each([
    ["path", '{pattern: "/", params: {}, query: {}, hash: None}'],
    ["query", '{path: "/", pattern: "/", params: {}, query-all: {}, hash: None}'],
  ])("is the only field that may: without %s", (field, route) => {
    expect(reducer(`from := Some(${route})`).map(({ code, message }) => [code, message])).toEqual([
      ["E0214", expect.stringContaining(`missing field "${field}"`)],
    ]);
  });
});
