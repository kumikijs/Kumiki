import { type EffectResult, type HttpCfg, httpStream } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type FetchCall, stubFetch } from "./helpers/fetch.ts";

afterEach(() => {
  vi.useRealTimers();
});

const EVENTS = "text/event-stream";

/** A body that arrives in `pieces`, and then ends, or breaks with `lost`. */
function arriving(pieces: readonly (string | Uint8Array)[], lost?: Error): ReadableStream {
  const left = [...pieces];
  return new ReadableStream({
    pull(body) {
      const piece = left.shift();
      if (piece !== undefined) {
        body.enqueue(typeof piece === "string" ? new TextEncoder().encode(piece) : piece);
      } else if (lost) body.error(lost);
      else body.close();
    },
  });
}

const answering = (type: string, ...pieces: (string | Uint8Array)[]) =>
  stubFetch(
    () => new Response(arriving(pieces), { headers: { "content-type": type }, status: 200 }),
  );

type Read = { items: unknown[]; result: EffectResult };

/** What one attempt at a stream hands over, and ends in. */
async function read(
  decode: unknown,
  {
    method = "GET",
    cfg,
    signal = new AbortController().signal,
    give = (_item: unknown) => {},
  }: {
    method?: string;
    cfg?: HttpCfg;
    signal?: AbortSignal;
    give?: (item: unknown) => void;
  } = {},
): Promise<Read> {
  const items: unknown[] = [];
  const result = await httpStream(method, { url: "/feed", decode }, cfg, signal, (item) => {
    items.push(item);
    give(item);
  });
  return { items, result };
}

const ended = { kind: "ok", value: null };

describe("the events of a text/event-stream", () => {
  it.each<[string, string[], unknown[]]>([
    ["one event each", ['data: {"n":1}\n\n', 'data: {"n":2}\n\n'], [{ n: 1 }, { n: 2 }]],
    ["several in one piece", ['data: {"n":1}\n\ndata: {"n":2}\n\n'], [{ n: 1 }, { n: 2 }]],
    ["one cut anywhere", ["da", 'ta: {"n"', ":1}", "\n", "\n"], [{ n: 1 }]],
    ["one whose data has several lines", ["data: [1,\ndata: 2]\n\n"], [[1, 2]]],
    ["lines that end in CR LF", ["data: 1\r", "\n\r\ndata: 2\r\n\r\n"], [1, 2]],
    ["lines that end in CR", ["data: 1\r\rdata: 2\r\r"], [1, 2]],
    ["data with no space after the colon", ["data:1\n\n"], [1]],
    ["comments and events with no data", [": ping\n\nevent: ping\n\ndata: 1\n\n"], [1]],
    ["an event the end cut short", ["data: 1\n\ndata: 2\n"], [1]],
    ["nothing", [], []],
  ])("are items: %s", async (_, pieces, items) => {
    answering(EVENTS, ...pieces);
    expect(await read("json")).toEqual({ items, result: ended });
  });

  it("are their text under Decoder.Text", async () => {
    answering(`${EVENTS}; charset=utf-8`, "data: Hel\n\ndata:  lo\n\n");
    expect((await read("text")).items).toEqual(["Hel", " lo"]);
  });

  it("have their name and id under Decoder.Event", async () => {
    answering(EVENTS, "id: 7\nevent: added\ndata: 1\n\ndata: 2\n\n");
    expect((await read({ event: "json" })).items).toEqual([
      { event: "added", id: "7", data: 1 },
      { event: "message", id: "7", data: 2 },
    ]);
  });

  it("end at [DONE]", async () => {
    answering(EVENTS, "data: 1\n\ndata: [DONE]\n\ndata: 2\n\n");
    expect(await read("json")).toEqual({ items: [1], result: ended });
  });

  it("end at the first that the decoder refuses", async () => {
    answering(EVENTS, "data: 1\n\ndata: {\n\ndata: 3\n\n");
    const { items, result } = await read("json");
    expect(items).toEqual([1]);
    expect(result).toMatchObject({
      kind: "err",
      final: true,
      value: {
        status: 200,
        message: expect.stringMatching(/^decode failed: /),
        body: { _tag: "Some", _0: "{" },
      },
    });
  });

  it("are not looked for in another response", async () => {
    answering("application/json", "{}");
    expect((await read({ event: "json" })).result).toMatchObject({
      kind: "err",
      value: {
        message:
          'decode failed: the response is "application/json", and Decoder.Event reads "text/event-stream"',
      },
    });
  });
});

