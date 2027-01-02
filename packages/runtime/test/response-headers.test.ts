import { httpFetch, readJson } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runEffect } from "../src/effects.ts";
import type { DecodeCheck } from "../src/effects-decode.ts";

const respond = (response: () => Response) => vi.stubGlobal("fetch", async () => response());
const load = (decode: unknown) => httpFetch("GET", { url: "/x", decode }, undefined);

afterEach(() => vi.unstubAllGlobals());

describe("the headers of a response", () => {
  it("stand beside its status and its body where it is decoded whole", async () => {
    respond(() => Response.json([1], { status: 201, headers: { "X-Total-Count": "41" } }));
    expect(await load({ response: "json" })).toEqual({
      kind: "ok",
      value: {
        status: 201,
        headers: { "content-type": "application/json", "x-total-count": "41" },
        body: [1],
      },
    });
    expect(await load("json")).toEqual({ kind: "ok", value: [1] });
  });

  it.each([
    ["text", "a"],
    ["none", null],
  ])("go with a body read as %s", async (decode, body) => {
    respond(() => new Response("a", { headers: { link: "</x?page=2>; rel=next" } }));
    expect(await load({ response: decode })).toMatchObject({
      value: { headers: { link: "</x?page=2>; rel=next" }, body },
    });
  });

  it("are in the error of a refused request, and of a body that does not decode", async () => {
    respond(() => new Response("busy", { status: 503, headers: { "Retry-After": "7" } }));
    expect(await load("json")).toMatchObject({
      kind: "err",
      value: { status: 503, headers: { "retry-after": "7" } },
    });
    respond(() => new Response("<p>", { headers: { Server: "proxy" } }));
    expect(await load({ response: "json" })).toMatchObject({
      kind: "err",
      value: { status: 200, body: { _0: "<p>" }, headers: { server: "proxy" } },
    });
  });

  it("leave out the cookies, which a browser shows no page", async () => {
    const headers = { "Set-Cookie": "session=1", ETag: "v1" };
    vi.stubGlobal("fetch", async () => ({
      ok: false,
      status: 401,
      text: async () => "",
      headers: Object.entries(headers),
    }));
    expect(await load("json")).toMatchObject({ value: { headers: { etag: "v1" } } });
    expect(JSON.stringify(await load("json"))).not.toContain("session=1");
  });

  it("are none where there is no response", async () => {
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("offline")));
    expect(await load("json")).toMatchObject({ value: { status: 0, headers: {} } });
  });

  it("refuses what is no decoder inside a response, as it does outside of one", async () => {
    expect(await load({ response: 5 })).toMatchObject({
      kind: "err",
      final: true,
      value: { status: 0, message: "decode is 5, which is not a Decoder" },
    });
  });
});

describe("the failure of an effect that fails with an HttpError", () => {
  const caps = { has: () => true, provider: () => undefined };
  const failing = (invoke: () => Promise<unknown>, httpError = true) =>
    runEffect(
      {
        name: "load",
        cap: "http.get",
        httpError,
        invoke: async () => ({ kind: "err", value: await invoke() }),
      },
      null,
      caps,
      new AbortController().signal,
    );
  const error = { status: 503, message: "busy", body: { _tag: "None" } };

  it("has no headers where a provider gives none, and keeps those it gives", async () => {
    expect(await failing(async () => error)).toEqual({
      kind: "err",
      value: { ...error, headers: {} },
    });
    expect(await failing(async () => ({ ...error, headers: { "Retry-After": "7" } }))).toEqual({
      kind: "err",
      value: { ...error, headers: { "retry-after": "7" } },
    });
  });

  it.each([null, "x-id: 7", 7])("has none where a provider gives %j for them", async (headers) => {
    expect(await failing(async () => ({ ...error, headers }))).toEqual({
      kind: "err",
      value: { ...error, headers: {} },
    });
  });

  it("is an HttpError with no status where a provider throws", async () => {
    expect(await failing(() => Promise.reject(new Error("offline")))).toEqual({
      kind: "err",
      value: { status: 0, message: "Error: offline", body: { _tag: "None" }, headers: {} },
    });
  });

  it("stays as it is where it is no HttpError", async () => {
    expect(await failing(async () => error, false)).toEqual({ kind: "err", value: error });
    expect(await failing(async () => "busy")).toEqual({ kind: "err", value: "busy" });
  });
});

describe("readJson", () => {
  const even: DecodeCheck = (v) =>
    typeof v === "number" && v % 2 === 0
      ? { kind: "ok", value: v }
      : { kind: "err", value: { kind: "expected Even", args: [], path: ["n"] } };

  it("answers what the check read", () => {
    expect(readJson("4", even)).toEqual({ _tag: "Ok", _0: 4 });
  });

  it("says why a text is not what the check reads", () => {
    expect(readJson("3", even)).toEqual({
      _tag: "Err",
      _0: expect.stringContaining("expected Even"),
    });
    expect(readJson("{", even)).toEqual({
      _tag: "Err",
      _0: expect.stringContaining("SyntaxError"),
    });
  });
});
