import { renderToString, routing } from "@kumikijs/runtime";
import { describe, expect, it, vi } from "vitest";
import { find, mountApp } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";

/** A real second route, so a click that IS taken over shows in what renders, not only in `defaultPrevented`. */
const linkSource = (to: string, props: string): string => `
tile Home = column(link(to="${to}", text="docs") ${props})
tile Next = text("arrived at next")

app P
    caps   = []
    routes = {"/" -> Home, "/next" -> Next, "/404" -> Home}
    init   = []
`;

type Clicked = { intercepted: boolean; html: string; warnings: string[] };

/**
 * Click the link and report whether the runtime took the navigation over.
 *
 * The click is cancelled from a bubble-phase listener on `window` after it is observed: happy-dom really navigates an un-cancelled anchor click, and moving `location` to another origin (or, for `mailto:`, to an opaque one) would leave the rest of the file asserting against the wrong origin.
 */
async function clickLink(
  to: string,
  props = "{}",
  opts: { again?: boolean; router?: "history" | "memory"; click?: MouseEventInit } = {},
): Promise<Clicked> {
  const app = await loadSource(linkSource(to, props));
  const { root } = mountApp(app, opts.router ? { router: opts.router } : {});
  const a = find(root, '[data-kumiki-tile="link"]');
  const warnings: string[] = [];
  const origWarn = console.warn;
  console.warn = (...args: unknown[]): void => {
    warnings.push(args.map(String).join(" "));
  };
  let intercepted = false;
  const guard = (e: Event): void => {
    intercepted = e.defaultPrevented;
    e.preventDefault();
  };
  window.addEventListener("click", guard);
  try {
    const fire = (): void =>
      void a.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, ...opts.click }),
      );
    fire();
    if (opts.again) fire();
    return { intercepted, html: root.textContent ?? "", warnings };
  } finally {
    window.removeEventListener("click", guard);
    console.warn = origWarn;
    root.remove();
    window.history.replaceState(null, "", "/");
  }
}

describe("a link the router can serve is routed through the app", () => {
  const served: { what: string; to: () => string; router?: "memory" }[] = [
    { what: "a relative link", to: () => "/next" },
    { what: "a relative link under a memory router", to: () => "/next", router: "memory" },
    { what: "an absolute URL to this origin", to: () => `${location.origin}/next` },
    { what: "a protocol-relative URL to this origin", to: () => `//${location.host}/next` },
  ];

  it.each(served)("$what", async ({ to, router }) => {
    const r = await clickLink(to(), "{}", router ? { router } : {});
    expect(r.intercepted).toBe(true);
    expect(r.html).toContain("arrived at next");
  });
});

describe("a link the router cannot serve is left to the browser", () => {
  it("leaves a link marked external", async () => {
    expect((await clickLink("https://example.com", "{external: true}")).intercepted).toBe(false);
  });

  it("leaves an off-origin target even without external, and says which link", async () => {
    // Cancelling it would hand an off-origin URL to `history.pushState`, which refuses it: a dead link.
    const r = await clickLink("https://example.com/docs");
    expect(r.intercepted).toBe(false);
    expect(r.warnings.join("\n")).toContain("https://example.com/docs");
  });

  it("leaves an off-origin target under a memory router too", async () => {
    // The memory router has no route for another origin; taking the click would render its 404.
    const r = await clickLink("https://example.com/docs", "{}", { router: "memory" });
    expect(r.intercepted).toBe(false);
  });

  it("leaves a non-http scheme", async () => {
    expect((await clickLink("mailto:hi@example.com")).intercepted).toBe(false);
  });

  it("warns once per link, not once per click", async () => {
    const r = await clickLink("https://example.com/docs", "{}", { again: true });
    expect(r.warnings).toHaveLength(1);
  });
});

describe("a target no link is followed to", () => {
  const refused = ["javascript:void 0", " JavaScript:void 0", "data:text/html,x", "http://["];

  it.each(refused)("%s gets no href for the browser to follow", async (to) => {
    const { root } = mountApp(await loadSource(linkSource(to, "{external: true}")));
    expect(find(root, '[data-kumiki-tile="link"]').hasAttribute("href")).toBe(false);
  });

  it.each([
    ["{}", {}],
    ["{external: true}", {}],
    ["{}", { ctrlKey: true }],
    ["{}", { metaKey: true }],
    ["{}", { shiftKey: true }],
  ])("is refused with props %s and a click %o", async (props, click) => {
    const r = await clickLink("javascript:void 0", props, { click });
    expect(r.intercepted).toBe(true);
    expect(r.html).not.toContain("arrived at next");
    expect(r.warnings.join("\n")).toContain("does not navigate");
  });

  it("loses the href it had, and gets one back with a target that can be followed", async () => {
    const app = await loadSource(`
slot target : Text = "/next"
reducer script on=ui.click(ScriptBtn) do= target := "javascript:void 0"
reducer docs   on=ui.click(DocsBtn)   do= target := "https://example.com/docs"
tile ScriptBtn = button(text="script", id="script")
tile DocsBtn   = button(text="docs", id="docs")
tile Home      = column(ScriptBtn, DocsBtn, link(to=target, text="docs"))
app P
    caps   = []
    routes = {"/" -> Home}
    init   = []
`);
    const { root } = mountApp(app);
    const href = (): string | null => find(root, '[data-kumiki-tile="link"]').getAttribute("href");
    expect(href()).toBe("/next");
    find(root, "#script").click();
    expect(href()).toBeNull();
    find(root, "#docs").click();
    expect(href()).toBe("https://example.com/docs");
  });
});

