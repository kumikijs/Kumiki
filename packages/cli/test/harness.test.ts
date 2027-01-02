import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { app, feature } from "@kumikijs/examples";
import { fileSave } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import {
  type HttpFixture,
  httpRequests,
  installTestDoubles,
  readHttpFixture,
  useHttpFixture,
} from "../src/harness.ts";
import { smokeSource } from "../src/smoke.ts";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { seed } from "./helpers/files.ts";

installTestDoubles();

const drive = (
  source: string,
  httpFixture: HttpFixture,
  settleMs = 20,
): ReturnType<typeof smokeSource> => smokeSource(source, ["http.get"], { httpFixture, settleMs });

const QUOTE = `type Quote = {text: Text, author: Text}
type Load  = Idle | Loading | Loaded(Quote) | Failed(Text)

slot state : Load = Idle

effect fetchQuote cap=http.get
                  in=Unit
                  out=Result(Quote, HttpError)
                  policy=latest
                  retry=exponential(3, 10ms, 2.0)
                  map-request={url: "/quote", decode: Decoder.Json(Quote)}

reducer load   on=ui.click(LoadBtn)     do= state := Loading
                                           emit fetchQuote()
reducer loaded on=fetchQuote.ok($q, _)  do= state := Loaded($q)
reducer failed on=fetchQuote.err($e, _) do= state := Failed("failed: " + $e.status.show)

tile LoadBtn = button(text="Load", onClick=load)
tile App = column(
             LoadBtn,
             match state with
               | Idle        -> text("idle")
               | Loading     -> spinner()
               | Loaded(q)   -> text(q.text)
               | Failed(msg) -> text(msg))
app Quotes
    caps   = [http.get]
    routes = {"/" -> App}
    init   = []
`;

const OK = { json: { text: "made of wood", author: "kumiki" } };

describe("`app.http` settings that read a slot", () => {
  const program = (limit: number, mode: string) => `slot limit  : Int  = ${limit}
slot mode   : Text = "${mode}"
slot answer : Text = "nothing yet"

effect ask cap=http.get in=Unit out=Result(Text, HttpError)
           map-request={url: "/answer", decode: Decoder.Text}

reducer answered on=ask.ok($a, _)  do= answer := $a
reducer failed   on=ask.err($e, _) do= answer := "failed: " + $e.message

tile App = text("answer: " + answer)

app Settings
    caps   = [http.get]
    http   = {timeout: limit, credentials: mode}
    routes = {"/" -> App}
    init   = [ask()]
`;
  const issuesOf = async (limit: number, mode: string): Promise<string[]> => {
    const report = await drive(program(limit, mode), { "GET /answer": { text: "42" } });
    return report.issues.map((i) => i.message);
  };

  it("are named when no request can take them", async () => {
    expect(await issuesOf(0, "everywhere")).toEqual([
      expect.stringContaining('app.http.credentials is "everywhere"'),
      expect.stringContaining("app.http.timeout is 0"),
    ]);
  });

  it("are used as written when one can", async () => {
    expect(await issuesOf(5000, "include")).toEqual([]);
  });
});

