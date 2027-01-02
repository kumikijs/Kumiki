import { type EffectResult, httpFetch, requestUrl } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type FetchCall = { url: string; init: RequestInit };

function stubFetch(responder: (call: FetchCall) => Response | Promise<Response>): {
  calls: FetchCall[];
} {
  const calls: FetchCall[] = [];
  globalThis.fetch = vi.fn(async (url: unknown, init?: RequestInit) => {
    const call: FetchCall = { url: String(url), init: init ?? {} };
    calls.push(call);
    return responder(call);
  }) as unknown as typeof fetch;
  return { calls };
}

describe("httpFetch", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("merges headers with precedence auto < global < input", async () => {
    const { calls } = stubFetch(() => new Response("ok", { status: 200 }));
    await httpFetch(
      "POST",
      {
        url: "/x",
        headers: { "x-user": "input-wins", "content-type": "application/xml" },
        body: { hello: "world" },
      },
      {
        headers: () => ({ "X-User": "global-loses", "X-Global": "yes", ACCEPT: "text/x-global" }),
      },
    );
    expect(calls[0]?.init.headers).toEqual({
      ACCEPT: "text/x-global",
      "content-type": "application/xml",
      "x-user": "input-wins",
      "X-Global": "yes",
    });
  });

  it("threads credentials default same-origin and respects override", async () => {
    const { calls } = stubFetch(() => new Response("ok", { status: 200 }));
    await httpFetch("GET", { url: "/a" }, undefined);
    expect(calls[0]?.init.credentials).toBe("same-origin");

    await httpFetch("GET", { url: "/b" }, { credentials: "include" });
    expect(calls[1]?.init.credentials).toBe("include");
  });

  const MODES = "one of omit, same-origin and include";
  const DELAYS = "a number of milliseconds from 1 to 2147483647";
  it.each<[field: "timeout" | "credentials", value: unknown, says: string]>([
    ["timeout", Number.NaN, `app.http.timeout is NaN, not ${DELAYS}`],
    ["timeout", 0, `app.http.timeout is 0, not ${DELAYS}`],
    ["timeout", -1, `app.http.timeout is -1, not ${DELAYS}`],
    ["timeout", 2 ** 31, `app.http.timeout is 2147483648, not ${DELAYS}`],
    ["timeout", Number.POSITIVE_INFINITY, `app.http.timeout is Infinity, not ${DELAYS}`],
    ["timeout", "5000", `app.http.timeout is "5000", not ${DELAYS}`],
    ["credentials", "bogus", `app.http.credentials is "bogus", not ${MODES}`],
    ["credentials", "", `app.http.credentials is "", not ${MODES}`],
    ["credentials", 1, `app.http.credentials is 1, not ${MODES}`],
  ])("sends the request with the default %s in place of %o, and says so once", async (field, value, says) => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const delays = vi.spyOn(globalThis, "setTimeout");
    const { calls } = stubFetch(() => new Response("null"));
    const res = await httpFetch("GET", { url: "/a" }, { [field]: value });
    expect(res).toEqual({ kind: "ok", value: null });
    expect(calls[0]?.init.credentials).toBe("same-origin");
    expect(delays.mock.calls.map(([, ms]) => ms)).toEqual([30_000]);
    const used = field === "timeout" ? "30000" : '"same-origin"';
    expect(error.mock.calls).toEqual([[`${says} — the request goes with the default, ${used}`]]);
  });

  it.each([
    { timeout: 1 },
    { timeout: 2 ** 31 - 1 },
    { credentials: "omit" as const },
    { credentials: "include" as const },
    {},
  ])("passes %o through, and says nothing", async (cfg) => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const delays = vi.spyOn(globalThis, "setTimeout");
    const { calls } = stubFetch(() => new Response("null"));
    await httpFetch("GET", { url: "/a" }, cfg);
    expect(calls[0]?.init.credentials).toBe(cfg.credentials ?? "same-origin");
    expect(delays.mock.calls.map(([, ms]) => ms)).toEqual([cfg.timeout ?? 30_000]);
    expect(error).not.toHaveBeenCalled();
  });

  it("returns err with status when the response is 401", async () => {
    stubFetch(() => new Response("nope", { status: 401, statusText: "Unauthorized" }));
    const res = await httpFetch("GET", { url: "/secret" }, { baseUrl: "https://x" });
    expect(res.kind).toBe("err");
    if (res.kind !== "err") return;
    const v = res.value as { status: number; message: string };
    expect(v.status).toBe(401);
  });

  it("says that the time ran out, which a cancel does not", async () => {
    globalThis.fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    }) as unknown as typeof fetch;
    const res = await httpFetch("GET", { url: "/slow" }, { baseUrl: "https://x", timeout: 5 });
    expect(res).toEqual({
      kind: "err",
      value: { status: 0, message: "timeout", body: { _tag: "None" }, headers: {} },
    });
  });

  it("normalizes external-signal abort to {status:0, message:'aborted'}", async () => {
    globalThis.fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    }) as unknown as typeof fetch;
    const ctl = new AbortController();
    // Abort right after the call so the awaiting fetch sees the external abort.
    setTimeout(() => ctl.abort(), 0);
    const res = await httpFetch(
      "GET",
      { url: "/q" },
      { baseUrl: "https://x", timeout: 30_000 },
      ctl.signal,
    );
    expect(res.kind).toBe("err");
    if (res.kind !== "err") return;
    const v = res.value as { status: number; message: string; body: unknown };
    expect(v.status).toBe(0);
    expect(v.message).toBe("aborted");
    expect(v.body).toEqual({ _tag: "None" });
  });

  it("returns immediately with aborted when external signal is already aborted", async () => {
    globalThis.fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        if (init?.signal?.aborted) reject(new Error("aborted"));
      });
    }) as unknown as typeof fetch;
    const ctl = new AbortController();
    ctl.abort();
    const res = await httpFetch("GET", { url: "/q" }, undefined, ctl.signal);
    expect(res.kind).toBe("err");
    if (res.kind !== "err") return;
    const v = res.value as { message: string };
    expect(v.message).toBe("aborted");
  });

  it.each([
    undefined,
    "text",
    "bytes",
  ])("keeps a 2xx's status when its body stream errors mid-read under %s, with no body", async (decode) => {
    stubFetch(
      () =>
        new Response(
          new ReadableStream({
            start(c) {
              c.error(new TypeError("stream reset"));
            },
          }),
          { status: 201 },
        ),
    );
    const res = await httpFetch("POST", { url: "/orders", decode });
    expect(res.kind).toBe("err");
    if (res.kind !== "err") return;
    const v = res.value as { status: number; message: string; body: unknown };
    expect(v.status).toBe(201);
    expect(v.message).toMatch(/stream reset/);
    expect(v.body).toEqual({ _tag: "None" });
  });

  // Each decoder reads the body its own way (`Decoder.Bytes` through `arrayBuffer()`).
  it.each(
    (["a cancel", "a timeout"] as const).flatMap((by) =>
      [200, 503].flatMap((status) =>
        [undefined, "text", "bytes"].map((decode) => ({
          by,
          status,
          decode,
          cfg: by === "a timeout" ? { timeout: 5 } : undefined,
        })),
      ),
    ),
  )("reports $by during a $status's body read under $decode as such, not what the response said", async ({
    by,
    status,
    decode,
    cfg,
  }) => {
    // The headers arrive at once; the body only ever fails, when the request's signal aborts.
    const { calls } = stubFetch(
      ({ init }) =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(c) {
              init.signal?.addEventListener("abort", () => {
                c.error(new DOMException("The operation was aborted.", "AbortError"));
              });
            },
          }),
          { status },
        ),
    );
    const ctl = new AbortController();
    const pending = httpFetch("GET", { url: "/q", decode }, cfg, ctl.signal);
    // One turn lets the headers arrive and the body read begin.
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toHaveLength(1);
    if (by === "a cancel") ctl.abort();
    const message = by === "a cancel" ? "aborted" : "timeout";
    expect(await pending).toEqual({
      kind: "err",
      value: { status: 0, message, body: { _tag: "None" }, headers: {} },
    });
  });

  it("reports a body-less 204 under the default decoder as a decode failure with status 204", async () => {
    stubFetch(() => new Response(null, { status: 204 }));
    const res = await httpFetch("DELETE", { url: "/orders/1" });
    expect(res.kind).toBe("err");
    if (res.kind !== "err") return;
    const v = res.value as { status: number; message: string };
    expect(v.status).toBe(204);
    expect(v.message).toMatch(/^decode failed/);
  });
});

