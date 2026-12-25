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

it("an app that declares /404 shows its own tile", async () => {
  const { root } = await mountSource(
    appOf(`tile Lost = page(heading("Lost"))`, ', "/404" -> Lost'),
    "/nowhere",
  );
  expect(texts(root)).toEqual(["Lost"]);
});
