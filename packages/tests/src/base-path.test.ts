import { compile } from "@kumikijs/compiler";
import { hydrate, type MountOptions, mount, renderToString, routing } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { followLink, freshRoot, mountApp, press } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";

const BASE = "/my-app/";

const OUTSIDE = `${location.origin}/elsewhere`;
const INSIDE = `${location.origin}/my-app/about?tab=2#team`;

const SITE = `
slot refused : Text = ""

tile Go     = button(text="go")
tile Swap   = button(text="swap")
tile Leave  = button(text="leave")
tile At     = text("at " + route.path + " as " + route.pattern)

tile Links  = row(
    link(to="/", text="home"),
    link(to="/about", text="about"),
    link(to="/ja/概要", text="overview"),
    link(to="/../about", text="above"),
    link(to="?tab=2", text="tab"),
    link(to="#team", text="team"),
    link(to="${INSIDE}", text="spelled out"),
    link(to="${OUTSIDE}", text="elsewhere"),
    link(to="https://example.com/about", text="another site"),
    link(to="/manual.pdf", text="manual") {external: true})

tile Home   = column(heading("home page"), At, Links, Go, Swap, Leave, text("refused: " + refused))
tile About  = column(heading("about page"), At, Links)
tile Todo   = column(heading("todo " + route.params.get-or("id", "?")), At)
tile Missing = column(heading("no page at " + route.path), Links)

reducer going  on=ui.click(Go)    do= emit navigate({path: "/todos/{id}", params: {"id": "7"}})
reducer swap   on=ui.click(Swap)  do= emit navigate-replace({path: "/about"})
reducer leave  on=ui.click(Leave) do= emit navigate({path: "${OUTSIDE}"})
reducer said   on=navigate.err($1) do= refused := $1.message

app Site
    caps   = [nav.push, nav.replace]
    routes = {"/" -> Home, "/about" -> About, "/ja/概要" -> About, "/todos/:id" -> Todo,
              "/old" ->> "/about", "/404" -> Missing}
    init   = []
`;

const urlNow = (): string => location.pathname + location.search + location.hash;

/** The app at the page's own URL `at`, under `base`, until the test finishes. */
async function open(at: string, options: MountOptions = {}): Promise<HTMLElement> {
  window.history.replaceState(null, "", at);
  const { root, handle } = mountApp(await loadSource(SITE), { base: BASE, ...options });
  onTestFinished(() => {
    handle.dispose();
    root.remove();
  });
  return root;
}