describe("httpFetch base-url", () => {
  const originalFetch = globalThis.fetch;
  const API = "https://api.example.com";

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  async function fetched(
    url: unknown,
    baseUrl?: string,
    query?: Record<string, string>,
  ): Promise<string | undefined> {
    const { calls } = stubFetch(() => new Response("null"));
    await httpFetch("GET", { url, query }, baseUrl === undefined ? undefined : { baseUrl });
    return calls[0]?.url;
  }

  it.each([
    [API, "/items/1", `${API}/items/1`],
    [API, "items/1", `${API}/items/1`],
    [`${API}/`, "/items/1", `${API}/items/1`],
    [`${API}/`, "items/1", `${API}/items/1`],
    [`${API}//`, "items/1", `${API}/items/1`],
    [API, "items/1?next=https://cdn.other.org", `${API}/items/1?next=https://cdn.other.org`],
    [API, "items/1#top", `${API}/items/1#top`],
    [API, "/users:search", `${API}/users:search`],
    [API, "1a:b", `${API}/1a:b`],
    [API, "a_b:c", `${API}/a_b:c`],
    ["/", "users", "/users"],
    ["/", "/users", "/users"],
  ])("joins %s and %s with exactly one /", async (base, url, want) => {
    expect(await fetched(url, base)).toBe(want);
  });

  it.each([
    "https://cdn.other.org/item.json",
    "HTTP://cdn.other.org/item.json",
    "//cdn.other.org/item.json",
    "data:application/json,null",
    "git+ssh://host/x",
    "s3://bucket/key",
    "a:b",
    "users:search",
  ])("fetches the absolute url %s as written, whichever way the base ends", async (url) => {
    expect(await fetched(url, API)).toBe(url);
    expect(await fetched(url, `${API}/`)).toBe(url);
  });

  it.each([
    [`${API}/v1`, "/users", `${API}/v1/users`],
    [`${API}/v1`, "users", `${API}/v1/users`],
    [`${API}/v1/`, "/users", `${API}/v1/users`],
    ["/api", "users", "/api/users"],
    ["/api/", "/users", "/api/users"],
  ])("keeps the path of the base %s in front of %s", async (base, url, want) => {
    expect(await fetched(url, base)).toBe(want);
  });

  it.each([
    [`${API}/items`, "", `${API}/items`],
    [`${API}/items`, "?page=2", `${API}/items?page=2`],
    [`${API}/items`, "#top", `${API}/items#top`],
    [`${API}/items/`, "", `${API}/items/`],
    [`${API}/items/`, "?page=2", `${API}/items/?page=2`],
  ])("appends %j to the base %s as written", async (base, url, want) => {
    expect(await fetched(url, base)).toBe(want);
  });

  it.each([
    [`${API}/search?q=`, "term", `${API}/search?q=term`],
    [`${API}/search?q=`, "/term", `${API}/search?q=/term`],
    [
      "https://proxy.example.com/?url=",
      "https://target/x",
      "https://proxy.example.com/?url=https://target/x",
    ],
    [`${API}/page#`, "top", `${API}/page#top`],
  ])("appends the url to the base %s, which carries a ? or a #, as written", async (base, url, want) => {
    expect(await fetched(url, base)).toBe(want);
  });

  it.each([
    "/items/1",
    "items/1",
    "https://cdn.other.org/item.json",
  ])("fetches %s as written with no base-url, or an empty one", async (url) => {
    expect(await fetched(url)).toBe(url);
    expect(await fetched(url, "")).toBe(url);
  });

  it("joins a url that is not text as its text, and makes the request", async () => {
    expect(await fetched(42, API)).toBe(`${API}/42`);
    expect(await fetched(42)).toBe("42");
  });

  it("appends the query after the join", async () => {
    expect(await fetched("/search", `${API}/`, { q: "a b" })).toBe(`${API}/search?q=a+b`);
  });
});

