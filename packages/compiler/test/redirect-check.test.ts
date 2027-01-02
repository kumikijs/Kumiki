import { describe, expect, it } from "vitest";
import { checkSource, locatedOf, textAt } from "./helpers/diagnostics.ts";

const PAGES = `tile Home = page(heading("home"))
tile Item = page(heading("item"))
tile NotFound = page(heading("404"))`;

/** A program whose app routes are `entries`, around a page at `/` and the 404 entry. */
function app(entries: string, defs = PAGES): string {
  return `${defs}
app M
    caps   = []
    routes = {
        "/" -> Home,
        ${entries},
        "/404" -> NotFound
    }
    init   = []`;
}

/** A program whose `/s/*` parent declares `children` as its sub-routes. */
function nested(children: string, entries = '"/items/:id" -> Item'): string {
  return app(
    `"/s/*" -> Layout, ${entries}`,
    `${PAGES}
tile SHome = page(heading("section home"))
tile Layout
    sub-routes = {
        ${children},
        "/s" -> SHome
    }
    = page(route-outlet())`,
  );
}

describe("E0125: a redirect target names only what its source binds", () => {
  it("accepts a parameter the source binds", () => {
    expect(locatedOf(app('"/old/:id" ->> "/items/:id", "/items/:id" -> Item'))).toEqual([]);
  });

  it("accepts a parameter the source binds at another position", () => {
    expect(locatedOf(app('"/u/:id/edit" ->> "/items/:id", "/items/:id" -> Item'))).toEqual([]);
  });

  it("accepts a wildcard rest the source binds", () => {
    expect(locatedOf(app('"/docs/*" ->> "/help/*", "/help/*" -> Item'))).toEqual([]);
  });

  it("accepts a wildcard source whose target drops the rest", () => {
    expect(locatedOf(app('"/docs/*" ->> "/"'))).toEqual([]);
  });

  it.each([
    '"/old/:id" ->> "/items/:id?ref=x"',
    '"/old/:id" ->> "/items/:id#top"',
    '"/old/:id" ->> "/items/:id?ref=:key"',
  ])("does not read the query or the hash of %s for names", (entry) => {
    expect(locatedOf(app(`${entry}, "/items/:id" -> Item`))).toEqual([]);
  });

  it("reports a target parameter the source does not bind, at the redirect entry", () => {
    const src = app('"/old/:id" ->> "/items/:key", "/items/:key" -> Item');
    const found = locatedOf(src);
    expect(found.map((d) => [d.code, d.message])).toEqual([
      [
        "E0125",
        'Redirect "/old/:id" ->> "/items/:key" names ":key", which "/old/:id" does not bind',
      ],
    ]);
    const [d] = found;
    expect(d && textAt(src, d)).toMatch(/^"\/old\/:id" ->>/);
  });

  it("reports a parameter written into the target of a static source", () => {
    expect(
      locatedOf(app('"/old" ->> "/items/:id", "/items/:id" -> Item')).map((d) => d.code),
    ).toEqual(["E0125"]);
  });

  it("reports a wildcard in the target of a source that has none", () => {
    expect(
      locatedOf(app('"/old/:id" ->> "/help/*", "/help/*" -> Item')).map((d) => d.message),
    ).toEqual(['Redirect "/old/:id" ->> "/help/*" names "*", which "/old/:id" does not bind']);
  });

  it("reports a parameter written after the source's wildcard, which binds nothing", () => {
    expect(
      locatedOf(app('"/a/*/:id" ->> "/b/:id", "/b/:id" -> Item')).map((d) => d.message),
    ).toEqual(['Redirect "/a/*/:id" ->> "/b/:id" names ":id", which "/a/*/:id" does not bind']);
  });

  it("reports each unbound name once", () => {
    expect(
      locatedOf(app('"/old" ->> "/:a/:b/:a", "/:a/:b/:c" -> Item')).map((d) => d.message),
    ).toEqual([
      'Redirect "/old" ->> "/:a/:b/:a" names ":a", which "/old" does not bind',
      'Redirect "/old" ->> "/:a/:b/:a" names ":b", which "/old" does not bind',
    ]);
  });

  it("reports a sub-route redirect the same way, at its entry", () => {
    const src = nested('"/s/u/:uid" ->> "/s/users/:id"');
    const found = locatedOf(src);
    expect(found.map((d) => d.message)).toEqual([
      'Redirect "/s/u/:uid" ->> "/s/users/:id" names ":id", which "/s/u/:uid" does not bind',
    ]);
    const [d] = found;
    expect(d && textAt(src, d)).toMatch(/^"\/s\/u\/:uid" ->>/);
  });

  it("accepts a sub-route redirect whose target names what its source binds", () => {
    expect(locatedOf(nested('"/s/u/:uid" ->> "/items/:uid"'))).toEqual([]);
  });
});