describe("the fetch double answers from the fixture, never from a host", () => {
  it("refuses a credentials mode a browser refuses", async () => {
    useHttpFixture({ "GET /quote": OK });
    const asked = (credentials: string) =>
      fetch("/quote", { credentials: credentials as RequestCredentials }).then((r) => r.status);
    await expect(asked("bogus")).rejects.toThrow(TypeError);
    await expect(asked("include")).resolves.toBe(200);
  });

  it("reports a request no fixture covers, rather than attempting it", async () => {
    const report = await drive(QUOTE, {});
    expect(report.ok).toBe(false);
    expect(report.issues.map((i) => i.message).join("\n")).toContain(
      "no HTTP fixture for GET /quote",
    );
  });

  it("fails the run even when the app has an .err reducer for it", async () => {
    const report = await drive(QUOTE, {});
    expect(report.mounted).toBe(true);
    expect(report.ok).toBe(false);
  });

  it("serves a fixtured request", async () => {
    const report = await drive(QUOTE, { "GET /quote": OK });
    expect(report.issues.map((i) => i.message)).toEqual([]);
  });

  it("walks a queue and repeats its last entry", async () => {
    useHttpFixture({ "GET /quote": [{ status: 500 }, { status: 503 }, OK] });
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await fetch("/quote")).status);
    expect(statuses).toEqual([500, 503, 200, 200]);
  });

  it("is what a retry policy climbs", async () => {
    const report = await drive(
      QUOTE,
      { "GET /quote": [{ status: 500 }, { status: 500 }, OK] },
      400,
    );
    expect(report.issues.map((i) => i.message)).toEqual([]);
    expect(httpRequests()).toEqual(["GET /quote", "GET /quote", "GET /quote"]);
  });

  it("matches a key without a query string against any query", async () => {
    const searching = QUOTE.replace('url: "/quote"', 'url: "/quote?q=" + "wood"');
    const report = await drive(searching, { "GET /quote": OK });
    expect(report.issues.map((i) => i.message)).toEqual([]);
  });

  describe("under a base-url that has a path", () => {
    const VERSIONED = `${QUOTE}    http   = {base-url: "https://api.example.com/v1"}\n`;

    it("has that path in the key, and the origin out of it", async () => {
      const report = await drive(VERSIONED, { "GET /v1/quote": OK });
      expect(report.issues.map((i) => i.message)).toEqual([]);
      expect(httpRequests()).toEqual(["GET /v1/quote"]);
    });

    it("is not answered by a key that leaves the path out", async () => {
      const report = await drive(VERSIONED, { "GET /quote": OK });
      expect(report.issues.map((i) => i.message).join("\n")).toContain(
        'no HTTP fixture for GET /v1/quote — add "GET /v1/quote" to',
      );
    });
  });
});

describe("a smoke run asks the fixture only for what the app sends while it lasts", () => {
  it("ends before a retry's backoff, so the responses behind it are never read", async () => {
    const patient = QUOTE.replace("exponential(3, 10ms, 2.0)", "exponential(3, 200ms, 2.0)");
    const report = await drive(patient, { "GET /quote": [{ status: 503 }, { status: 503 }, OK] });
    expect(report.ok).toBe(true);
    expect(httpRequests()).toEqual(["GET /quote"]);
  });

  it("ends before a debounce, so the request is never sent and needs no response", async () => {
    const debounced = QUOTE.replace("policy=latest", "policy=debounce(300ms)");
    const report = await drive(debounced, {});
    expect(report.ok).toBe(true);
    expect(httpRequests()).toEqual([]);
  });
});

describe("a body the effect's decoder refuses", () => {
  const NO_QUOTE = { "GET /quote": { json: { wrong: "shape" } } };

  it("goes to the effect's .err reducer, and the run stays green", async () => {
    const report = await drive(QUOTE, NO_QUOTE);
    expect(report.ok).toBe(true);
    expect(httpRequests()).toEqual(["GET /quote"]);
  });

  it("fails the run of an effect that has no .err reducer", async () => {
    const unhandled = QUOTE.replace(/^reducer failed .*\n/m, "");
    const report = await drive(unhandled, NO_QUOTE);
    expect(report.issues.map((i) => i.message)).toEqual([
      expect.stringContaining(
        'effect "fetchQuote" returned an error with no .err reducer: decode failed: missing at .text',
      ),
    ]);
  });
});

describe("a fixture that is there, and one that is not", () => {
  const counter = app("01-counter");
  const quotes = app("07-http");

  it("reads the fixture beside a source that has one", () => {
    expect(readHttpFixture(quotes)).toHaveProperty("GET /quote");
  });

  it("returns null for a source with no fixture beside it", () => {
    expect(readHttpFixture(counter)).toBeNull();
  });

  it("does not call a directory in the fixture's place 'no fixture'", () => {
    const source = seed("");
    mkdirSync(join(dirname(source), "app.http.json"));
    expect(() => readHttpFixture(source)).toThrow();
  });

  it("refuses a path that is not a Kumiki source", () => {
    expect(() => readHttpFixture("somewhere/app.txt")).toThrow(/not a Kumiki source/);
  });

  it("says an empty queue is empty rather than missing", async () => {
    const report = await drive(QUOTE, { "GET /quote": [] });
    const said = report.issues.map((i) => i.message).join("\n");
    expect(said).toContain("queue");
    expect(said).not.toContain("add it to");
  });
});