describe("httpFetch params", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  /** The URL fetched for `input`, or the `HttpError` of a request that was not sent. */
  async function sent(
    input: { url: string; params?: Record<string, string>; query?: Record<string, string> },
    baseUrl = "",
  ): Promise<unknown> {
    const { calls } = stubFetch(() => new Response("null"));
    const result = await httpFetch("DELETE", input, { baseUrl });
    if (calls.length > 0) return calls[0]?.url;
    expect(result).toMatchObject({ kind: "err", final: true, value: { status: 0 } });
    return (result.value as { message: string }).message;
  }

  it.each([
    ["7", "/todos/7/notes"],
    ["a/b", "/todos/a%2Fb/notes"],
    ["../admin", "/todos/..%2Fadmin/notes"],
    ["1?all=true#x", "/todos/1%3Fall%3Dtrue%23x/notes"],
    ["{id}", "/todos/%7Bid%7D/notes"],
    ["$&", "/todos/%24%26/notes"],
    ["日本", "/todos/%E6%97%A5%E6%9C%AC/notes"],
    ["\uD800", "/todos/%EF%BF%BD/notes"],
  ])("fills {id} with %j as one path segment", async (id, want) => {
    expect(await sent({ url: "/todos/{id}/notes", params: { id } })).toBe(want);
  });

  it("has the URL it fetches from requestUrl, which a host provider calls for the same", async () => {
    const request = { url: "/{id}", params: { id: "a/b" }, query: { q: "z" } };
    expect(requestUrl(request, "https://x/v1")).toBe("https://x/v1/a%2Fb?q=z");
    expect(await sent(request, "https://x/v1")).toBe("https://x/v1/a%2Fb?q=z");
    expect(() => requestUrl({ url: "/{id}", params: { id: ".." } })).toThrow(
      '{id} is "..", which names no path segment',
    );
  });

  it("fills every name it is given, each place one is written, and leaves the others", async () => {
    const url = "/{a}/{b}/{a}?tag={b}&c={c}";
    expect(await sent({ url, params: { a: "1", b: "x&y" }, query: { q: "z" } })).toBe(
      "/1/x%26y/1?tag=x%26y&c={c}&q=z",
    );
  });

  it("reads a name that `params` does not hold itself as unfilled", async () => {
    expect(await sent({ url: "/{toString}", params: {} })).toBe("/{toString}");
  });

  it("fills the url and not the base-url", async () => {
    const params = { id: "7" };
    expect(await sent({ url: "/{id}", params }, "https://x/{id}")).toBe("https://x/{id}/7");
  });

  it.each([
    ["/todos/{id}", { id: "." }, '{id} is "."'],
    ["/todos/{id}/notes", { id: ".." }, '{id} is ".."'],
    ["/{a}{b}", { a: ".", b: "." }, '{a}{b} is ".."'],
    ["/{a}%2E", { a: "." }, '{a}%2E is ".."'],
    ["/todos\\\\{id}", { id: "." }, '{id} is "."'],
  ])("sends nothing where %s is filled by %j", async (url, params, refused) => {
    expect(await sent({ url, params })).toBe(`${refused}, which names no path segment`);
  });

  it.each([
    ["/todos?q={q}", { q: ".." }, "/todos?q=.."],
    ["/files/v{n}", { n: "." }, "/files/v."],
    ["/todos", { id: ".." }, "/todos"],
  ])("sends %s filled by %j, where no segment is only dots", async (url, params, to) => {
    expect(await sent({ url, params })).toBe(to);
  });

  it.each([
    ["/{lang}/{id}", "", "/.//evil.example"],
    ["/{lang}/{id}", "/", "/.//evil.example"],
    ["/{lang}/{id}", "/api", "/api/.//evil.example"],
    ["/{lang}/{id}", "https://x/v1", "https://x/v1/.//evil.example"],
    ["{lang}//{id}", "", "/.//evil.example"],
    ["{id}:search", "", "./evil.example:search"],
    ["{id}:search", "https://x/v1", "https://x/v1/./evil.example:search"],
    ["https://y/{lang}/{id}", "https://x/v1", "https://y//evil.example"],
    ["//{id}/{lang}", "https://x/v1", "//evil.example/"],
  ])("fills %s under the base %j without leading to another host than it names", async (url, base, to) => {
    expect(await sent({ url, params: { lang: "", id: "evil.example" } }, base)).toBe(to);
  });

  it.each([
    ["/todos/../admin", ""],
    ["/todos/..", ""],
    ["/todos/..?x=1", ""],
    ["/todos/%2e%2E/admin", ""],
    ["/todos/.%2e/admin", ""],
    ["/todos\\..\\admin", ""],
    ["/todos/.\t./admin", ""],
    ["/todos/.. ", ""],
    ["/todos/..\u0001", ""],
    ["/../admin", ""],
    ["todos/../admin", ""],
    ["https://x/v1/../admin", ""],
    ["../admin", "https://x/v1"],
    ["../admin", "/v1"],
    ["/../admin", "https://x/v1"],
  ])("sends nothing to %j under the base %j, which climbs out of a path", async (url, base) => {
    expect(await sent({ url }, base)).toMatch(/climbs out of a path with "\.\."$/);
  });

  it.each([
    ["../items", ""],
    ["../../items", ""],
    ["./../items", ""],
    ["/a/...", ""],
    ["/a/..b", ""],
    ["/a/b..", ""],
    ["/a?next=/x/../y", ""],
    ["/a#/x/../y", ""],
    ["/x", "../api"],
  ])("sends a request to %j under the base %j", async (url, base) => {
    expect(await sent({ url }, base)).toBe(base + url);
  });
});

