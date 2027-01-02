import { _stdlib, emptyRoute, httpFetch, requestUrl } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { linkTarget, routing } from "../src/router.ts";

const page = (text: string) => ({ kind: "text", text }) as const;
const ROUTES = [{ pattern: "/search", tile: () => page("search") }];

const routeAt = (path: string) =>
  routing.parseLocation(ROUTES, routing.createRouter("memory", path).read());

const sent = async (body: unknown): Promise<BodyInit | null | undefined> => {
  const fetched = vi.fn(async () => new Response("ok"));
  vi.stubGlobal("fetch", fetched);
  await httpFetch("POST", { url: "/x", body }, undefined);
  const [, init] = fetched.mock.calls[0] as unknown as [string, RequestInit];
  return init.body;
};

afterEach(() => vi.unstubAllGlobals());

describe("several values under one key", () => {
  it.each<[name: string, query: Record<string, string | string[]>, url: string]>([
    ["in the order of the list", { tag: ["b", "a"] }, "/s?tag=b&tag=a"],
    ["beside a key with one value", { sort: "name", tag: ["a", "b"] }, "/s?sort=name&tag=a&tag=b"],
    ["the same value twice", { tag: ["a", "a"] }, "/s?tag=a&tag=a"],
    ["no value, which leaves the key out", { tag: [], q: "x" }, "/s?q=x"],
    ["no value at all", { tag: [] }, "/s"],
    ["each encoded", { "a&b": ["1 2", "3&4"] }, "/s?a%26b=1+2&a%26b=3%264"],
  ])("are added to a URL: %s", (_, query, url) => {
    expect(requestUrl({ url: "/s", query }, undefined)).toBe(url);
    expect(linkTarget("/s", {}, query)).toEqual({ to: url });
  });

  it("are sent in a form body", async () => {
    const body = { _tag: "Form", _0: { name: "kumi", tag: ["b", "a"], none: [] } };
    expect(await sent(body)).toBe("name=kumi&tag=b&tag=a");
  });

  it("are sent in a multipart body, each as the value it is", async () => {
    const file = (name: string) => ({
      _tag: "FileV",
      _0: { name, size: 1, type: "", _file: new File(["x"], name) },
    });
    const title = { _tag: "TextV", _0: "Trip" };
    const body = { _tag: "Multipart", _0: { title, photos: [file("b.png"), file("a.png")] } };
    const form = (await sent(body)) as FormData;
    expect([...form.keys()]).toEqual(["title", "photos", "photos"]);
    expect(form.getAll("title")).toEqual(["Trip"]);
    expect(form.getAll("photos").map((f) => (f as File).name)).toEqual(["b.png", "a.png"]);
  });
});

describe("a URL that repeats a key", () => {
  it("gives every value in `query-all`, and the last in `query`", () => {
    const route = routeAt("/search?tag=b&q=x&tag=a");
    expect(route.query).toEqual({ tag: "a", q: "x" });
    expect(route["query-all"]).toEqual({ tag: ["b", "a"], q: ["x"] });
  });

  it("keeps a key that an object has of its own", () => {
    const route = routeAt("/search?__proto__=a&__proto__=b&constructor=c");
    expect(Object.entries(route["query-all"])).toEqual([
      ["__proto__", ["a", "b"]],
      ["constructor", ["c"]],
    ]);
    expect(Object.entries(route.query)).toEqual([
      ["__proto__", "b"],
      ["constructor", "c"],
    ]);
  });

  it("is the URL the route leads back to", () => {
    expect(routing.href(routeAt("/search?tag=b&q=x&tag=a#top"))).toBe(
      "/search?tag=b&tag=a&q=x#top",
    );
  });
});

describe("the route a test seeds", () => {
  const seeded = (route: Record<string, unknown>) => {
    const live: Record<string, unknown> = {};
    _stdlib.resetLive(live, {}, { route });
    return live.route;
  };

  it("holds each value of a `query` it gives alone in `query-all`", () => {
    expect(seeded({ path: "/s", query: { tag: "a" } })).toEqual({
      ...emptyRoute(),
      path: "/s",
      query: { tag: "a" },
      "query-all": { tag: ["a"] },
    });
  });

  it("holds the last value of each key of a `query-all` it gives alone in `query`", () => {
    expect(seeded({ "query-all": { tag: ["a", "b"], none: [] } })).toEqual({
      ...emptyRoute(),
      query: { tag: "b" },
      "query-all": { tag: ["a", "b"], none: [] },
    });
  });

  it("holds both as given", () => {
    const both = { query: { tag: "b" }, "query-all": { tag: ["a", "b"] } };
    expect(seeded(both)).toEqual({ ...emptyRoute(), ...both });
  });
});