describe("a link with params and query", () => {
  const source = (link: string): string => `
slot id : Text = "a/b"
tile Home = column(${link})
app P
    caps   = []
    routes = {"/" -> Home}
    init   = []
`;

  it.each([
    ["one path segment", '"/todos/{id}/edit"', 'params={"id": id}', "/todos/a%2Fb/edit"],
    ["a query", '"/todos"', 'query={"q": "x&y"}', "/todos?q=x%26y"],
    [
      "a mail, whose reader takes a + as written",
      '"mailto:{m}"',
      'params={"m": "a@b.example"}, query={"subject": "1 + 1"}',
      "mailto:a%40b.example?subject=1%20%2B%201",
    ],
    [
      "both, ahead of the hash",
      '"/t/{id}?a=1#top"',
      'params={"id": id}, query={"b": "2"}',
      "/t/a%2Fb?a=1&b=2#top",
    ],
    [
      "another origin's path",
      '"https://x.example/{id}"',
      'params={"id": id}',
      "https://x.example/a%2Fb",
    ],
    [
      "a path still where a param is empty",
      '"/{lang}/{id}"',
      'params={"lang": "", "id": "evil.example"}',
      "/.//evil.example",
    ],
  ])("leads to %s", async (_, to, given, href) => {
    const app = await loadSource(source(`link(to=${to}, ${given}, text="open")`));
    const { root } = mountApp(app);
    expect(find(root, "a").getAttribute("href")).toBe(href);
    const served = document.createElement("div");
    served.innerHTML = (await renderToString(app, { route: "/", routing })).html;
    expect(find(served, "a").getAttribute("href")).toBe(href);
  });

  it.each([
    [".."],
    ["."],
  ])("leads nowhere where %j fills a segment, which would lead to another path", async (dots) => {
    const app = await loadSource(`
slot id : Text = "${dots}"
reducer named on=ui.click(Name) do= id := "7"
tile Name = button(text="name")
tile Home = column(Name, link(to="/users/{id}/settings", params={"id": id}, text="open"))
tile Settings = text("settings")
app P
    caps   = []
    routes = {"/" -> Home, "/settings" -> Settings, "/users/settings" -> Settings}
    init   = []
`);
    const served = document.createElement("div");
    served.innerHTML = (await renderToString(app, { route: "/", routing })).html;
    expect(find(served, "a").hasAttribute("href")).toBe(false);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { root, handle } = mountApp(app);
    expect(find(root, "a").hasAttribute("href")).toBe(false);
    find(root, "a").click();
    expect(root.textContent).toContain("open");
    expect(warn.mock.calls.flat().join("\n")).toContain(
      `was ignored: {id} is "${dots}", which names no path segment`,
    );
    find(root, "button").click();
    expect(find(root, "a").getAttribute("href")).toBe("/users/7/settings");
    warn.mockRestore();
    handle.dispose();
  });

  it("leads where a navigate with the same three goes", async () => {
    const app = await loadSource(`
reducer open on=ui.click(Open)
    do= emit navigate({path: "/t/{id}?a=1#top", params: {"id": "a/b"}, query: {"b": "2"}})
tile Open = button(text="open")
app P
    caps   = [nav.push]
    routes = {"/" -> Open, "/t/:id" -> Open}
    init   = []
`);
    const { root, handle } = mountApp(app);
    find(root, "button").click();
    expect(location.href.slice(location.origin.length)).toBe("/t/a%2Fb?a=1&b=2#top");
    handle.dispose();
    history.replaceState(null, "", "/");
  });

  it("follows the slot its params read", async () => {
    const app = await loadSource(`
slot id : Int = 1
reducer next on=ui.click(Next) do= id := id + 1
tile Next = button(text="next")
tile Home = column(Next, link(to="/todos/{id}", params={"id": id.show}, text="open"))
app P
    caps   = []
    routes = {"/" -> Home}
    init   = []
`);
    const { root } = mountApp(app);
    find(root, "button").click();
    expect(find(root, "a").getAttribute("href")).toBe("/todos/2");
  });
});