describe("any other response", () => {
  it("is an item for each line of JSON", async () => {
    answering("application/x-ndjson", '{"n":1}\n{"n"', ':2}\n\n{"n":3}');
    expect(await read("json")).toEqual({ items: [{ n: 1 }, { n: 2 }, { n: 3 }], result: ended });
  });

  it("is its text as it arrives, with no character cut in two", async () => {
    const [first, ...rest] = new TextEncoder().encode("\u3042");
    answering("text/plain", "a\n", new Uint8Array([first ?? 0]), new Uint8Array(rest));
    expect((await read("text")).items).toEqual(["a\n", "\u3042"]);
  });

  it.each([
    "application/octet-stream",
    EVENTS,
  ])("is its bytes as they arrive, of %s", async (type) => {
    answering(type, new Uint8Array([1, 2]), new Uint8Array([3]));
    const { items } = await read("bytes");
    expect(items.map((bytes) => [...(bytes as Uint8Array)])).toEqual([[1, 2], [3]]);
  });

  it("is one with no body, which ends at once", async () => {
    stubFetch(() => new Response(null, { status: 204 }));
    expect(await read("json")).toEqual({ items: [], result: ended });
  });

  it("is a failure by its status, as of a request that answers once", async () => {
    stubFetch(() => new Response("no", { status: 403, statusText: "Forbidden" }));
    expect((await read("json")).result).toMatchObject({
      kind: "err",
      value: { status: 403, message: "Forbidden", body: { _tag: "Some", _0: "no" } },
    });
  });
});

describe("the request of a stream", () => {
  const acceptOf = ({ init }: FetchCall): unknown =>
    (init.headers as Record<string, string>).Accept;

  it.each([
    ["json", "text/event-stream, application/x-ndjson"],
    ["text", "text/event-stream, text/*"],
    ["bytes", undefined],
    [{ event: "json" }, "text/event-stream"],
  ])("asks for what %j reads, and for none a cache holds", async (decode, accept) => {
    const { calls } = answering("text/plain");
    await read(decode);
    expect(calls.map(acceptOf)).toEqual([accept]);
    expect(calls[0]?.init.cache).toBe("no-store");
  });

  it("waits for the response to begin as long as the timeout says, and for the rest without end", async () => {
    vi.useFakeTimers();
    let more: (line: string) => void = () => {};
    let end: () => void = () => {};
    const body = new ReadableStream({
      start(c) {
        more = (line) => c.enqueue(new TextEncoder().encode(line));
        end = () => c.close();
      },
    });
    stubFetch(async () => {
      await new Promise((begin) => setTimeout(begin, 900));
      return new Response(body, { headers: { "content-type": EVENTS } });
    });
    const reading = read("json", { cfg: { timeout: 1000 } });
    await vi.advanceTimersByTimeAsync(60_000);
    more("data: 1\n\n");
    end();
    expect(await reading).toEqual({ items: [1], result: ended });
  });

  it("ends as a cancel does, and reads no further", async () => {
    let cancelled = false;
    const open = new ReadableStream({
      start: (body) => body.enqueue(new TextEncoder().encode("data: 1\n\n")),
      cancel: () => {
        cancelled = true;
      },
    });
    const ctl = new AbortController();
    stubFetch(({ init }) => {
      // As `fetch` does: an abort breaks the body that is being read.
      const { readable, writable } = new TransformStream();
      void open.pipeTo(writable, init.signal ? { signal: init.signal } : {}).catch(() => {});
      return new Response(readable, { headers: { "content-type": EVENTS } });
    });
    const { items, result } = await read("json", {
      signal: ctl.signal,
      give: () => ctl.abort(),
    });
    expect(items).toEqual([1]);
    expect(result).toMatchObject({ kind: "err", value: { status: 0, message: "aborted" } });
    expect(cancelled).toBe(true);
  });
});

describe("a stream that is lost on the way", () => {
  const losing = (type = EVENTS, piece = "id: 7\ndata: 1\n\n") =>
    stubFetch(
      () =>
        new Response(arriving([piece], new Error("reset")), { headers: { "content-type": type } }),
    );

  it("may be asked for again from the last event, which a get names", async () => {
    const { calls } = losing();
    const item = (): void => {};
    const attempt = () =>
      httpStream(
        "GET",
        { url: "/feed", decode: "json", headers: { "x-key": "k" } },
        undefined,
        new AbortController().signal,
        item,
      );
    expect(await attempt()).toMatchObject({ kind: "err", final: false });
    await attempt();
    expect(calls.map(({ init }) => init.headers)).toMatchObject([
      { "x-key": "k" },
      { "x-key": "k", "Last-Event-ID": "7" },
    ]);
    expect(calls[0]?.init.headers).not.toHaveProperty("Last-Event-ID");
  });

  it("is not where the body is no event stream, which begins anew", async () => {
    losing("application/x-ndjson", "1\n");
    const { items, result } = await read("json");
    expect(items).toEqual([1]);
    expect(result).toMatchObject({ kind: "err", value: { status: 200 } });
    expect(result).not.toHaveProperty("final");
  });

  it("is not where the request may have changed something", async () => {
    losing();
    const { result } = await read("json", { method: "POST" });
    expect(result).toMatchObject({ kind: "err", value: { status: 200 } });
    expect(result).not.toHaveProperty("final");
  });
});
