import { describe, expect, it } from "vitest";
import { checkSource, errorsOf } from "./helpers/diagnostics.ts";

const app = (defs: string, caps = "storage.read"): string =>
  `type Session = {email: Text}
${defs}
tile B = button(text="x")
tile App = column(B)
app A
    caps   = [${caps}]
    routes = {"/" -> App, "/404" -> App}
    init   = []`;

/** A type the built-in handler of `cap` answers. */
const answerOf = (cap: string): string => (cap.endsWith(".read") ? "Option(Text)" : "Unit");

const effect = (name: string, out: string): string =>
  `effect ${name} cap=storage.read in=Unit out=${out}
    map-request={key: "session", decode: Decoder.Json(Session)}
reducer boot-${name} on=app.start do= emit ${name}()`;

const LOAD = effect("loadSession", "Result(Option(Session), Text)");

const diagnostics = (src: string) =>
  errorsOf(src).map((e) => `${e.code} ${e.pos.line} ${e.message}`);

describe("the Ok payload of a Result out=", () => {
  it("is the Ok type: a slot of another type is a mismatch, a slot of that type is not", () => {
    expect(
      diagnostics(
        app(`slot label : Text = ""
slot session : Option(Session) = None
${LOAD}
reducer raw  on=loadSession.ok($s, _) do= label := $s
reducer keep on=loadSession.ok($s, _) do= session := $s`),
      ),
    ).toEqual(["E0201 7 Expected Text but got Option(Session)"]);
  });

  it("a method call on it resolves from that type — the same pair a slot receiver gets", () => {
    expect(
      diagnostics(
        app(`slot session : Option(Session) = None
${LOAD}
reducer sessIn on=loadSession.ok($s, _) do= session := $s.get-or(None)`),
      ),
    ).toEqual([
      'E0201 6 Expected Session but got variant "None"',
      "E0201 6 Expected Option(Session) but got Session",
    ]);
  });

  it("an out= named through an alias still splits into its payloads", () => {
    expect(
      diagnostics(
        app(`type Loaded = Result(Option(Session), Text)
slot label : Text = ""
${effect("loadSession", "Loaded")}
reducer raw on=loadSession.ok($s, _) do= label := $s`),
      ),
    ).toEqual(["E0201 7 Expected Text but got Option(Session)"]);
  });
  it("an out= named through a generic alias splits into the substituted payloads", () => {
    expect(
      diagnostics(
        app(`type Loaded(T) = Result(T, Text)
slot label : Text = ""
slot session : Option(Session) = None
${effect("loadSession", "Loaded(Option(Session))")}
reducer raw  on=loadSession.ok($s, _) do= label := $s
reducer keep on=loadSession.ok($s, _) do= session := $s`),
      ),
    ).toEqual(["E0201 8 Expected Text but got Option(Session)"]);
  });
});

describe("the Err payload of a storage-family effect", () => {
  it("is Text: reading it as Text passes, reading a member Text lacks does not", () => {
    expect(
      diagnostics(
        app(`slot problem : Text = ""
slot detail : Text = ""
${LOAD}
reducer failed on=loadSession.err($e, _) do= problem := $e
reducer member on=loadSession.err($e, _) do= detail := $e.message`),
      ),
    ).toEqual(['E0108 8 Type "Text" has no member ".message"']);
  });

  it("a slot of another type is a mismatch", () => {
    expect(
      diagnostics(
        app(`slot n : Int = 0
${LOAD}
reducer failed on=loadSession.err($e, _) do= n := $e`),
      ),
    ).toEqual(["E0201 6 Expected Int but got Text"]);
  });

  it.each([
    ["session.read", `map-request={key: "k"}`],
    ["indexed.read", `map-request={store: "s", key: "k"}`],
    ["indexed.write", `map-request={store: "s", key: "k", value: "v"}`],
    ["indexed.delete", `map-request={store: "s", key: "k"}`],
    ["storage.write", `map-request={key: "k", value: "v"}`],
    ["session.write", `map-request={key: "k", value: "v"}`],
  ])("holds for cap=%s", (cap, mapRequest) => {
    const src = `type Session = {email: Text}
slot n : Int = 0
effect run cap=${cap} in=Unit out=Result(${answerOf(cap)}, Text)
    ${mapRequest}
reducer boot   on=app.start        do= emit run()
reducer failed on=run.err($e, _)   do= n := $e
tile App = column(text("x"))
app A
    caps   = [${cap}]
    routes = {"/" -> App, "/404" -> App}
    init   = []`;
    expect(diagnostics(src)).toEqual(["E0201 6 Expected Int but got Text"]);
  });
});