describe("httpFetch global headers and credentials", () => {
  const originalFetch = globalThis.fetch;
  const API = "https://api.example.com";

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** What the request to `url` carried of the program's global `headers` and `credentials`. */
  async function carried(url: string, baseUrl?: string, own?: Record<string, string>) {
    const { calls } = stubFetch(() => new Response("null"));
    await httpFetch(
      "GET",
      { url, headers: own },
      {
        ...(baseUrl === undefined ? {} : { baseUrl }),
        headers: () => ({ Authorization: "Bearer t" }),
        credentials: "include",
      },
    );
    const init = calls[0]?.init ?? {};
    // `Accept` is the runtime's own default, not the program's.
    const { Accept, ...headers } = (init.headers ?? {}) as Record<string, string>;
    expect(Accept).toBe("application/json");
    return { headers, credentials: init.credentials };
  }

  it.each([
    [API, "/items"],
    [API, "items"],
    [`${API}/`, "https://api.example.com/other"],
    [`${API}/v1`, "/users"],
    [`${API}/search?q=`, "term"],
    ["/api", "users"],
  ])("sends them under the base %s with %s, on the base's origin", async (base, url) => {
    expect(await carried(url, base)).toEqual({
      headers: { Authorization: "Bearer t" },
      credentials: "include",
    });
  });

  it.each([
    [API, "https://cdn.other.org/x"],
    [API, "//cdn.other.org/x"],
    [API, "http://api.example.com/x"],
    [API, "https://api.example.com:8443/x"],
    ["/api", "https://cdn.other.org/x"],
  ])("sends neither under the base %s with %s, on another origin", async (base, url) => {
    expect(await carried(url, base)).toEqual({ headers: {}, credentials: "same-origin" });
  });

  it("sends neither when the base names no origin it can be read as", async () => {
    expect(await carried("/x", "https://exa mple.com")).toEqual({
      headers: {},
      credentials: "same-origin",
    });
  });

  it("still sends a request's own headers to another origin", async () => {
    expect(await carried("https://cdn.other.org/x", API, { "X-Key": "k" })).toEqual({
      headers: { "X-Key": "k" },
      credentials: "same-origin",
    });
  });

  describe.each([undefined, ""])("with the base-url %j", (base) => {
    it.each([
      ["/items"],
      ["items"],
      ["?page=2"],
      [`${location.origin}/items`],
    ])("sends them with %s, on the page's origin", async (url) => {
      const warn = vi.spyOn(console, "warn");
      expect(await carried(url, base)).toEqual({
        headers: { Authorization: "Bearer t" },
        credentials: "include",
      });
      expect(warn).not.toHaveBeenCalled();
    });

    it.each([
      "https://cdn.other.org/x",
      "//cdn.other.org/x",
    ])("keeps the headers from %s, on another origin, and says so", async (url) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      expect(await carried(url, base)).toEqual({ headers: {}, credentials: "include" });
      expect(warn.mock.calls.flat().join("\n")).toContain("Set app.http.base-url");
    });
  });

  it("says once per app that the headers were kept back", async () => {
    stubFetch(() => new Response("null"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const app = { headers: () => ({ Authorization: "Bearer t" }) };
    await httpFetch("GET", { url: "https://a.example/x" }, app);
    await httpFetch("GET", { url: "https://b.example/x" }, app);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain("https://a.example/x");
  });

  describe("on a page whose base URL is not its location", () => {
    const sent = { headers: { Authorization: "Bearer t" }, credentials: "include" };
    const withheld = { ...sent, headers: {} };

    function pageAt(href: string, origin: string, baseURI: string): void {
      vi.stubGlobal("location", { href });
      vi.stubGlobal("origin", origin);
      vi.spyOn(document, "baseURI", "get").mockReturnValue(baseURI);
      vi.spyOn(console, "warn").mockImplementation(() => {});
    }

    it.each([
      ["items", undefined, withheld],
      ["items", "/api", { headers: {}, credentials: "same-origin" }],
      ["https://app.example/items", undefined, sent],
      ["items", "https://app.example", sent],
      ["https://cdn.example/items", "https://cdn.example", sent],
    ])("reads %s under the base-url %j against its <base href>", async (url, base, carries) => {
      pageAt("https://app.example/a", "https://app.example", "https://cdn.example/x/");
      expect(await carried(url, base)).toEqual(carries);
    });

    it.each([
      ["items", undefined, sent],
      ["items", "/api", sent],
      ["https://app.example/items", undefined, sent],
      ["https://cdn.example/items", undefined, withheld],
    ])("reads %s under the base-url %j in an about:srcdoc frame", async (url, base, carries) => {
      for (const origin of ["https://app.example", "null"]) {
        pageAt("about:srcdoc", origin, "https://app.example/run");
        expect(await carried(url, base)).toEqual(carries);
      }
    });

    it("keeps them from the <base href> of an about:srcdoc frame", async () => {
      pageAt("about:srcdoc", "https://app.example", "https://cdn.example/");
      expect(await carried("items")).toEqual(withheld);
    });
  });

  describe("where there is no page, as on a server", () => {
    beforeEach(() => {
      vi.stubGlobal("location", undefined);
      vi.stubGlobal("document", undefined);
    });

    it("sends a relative url to the origin it is given, and the headers with it", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const sent = vi.fn<typeof fetch>(async () => Response.json(null));
      vi.stubGlobal("fetch", sent);
      const cfg = { headers: () => ({ "X-App": "a" }) };
      const to = (url: string) =>
        httpFetch("GET", { url, decode: "json" }, cfg, undefined, "https://kumiki.example/x");
      for (const url of ["/items?a=1", "items", "https://kumiki.example/b", "https://api.test/"]) {
        await to(url);
      }
      const sentTo = sent.mock.calls.map(([url, init]) => [
        url,
        (init?.headers as Record<string, string>)["X-App"],
      ]);
      expect(sentTo).toEqual([
        ["https://kumiki.example/items?a=1", "a"],
        ["https://kumiki.example/items", "a"],
        ["https://kumiki.example/b", "a"],
        ["https://api.test/", undefined],
      ]);
    });

    it("sends none without one, and names the option", async () => {
      const sent = vi.fn<typeof fetch>();
      vi.stubGlobal("fetch", sent);
      expect(await httpFetch("GET", { url: "/items" })).toMatchObject({
        kind: "err",
        final: true,
        value: {
          status: 0,
          message: expect.stringMatching(
            /"\/items" names no server.*give renderToString an origin/,
          ),
        },
      });
      expect(sent).not.toHaveBeenCalled();
    });
  });
});