const hrefOf = (root: ParentNode, text: string): string | null =>
  [...root.querySelectorAll("a")].find((a) => a.textContent === text)?.getAttribute("href") ?? null;

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("an app served under a base path", () => {
  it.each([
    ["/my-app/", "home page", "at / as /"],
    ["/my-app", "home page", "at / as /"],
    ["/my-app/about?tab=2", "about page", "at /about as /about"],
    ["/my-app/todos/7", "todo 7", "at /todos/7 as /todos/:id"],
    ["/my-app/nowhere", "no page at /nowhere", ""],
  ])("shows at %s the page its routes give the path below the base", async (at, page, route) => {
    const root = await open(at);
    expect(root.textContent).toContain(page);
    expect(root.textContent).toContain(route);
    expect(urlNow()).toBe(at);
  });

  it.each([[BASE], ["/my-app"], ["my-app"]])("takes the base written %j", async (base) => {
    expect((await open("/my-app/about", { base })).textContent).toContain("about page");
  });

  it.each([
    ["/"],
    [""],
    ["./"],
    ["https://cdn.example.com/my-app/"],
    ["//cdn.example.com/my-app/"],
  ])("is at the root of its origin for %j", async (base) => {
    const root = await open("/about", { base });
    expect(root.textContent).toContain("about page");
    expect(hrefOf(root, "home")).toBe("/");
  });

  it("gives a link the address a browser opens in another tab", async () => {
    const root = await open("/my-app/");
    expect(hrefOf(root, "home")).toBe("/my-app/");
    expect(hrefOf(root, "about")).toBe("/my-app/about");
    expect(hrefOf(root, "overview")).toBe("/my-app/ja/%E6%A6%82%E8%A6%81");
    expect(hrefOf(root, "above")).toBe("/my-app/about");
    expect(hrefOf(root, "manual")).toBe("/my-app/manual.pdf");
  });

  it("leaves a target that is no path of the app as written", async () => {
    const root = await open("/my-app/");
    expect(hrefOf(root, "tab")).toBe("?tab=2");
    expect(hrefOf(root, "spelled out")).toBe(INSIDE);
    expect(hrefOf(root, "elsewhere")).toBe(OUTSIDE);
    expect(hrefOf(root, "another site")).toBe("https://example.com/about");
  });

  it.each([
    ["about", "/my-app/about", "at /about as /about"],
    ["above", "/my-app/about", "at /about as /about"],
    ["overview", "/my-app/ja/%E6%A6%82%E8%A6%81", "as /ja/概要"],
    ["tab", "/my-app/?tab=2", "at / as /"],
    ["spelled out", "/my-app/about?tab=2#team", "at /about as /about"],
  ])("follows the link %j to %s", async (text, url, route) => {
    const root = await open("/my-app/");
    followLink(root, text);
    expect(urlNow()).toBe(url);
    expect(root.textContent).toContain(route);
  });

  it("puts the base before a navigate's path, and before a redirect's", async () => {
    const root = await open("/my-app/old");
    expect(urlNow()).toBe("/my-app/about");
    followLink(root, "home");
    expect(urlNow()).toBe("/my-app/");
    await press(root, "go");
    expect(urlNow()).toBe("/my-app/todos/7");
    expect(root.textContent).toContain("todo 7");
  });

  it("goes back to the page before within the base", async () => {
    const root = await open("/my-app/");
    window.history.pushState(null, "", "/my-app/about");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(root.textContent).toContain("about page");
  });

  it("holds paths below the base under the memory router too, and moves no URL", async () => {
    const root = await open("/host", { router: "memory", initialPath: "/about" });
    expect(root.textContent).toContain("at /about as /about");
    expect(hrefOf(root, "home")).toBe("/my-app/");
    followLink(root, "home");
    followLink(root, "spelled out");
    expect(root.textContent).toContain("at /about as /about");
    expect(urlNow()).toBe("/host");
  });
});

describe("a path outside the base is not the app's", () => {
  let warnings: string[];
  beforeEach(() => {
    warnings = [];
    vi.spyOn(console, "warn").mockImplementation((...args) => {
      warnings.push(args.map(String).join(" "));
    });
  });

  it.each([
    ["history"],
    ["memory"],
  ] as const)("leaves a link to one to the browser under the %s router", async (router) => {
    const root = await open("/my-app/", { router });
    let taken: boolean | undefined;
    const guard = (e: Event): void => {
      taken = e.defaultPrevented;
      e.preventDefault();
    };
    window.addEventListener("click", guard);
    onTestFinished(() => window.removeEventListener("click", guard));
    followLink(root, "elsewhere");
    expect(taken).toBe(false);
    expect(root.textContent).toContain("home page");
    expect(warnings.join("\n")).toContain("external: true");
  });

  it("refuses a navigate to one that does not say it leaves the app", async () => {
    const root = await open("/my-app/");
    await press(root, "leave");
    expect(root.textContent).toContain(
      `"${OUTSIDE}" is outside this app; add external: true to follow it`,
    );
    expect(urlNow()).toBe("/my-app/");
  });

  it("shows the /404 page where the app opens on one, says so, and can be left from there", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const root = await open("/other/about");
    expect(root.textContent).toContain("no page at /");
    expect(errors.mock.calls.flat().map(String).join("\n")).toContain(
      '"/other/about" is outside "/my-app/", the base path of this app',
    );
    expect(urlNow()).toBe("/other/about");
    followLink(root, "about");
    expect(urlNow()).toBe("/my-app/about");
    expect(root.textContent).toContain("about page");
  });

  it("is told apart from one that only begins with the same letters", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await open("/my-apple/about")).textContent).toContain("no page at /");
  });

  it("keeps the page shown when the browser goes back to one", async () => {
    const root = await open("/my-app/about");
    window.history.pushState(null, "", "/other");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(root.textContent).toContain("about page");
  });

  it.each([
    ["tab", "/my-app/about?tab=2"],
    ["team", "/my-app/about#team"],
  ])("resolves the link %j, followed after that, against the page shown", async (text, url) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const root = await open("/other/about");
    followLink(root, "about");
    window.history.replaceState(null, "", "/other/about");
    window.dispatchEvent(new PopStateEvent("popstate"));
    followLink(root, text);
    expect(urlNow()).toBe(url);
    expect(root.textContent).toContain("about page");
  });
});