/** E0125's message for a redirect from `source` to `target`, which names an origin of its own. */
const offOrigin = (source: string, target: string): string =>
  `Redirect "${source}" ->> "${target}" leaves the app: a redirect lands on a path this app ` +
  `serves, and "${target}" names an origin of its own — to send a visitor there, render a ` +
  `link(to="${target}")`;

describe("E0125: a redirect target is a path this app serves", () => {
  it.each([
    "https://example.com/away",
    "http://example.com/a?ref=x#top",
    "HTTPS://Example.com",
    "//cdn.example.com/a",
    "mailto:me@example.com",
    "tel:+81-3-0000-0000",
    "http:b",
    "HTTP:/x",
    "http:x",
    " http:b",
    "http://[",
    "//",
    "//[",
    "//a:99999",
    "//exa mple.com",
  ])("reports %s, which names an origin of its own, at the redirect entry", (target) => {
    const src = app(`"/old" ->> "${target}"`);
    expect(checkSource(src).map((d) => [d.code, d.kind, d.message])).toEqual([
      ["E0125", "redirect-off-origin", offOrigin("/old", target)],
    ]);
    const [d] = locatedOf(src);
    expect(d && textAt(src, d)).toMatch(/^"\/old" ->>/);
  });

  it.each([
    "/items/1",
    "items/1",
    "../items/1",
    "/items/1?ref=x#top",
    "/http://example.com",
  ])("accepts %s, a path or one relative to the source", (target) => {
    expect(locatedOf(app(`"/old/x" ->> "${target}", "/*" -> Item`))).toEqual([]);
  });

  it.each([
    ["/old", ".//evil.com"],
    ["/a/b", "..//evil.com"],
    ["/old", "/.//evil.com"],
  ])("accepts %s ->> %s, which resolves against its source to the path //evil.com", (source, target) => {
    expect(locatedOf(app(`"${source}" ->> "${target}", "/*" -> Item`))).toEqual([]);
  });

  it.each([
    ['"/go/:x" ->> ":x"'],
    ['"/go/*" ->> "*"'],
  ])("accepts %s, whose origin only the visitor's URL decides", (entry) => {
    expect(locatedOf(app(entry))).toEqual([]);
  });

  it("is the one report for a target that also names a parameter its source does not bind", () => {
    expect(
      locatedOf(app('"/u/:id" ->> "https://example.com/users/:key"')).map((d) => d.message),
    ).toEqual([offOrigin("/u/:id", "https://example.com/users/:key")]);
  });

  it("reports a target that names its source's own parameter all the same", () => {
    expect(
      locatedOf(app('"/u/:id" ->> "https://example.com/users/:id"')).map((d) => d.message),
    ).toEqual([offOrigin("/u/:id", "https://example.com/users/:id")]);
  });

  it("is not a cycle, though the target's path is the source's own", () => {
    expect(
      locatedOf(app('"/a" ->> "https://example.com/a"')).map((d) => [d.code, d.message]),
    ).toEqual([["E0125", offOrigin("/a", "https://example.com/a")]]);
  });

  it("ends a chain of static redirects, which reaches no cycle through it", () => {
    expect(locatedOf(app('"/a" ->> "/b", "/b" ->> "//example.com/a"')).map((d) => d.code)).toEqual([
      "E0125",
    ]);
  });

  it("reports a sub-route redirect the same way, at its entry", () => {
    const src = nested('"/s/away" ->> "https://example.com/s"');
    const found = locatedOf(src);
    expect(found.map((d) => d.message)).toEqual([offOrigin("/s/away", "https://example.com/s")]);
    const [d] = found;
    expect(d && textAt(src, d)).toMatch(/^"\/s\/away" ->>/);
  });

  it("leaves a /404 redirect to E0001, since it is never followed", () => {
    const src = `${PAGES}
app M
    caps   = []
    routes = {"/" -> Home, "/404" ->> "https://example.com"}
    init   = []`;
    expect(checkSource(src).map((d) => [d.code, d.kind])).toEqual([["E0001", "404-is-redirect"]]);
  });
});