describe("httpFetch: what each decoder delivers", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  /** `日本語` is three characters and nine UTF-8 bytes, so a text and its bytes cannot be confused. */
  const NIHONGO = "日本語";
  const NIHONGO_UTF8 = [0xe6, 0x97, 0xa5, 0xe6, 0x9c, 0xac, 0xe8, 0xaa, 0x9e];

  it.each<[string, unknown, BodyInit, unknown]>([
    [
      "`Decoder.Bytes`: the body's bytes, not its text",
      "bytes",
      NIHONGO,
      new Uint8Array(NIHONGO_UTF8),
    ],
    // Read as text, 0xff becomes U+FFFD, so bytes taken from the text would be different bytes.
    [
      "`Decoder.Bytes`: bytes that are not UTF-8, as received",
      "bytes",
      new Uint8Array([0xff, 0x00, 0x80]),
      new Uint8Array([0xff, 0x00, 0x80]),
    ],
    ["`Decoder.Text`: the body's text", "text", NIHONGO, NIHONGO],
    ["`Decoder.None`: Unit, without the body", "none", NIHONGO, null],
    ["`Decoder.Json`: the parsed body", "json", JSON.stringify({ n: NIHONGO }), { n: NIHONGO }],
    ["no decoder: the parsed body", undefined, JSON.stringify([1]), [1]],
    ["a `null` decoder: the parsed body", null, JSON.stringify([1]), [1]],
  ])("%s", async (_, decode, body, delivered) => {
    stubFetch(() => new Response(body, { status: 200 }));
    expect(await httpFetch("GET", { url: "/r", decode })).toStrictEqual({
      kind: "ok",
      value: delivered,
    });
  });

  // `HttpError.body` is `Text` whatever the request asked to decode a 2xx as.
  it("a non-2xx under `Decoder.Bytes` still carries the body's text", async () => {
    stubFetch(() => new Response(NIHONGO, { status: 404, statusText: "Not Found" }));
    const res = await httpFetch("GET", { url: "/r", decode: "bytes" });
    expect(res).toEqual({
      kind: "err",
      value: {
        status: 404,
        message: "Not Found",
        body: { _tag: "Some", _0: NIHONGO },
        headers: { "content-type": "text/plain;charset=UTF-8" },
      },
    });
  });

  // `map-request` builds an ordinary record, so `decode` can hold any value.
  it("a decode that is no decoder fails the effect, before any request", async () => {
    const { calls } = stubFetch(() => new Response(NIHONGO, { status: 200 }));
    const res = await httpFetch("GET", { url: "/r", decode: "TEXT" });
    expect(calls).toHaveLength(0);
    expect(res).toMatchObject({
      kind: "err",
      value: {
        status: 0,
        message: 'decode is "TEXT", which is not a Decoder',
        body: { _tag: "None" },
      },
    });
  });
});

