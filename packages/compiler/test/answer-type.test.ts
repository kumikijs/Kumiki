import { describe, expect, it } from "vitest";
import { checkSource, textAt } from "./helpers/diagnostics.ts";

type Effect = { cap?: string; input?: string; out: string; request?: string; more?: string };

const program = ({ cap = "http.get", input = "Text", out, request, more = "" }: Effect): string =>
  `type Note = {n: Int}
type Slug = nominal Text
type Short = Text where len-lt(9)
type Kept = Option(Note)
type Found(T) = Result(Option(T), Text)
effect load cap=${cap} in=${input} out=${out}${request ? ` map-request=${request}` : ""}
${more}
tile B = button(text="x")
tile App = column(B)
app A
    caps   = [${cap}]
    routes = {"/" -> App, "/404" -> App}
    init   = []`;

const reportsOf = (effect: Effect): string[] =>
  checkSource(program(effect)).map((e) => `${e.code} ${e.message}`);

const wrong = (declares: string, answers: string, takes: string, err: string): string =>
  `E0310 effect "load" declares its answer as ${declares}, but ${answers} — declare out=Result(${takes}, ${err})`;

describe("an HTTP effect's out= takes what its decode delivers", () => {
  const over = (decode: string) => `{url: $1, decode: ${decode}}`;

  it.each([
    ["Int", "Decoder.Text", "Text"],
    ["Note", "Decoder.Json(Int)", "Int"],
    ["Text", "Decoder.Json(Note)", "Note"],
    ["Text", "Decoder.Bytes", "Bytes"],
    ["Note", "Decoder.None", "Unit"],
    ["Option(Note)", "Decoder.Json(Note)", "Note"],
  ])("out=Result(%s, HttpError) refuses %s", (ok, decode, delivers) => {
    const answers = `http.get with ${decode.replace(/\(.*/, "")} answers ${delivers}`;
    const effect = { out: `Result(${ok}, HttpError)`, request: over(decode) };
    expect(reportsOf(effect)).toEqual([wrong(ok, answers, delivers, "HttpError")]);
    const [d] = checkSource(program(effect));
    expect(d && textAt(program(effect), d.pos).startsWith(decode)).toBe(true);
  });

  it.each([
    ["Text", "Decoder.Text"],
    ["Short", "Decoder.Text"],
    ["Bytes", "Decoder.Bytes"],
    ["Unit", "Decoder.None"],
    ["Note", "Decoder.Json(Note)"],
    ["{n: Int}", "Decoder.Json(Note)"],
    ["Slug", "Decoder.Text"],
    ["Slug", "Decoder.Json(Slug)"],
  ])("out=Result(%s, HttpError) takes %s", (ok, decode) => {
    expect(reportsOf({ out: `Result(${ok}, HttpError)`, request: over(decode) })).toEqual([]);
  });

  it("judges each request and each decoder a branch yields, once", () => {
    const refused = wrong(
      "Text",
      "http.get with Decoder.Bytes answers Bytes",
      "Bytes",
      "HttpError",
    );
    for (const request of [
      `if $1 == "" then {url: "/", decode: Decoder.Bytes} else {url: $1, decode: Decoder.Text}`,
      `{url: $1, decode: if $1 == "" then Decoder.Text else Decoder.Bytes}`,
      `let u = $1 in {url: u, decode: Decoder.Bytes}`,
      `{"url": $1, "decode": Decoder.Bytes}`,
    ]) {
      expect(reportsOf({ out: "Result(Text, HttpError)", request })).toEqual([refused]);
    }
  });

  it("leaves a decoder a name holds to run time", () => {
    const request = "let d = Decoder.Bytes in {url: $1, decode: d}";
    expect(reportsOf({ out: "Result(Int, HttpError)", request })).toEqual([]);
  });

  it("holds the decoder an emit writes, where the input is the request", () => {
    const more = `reducer go on=ui.click(B) do= emit load({url: "/a", decode: Decoder.Text})`;
    const input = "{url: Text, decode: Decoder}";
    expect(reportsOf({ input, out: "Result(Int, HttpError)", more })).toEqual([
      wrong("Int", "http.get with Decoder.Text answers Text", "Text", "HttpError"),
    ]);
    expect(reportsOf({ input, out: "Result(Text, HttpError)", more })).toEqual([]);
  });
});

