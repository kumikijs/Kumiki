import type { EffectSpec } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { codesOf, messagesOf, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { loadApp, loweredOf, testResultsOf } from "./helpers/module.ts";

type Parts = {
  cap?: string;
  out?: string;
  input?: string;
  request?: string;
  trigger?: string;
  body?: string;
  more?: string;
};

const program = ({
  cap = "http.get",
  out = "Stream(Chunk, HttpError)",
  input = "Text",
  request = '{url: "/api/chat", query: {"q": $1}, decode: Decoder.Json(Chunk)}',
  trigger = "chat.item($c, _)",
  body = "answer := answer + $c.text",
  more = "",
}: Parts = {}): string => `
type Chunk = {text: Text}
slot answer : Text = ""
effect chat cap=${cap} in=${input} out=${out}
            map-request=${request}
reducer ask on=ui.click(Ask) do= emit chat("hi")
reducer part on=${trigger} do= ${body}
tile Ask = button(text="Ask")
app Chat caps=[${cap}] routes={"/" -> Ask} init=[]
${more}
`;

describe("out=Stream(T, E)", () => {
  it("is taken by .item, and by .ok and .err once it ends", () => {
    const more = `
slot done : Bool = false
slot why : Text = ""
reducer ended on=chat.ok($nothing, $q) do=
  done := $nothing == ()
  answer := $q
reducer lost on=chat.err($e, _) do= why := $e.message`;
    expect(messagesOf(program({ more }))).toEqual([]);
  });

  it("gives .item the type of an item, and the input", () => {
    expect(pointedDiagnosticsOf(program({ body: "answer := $c" }))).toMatchObject([
      { code: "E0201", message: expect.stringContaining("Chunk") },
    ]);
    const typed = {
      trigger: "chat.item(_, $q)",
      body: "count := $q",
      more: "slot count : Int = 0",
    };
    expect(pointedDiagnosticsOf(program(typed))).toMatchObject([
      { code: "E0201", message: expect.stringContaining("Text") },
    ]);
  });

  it("marks the effect, and the reducer of an item, in the app it builds", async () => {
    type Built = {
      effects: Record<string, EffectSpec>;
      reducers: { name: string; event: unknown }[];
    };
    const { effects, reducers } = await loadApp<Built>(program(), "stream");
    expect(effects.chat?.stream).toBe(true);
    expect(reducers.find((r) => r.name === "part")?.event).toEqual({
      kind: "effect",
      effect: "chat",
      outcome: "item",
    });
  });

  it("routes a failure by its status as another effect's", () => {
    const more = 'reducer sign-in on=app.http-401 do= answer := ""';
    const source = program({ more }).replace("routes=", "http={on-401: sign-in} routes=");
    expect(messagesOf(source)).toEqual([]);
    expect(loweredOf(source)).toContain("httpError: true");
  });

  it("holds an item to the decoder", () => {
    const request = '{url: "/api/chat", query: {"q": $1}, decode: Decoder.Text}';
    expect(messagesOf(program({ request }))).toEqual([
      expect.stringMatching(
        /http\.get with Decoder\.Text answers Text — declare out=Stream\(Text, HttpError\)$/,
      ),
    ]);
  });

  it("asks for the decoder a request with none lacks", () => {
    const request = '{url: "/api/chat", query: {"q": $1}}';
    expect(messagesOf(program({ request }))).toEqual([
      expect.stringContaining("add decode: Decoder.Json(Chunk) to the request"),
    ]);
  });
});

describe("Decoder.Event", () => {
  const events = (more: Parts = {}): string =>
    program({
      out: "Stream(ServerEvent(Chunk), HttpError)",
      request: '{url: "/api/chat", query: {"q": $1}, decode: Decoder.Event(Decoder.Json(Chunk))}',
      body: 'answer := if $c.event == "added" then $c.data.text else $c.id',
      ...more,
    });

  it("reads the name and the id of a server-sent event beside its data", () => {
    expect(messagesOf(events())).toEqual([]);
    expect(loweredOf(events())).toMatch(/"decode": \{ event: /);
  });

  it("is what a request with no decoder is asked for", () => {
    const request = '{url: "/api/chat", query: {"q": $1}}';
    expect(messagesOf(events({ request }))).toEqual([
      expect.stringContaining("add decode: Decoder.Event(Decoder.Json(Chunk)) to the request"),
    ]);
  });

  it.each([
    [
      "an effect that answers once",
      "Result(ServerEvent(Text), HttpError)",
      "Decoder.Event(Decoder.Text)",
    ],
    [
      "another event",
      "Stream(ServerEvent(Text), HttpError)",
      "Decoder.Event(Decoder.Event(Decoder.Text))",
    ],
  ])("is refused in %s", (_, out, decode) => {
    const source = program({
      out,
      request: `{url: "/api/chat", query: {"q": $1}, decode: ${decode}}`,
      trigger: "ui.click(Ask)",
      body: "()",
    });
    expect(pointedDiagnosticsOf(source)).toMatchObject([
      { code: "E0201", text: expect.stringMatching(/^Decoder\.Event/) },
    ]);
  });

  it.each([
    "Decoder.Response(Decoder.Json(Chunk))",
    "Decoder.None",
  ])("is the one decoder of a stream that holds more than the body: not %s", (decode) => {
    const request = `{url: "/api/chat", query: {"q": $1}, decode: ${decode}}`;
    expect(codesOf(program({ request }))).toContain("E0201");
  });
});

describe("an effect that is no stream", () => {
  const once = "Result(Chunk, HttpError)";

  it("has no .item", () => {
    expect(pointedDiagnosticsOf(program({ out: once }))).toMatchObject([
      {
        code: "E0108",
        message:
          'Effect "chat" has no items: it answers once, through chat.ok or chat.err. An effect that answers many times declares out=Stream(T, E)',
      },
    ]);
  });

  it("has none in a test either", () => {
    const more = `
test takes-a-part =
    reducer-test part
        given  = {event: {type: chat.item, value: {text: "Hi"}}}
        expect = {slots: {answer: "Hi"}}`;
    expect(codesOf(program({ out: once, more }))).toEqual(["E0108", "E0108"]);
  });

  it("is a standard effect", () => {
    const source = program({ trigger: "toast.item(_, _)", body: "()" });
    expect(codesOf(source)).toEqual(["E0108"]);
  });
});

describe("Stream", () => {
  it.each([
    ["a slot", "slot feed : Stream(Text, Text) = []"],
    ["a type of the program", "type Feed = Stream(Text, HttpError)"],
    ["part of an out=", "effect other cap=x.y in=Unit out=Result(Stream(Text, Text), Text)"],
  ])("is no type of a value: %s", (_, more) => {
    expect(codesOf(program({ more }), { capabilities: ["x.y"] })).toContain("E0252");
  });

  it("is all that is reported where a program goes on to use it as one", () => {
    const more = `slot feed : Stream(Text, Text) = []
reducer clear on=ui.click(Clear) do={ feed := [] }
tile Clear = button(text="Clear")`;
    expect(codesOf(program({ more }))).toEqual(["E0252"]);
  });

  it("is given the two types it needs", () => {
    expect(
      codesOf(program({ out: "Stream(Chunk)", trigger: "ui.click(Ask)", body: "()" })),
    ).toEqual(["E0210"]);
  });

  it("is a name no program declares", () => {
    expect(codesOf(program({ more: "type Stream = {a: Int}" }))).toEqual(["E0231"]);
  });
});

describe("a capability that answers once or many times", () => {
  it.each([
    [
      "storage.read",
      '{key: "k", decode: Decoder.Text}',
      "Stream(Option(Text), Text)",
      "Result(Option(Text), Text)",
    ],
    ["clipboard.write", "$1", "Stream(Unit, {message: Text})", "Result(Unit, {message: Text})"],
    [
      "socket.connect",
      '{url: "/live", decode: Decoder.Text}',
      "Result(Text, SocketError)",
      "Stream(Text, SocketError)",
    ],
    [
      "storage.watch",
      '{key: "k", decode: Decoder.Text}',
      "Result(Option(Text), Text)",
      "Stream(Option(Text), Text)",
    ],
  ])("%s is declared with what it gives", (cap, request, out, takes) => {
    const source = (declared: string): string =>
      program({ cap, request, out: declared, trigger: "ui.click(Ask)", body: "()" });
    expect(messagesOf(source(out))).toEqual([
      expect.stringMatching(new RegExp(`^effect "chat" .*${cap} answers .*`)),
    ]);
    expect(messagesOf(source(out))[0]).toContain(`declare out=${takes}`);
    expect(messagesOf(source(takes))).toEqual([]);
  });

  it("is either, of a host", () => {
    const source = (out: string): string =>
      program({ cap: "media.camera", request: "$1", out, trigger: "ui.click(Ask)", body: "()" });
    for (const out of ["Stream(Text, {message: Text})", "Result(Text, {message: Text})"]) {
      expect(codesOf(source(out))).toEqual(["W0230"]);
    }
  });
});

describe("a socket", () => {
  const live = `
type Note = {text: Text}
slot notes : List(Note) = []
slot why : Text = ""
effect live cap=socket.connect in=Text out=Stream(Note, SocketError)
            map-request={url: "/rooms/{id}", params: {"id": $1}, protocols: ["notes"], decode: Decoder.Json(Note)}
effect say cap=socket.send in={room: Text, text: Text} out=Result(Unit, SocketError)
           map-request={url: "/rooms/{id}", params: {"id": $1.room}, body: Json({text: $1.text})}
tile Say = button(text="Say")
reducer open on=ui.click(Say) do=
  emit live("a")
  emit say({room: "a", text: "hi"})
reducer came on=live.item($n, _) do= notes := notes.push($n)
reducer lost on=live.err($e, _) do= why := if $e.code == 4401 then "sign in" else $e.message
app Room caps=[socket.connect, socket.send] routes={"/" -> Say} init=[]`;

  it("is opened and sent on with what the runtime has for it", () => {
    expect(messagesOf(live)).toEqual([]);
    const js = loweredOf(live);
    expect(js).toContain("socketConnect(_req, _http, _caps, _signal, _item)");
    expect(js).toContain("socketSend(_req, _http, _caps, _signal)");
  });

  it.each([
    ["the error of a request", "Stream(Note, SocketError)", "Stream(Note, HttpError)", "E0311"],
    ["no url", 'url: "/rooms/{id}", params: {"id": $1}, protocols', "protocols", "E0309"],
    ["headers, which no browser sends", 'protocols: ["notes"]', "headers: {}", "E0215"],
    ["a form as its message", "Json({text: $1.text})", 'Form({"text": $1.text})', "E0216"],
    ["a name its url does not have", '"id": $1}, p', '"room": $1}, p', "W0223"],
  ])("is refused %s", (_, from, to, code) => {
    expect(live).toContain(from);
    expect(codesOf(live.replace(from, to))).toContain(code);
  });
});

describe("storage.watch", () => {
  it("is declared as storage.read is, for what another tab stores", () => {
    const source = `
slot cart : List(Text) = []
effect watch cap=storage.watch in=Unit out=Stream(Option(List(Text)), Text)
             map-request={key: "cart", decode: Decoder.Json(List(Text))}
reducer changed on=watch.item($c, _) do= cart := $c.get-or([])
tile Cart = text(fmt("{0}", cart.length))
app Shop caps=[storage.watch] routes={"/" -> Cart} init=[watch()]`;
    expect(messagesOf(source)).toEqual([]);
    expect(loweredOf(source)).toContain("storageWatch(_req, _signal, _item)");
  });
});

describe("a test of an effect that is a stream", () => {
  const resultsOf = async (test: string): Promise<unknown[]> => {
    const more = `
slot busy : Bool = false
reducer started on=ui.click(Ask) do= busy := true
reducer ended on=chat.ok(_, _) do= busy := false
reducer lost on=chat.err($e, _) do= answer := answer + "!"
reducer again on=chat.item($c, _) do= if chat.running then answer := answer + "."
${test}`;
    const source = program({ more });
    expect(messagesOf(source)).toEqual([]);
    const results = await testResultsOf(source, "stream-test");
    return results.map(({ name, pass, actual }) => (pass ? name : { name, actual }));
  };

  it("runs the reducer of an item on the one it is given", async () => {
    expect(
      await resultsOf(`
test takes-an-item =
    reducer-test part
        given  = {slots: {answer: "Hel"}, event: {type: chat.item, value: {text: "lo"}}}
        expect = {slots: {answer: "Hello"}}`),
    ).toEqual(["takes-an-item"]);
  });

  it("mocks the items, and the end that follows them", async () => {
    expect(
      await resultsOf(`
test runs-to-its-end =
    reducer-test ask
        given  = {event: {type: ui.click, target: Ask}, mocks: {chat: stream([{text: "Hel"}, {text: "lo"}], ok(()))}}
        expect = {slots: {answer: "Hel.lo."}}
test breaks-off =
    reducer-test ask
        given  = {event: {type: ui.click, target: Ask}, mocks: {chat: stream([{text: "Hel"}], err({status: 0, message: "lost", body: None}))}}
        expect = {slots: {answer: "Hel.!"}}
test stays-open =
    reducer-test ask
        given  = {event: {type: ui.click, target: Ask}, mocks: {chat: stream([{text: "Hel"}])}}
        expect = {slots: {answer: "Hel."}}`),
    ).toEqual(["runs-to-its-end", "breaks-off", "stays-open"]);
  });

  const mocked = (mock: string): string =>
    program({
      more: `
effect save cap=http.post in=Unit out=Result(Unit, HttpError)
            map-request={url: "/api/save", decode: Decoder.None}
test mocked =
    reducer-test ask
        given  = {event: {type: ui.click, target: Ask}, mocks: {${mock}}}
        expect = {slots: {answer: ""}}`,
    });

  it.each([
    ["items of another type", 'chat: stream(["Hel"])', "E0201"],
    ["items that are no list", 'chat: stream({text: "Hel"})', "E0201"],
    ["no items", "chat: stream()", "E0213"],
    ["another end", "chat: stream([], [])", "E0713"],
    ["items of an effect that answers once", "save: stream([()])", "E0713"],
  ])("refuses %s", (_, mock, code) => {
    expect(codesOf(mocked(mock), { capabilities: [] })).toContain(code);
  });
});

describe("a provider of a stream", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is given what hands over an item", async () => {
    const source = program({
      cap: "media.camera",
      request: "{room: $1}",
      out: "Stream(Chunk, {message: Text})",
    });
    const { effects } = await loadApp<{ effects: Record<string, EffectSpec> }>(source, "host");
    const items: unknown[] = [];
    const caps = {
      has: () => true,
      provider: () => (input: unknown, _c: unknown, _s: unknown, item: (v: unknown) => void) => {
        item(input);
        return { kind: "ok" as const, value: null };
      },
    };
    const { signal } = new AbortController();
    await effects.chat?.invoke("lobby", caps, signal, (item) => items.push(item));
    expect(items).toEqual([{ room: "lobby" }]);
  });
});