describe("httpFetch request body", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  /** A `Multipart` body the way codegen builds it: a Map of tagged FormValues. */
  const multipart = (entries: Record<string, { _tag: string; _0: unknown }>) => ({
    _tag: "Multipart",
    _0: entries,
  });

  it("sends a FileV entry as its File and a BoolV entry as its text", async () => {
    const { calls } = stubFetch(() => new Response("ok"));
    const file = new File(["x"], "a.txt", { type: "text/plain" });
    const res = await httpFetch("POST", {
      url: "/up",
      decode: "text",
      body: multipart({
        doc: { _tag: "FileV", _0: { name: "a.txt", size: 1, type: "text/plain", _file: file } },
        agree: { _tag: "BoolV", _0: true },
      }),
    });
    expect(res.kind).toBe("ok");
    const fd = calls[0]?.init.body as FormData;
    expect(fd).toBeInstanceOf(FormData);
    expect(fd.get("doc")).toBe(file);
    expect(fd.get("agree")).toBe("true");
  });

  it("drops only the Content-Type of a Multipart body, keeping Accept and the global headers", async () => {
    const { calls } = stubFetch(() => new Response("{}"));
    await httpFetch(
      "POST",
      {
        url: "/up",
        decode: "json",
        headers: { "content-type": "multipart/form-data" },
        body: multipart({ agree: { _tag: "BoolV", _0: true } }),
      },
      { headers: () => ({ Authorization: "Bearer t" }) },
    );
    expect(calls[0]?.init.headers).toEqual({
      Accept: "application/json",
      Authorization: "Bearer t",
    });
  });

  it.each([
    ["the effect's", { "Content-Type": undefined }, undefined],
    ["a global", undefined, { "Content-Type": undefined }],
  ])("keeps the default Content-Type when %s value for it is undefined", async (_, own, global) => {
    // The types rule this out, but a field a predicate-free `Decoder.Json(T)` let through
    // missing reaches the handler as `undefined`.
    const { calls } = stubFetch(() => new Response("{}"));
    await httpFetch(
      "POST",
      {
        url: "/x",
        headers: own as unknown as Record<string, string> | undefined,
        body: { _tag: "Json", _0: { a: 1 } },
      },
      global ? { headers: () => global as unknown as Record<string, string> } : undefined,
    );
    expect(calls[0]?.init.headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
    });
  });

  it("fails a FileV that holds no file, without making a request", async () => {
    // A `File` decoded from JSON has `_file: {}`: the handle on the picked file does not survive JSON.
    const { calls } = stubFetch(() => new Response("ok"));
    const res = await httpFetch("POST", {
      url: "/up",
      decode: "text",
      body: multipart({
        doc: { _tag: "FileV", _0: { name: "a.txt", size: 1, type: "text/plain", _file: {} } },
      }),
    });
    expect(calls).toHaveLength(0);
    expect(res.kind).toBe("err");
    if (res.kind !== "err") return;
    const v = res.value as { status: number; message: string };
    expect(v.status).toBe(0);
    expect(v.message).toContain('"doc"');
  });

  it.each(["GET", "HEAD"])("sends no body and no Content-Type for a %s", async (method) => {
    const { calls } = stubFetch(() => new Response(null));
    await httpFetch(method, { url: "/q", body: { _tag: "Json", _0: { a: 1 } } });
    expect(calls[0]?.init.body).toBeUndefined();
    expect(calls[0]?.init.headers).toEqual({ Accept: "application/json" });
  });

  it.each([
    ["no decoder", undefined, { Accept: "application/json" }],
    ["Decoder.Json(T) as the sentinel", "json", { Accept: "application/json" }],
    ["Decoder.Json(T) as a check", () => undefined, { Accept: "application/json" }],
    ["Decoder.Text", "text", {}],
    ["Decoder.Bytes", "bytes", {}],
    ["Decoder.None", "none", {}],
  ])("sends the Accept that %s implies", async (_, decode, expected) => {
    const { calls } = stubFetch(() => new Response("null"));
    await httpFetch("GET", { url: "/q", decode });
    expect(calls[0]?.init.headers).toEqual(expected);
  });
});