describe("a page rendered on the server under a base path", () => {
  it("is the one for the request's path, with the links a mount draws, and hydrates", async () => {
    const request = "/my-app/about?tab=2";
    const rendered = await renderToString(await loadSource(SITE), {
      route: request,
      base: BASE,
      routing,
    });
    const page = document.createElement("div");
    page.innerHTML = rendered.html;
    expect(page.textContent).toContain("at /about as /about");
    expect(hrefOf(page, "home")).toBe("/my-app/");
    expect(hrefOf(page, "manual")).toBe("/my-app/manual.pdf");
    expect(rendered.snapshot.route).toBe("/about?tab=2");

    window.history.replaceState(null, "", request);
    const root = freshRoot();
    root.innerHTML = rendered.html;
    const handle = hydrate(await loadSource(SITE), root, rendered, { base: BASE });
    onTestFinished(() => {
      handle.dispose();
      root.remove();
    });
    expect(hrefOf(root, "home")).toBe("/my-app/");
    followLink(root, "home");
    expect(urlNow()).toBe("/my-app/");
    expect(root.textContent).toContain("home page");
  });

  it("is the /404 page at the root of an origin for what is no path there", async () => {
    const { html } = await renderToString(await loadSource(SITE), { route: "http://[", routing });
    expect(html).toContain("no page at");
  });

  it("is the app's first page when no path is given", async () => {
    const { html } = await renderToString(await loadSource(SITE), { base: BASE, routing });
    expect(html).toContain("home page");
  });

  it.each([
    ["with the routing module", { routing }],
    ["without it", {}],
  ])("is refused for a path outside the base, %s", async (_, options) => {
    await expect(
      renderToString(await loadSource(SITE), { route: "/about", base: BASE, ...options }),
    ).rejects.toThrow('"/about" is outside "/my-app/", the base path of this app');
  });
});

describe("an app of one page, embedded in a page outside its base", () => {
  const WIDGET = `
slot entered : Int = 0
slot failed : Text = "nothing"
tile App = text("at " + route.path + ", entered " + entered.show + ", failed " + failed)
reducer enter on=route.enter("/") do= entered := entered + 1
reducer fail  on=app.error         do= failed := $event.message
app Widget
    caps   = []
    routes = {"/" -> App}
    init   = []
`;

  it("is at its page as anywhere below the base, and reports nothing", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    window.history.replaceState(null, "", "/pricing?plan=pro");
    const { root, handle } = mountApp(await loadSource(WIDGET), { base: BASE });
    onTestFinished(() => {
      handle.dispose();
      root.remove();
    });
    expect(root.textContent).toBe("at /, entered 1, failed nothing");
    expect(errors).not.toHaveBeenCalled();
    expect(urlNow()).toBe("/pricing?plan=pro");
  });

  it.each([
    ["with the routing module", { routing }],
    ["without it", {}],
  ])("is rendered for that page on the server, %s", async (_, options) => {
    const app = await loadSource(WIDGET);
    const { html } = await renderToString(app, { route: "/pricing", base: BASE, ...options });
    expect(html).toContain("at /, entered 1, failed nothing");
  });
});

describe("the base path a program is compiled with", () => {
  const compiled = (base: string): string => {
    const result = compile(SITE, { runtimeSpecifier: "./runtime.js", exportApp: true, base });
    if (result.kind !== "ok") throw new Error(result.errors.map((e) => e.message).join("\n"));
    return result.js;
  };

  it("is the one its app is mounted and rendered under, unless the host names another", async () => {
    const app = { ...(await loadSource(SITE)), base: BASE };
    expect((await renderToString(app, { route: "/my-app/about", routing })).html).toContain(
      'href="/my-app/about"',
    );
    window.history.replaceState(null, "", "/moved/about");
    const root = freshRoot();
    const handle = mount(app, root, { base: "/moved/" });
    onTestFinished(() => {
      handle.dispose();
      root.remove();
    });
    expect(hrefOf(root, "about")).toBe("/moved/about");
  });

  it("leaves the code of an app at the root as it was", () => {
    expect(compiled("/")).toBe(compiled("./"));
    expect(compiled("/my-app/")).not.toBe(compiled("/"));
  });
});