const fixtureBeside = (source: string): string => join(dirname(source), "app.http.json");

/** `fixture` written beside a fresh copy of the QUOTE program; returns the program's path. */
function quoteWithFixture(fixture: string | null): string {
  const source = seed(QUOTE);
  if (fixture !== null) writeFileSync(fixtureBeside(source), fixture);
  return source;
}

describe("a request the fixture does not answer says where its response goes", () => {
  const issuesOf = async (source: string): Promise<string> => {
    const report = await smokeSource(QUOTE, ["http.get"], { sourcePath: source });
    return report.issues.map((i) => i.message).join("\n");
  };

  it.each([
    ["no fixture file", null],
    ["a fixture file without the request", JSON.stringify({ "GET /other": OK })],
  ])("names the file beside the source, given %s", async (_, fixture) => {
    const source = quoteWithFixture(fixture);
    expect(await issuesOf(source)).toContain(
      `no HTTP fixture for GET /quote — add "GET /quote" to ${fixtureBeside(source)}`,
    );
  });

  it("names no file for a run that was handed its fixture", async () => {
    const report = await drive(QUOTE, {});
    expect(report.issues.map((i) => i.message).join("\n")).toContain(
      'no HTTP fixture for GET /quote — add "GET /quote" to the fixture the run was given',
    );
  });

  it("says a run of a source alone has no fixture, and where one is read from", async () => {
    const report = await smokeSource(QUOTE, ["http.get"]);
    expect(report.issues.map((i) => i.message).join("\n")).toContain(
      "no HTTP fixture for GET /quote — the run has none: a program run from its file reads the .http.json beside it",
    );
  });
});

describe("a fixture file that is not one is refused, with every problem in it", () => {
  const refusal = (fixture: unknown): string => {
    const source = quoteWithFixture(JSON.stringify(fixture));
    try {
      readHttpFixture(source);
    } catch (e) {
      return String(e).replace(fixtureBeside(source), "<file>");
    }
    return "read";
  };
  const refused = (...problems: string[]): string =>
    ["Error: <file> is not an HTTP fixture:", ...problems.map((p) => `  ${p}`)].join("\n");

  it.each([
    [
      "a list where the requests go",
      [OK],
      'it must be an object of requests, each "METHOD /path" with its response, not a list',
    ],
    [
      "a key with the origin in it",
      { "GET https://api.example.com/quote": OK },
      '"GET https://api.example.com/quote": not a request — a key is the method in capitals, a space, and the path from its "/" on, as "GET /quote" is; the origin is not part of it',
    ],
    [
      "a key without a method",
      { "/quote": OK },
      '"/quote": not a request — a key is the method in capitals, a space, and the path from its "/" on, as "GET /quote" is; the origin is not part of it',
    ],
    [
      "a method in lower case",
      { "get /quote": OK },
      '"get /quote": not a request — a key is the method in capitals, a space, and the path from its "/" on, as "GET /quote" is; the origin is not part of it',
    ],
    [
      "a body where a response goes",
      { "GET /quote": "made of wood" },
      '"GET /quote": must be a response or a list of responses, not "made of wood"',
    ],
    [
      "a list with no response in it",
      { "GET /quote": [] },
      '"GET /quote": a list of responses needs at least one',
    ],
    [
      "a key a response does not take",
      { "GET /quote": { status: 200, body: OK.json } },
      '"GET /quote": unknown key "body" (status, json, text, headers)',
    ],
    [
      "one in a queue",
      { "GET /quote": [{ status: 500 }, { data: OK.json }] },
      '"GET /quote"[1]: unknown key "data" (status, json, text, headers)',
    ],
    [
      "a status written as text",
      { "GET /quote": { status: "500" } },
      '"GET /quote": "status" must be a whole number from 200 to 599, not "500"',
    ],
    [
      "a status no response carries",
      { "GET /quote": { status: 0 } },
      '"GET /quote": "status" must be a whole number from 200 to 599, not 0',
    ],
    [
      "a text that is not text",
      { "GET /quote": { text: { text: "made of wood" } } },
      '"GET /quote": "text" must be a string, not an object',
    ],
    [
      "headers that are not an object of strings",
      { "GET /quote": { headers: { "retry-after": 3 } } },
      '"GET /quote": "headers" must be an object of strings; "retry-after" is 3',
    ],
    [
      "headers given as a list",
      { "GET /quote": { headers: [["retry-after", "3"]] } },
      '"GET /quote": "headers" must be an object of strings, not a list',
    ],
  ])("%s", (_, fixture, problem) => {
    expect(refusal(fixture)).toBe(refused(problem));
  });

  it("reports every problem at once, in the order the file has them", () => {
    expect(
      refusal({
        "GET /quote": { body: OK.json, status: 99 },
        quote: OK,
        "POST /quote": [{ status: 201, json: OK.json }, null],
      }),
    ).toBe(
      refused(
        '"GET /quote": unknown key "body" (status, json, text, headers)',
        '"GET /quote": "status" must be a whole number from 200 to 599, not 99',
        '"quote": not a request — a key is the method in capitals, a space, and the path from its "/" on, as "GET /quote" is; the origin is not part of it',
        '"POST /quote"[1]: must be a response, not null',
      ),
    );
  });

  it("reads one that uses every form a response has", () => {
    const fixture = {
      "GET /quote": [{ status: 503, headers: { "retry-after": "1" } }, OK],
      "GET /quote?lang=ja": { json: null },
      "DELETE /quote/1": { status: 204 },
      "GET /motto": { text: "no nails" },
    };
    expect(readHttpFixture(quoteWithFixture(JSON.stringify(fixture)))).toEqual(fixture);
  });

  it("fails the smoke run that would have read it", async () => {
    const source = quoteWithFixture(JSON.stringify({ "GET /quote": { body: OK.json } }));
    await expect(smokeSource(QUOTE, ["http.get"], { sourcePath: source })).rejects.toThrow(
      'unknown key "body"',
    );
  });
});

