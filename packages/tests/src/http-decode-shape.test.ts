import { httpRequests, readHttpFixture, useHttpFixture } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import type { CapabilityProvider } from "@kumikijs/runtime";
import { afterEach, describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import { clickContaining, tick, waitUntil, withMounted } from "./helpers/dom.ts";
import { type FetchDouble, stubFetch } from "./helpers/http-double.ts";
import { loadApp, loadSource } from "./helpers/load.ts";

const EXAMPLE = regression("decode-checks-shape");
const DROPS_KEYS = regression("decode-drops-undeclared-keys");

// 2026-03-07T10:00:00Z
const AT = 1772877600000;

/** A program whose one http.get decodes into `type`, keeping `.ok` and `.err` whole in slots. */
const program = (types: string, type: string): string => `${types}
slot got : Option(${type}) = None
slot err : Option(HttpError) = None

effect load cap=http.get
            in=Unit
            out=Result(${type}, HttpError)
            retry=exponential(3, 20ms, 2.0)
            map-request={url: "/api", decode: Decoder.Json(${type})}

reducer go  on=ui.click(Go)     do= emit load()
reducer ok  on=load.ok($v, _)   do= got := Some($v)
reducer bad on=load.err($e, _)  do= err := Some($e)

tile Go = button(text="Go")
tile App = column(Go)

app D
    caps   = [http.get]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

const USER = program("type User = {id: Int, name: Text}", "User");
const BOOKING = program("type Booking = {iso: Time, ms: Time, off: Time}", "Booking");
const TREE = program("type Tree = {v: Int, kids: List(Tree)}", "Tree");

type Settled = { got: unknown; err: unknown; calls: number };

describe("Decoder.Json(T) through the built-in http handler", () => {
  let double: FetchDouble | undefined;

  afterEach(() => {
    double?.restore();
    double = undefined;
    useHttpFixture(null);
  });

  /** Click Go against a 200 answering `text`, and return what `.ok` and `.err` stored. */
  async function answer(src: string, body: unknown, text = JSON.stringify(body)): Promise<Settled> {
    double = stubFetch(() => new Response(text, { status: 200 }));
    const app = await loadSource(src);
    return withMounted(app, async (root) => {
      const live = defined(app.live, "the app's live map") as Record<string, { _tag?: string }>;
      clickContaining(root, "Go");
      await waitUntil(() => live.got?._tag === "Some" || live.err?._tag === "Some", {
        timeoutMs: 3000,
      });
      // Longer than the backoff, so a retry would be seen.
      await tick(200);
      return { got: live.got, err: live.err, calls: double?.calls.length ?? 0 };
    });
  }

  const headers = { "content-type": "text/plain;charset=UTF-8" };

  const refused = (message: string, body: unknown) => ({
    _tag: "Some",
    _0: { status: 200, message, body: { _tag: "Some", _0: JSON.stringify(body) }, headers },
  });

  it.each([
    {
      what: "a field of the wrong type",
      body: { id: "7", title: "not a user" },
      message: "decode failed: expected Int at .id",
    },
    { what: "a missing field", body: { id: 7 }, message: "decode failed: missing at .name" },
    { what: "a body that is no record", body: [7, "Ann"], message: "decode failed: expected User" },
  ])("refuses $what as .err, sent once, and .ok never sees it", async ({ body, message }) => {
    const settled = await answer(USER, body);
    expect(settled).toEqual({ got: { _tag: "None" }, err: refused(message, body), calls: 1 });
  });

  it("refuses an id that a number rounds to another's, which the body carries whole", async () => {
    const text = '{"id": 1234567890123456789, "name": "Ann"}';
    const settled = await answer(USER, undefined, text);
    const message = "decode failed: 1234567890123456800 is past the integers an Int holds at .id";
    const body = { _tag: "Some", _0: text };
    expect(settled).toEqual({
      got: { _tag: "None" },
      err: { _tag: "Some", _0: { status: 200, message, body, headers } },
      calls: 1,
    });
  });

  it("still delivers a body that is a User to .ok as it came", async () => {
    const settled = await answer(USER, { id: 7, name: "Ann" });
    expect(settled.got).toEqual({ _tag: "Some", _0: { id: 7, name: "Ann" } });
    expect(settled.err).toEqual({ _tag: "None" });
  });

  it("reads a key that is a reserved word into the field of that name", async () => {
    const src = program("type Happening = {id: Int, type: Text}", "Happening");
    const settled = await answer(src, { id: 1, type: "click" });
    expect(settled.got).toEqual({ _tag: "Some", _0: { id: 1, type: "click" } });
  });

  // The runtime tells a variant from a record by its `_tag` field.
  it("drops the keys a User does not declare, _tag among them, so .ok gets a User", async () => {
    const settled = await answer(USER, { _tag: "a", id: 7, name: "Ann", title: "dropped" });
    expect(settled.got).toEqual({ _tag: "Some", _0: { id: 7, name: "Ann" } });
    expect(settled.err).toEqual({ _tag: "None" });
  });

  it("reads each Time field from ISO text or a number of milliseconds", async () => {
    const body = { iso: "2026-03-07T10:00:00Z", ms: AT, off: "2026-03-07T19:00:00+09:00" };
    const settled = await answer(BOOKING, body);
    expect(settled.got).toEqual({ _tag: "Some", _0: { iso: AT, ms: AT, off: AT } });
  });

  it.each([
    { field: "ms", at: "1772877600000" },
    { field: "off", at: "2026-03-07T10:00:00+0000" },
  ])("refuses $at at .$field, which Time.parse refuses", async ({ field, at }) => {
    const body = { iso: "2026-03-07T10:00:00Z", ms: AT, off: AT, [field]: at };
    const settled = await answer(BOOKING, body);
    expect(settled.got).toEqual({ _tag: "None" });
    expect(settled.err).toEqual(refused(`decode failed: expected Time at .${field}`, body));
  });

  // `JSON.parse` takes text nested this deep, and a recursive type's check overflows the stack on it.
  it("refuses a body nested deeper than the check can walk as a decode failure", async () => {
    const depth = 50_000;
    const text = `${'{"v":0,"kids":['.repeat(depth)}${"]}".repeat(depth)}`;
    const settled = await answer(TREE, undefined, text);
    expect(settled.got).toEqual({ _tag: "None" });
    expect(settled.err).toEqual({
      _tag: "Some",
      _0: {
        status: 200,
        message: expect.stringMatching(/^decode failed: RangeError/),
        body: { _tag: "Some", _0: text },
        headers,
      },
    });
    expect(settled.calls).toBe(1);
  });

  it("shows `decode-checks-shape`'s refusal and the instant it read, through its own fixture", async () => {
    useHttpFixture(readHttpFixture(EXAMPLE));
    const app = await loadApp(EXAMPLE);
    const text = await withMounted(app, async (root) => {
      await waitUntil(() => !(root.textContent ?? "").includes("loading"), { timeoutMs: 3000 });
      await tick(200);
      return root.textContent ?? "";
    });
    expect(text).toContain("user: 200 decode failed: expected Int at .id");
    expect(text).toContain(`booking: an hour later is ${AT + 3_600_000}`);
    expect(httpRequests().filter((r) => r === "GET /api/user")).toHaveLength(1);
  });

  it("shows the drop-keys example's record without the keys its fixture sends beside it", async () => {
    useHttpFixture(readHttpFixture(DROPS_KEYS));
    const app = await loadApp(DROPS_KEYS);
    const text = await withMounted(app, async (root) => {
      await waitUntil(() => !(root.textContent ?? "").includes("loading"), { timeoutMs: 3000 });
      return root.textContent ?? "";
    });
    expect(text).toContain("item: {n: 1}, equal to {n=1}: true");
  });
});

describe("Decoder.Json(T) through a host provider", () => {
  // A provider parses the body itself, and delivers the value the request's `decode` read from it.
  it("delivers to .ok the User the check read, without the keys a User does not declare", async () => {
    const given: unknown[] = [];
    const provider: CapabilityProvider = (input) => {
      const { decode } = input as { decode: (v: unknown) => { kind: string; value: unknown } };
      const parsed = JSON.parse('{"_tag":"a","id":7,"name":"Ann","title":"dropped"}');
      given.push(parsed);
      const read = decode(parsed);
      return read.kind === "ok"
        ? { kind: "ok", value: read.value }
        : { kind: "err", value: { message: "refused" } };
    };
    const app = await loadSource(USER);
    const got = await withMounted(
      app,
      async (root) => {
        const live = defined(app.live, "the app's live map") as Record<string, { _tag?: string }>;
        clickContaining(root, "Go");
        await waitUntil(() => live.got?._tag === "Some", { timeoutMs: 3000 });
        return live.got;
      },
      { providers: { "http.get": provider } },
    );
    expect(got).toStrictEqual({ _tag: "Some", _0: { id: 7, name: "Ann" } });
    expect(given).toStrictEqual([{ _tag: "a", id: 7, name: "Ann", title: "dropped" }]);
  });
});

describe("Decoder.Json(T) through the built-in storage handler", () => {
  // A stored tag can read back as an object JSON never makes, such as the bytes of a `Bytes`.
  it.each([
    {
      what: "a field of the wrong type",
      type: "{n: Int}",
      stored: JSON.stringify({ n: "1" }),
      why: "decode failed: expected Int at .n",
    },
    {
      what: "a Bytes in place of a Map",
      type: "Map(Int, Int)",
      stored: '~{"$bytes":"AAEC"}',
      why: "decode failed: expected Map(Int, Int)",
    },
    {
      what: "a Bytes in place of a Map field",
      type: "{m: Map(Int, Int)}",
      stored: '~{"m":{"$bytes":"AAEC"}}',
      why: "decode failed: expected Map(Int, Int) at .m",
    },
  ])("refuses $what with the Text its out= declares", async ({ type, stored, why }) => {
    const app = await loadSource(`slot why : Text = ""

effect load cap=storage.read
            in=Unit
            out=Result(Option(${type}), Text)
            map-request={key: "count", decode: Decoder.Json(${type})}

reducer boot on=app.start      do= emit load()
reducer bad  on=load.err($e, _) do= why := $e

tile App = column(text(why))

app S
    caps   = [storage.read]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`);
    localStorage.setItem("count", stored);
    const seen = await withMounted(app, async () => {
      const live = defined(app.live, "the app's live map") as Record<string, unknown>;
      await waitUntil(() => live.why !== "", { timeoutMs: 3000 });
      return live.why;
    });
    expect(seen).toBe(why);
  });

  it.each([
    { storage: localStorage, cap: "storage.read" },
    { storage: sessionStorage, cap: "session.read" },
  ])("drops the keys a record in $cap's storage does not declare, so .ok gets it", async ({
    storage,
    cap,
  }) => {
    const app = await loadSource(`slot got : Option({n: Int}) = None

effect load cap=${cap}
            in=Unit
            out=Result(Option({n: Int}), Text)
            map-request={key: "item", decode: Decoder.Json({n: Int})}

reducer boot on=app.start      do= emit load()
reducer ok   on=load.ok($v, _) do= got := $v

tile App = column(text("x"))

app S
    caps   = [${cap}]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`);
    storage.setItem("item", JSON.stringify({ _tag: "a", n: 1, note: "dropped" }));
    const got = await withMounted(app, async () => {
      const live = defined(app.live, "the app's live map") as Record<string, { _tag?: string }>;
      await waitUntil(() => live.got?._tag === "Some", { timeoutMs: 3000 });
      return live.got;
    });
    expect(got).toEqual({ _tag: "Some", _0: { n: 1 } });
  });
});