describe("a storage-family effect that declares an E other than Text", () => {
  it("is E0306, and $e is the Text that arrives rather than the declared record", () => {
    expect(
      diagnostics(
        app(`slot problem : Text = ""
slot raw : Text = ""
${effect("loadSession", "Result(Option(Session), {message: Text})")}
reducer failed on=loadSession.err($e, _) do= problem := $e.message
reducer kept   on=loadSession.err($e, _) do= raw := $e`),
      ),
    ).toEqual([
      'E0306 4 effect "loadSession" with cap=storage.read declares its error as {message: Text}, but storage.read delivers a failure as its message, a Text — declare out=Result(Option(Session), Text)',
      'E0108 7 Type "Text" has no member ".message"',
    ]);
  });

  it("is E0306 for an Int E, and storing $e into an Int slot is still a mismatch", () => {
    expect(
      diagnostics(
        app(`slot n : Int = 0
${effect("loadSession", "Result(Option(Session), Int)")}
reducer failed on=loadSession.err($e, _) do= n := $e`),
      ),
    ).toEqual([
      'E0306 3 effect "loadSession" with cap=storage.read declares its error as Int, but storage.read delivers a failure as its message, a Text — declare out=Result(Option(Session), Text)',
      "E0201 6 Expected Int but got Text",
    ]);
  });

  it("an E or a whole out= that names Text through an alias is Text, and an E that does not is reported", () => {
    expect(
      diagnostics(
        app(`type Message = Text
type Code = Int
type Loaded = Result(Option(Session), Text)
slot n : Int = 0
${effect("viaE", "Result(Option(Session), Message)")}
${effect("viaOut", "Loaded")}
${effect("wrong", "Result(Option(Session), Code)")}
reducer a on=viaE.err($e, _)   do= n := $e
reducer b on=viaOut.err($e, _) do= n := $e`),
      ),
    ).toEqual([
      'E0306 12 effect "wrong" with cap=storage.read declares its error as Code, but storage.read delivers a failure as its message, a Text — declare out=Result(Option(Session), Text)',
      "E0201 15 Expected Int but got Text",
      "E0201 16 Expected Int but got Text",
    ]);
  });

  it.each([
    ["storage.write", `{key: "k", value: "v"}`],
    ["session.read", `{key: "k"}`],
    ["session.write", `{key: "k", value: "v"}`],
    ["indexed.read", `{store: "s", key: "k"}`],
    ["indexed.write", `{store: "s", key: "k", value: "v"}`],
    ["indexed.delete", `{store: "s", key: "k"}`],
  ])("holds for cap=%s", (cap, request) => {
    const src = `effect run cap=${cap} in=Unit out=Result(${answerOf(cap)}, Int) map-request=${request}
reducer boot on=app.start do= emit run()
tile App = column(text("x"))
app A
    caps   = [${cap}]
    routes = {"/" -> App, "/404" -> App}
    init   = []`;
    expect(diagnostics(src)).toEqual([
      `E0306 1 effect "run" with cap=${cap} declares its error as Int, but ${cap} delivers a failure as its message, a Text — declare out=Result(${answerOf(cap)}, Text)`,
    ]);
  });

  it("an HTTP effect's E and a storage effect whose out= is not a Result are not this check's", () => {
    const src = `effect load cap=http.get in=Unit out=Result(Text, HttpError)
    map-request={url: "/x", decode: Decoder.Text}
effect peek cap=storage.read in=Unit out=Option(Text)
    map-request={key: "k", decode: Decoder.Text}
effect bad cap=storage.read in=Unit out=Result(Option(Text), Int)
    map-request={key: "k", decode: Decoder.Text}
reducer boot on=app.start do= emit load()
tile App = column(text("x"))
app A
    caps   = [http.get, storage.read]
    routes = {"/" -> App, "/404" -> App}
    init   = []`;
    expect(diagnostics(src).map((d) => d.split(" ").slice(0, 2).join(" "))).toEqual(["E0306 5"]);
  });
});

describe("the Err payload of an effect whose failure value the runtime does not fix", () => {
  it("an HTTP effect's $e reads as the HttpError record it is", () => {
    const src = `slot problem : Text = ""
effect load cap=http.get in=Unit out=Result(Text, HttpError)
    map-request={url: "/x", decode: Decoder.Text}
reducer boot   on=app.start       do= emit load()
reducer failed on=load.err($e, _) do= problem := $e.message
tile App = column(text("x"))
app A
    caps   = [http.get]
    routes = {"/" -> App, "/404" -> App}
    init   = []`;
    expect(diagnostics(src)).toEqual([]);
  });
});