describe("the fetch double can be cancelled", () => {
  it("rejects an in-flight request when its signal aborts", async () => {
    useHttpFixture({ "GET /quote": OK });
    const controller = new AbortController();
    const pending = fetch("/quote", { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rejects a request whose signal is already aborted", async () => {
    useHttpFixture({ "GET /quote": OK });
    await expect(fetch("/quote", { signal: AbortSignal.abort() })).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});

describe("the IntersectionObserver double actually notifies", () => {
  it("reports an observed target as intersecting", async () => {
    const seen: Element[] = [];
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) seen.push(e.target);
    });
    const el = document.createElement("div");
    document.body.appendChild(el);
    io.observe(el);
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual([el]);
    el.remove();
  });
});

describe("a file that a program saves on the headless page", () => {
  it("leaves the page where it is", () => {
    const at = location.href;
    fileSave({ name: "a.txt", text: "a" });
    expect(location.href).toBe(at);
  });

  it("does not keep the command running once the smoke is over", SPAWN, () => {
    const { code } = runCli(["smoke", feature("121-save-a-file")]);
    expect(code).toBe(0);
  });
});

describe("a WebSocket on the headless page", () => {
  it("opens without a server, and is silent", async () => {
    const report = await smokeSource(
      `slot said : Int = 0
effect listen cap=socket.connect in=Unit out=Stream(Text, SocketError)
              map-request={url: "wss://rooms.example.invalid/lobby", decode: Decoder.Text}
effect say cap=socket.send in=Unit out=Result(Unit, SocketError)
           map-request={url: "wss://rooms.example.invalid/lobby", body: Text("hi")}
reducer heard on=listen.item($text, _) do= panic($text)
reducer send on=ui.click(SendBtn) do= emit say()
reducer sent on=say.ok(_, _) do= said := said + 1
tile SendBtn = button(text="Send")
tile App = column(SendBtn, text(said.show))
app Room caps=[socket.connect, socket.send] routes={"/" -> App} init=[listen()]`,
      [],
      { settleMs: 20 },
    );

    expect(report.issues).toEqual([]);
    expect(report).toMatchObject({ ok: true, interactions: 1 });
  });
});
