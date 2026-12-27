import { renderToString, routing } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { followLink, hydrateSource, mountSource, navigate, texts } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";

/** An app at `/` and `/about`, with `more` definitions and `entries` in its routes. */
const appOf = (more = "", entries = "") => `slot log : Text = ""
reducer entered on=route.enter("/404") do= log := log + "in " + route.path + " as " + route.pattern + ";"
reducer left    on=route.leave("/404") do= log := log + "out;"
tile Home  = page(heading("Welcome"), link(to="/nowhere", text="Broken"))
tile About = page(heading("About"))
${more}
app Site
    caps   = [nav.push]
    routes = {"/" -> Home, "/about" -> About${entries}}
    init   = []
`;

const BUILT_IN = ["Not found", "Home"];

describe("a path no route matches, in an app that declares no /404", () => {
  it("shows a heading and a link to the page at /, which leaves it again", async () => {
    const { app, root } = await mountSource(appOf());
    await navigate(app, "/nowhere?x=1");
    expect(texts(root)).toEqual(BUILT_IN);
    expect(root.querySelector("h1")?.textContent).toBe("Not found");
    followLink(root, "Home");
    expect(texts(root)).toEqual(["Welcome", "Broken"]);
    expect(app.live?.log).toBe("in /nowhere as /404;out;");
  });

  it("shows it where the app opens on one, and where a redirect leads to /404", async () => {
    const opened = await mountSource(appOf(), "/nowhere");
    expect(texts(opened.root)).toEqual(BUILT_IN);
    const sent = await mountSource(appOf("", ', "/gone" ->> "/404"'), "/gone");
    expect(texts(sent.root)).toEqual(BUILT_IN);
  });

  it("shows it for a child path no sub-route matches", async () => {
    const { root } = await mountSource(
      appOf(
        `tile Layout sub-routes={"/docs/a" -> About} = page(route-outlet())`,
        ', "/docs/*" -> Layout',
      ),
      "/docs/b",
    );
    expect(texts(root)).toEqual(BUILT_IN);
  });

  it("is served by renderToString, with the routing module and without it, and hydrates", async () => {
    const html = async (options: { routing?: typeof routing }) =>
      (await renderToString(await loadSource(appOf()), { route: "/nowhere", ...options })).html;
    const { root, html: hydrated } = await hydrateSource(appOf(), "/nowhere");
    expect(await html({ routing })).toBe(hydrated);
    expect(await html({})).toBe(hydrated);
    expect(texts(root)).toEqual(BUILT_IN);
  });

  it("is not the program's own NotFound, nor any tile a reducer names", async () => {
    const { app, root } = await mountSource(
      appOf(`tile NotFound = page(heading("Mine"))
reducer mounted on=tile.mount(NotFound) do= log := log + "mounted;"`),
      "/nowhere",
    );
    expect(texts(root)).toEqual(BUILT_IN);
    expect(app.live?.log).toBe("in /nowhere as /404;");
  });
});

describe("the link on the built-in page", () => {
  const shownAt = async (routes: string) => {
    const { root } = await mountSource(
      `tile Dash = page(heading("Dash"))
app Site
    caps   = []
    routes = ${routes}
    init   = []
`,
      "/dash/typo",
    );
    return texts(root);
  };

  it.each([
    ['{"/dash" -> Dash, "/" -> Dash}', BUILT_IN],
    ['{"/dash" -> Dash, "/" ->> "/dash"}', BUILT_IN],
    ['{"/dash" -> Dash}', ["Not found"]],
    ['{"/dash" -> Dash, "/:page" -> Dash}', ["Not found"]],
  ])("is there where some route takes /: %s", async (routes, want) => {
    expect(await shownAt(routes)).toEqual(want);
  });
});

describe("an app of one page, with nothing that moves off it", () => {
  const onePage = (more = "") => `slot n : Int = 0
${more}
tile Home = page(heading("Hi " + n.show))
app Widget
    caps   = []
    routes = {"/" -> Home}
    init   = []
`;

  it("is that page at every path, mounted, served and hydrated", async () => {
    const { root } = await mountSource(onePage(), "/pricing");
    expect(texts(root)).toEqual(["Hi 0"]);
    const served = await renderToString(await loadSource(onePage()), { route: "/pricing" });
    expect(served.html).toContain("Hi 0");
    expect(texts((await hydrateSource(onePage(), "/pricing")).root)).toEqual(["Hi 0"]);
  });

  it("is the route at / wherever it is, with the path, query and hash it is at", async () => {
    const src = onePage(`slot at : Text = ""
reducer entered on=route.enter("/") do=
    n  := n + 1
    at := $route.path + " as " + $route.pattern + " " + $route.query.show + " " + $route.hash.get-or("")`);
    const want = { n: 1, at: '/pricing as / {"a": "1"} top' };
    const { app, root } = await mountSource(src, "/pricing?a=1#top");
    expect(app.live).toMatchObject(want);
    expect(texts(root)).toEqual(["Hi 1"]);
    const hydrated = await hydrateSource(src, "/pricing?a=1#top");
    expect(hydrated.app.live).toMatchObject(want);
  });

  it.each([
    ["with the routing module", { routing }],
    ["without it", {}],
  ])("is served as the route at / %s", async (_how, options) => {
    const src = onePage().replace(`"Hi " + n.show`, `route.path + " as " + route.pattern`);
    const { html } = await renderToString(await loadSource(src), { route: "/pricing", ...options });
    expect(html).toContain("/pricing as /<");
  });

  it("shows the built-in page once a reducer tells an unmatched path from /", async () => {
    const missed = `reducer missed on=route.enter("/404") do= n := n + 1`;
    const { app, root } = await mountSource(onePage(missed), "/nowhere");
    expect(texts(root)).toEqual(BUILT_IN);
    expect(app.live?.n).toBe(1);
  });
});

it("an app that declares /404 shows its own tile", async () => {
  const { root } = await mountSource(
    appOf(`tile Lost = page(heading("Lost"))`, ', "/404" -> Lost'),
    "/nowhere",
  );
  expect(texts(root)).toEqual(["Lost"]);
});