describe("a type reported for what it is", () => {
  const cap = "storage.read";

  it.each([
    ["Decoder.Json(Notte)", 'E0117 Reference to undefined type "Notte" — did you mean "Note"?'],
    [
      "Decoder.Json(List(Notte))",
      'E0117 Reference to undefined type "Notte" — did you mean "Note"?',
    ],
    ["Decoder.Json(List(Note, Int))", 'E0210 Type "List" expects 1 type argument(s) but got 2'],
    [
      "Decoder.Json(List(Decoder))",
      "E0204 A Decoder cannot be decoded from JSON — it is an opaque handle",
    ],
  ])("in %s is not held to the out= too", (decode, reported) => {
    const request = `{key: $1, decode: ${decode}}`;
    expect(reportsOf({ cap, out: "Result(Option(Text), Text)", request })).toEqual([reported]);
  });

  it("keeps the report of a bound that does not fit where it is applied", () => {
    const low = "type Low(T) = T where between(0.5, 9)";
    const go = `reducer go on=ui.click(B) do= emit load({key: "a", decode: Decoder.Json(Int)})`;
    const point =
      'E0201 Expected Int but got Float: argument 1 of refinement "between" is 0.5, written with a point, but Low(Int) applies it over Int';
    const request = "{key: $1, decode: Decoder.Json(Low(Int))}";
    const written = { cap, out: "Result(Option(Int), Text)", request, more: low };
    expect(reportsOf(written)).toEqual([point]);
    const input = "{key: Text, decode: Decoder}";
    const declared = { cap, input, out: "Result(Option(Low(Int)), Text)" };
    const source = program({ ...declared, more: "" }).replace(
      "effect load",
      `${low}\n${go}\neffect load`,
    );
    expect(checkSource(source).map((e) => `${e.code} ${e.message}`)).toEqual([point]);
  });

  it("in the out= is not held to the request too", () => {
    const request = "{key: $1, decode: Decoder.Json(Note)}";
    expect(reportsOf({ cap, out: "Result(List(Notte), Text)", request })).toEqual([
      'E0117 Reference to undefined type "Notte" — did you mean "Note"?',
    ]);
  });
});

describe("a read by key answers an Option", () => {
  const READS: Array<[string, string]> = [
    ["storage.read", ""],
    ["session.read", ""],
    ["indexed.read", 'store: "s", '],
  ];

  it.each(READS)("%s, with or without a decode", (cap, store) => {
    const refused = [
      wrong(
        "Note",
        `${cap} answers an Option, None when nothing is stored under the key`,
        "Option(Note)",
        "Text",
      ),
    ];
    for (const decode of ["", ", decode: Decoder.Json(Note)"]) {
      const request = `{${store}key: $1${decode}}`;
      expect(reportsOf({ cap, out: "Result(Note, Text)", request })).toEqual(refused);
      expect(reportsOf({ cap, out: "Result(Option(Note), Text)", request })).toEqual([]);
      expect(reportsOf({ cap, out: "Result(Kept, Text)", request })).toEqual([]);
      expect(reportsOf({ cap, out: "Found(Note)", request })).toEqual([]);
    }
    const input = store ? "{store: Text, key: Text}" : "{key: Text}";
    expect(reportsOf({ cap, input, out: "Result(Note, Text)" })).toEqual(refused);
    expect(reportsOf({ cap, input, out: "Result(Option(Note), Text)" })).toEqual([]);
  });

  it.each(READS)("%s, naming the out= its decode is taken by", (cap, store) => {
    const request = (decode: string) => `{${store}key: $1, decode: ${decode}}`;
    const refused = (takes: string) =>
      wrong(
        "Text",
        `${cap} answers an Option, None when nothing is stored under the key`,
        takes,
        "Text",
      );
    for (const decode of [
      "Decoder.Json(Note)",
      `if $1 == "" then Decoder.Json(Note) else Decoder.None`,
    ]) {
      expect(reportsOf({ cap, out: "Result(Text, Text)", request: request(decode) })).toEqual([
        refused("Option(Note)"),
      ]);
    }
    const branches = `if $1 == "" then {${store}key: "a"} else ${request("Decoder.Json(Note)")}`;
    expect(reportsOf({ cap, out: "Result(Text, Text)", request: branches })).toEqual([
      refused("Option(Note)"),
    ]);
    const held = `let d = Decoder.Json(Note) in ${request("d")}`;
    expect(reportsOf({ cap, out: "Result(Text, Text)", request: held })).toEqual([
      refused("Option(Text)"),
    ]);
  });

  it("is reported at the declaration alone, not at each emit", () => {
    const more = `reducer go on=ui.click(B) do= emit load({key: "a", decode: Decoder.Text})`;
    const input = "{key: Text, decode: Decoder}";
    const effect = { cap: "storage.read", input, out: "Result(Int, Text)", more };
    expect(checkSource(program(effect)).map((e) => [e.code, e.pos.line])).toEqual([["E0310", 6]]);
  });

  it("holds what is in the Option to the decode", () => {
    expect(
      reportsOf({
        cap: "storage.read",
        out: "Result(Option(Int), Text)",
        request: "{key: $1, decode: Decoder.Json(Note)}",
      }),
    ).toEqual([
      wrong(
        "Option(Int)",
        "storage.read with Decoder.Json answers Option(Note)",
        "Option(Note)",
        "Text",
      ),
    ]);
  });
});