describe("E0010: a chain of static redirects reaches a page", () => {
  it("accepts a chain that ends on a page", () => {
    expect(locatedOf(app('"/v1" ->> "/v2", "/v2" ->> "/"'))).toEqual([]);
  });

  it("reports two redirects that send a path back and forth, once, at the first", () => {
    const src = app('"/a" ->> "/b", "/b" ->> "/a"');
    const found = locatedOf(src);
    expect(found.map((d) => [d.code, d.message])).toEqual([
      ["E0010", 'Redirect "/a" comes back to itself (/a ->> /b ->> /a)'],
    ]);
    const [d] = found;
    expect(d && textAt(src, d)).toMatch(/^"\/a" ->> "\/b"/);
  });

  it("names the cycle from the entry declared first, whichever one it enters by", () => {
    expect(
      locatedOf(app('"/start" ->> "/c", "/a" ->> "/b", "/b" ->> "/c", "/c" ->> "/a"')).map(
        (d) => d.message,
      ),
    ).toEqual(['Redirect "/a" comes back to itself (/a ->> /b ->> /c ->> /a)']);
  });

  it("reports a redirect to its own path", () => {
    expect(locatedOf(app('"/a" ->> "/a"')).map((d) => d.message)).toEqual([
      'Redirect "/a" comes back to itself (/a ->> /a)',
    ]);
  });

  it("reports each cycle of one table", () => {
    expect(
      locatedOf(app('"/a" ->> "/b", "/b" ->> "/a", "/x" ->> "/x"')).map((d) => d.message),
    ).toEqual([
      'Redirect "/a" comes back to itself (/a ->> /b ->> /a)',
      'Redirect "/x" comes back to itself (/x ->> /x)',
    ]);
  });

  it("reports a cycle inside a sub-routes map", () => {
    const src = nested('"/s/a" ->> "/s/b", "/s/b" ->> "/s/a"');
    const found = locatedOf(src);
    expect(found.map((d) => [d.code, d.message])).toEqual([
      ["E0010", 'Redirect "/s/a" comes back to itself (/s/a ->> /s/b ->> /s/a)'],
    ]);
    const [d] = found;
    expect(d && textAt(src, d)).toMatch(/^"\/s\/a" ->>/);
  });

  it("accepts a chain inside a sub-routes map that ends on a child", () => {
    expect(locatedOf(nested('"/s/a" ->> "/s/b", "/s/b" ->> "/s"'))).toEqual([]);
  });

  it("follows a path to the entry declared first for it, as the runtime does", () => {
    expect(locatedOf(app('"/b" -> Item, "/a" ->> "/b", "/b" ->> "/a"')).map((d) => d.code)).toEqual(
      ["E0008"],
    );
  });

  it.each([
    [
      "a trailing slash names the path without it",
      '"/a" ->> "/b/", "/b" ->> "/a"',
      "/a ->> /b ->> /a",
    ],
    [
      "a relative target resolves against the path it redirects from",
      '"/docs/a" ->> "b", "/docs/b" ->> "a"',
      "/docs/a ->> /docs/b ->> /docs/a",
    ],
    ["a query in a target plays no part", '"/a" ->> "/b?x=1", "/b" ->> "/a"', "/a ->> /b ->> /a"],
  ])("compares paths as the runtime matches them: %s", (_rule, entries, loop) => {
    const [first] = loop.split(" ");
    expect(locatedOf(app(entries)).map((d) => d.message)).toEqual([
      `Redirect "${first}" comes back to itself (${loop})`,
    ]);
  });

  it("gives a path with a trailing slash to the entry declared first for it", () => {
    expect(locatedOf(app('"/a/" -> Home, "/a" ->> "/b", "/b" ->> "/a"'))).toEqual([]);
  });

  it("ends a chain in a sub-routes map at a path a top-level static route owns", () => {
    const src = nested(
      '"/s/a" ->> "/s/b", "/s/b" ->> "/s/a"',
      '"/items/:id" -> Item, "/s/b" -> Item',
    );
    // The map's own "/s/b" never applies, which is the report there instead.
    expect(locatedOf(src).map((d) => `${d.code} ${textAt(src, d)}`)).toEqual([
      'W0218 "/s/b" ->> "/s/a",',
    ]);
  });

  it("leaves a chain in a sub-routes map to W0218 where an app route takes every path of its keys", () => {
    const src = nested('"/s/a" ->> "/s/b", "/s/b" ->> "/s/a"', '"/s/:x" -> Item');
    expect(locatedOf(src).map((d) => `${d.code} ${textAt(src, d)}`)).toEqual([
      'W0218 "/s/a" ->> "/s/b", "/s/b" ->> "/s/a",',
      'W0218 "/s/b" ->> "/s/a",',
    ]);
  });

  it("accepts a chain that ends at the path /404 beside a catch-all redirect", () => {
    expect(locatedOf(app('"/gone" ->> "/404", "/*" ->> "/"'))).toEqual([]);
  });

  it("leaves a loop through a parameter to the runtime", () => {
    expect(locatedOf(app('"/p/:x" ->> "/q/:x", "/q/:x" ->> "/p/:x"'))).toEqual([]);
  });

  it("does not follow a redirect written at /404, which never owns a path", () => {
    const src = `${PAGES}
app M
    caps   = []
    routes = {"/" -> Home, "/a" ->> "/404", "/404" ->> "/a"}
    init   = []`;
    expect(locatedOf(src).map((d) => d.code)).toEqual(["E0001"]);
  });
});