describe("the HttpError's body", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  const some = (text: string) => ({ _tag: "Some", _0: text });
  const none = { _tag: "None" };

  /** The `status` and `body` of the HttpError `run` fails with. */
  async function failure(run: Promise<EffectResult>): Promise<{ status: number; body: unknown }> {
    const res = await run;
    if (res.kind !== "err") throw new Error(`expected an err, got ${JSON.stringify(res)}`);
    const { status, body } = res.value as { status: number; body: unknown };
    return { status, body };
  }

  /** A response whose body stream fails as soon as it is read. */
  const unreadable = (status: number) =>
    new Response(
      new ReadableStream({
        start(c) {
          c.error(new TypeError("stream reset"));
        },
      }),
      { status },
    );

  const refuseAll = () => ({ kind: "err", value: { kind: "nonempty", args: [], path: [] } });
  const unsendable = {
    _tag: "Multipart",
    _0: { doc: { _tag: "FileV", _0: { name: "a.txt", size: 1, type: "text/plain", _file: {} } } },
  };

  it.each<[string, () => Response | Promise<Response>, number, unknown, Record<string, unknown>?]>([
    [
      "a 404 with a body",
      () => new Response("report 7 was archived", { status: 404 }),
      404,
      some("report 7 was archived"),
    ],
    ["a 404 with an empty body", () => new Response("", { status: 404 }), 404, some("")],
    ["a 401", () => new Response("sign in first", { status: 401 }), 401, some("sign in first")],
    ["a 503", () => new Response("busy", { status: 503 }), 503, some("busy")],
    [
      "a 2xx that does not parse",
      () => new Response("<html>Created</html>", { status: 201 }),
      201,
      some("<html>Created</html>"),
    ],
    [
      "a 2xx whose value the declared type refuses",
      () => new Response('{"name":""}', { status: 200 }),
      200,
      some('{"name":""}'),
      { decode: refuseAll },
    ],
    ["a non-2xx whose body cannot be read", () => unreadable(500), 500, none],
    ["a network failure", () => Promise.reject(new TypeError("Failed to fetch")), 0, none],
    ["a request body that cannot be sent", () => new Response("ok"), 0, none, { body: unsendable }],
  ])("gives %s its status and body", async (_, respond, status, body, input) => {
    stubFetch(respond);
    expect(await failure(httpFetch("POST", { url: "/r", ...input }))).toEqual({ status, body });
  });

  it("hands a 2xx's check the value it parsed, and delivers what the check read", async () => {
    stubFetch(() => new Response('{"name":"a","note":"x"}', { status: 200 }));
    const named = { name: "a" };
    const given: unknown[] = [];
    const keepName = (v: unknown) => {
      given.push(v);
      return { kind: "ok", value: named };
    };
    const got = await httpFetch("GET", { url: "/r", decode: keepName });
    expect(given).toStrictEqual([{ name: "a", note: "x" }]);
    expect(got).toStrictEqual({ kind: "ok", value: named });
    expect(got.value).toBe(named);
  });

  it("refuses a 2xx whose check answers neither ok nor err as a decode failure", async () => {
    stubFetch(() => new Response('{"name":"a"}', { status: 200 }));
    expect(await httpFetch("GET", { url: "/r", decode: () => undefined })).toMatchObject({
      kind: "err",
      value: {
        status: 200,
        message: "decode failed: decode answered undefined, not {kind, value}",
        body: some('{"name":"a"}'),
      },
    });
  });

  // A recursive type's check overflows the stack on a value nested deep enough.
  it("refuses a 2xx whose check throws as a decode failure carrying the text", async () => {
    stubFetch(() => new Response("[[[1]]]", { status: 200 }));
    const tooDeep = () => {
      throw new RangeError("Maximum call stack size exceeded");
    };
    expect(await httpFetch("GET", { url: "/r", decode: tooDeep })).toMatchObject({
      kind: "err",
      value: {
        status: 200,
        message: "decode failed: RangeError: Maximum call stack size exceeded",
        body: some("[[[1]]]"),
      },
    });
  });
});