describe("what the other built-in handlers answer", () => {
  it("a query answers a List", () => {
    const request = `{store: "s", index: None}`;
    expect(reportsOf({ cap: "indexed.read", out: "Result(Option(Note), Text)", request })).toEqual([
      wrong(
        "Option(Note)",
        "indexed.read answers a List of the records it reads",
        "List(Note)",
        "Text",
      ),
    ]);
    expect(reportsOf({ cap: "indexed.read", out: "Result(List(Note), Text)", request })).toEqual(
      [],
    );
  });

  it("an indexed.read that may name its key at run time is held to neither answer", () => {
    const more = 'slot field : Text = "key"';
    const cap = "indexed.read";
    for (const out of ["Result(Option(Note), Text)", "Result(List(Note), Text)"]) {
      const request = `{"store": "s", field: $1}`;
      expect(reportsOf({ cap, out, request, more })).toEqual([]);
    }
    const request = `{"store": "s", "key": $1, field: $1}`;
    expect(reportsOf({ cap, out: "Result(List(Note), Text)", request, more })).toEqual([
      wrong(
        "List(Note)",
        "indexed.read answers an Option, None when nothing is stored under the key",
        "Option(List(Note))",
        "Text",
      ),
    ]);
  });

  it.each([
    ["storage.write", `{key: "k", value: $1}`],
    ["session.write", `{key: "k", value: $1}`],
    ["indexed.write", `{store: "s", key: "k", value: $1}`],
    ["indexed.delete", `{store: "s", key: $1}`],
  ])("%s answers Unit", (cap, request) => {
    expect(reportsOf({ cap, out: "Result(Text, Text)", request })).toEqual([
      wrong("Text", `${cap} answers Unit`, "Unit", "Text"),
    ]);
    expect(reportsOf({ cap, out: "Result(Unit, Text)", request })).toEqual([]);
    expect(reportsOf({ cap, out: "Unit", request })).toEqual([]);
  });
});

describe("an opaque handle in an out= (E0204)", () => {
  it.each([
    ["storage.read", "Result(Option(EffectId), Text)", "{key: $1}", "An EffectId cannot"],
    [
      "indexed.read",
      "Result(List({id: EffectId}), Text)",
      `{store: "s", index: None}`,
      "An EffectId cannot",
    ],
    ["http.post", "Result(List(Decoder), HttpError)", "{url: $1}", "A Decoder cannot"],
  ])("is refused on %s", (cap, out, request, what) => {
    expect(reportsOf({ cap, out, request })).toEqual([
      `E0204 ${what} be decoded from JSON — it is an opaque handle`,
    ]);
  });
});

it("a capability only a host provides is held to no answer", () => {
  const source = program({ cap: "crypto.hash", out: "Result(EffectId, Text)" });
  expect(checkSource(source, { capabilities: ["crypto.hash"] })).toEqual([]);
});

describe("the capabilities of the page", () => {
  const FAILS = "{message: Text}";
  const UNIT = "Unit";
  const POSITION = "{latitude: Float, longitude: Float, accuracy: Float}";
  const MOVE = "{path: $1}";
  const TOAST = '{kind: "info", text: $1}';

  it.each([
    ["clipboard.write", "clipboard.write answers Unit", UNIT, undefined],
    ["file.save", "file.save answers Unit", UNIT, '{name: "a.txt", text: $1}'],
    ["nav.push", "nav.push answers Unit", UNIT, MOVE],
    ["nav.replace", "nav.replace answers Unit", UNIT, MOVE],
    ["nav.back", "nav.back answers Unit", UNIT, undefined],
    ["log.write", "log.write answers Unit", UNIT, undefined],
    ["notification.show", "notification.show answers Unit", UNIT, TOAST],
    ["geo.read", "geo.read answers a position", POSITION, "{}"],
  ])("%s answers what the runtime gives", (cap, answers, takes, request) => {
    const effect = (ok: string): Effect => ({
      cap,
      out: `Result(${ok}, ${FAILS})`,
      ...(request ? { request } : {}),
    });
    expect(reportsOf(effect(takes))).toEqual([]);
    expect(reportsOf(effect("Text"))).toEqual([wrong("Text", answers, takes, FAILS)]);
  });

  it("keeps the error a capability whose handler never fails is declared with", () => {
    expect(reportsOf({ cap: "log.write", out: "Result(Int, Text)" })).toEqual([
      wrong("Int", "log.write answers Unit", UNIT, "Text"),
    ]);
  });
});