describe("the second bind is the input the effect was emitted with", () => {
  const noteApp = (reducers: string): string =>
    app(
      `type NoteId = nominal Text
type Note   = {id: NoteId, size: Int}
type Stored = Note
slot notes : Map(NoteId, Note) = {}
slot n     : Int  = 0
slot label : Text = ""
effect save   cap=storage.write in=Stored out=Result(Unit, Text) policy=latest-per-key($1.id) map-request={key: "n", value: $1}
effect remove cap=storage.write in=NoteId out=Result(Unit, Text) map-request={key: $1.show, value: 0}
reducer go on=ui.click(B) do= emit save({id: "a", size: 20}); emit remove("a")
${reducers}`,
      "storage.write",
    );

  it.each([
    ["save.ok(_, $k)", "n := $k.size", []],
    ["save.err($e, $k)", "n := $k.size", []],
    ["save.ok(_, $k)", "if notes.has($k.id) then n := 1", []],
    ["remove.ok(_, $id)", "if notes.has($id) then n := 1", []],
    [
      "save.ok(_, $k)",
      "label := $k.idd",
      ['E0108 Record type has no field or method ".idd" — did you mean ".id"?'],
    ],
    ["save.ok(_, $k)", "n := $k", ["E0201 Expected Int but got Stored"]],
    ["save.err(_, $k)", "if notes.has($k) then n := 1", ["E0201 Expected NoteId but got Stored"]],
  ])("on=%s do= %s", (trigger, body, reports) => {
    expect(
      checkSource(noteApp(`reducer done on=${trigger} do= ${body}`)).map(
        (e) => `${e.code} ${e.message}`,
      ),
    ).toEqual(reports);
  });
});

