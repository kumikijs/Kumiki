import { describe, expect, it } from "vitest";
import { pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const DEFS = `type NoteId = nominal Text
type Keyed  = {key: Text}
type Named  = {name: Text}
type Page   = {url: Url, query: Map(Text, Int)}
type Wild   = {url: Int}
fn page(u: Text) -> Page = {url: u, query: {}}
fn named(n: Text) -> Named = {name: n}
fn texts(u: Text) -> Map(Text, Text) = {"url": u}
fn counts(n: Text) -> Map(Text, Int) = {"url": 1}
`;

const HTTP = ["http.get", "http.post", "http.put", "http.patch", "http.delete"];

const answerOf = (cap: string, clauses: string) => {
  if (!cap.endsWith(".read")) return "Unit";
  return cap === "indexed.read" && !clauses.includes("key:") ? "List(Text)" : "Option(Text)";
};

const diagnosticsOf = (cap: string, clauses: string) => {
  const out = `Result(${answerOf(cap, clauses)}, ${cap.startsWith("http.") ? "HttpError" : "Text"})`;
  return pointedDiagnosticsOf(
    withApp(`${DEFS}effect run cap=${cap} out=${out} ${clauses}\ntile App = text("x")`, {
      caps: cap,
    }),
  );
};

/** What the one E0309 of `clauses` on `cap` says after the effect's name, and where. */
const incompleteOf = (cap: string, clauses: string) => {
  const [found, ...rest] = diagnosticsOf(cap, clauses);
  expect(rest).toEqual([]);
  expect(found?.code).toBe("E0309");
  const head = `effect "run" with cap=${cap} makes an incomplete request: `;
  expect(found?.message.slice(0, head.length)).toBe(head);
  return { why: found?.message.slice(head.length), text: found?.text };
};

const mismatch = (declared: string, actual: string, text: string) => ({
  code: "E0201",
  message: `Expected ${declared} but got ${actual}`,
  text,
});

describe("a request with a field its capability needs left out", () => {
  const NEEDS: [cap: string, request: string, fields: string][] = [
    ...HTTP.map((cap): [string, string, string] => [cap, `${cap} request`, "url: Text"]),
    ["storage.read", "storage.read request", "key: Text"],
    ["session.read", "session.read request", "key: Text"],
    ["indexed.read", "indexed.read request with no key", "store: Text"],
    ["indexed.write", "indexed.write request", "store: Text, key: T, value: T"],
    ["indexed.delete", "indexed.delete request", "store: Text, key: T"],
  ];
  const quoted = (fields: string) =>
    fields
      .split(", ")
      .map((f) => `"${f.split(":")[0]}"`)
      .join(" or ");

  it.each(NEEDS)("is E0309 on %s, for the input that is the request", (cap, request, fields) => {
    expect(incompleteOf(cap, "in=Text")).toEqual({
      why: `its input is Text, which has no field ${quoted(fields)} — the ${request} needs {${fields}}`,
      text: expect.stringMatching(/^Text$/),
    });
  });

  it.each(NEEDS)("is E0309 on %s, for what map-request builds", (cap, request, fields) => {
    expect(incompleteOf(cap, "in=Text map-request={}")).toEqual({
      why: `its map-request names no ${quoted(fields)} — the ${request} needs {${fields}}`,
      text: "{}",
    });
  });

  it.each([
    ["in=Unit", 'its input is Unit, which has no field "key"', "Unit"],
    ["in=Named", 'its input is Named, which has no field "key"', "Named"],
    ["in=Option(Keyed)", 'its input is Option(Keyed), which has no field "key"', "Option(Keyed)"],
    ["in=Text map-request=$1", 'its map-request is Text, which has no field "key"', "$1"],
    [
      "in=Text map-request=named($1)",
      'its map-request is Named, which has no field "key"',
      "named($1)",
    ],
    [
      "in=Text map-request=counts($1)",
      'its map-request is Map(Text, Int), which has no field "key"',
      "counts($1)",
    ],
    [
      "in=Text map-request={decode: Decoder.Text}",
      'its map-request names no "key"',
      "{decode: Decoder.Text}",
    ],
    [
      'in=Text map-request=if $1 == "" then {key: "k"} else {decode: Decoder.Text}',
      'its map-request names no "key"',
      "{decode: Decoder.Text}",
    ],
  ])("is reported where storage.read's %s is written", (clauses, why, text) => {
    const found = incompleteOf("storage.read", clauses);
    expect(found.why).toBe(`${why} — the storage.read request needs {key: Text}`);
    expect(found.text).toBe(text);
  });

  it("names only the fields that are missing", () => {
    expect(incompleteOf("indexed.write", 'in=Text map-request={store: "s", value: $1}').why).toBe(
      'its map-request names no "key" — the indexed.write request needs {store: Text, key: T, value: T}',
    );
    expect(incompleteOf("indexed.read", 'in=Text map-request={key: "k"}').why).toBe(
      'its map-request names no "store" — the indexed.read request with a key needs {store: Text, key: T}',
    );
  });

  it("leaves a field the request does not have to E0215, which names the ones it has", () => {
    expect(diagnosticsOf("http.get", "in=Text map-request={urll: $1}")).toEqual([
      {
        code: "E0215",
        message:
          'The http.get request has no field "urll" — did you mean "url"? (accepted: url, params, headers, query, decode)',
        text: "urll: $1}",
      },
    ]);
  });
});

describe("a request that has what its capability needs", () => {
  it.each([
    ["http.get", "in={url: Text}"],
    ["http.get", "in={url: Url, note: Int}"],
    ["http.get", "in=Text map-request={url: $1}"],
    ["http.get", 'in=Text map-request={"url": $1, "query": {"q": $1}}'],
    ["storage.read", "in=Keyed"],
    ["storage.read", "in=NoteId map-request={key: $1}"],
    ["session.read", 'in=Text map-request=let k = "note/" + $1 in {key: k}'],
    ["indexed.read", 'in=Unit map-request={store: "s"}'],
    ["indexed.read", 'in=Text map-request={store: "s", index: Some($1), range: None}'],
    ["indexed.read", 'in=NoteId map-request={store: "s", key: $1}'],
    ["indexed.write", 'in=Int map-request={store: "s", key: "k", value: $1}'],
    ["indexed.delete", 'in=Text map-request={store: "s", key: $1}'],
    ["indexed.read", 'in=Int map-request={store: "s", key: $1}'],
    ["indexed.write", 'in=Time map-request={store: "s", key: $1, value: {at: $1}}'],
    ["indexed.delete", 'in=Int map-request={store: "s", key: $1}'],
    ["indexed.delete", "in={store: Text, key: Int}"],
  ])("is accepted on %s, %s", (cap, clauses) => {
    expect(diagnosticsOf(cap, clauses)).toEqual([]);
  });

  it.each([
    ["a Map that may hold the field", "in=Text map-request=texts($1)"],
    ["a Map input that may hold it", "in=Map(Text, Text)"],
    ["a map literal with a computed key", 'in=Text map-request={$1.show: "/x"}'],
  ])("is left to the handler when its fields are not known: %s", (_, clauses) => {
    expect(diagnosticsOf("http.get", clauses)).toEqual([]);
  });

  it.each([
    ["in=Nope", "E0117"],
    ["in=Text map-request=nope($1)", "E0116"],
  ])("is not judged when its type resolves to nothing: %s", (clauses, code) => {
    expect(diagnosticsOf("http.get", clauses).map((d) => d.code)).toEqual([code]);
  });
});

describe("an http request with no url goes to the app's base-url", () => {
  const codesUnder = (http: string, clauses: string) =>
    pointedDiagnosticsOf(
      `slot api : Text = "/api"
effect run cap=http.post in={q: Text} out=Result(Unit, HttpError) ${clauses}
tile App = text("x")
app A caps=[http.post] routes={"/" -> App, "/404" -> App} http={${http}}`,
    ).map((d) => d.code);
  const BODY = "map-request={body: Json($1)}";

  it.each([
    'base-url: "https://api.example.com/graphql"',
    "base-url: api",
  ])("is accepted under %s", (http) => {
    expect(codesUnder(http, BODY)).toEqual([]);
    expect(codesUnder(http, "map-request=$1")).toEqual([]);
  });

  it.each(['base-url: ""', "timeout: 5000"])("is E0309 under %s, which gives it none", (http) => {
    expect(codesUnder(http, BODY)).toEqual(["E0309"]);
    expect(codesUnder(http, "map-request=$1")).toEqual(["E0309"]);
  });
});

const KEYED_TEXTS = "Map(Text, Text or List(Text))";

describe("an http request's url is a Text, and its query a map of texts", () => {
  it.each([
    ["{url: 5}", mismatch("Text", "Int", "5}")],
    ["{url: {a: 1}}", mismatch("Text", "{a: Int}", "{a: 1}}")],
    ['{url: "/x", query: "a=b"}', mismatch(KEYED_TEXTS, "Text", '"a=b"}')],
    ['{url: "/x", query: 5}', mismatch(KEYED_TEXTS, "Int", "5}")],
    ['{url: "/x", query: {"q": Some(1)}}', mismatch("Text", 'variant "Some"', "Some(1)}}")],
    ['{url: "/x", query: {"q": 1}}', mismatch("Text", "Int", "1}}")],
    ['{url: "/x", query: [1, 2]}', mismatch(KEYED_TEXTS, "List(Int)", "[1, 2]}")],
    ['{url: "/x", query: {q: "a"}}', mismatch(KEYED_TEXTS, "{q: Text}", '{q: "a"}}')],
  ])("map-request=%s is E0201 at the value", (request, error) => {
    for (const cap of HTTP) {
      expect(diagnosticsOf(cap, `in=Unit map-request=${request}`)).toEqual([error]);
    }
  });

  it("holds the input an effect with no map-request declares to them", () => {
    const why = `: with no map-request, effect "run"'s input is the http.get request`;
    expect(diagnosticsOf("http.get", "in={url: Int, query: Text}")).toEqual([
      { ...mismatch("Text", `Int${why}`, "Int, query: Text}") },
      { ...mismatch(KEYED_TEXTS, `Text${why}`, "Text}") },
    ]);
  });

  it("holds a request known by its type to them, at the expression that gives it", () => {
    const built = (field: string) =>
      `: it is the "${field}" of the http.get request effect "run"'s map-request builds`;
    expect(diagnosticsOf("http.get", "in=Text map-request=page($1)")).toEqual([
      { ...mismatch(KEYED_TEXTS, `Map(Text, Int)${built("query")}`, "page($1)") },
    ]);
    expect(diagnosticsOf("http.get", "in=Wild map-request=$1")).toEqual([
      { ...mismatch("Text", `Int${built("url")}`, "$1") },
    ]);
  });
});

describe("a stored read names its key by Text, and an indexed request its store", () => {
  it.each([
    ["storage.read", "{key: 5}", mismatch("Text", "Int", "5}")],
    ["session.read", "{key: None}", mismatch("Text", 'variant "None"', "None}")],
    ["indexed.read", "{store: 5}", mismatch("Text", "Int", "5}")],
    ["indexed.read", '{store: "s", index: "by"}', mismatch("Option(Text)", "Text", '"by"}')],
    [
      "indexed.write",
      '{store: 5, key: "k", value: 1}',
      mismatch("Text", "Int", '5, key: "k", value: 1}'),
    ],
    ["indexed.delete", '{store: 5, key: "k"}', mismatch("Text", "Int", '5, key: "k"}')],
  ])("on %s, %s is E0201 at the value", (cap, request, error) => {
    expect(diagnosticsOf(cap, `in=Unit map-request=${request}`)).toEqual([error]);
  });
});
