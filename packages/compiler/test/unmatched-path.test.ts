import { describe, expect, it } from "vitest";
import { pointedDiagnosticsOf } from "./helpers/diagnostics.ts";

type Written = { child?: string; body?: string; defs?: string; routes?: string };

/** An app of a few routes whose `/` shows `child`, and whose click on it runs `body`. */
const program = ({ child = 'text("home")', body = "n := 1", defs = "", routes = "" }: Written) =>
  `slot n  : Int  = 0
slot id : Text = "a"
slot b  : Bool = true
${defs}
reducer go on=ui.click(Go) do= ${body}
tile Go       = button(text="go")
tile Home     = page(Go, ${child})
tile Post     = page(text("post"))
tile Settings = page(text("settings"))
app A
    caps   = [nav.push, nav.replace]
    routes = {"/" -> Home, "/posts" -> Post, "/posts/:id" -> Post, "/posts/:id/edit" -> Post,
              "/settings/*" -> Settings, "/404" -> Home${routes}}
    init   = []`;

const warningsOf = (written: Written): string[] =>
  pointedDiagnosticsOf(program(written)).map((d) => `${d.code} ${d.message}`);

const warned = (what: string, nearest?: string): string[] => [
  `W0233 No route matches ${what}${nearest === undefined ? "" : `; did you mean "${nearest}"?`} (see docs/spec/routing.md)`,
];

describe("a path no route matches", () => {
  it.each([
    ['"/psots/1"', '"/psots/1"', "/posts/:id"],
    ['"/psots"', '"/psots"', "/posts"],
    ['"/posts/1/edti"', '"/posts/1/edti"', "/posts/:id/edit"],
    ['"/setings/account"', '"/setings/account"', "/settings/*"],
    ['"/psots?page=2"', '"/psots?page=2"', "/posts"],
    ['"/psots/" + id', 'a path that begins with "/psots/"', "/posts/:id"],
    ['"/psots/" + id + "/edit"', 'a path that begins with "/psots/"', "/posts/:id"],
    ['"/ps" + "ots"', '"/psots"', "/posts"],
    ['fmt("/psots/{0}", id)', 'a path that begins with "/psots/"', "/posts/:id"],
    ['if b then "/posts" else "/psots"', '"/psots"', "/posts"],
    ['let to = id in "/psots/" + to', 'a path that begins with "/psots/"', "/posts/:id"],
    ['"/about-this-app"', '"/about-this-app"', undefined],
  ])("is warned of in link(to=%s)", (to, what, nearest) => {
    expect(warningsOf({ child: `link("there", to=${to})` })).toEqual(warned(what, nearest));
  });

  it("is warned of at the path, with params filled in it", () => {
    const child = 'link("there", to="/psots/{id}", params={"id": id})';
    expect(pointedDiagnosticsOf(program({ child }))).toMatchObject([
      {
        code: "W0233",
        message: expect.stringContaining('"/psots/{id}"; did you mean "/posts/:id"?'),
        text: expect.stringMatching(/^"\/psots/),
      },
    ]);
  });

  it.each([
    ["navigate", 'emit navigate({path: "/psots", params: {}})', ""],
    ["navigate-replace", 'emit navigate-replace({path: "/psots"})', ""],
    [
      "the request an effect on nav.push builds",
      "emit open(id)",
      'effect open cap=nav.push in=Text out=Unit map-request={path: "/psots"}',
    ],
  ])("is warned of in %s", (_what, body, defs) => {
    expect(warningsOf({ body, defs })).toEqual(warned('"/psots"', "/posts"));
  });

  it.each([
    ["a path", ', "/old" ->> "/psots"', '"/psots"', "/posts"],
    ["a parameter", ', "/old/:id" ->> "/psots/:id"', '"/psots/:id"', "/posts/:id"],
    ["the rest of its path", ', "/old/*" ->> "/setings/*"', '"/setings/*"', "/settings/*"],
  ])("is warned of where a redirect names %s", (_what, routes, what, nearest) => {
    expect(warningsOf({ routes })).toEqual(warned(what, nearest));
  });
});

describe("a path that is not warned of", () => {
  it.each([
    ["a route", '"/posts"'],
    ["a route, with a slash at its end", '"/posts/"'],
    ["a route, with a query and a hash", '"/posts/1?tab=a#top"'],
    ["a route with a parameter", '"/posts/1"'],
    ["a path only a wildcard matches", '"/settings/account"'],
    ["the wildcard's own path", '"/settings"'],
    ["the page of a path no route matches", '"/404"'],
    ["a path that a value ends", '"/posts/" + id'],
    ["a segment that a value ends", '"/po" + id'],
    ["a path a value begins", 'id + "/psots"'],
    ["the root, with what may be a query after it", '"/" + id'],
    ["a fragment", '"#top"'],
    ["a query", '"?page=2"'],
    ["a path relative to the page", '"psots"'],
    ["a URL", '"https://example.com/psots"'],
    ["a URL with no scheme", '"//example.com/psots"'],
    ["a mail address", '"mailto:a@example.com"'],
    ["a path the browser takes", '"/manual.pdf", external=true'],
  ])("%s", (_what, to) => {
    expect(warningsOf({ child: `link("there", to=${to})` })).toEqual([]);
  });

  it("is one the browser takes from a navigate", () => {
    const body = 'emit navigate({path: "/manual.pdf", external: true})';
    expect(warningsOf({ body })).toEqual([]);
  });

  it("is written as the URL parser writes a route's own spelling", () => {
    const child = 'column(link("a", to="/概要"), link("b", to="/%E6%A6%82%E8%A6%81"))';
    expect(warningsOf({ child, routes: ', "/概要" -> Post' })).toEqual([]);
  });

  it("is a redirect's own path, and a redirect to a route", () => {
    expect(
      warningsOf({ child: 'link("a", to="/old")', routes: ', "/old" ->> "/posts?from=old"' }),
    ).toEqual([]);
  });
});