describe("the binds of a standard effect", () => {
  const CAPS = "nav.push, nav.replace, nav.back, notification.show, log.write";

  const typeReports = (trigger: string, body: string): string[] =>
    checkSource(
      app(
        `slot n : Int = 0
slot s : Text = ""
slot late : Option(Duration) = None
reducer yes on=ui.click(B) do= n := 1
reducer done on=${trigger} do= ${body}`,
        CAPS,
      ),
    ).map((e) => `${e.code} ${e.message}`);

  it.each([
    "navigate",
    "navigate-replace",
    "navigate-back",
    "scroll-to",
    "toast",
    "confirm",
    "log",
  ])("%s answers Unit, and fails with a record of its message", (name) => {
    expect(typeReports(`${name}.ok($r, _)`, "s := $r")).toEqual([
      "E0201 Expected Text but got Unit",
    ]);
    expect(typeReports(`${name}.err($e, _)`, "s := $e.message")).toEqual([]);
    expect(typeReports(`${name}.err($e, _)`, "s := $e")).toEqual([
      "E0201 Expected Text but got {message: Text}",
    ]);
    expect(typeReports(`${name}.err($e, _)`, "s := $e.status.show")).toEqual([
      'E0108 Record type has no field or method ".status"',
    ]);
  });

  it("an operand its answer cannot be is refused", () => {
    expect(typeReports("log.ok($r)", "n := $r + 1")).toEqual([
      'E0201 Operator "+" expects a number but got Unit',
    ]);
  });

  it.each([
    ["navigate.ok(_, $in)", "s := $in.path"],
    ["navigate.ok(_, $in)", 's := $in.params.get-or("id", "")'],
    ["navigate-replace.err(_, $in)", "if $in.external then n := 1"],
    ["scroll-to.ok(_, $in)", "n := $in.x + $in.y"],
    ["toast.err(_, $in)", "s := $in.kind + $in.text"],
    ["toast.ok(_, $in)", "late := $in.duration"],
    ["confirm.ok(_, $in)", "s := $in.title + $in.message + $in.onYes"],
    ["log.ok(_, $in)", 's := $in.data.get-or("id", "")'],
  ])("on=%s do= %s reads the input its in= declares", (trigger, body) => {
    expect(typeReports(trigger, body)).toEqual([]);
  });

  it.each([
    ["navigate.ok(_, $in)", "n := $in.path", "E0201 Expected Int but got Text"],
    ["scroll-to.ok(_, $in)", "s := $in.x", "E0201 Expected Text but got Int"],
    [
      "toast.ok(_, $in)",
      "s := $in.txet",
      'E0108 Record type has no field or method ".txet" — did you mean ".text"?',
    ],
    ["navigate-back.ok(_, $in)", "s := $in", "E0201 Expected Text but got Unit"],
    ["confirm.ok(_, $in)", "n := $in.onYes", "E0201 Expected Int but got Text"],
  ])("on=%s do= %s is refused", (trigger, body, report) => {
    expect(typeReports(trigger, body)).toEqual([report]);
  });

  it("a test's key may leave out the fields an emit may", () => {
    const src = `${app(
      `slot s : Text = ""
reducer done on=toast.ok(_, $in) do= s := $in.text`,
      "notification.show",
    )}

test t =
    reducer-test done
        given  = {slots: {s: ""}, event: {type: toast.ok, value: (), key: KEY}}
        expect = {slots: {s: "x"}, effects: []}
`;
    const reports = (key: string) => checkSource(src.replace("KEY", key)).map((e) => e.code);
    expect(reports('{kind: "info", text: "x"}')).toEqual([]);
    expect(reports('{kind: "info"}')).toEqual(["E0214"]);
  });

  it("a property test's key leaves out only what every reader it runs may go without", () => {
    const src = `${app(
      `slot s : Text = ""
slot u : Text = ""
effect ping cap=notification.show in={kind: Text, text: Text, duration: Option(Duration)} out=Result(Unit, Text)
reducer a on=ping.ok(_, $in)  do= match $in.duration with | Some(_) -> s := "some" | None -> s := "none"
reducer b on=toast.ok(_, $in) do= u := $in.text`,
      "notification.show",
    )}

test t =
    property-test
        for-all   = {k: Int}
        given     = {slots: {u: k.show}, event: {value: (), key: {kind: "a", text: "b"}}}
        invariant = INVARIANT
`;
    const reports = (invariant: string) =>
      checkSource(src.replace("INVARIANT", invariant)).map((e) => e.code);
    const [ofPing, ofToast] = ['run-reducer(a).slots.s == "none"', 'run-reducer(b).slots.u == "b"'];
    expect(reports(`${ofPing} && ${ofToast}`)).toEqual(["E0214"]);
    expect(reports(`${ofToast} && ${ofPing}`)).toEqual(["E0214"]);
    expect(reports(ofToast)).toEqual([]);
  });

  it.each([
    ["toast: ok(1)", "E0201 Expected Unit but got Int"],
    ['toast: err("no banner")', "E0201 Expected {message: Text} but got Text"],
  ])("a mock of one, {%s}, is held to them", (mock, report) => {
    const src = `${app(
      `slot s : Text = ""
reducer go   on=ui.click(B)       do= emit toast({kind: "info", text: "x"})
reducer done on=toast.err($e, _)  do= s := $e.message`,
      "notification.show",
    )}

test t =
    reducer-test go
        given  = {slots: {s: ""}, event: {type: ui.click, target: B}, mocks: {${mock}}}
        expect = {effects: []}
`;
    expect(checkSource(src).map((e) => `${e.code} ${e.message}`)).toEqual([report]);
  });
});

describe("what stays undecided", () => {
  it("an out= whose type is undecidable leaves its bind undecided", () => {
    const errs = diagnostics(
      app(`slot label : Text = ""
${effect("loadMissing", "Missing")}
${LOAD}
reducer a on=loadMissing.ok($m, _) do= label := $m
reducer b on=loadSession.ok($s, _) do= label := $s`),
    ).filter((d) => d.startsWith("E0201"));
    expect(errs).toEqual(["E0201 10 Expected Text but got Option(Session)"]);
  });

  it.each([
    ["a field of it", "n := $k.x", ""],
    ["the whole of it", "n := $k", ""],
    ["what a test writes for it", "n := 1", 'event: {type: load.ok, value: "x", key: 5}'],
  ])("an in= whose type is undefined is reported alone, not at %s", (_, body, event) => {
    const src = `slot n : Int = 0
effect load cap=storage.read in=Missing out=Result(Option(Text), Text) map-request={key: "k", decode: Decoder.Text}
reducer done on=load.ok(_, $k) do= ${body}`;
    const test = `
test t =
    reducer-test done
        given  = {${event}}
        expect = {slots: {n: 1}, effects: []}
`;
    expect(checkSource(app(src) + (event === "" ? "" : test)).map((e) => e.code)).toEqual([
      "E0117",
    ]);
  });

  it("a Result out= of the wrong arity is reported once, and its bind stays undecided", () => {
    expect(
      diagnostics(
        app(`slot session : Option(Session) = None
${effect("loadSession", "Result(Option(Session))")}
reducer keep on=loadSession.ok($s, _) do= session := $s`),
      ),
    ).toEqual(['E0210 3 Type "Result" expects 2 type argument(s) but got 1']);
  });
});
