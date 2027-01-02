import {
  type AppShape,
  mount,
  renderStylesToString,
  renderTileToString,
  renderToString,
  type TileNode,
} from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot, ownSheet } from "./helpers/dom.ts";

const cardApp = () => bareApp({ root: () => ({ kind: "card", children: [] }) });

it("puts the defaults of the tiles ahead of the sheets a page has, once for all its apps", () => {
  document.getElementById("kumiki-base")?.remove();
  const own = document.createElement("style");
  document.head.prepend(own);
  onTestFinished(() => own.remove());
  for (let i = 0; i < 2; i++) {
    const root = freshRoot();
    const { dispose } = mount(cardApp(), root);
    onTestFinished(() => {
      dispose();
      root.remove();
    });
  }
  const [base, page, next] = document.head.children;
  expect([base?.id, page?.id]).toEqual(["kumiki-base", "kumiki-page"]);
  expect(next).toBe(own);
  expect(document.querySelectorAll("#kumiki-base")).toHaveLength(1);
});

it("puts them in beside those that another version of the runtime has by the same name", () => {
  document.getElementById("kumiki-base")?.remove();
  const earlier = document.createElement("style");
  earlier.id = "kumiki-base";
  earlier.textContent = "[data-kumiki-tile] { box-sizing: border-box }";
  document.head.append(earlier);
  const sheets = (): string[] =>
    [...document.querySelectorAll("style")].map(({ textContent }) => textContent ?? "");
  const roots = [freshRoot(), freshRoot()];
  const handles = roots.map((root) => mount(cardApp(), root));
  onTestFinished(() => {
    for (const el of [...roots, earlier]) el.remove();
  });
  expect(sheets().filter((css) => css.includes('"card"'))).toHaveLength(1);
  expect(sheets()).toContain(earlier.textContent);
  for (const { dispose } of handles) dispose();
  expect(sheets().filter((css) => css.includes('"card"'))).toEqual([]);
  expect(sheets()).toContain(earlier.textContent);
});

describe("the margin and the font of the page", () => {
  const pageSheet = (): HTMLElement | null => document.getElementById("kumiki-page");

  /** Whether the page has them while an app is drawn in the `#root` of `body`, and nothing after. */
  const taken = (body: string): boolean => {
    document.body.innerHTML = body;
    const { dispose } = mount(cardApp(), document.getElementById("root") ?? document.body);
    const was = pageSheet() !== null;
    dispose();
    document.body.replaceChildren();
    expect(pageSheet()).toBeNull();
    return was;
  };

  it.each([
    ["a page that is the app's element", '<div id="root"></div><script type="x"></script>'],
    ["a page the app is drawn into itself", ""],
    ["a page with a place for more", '<base href="/"><div id="root"></div><div id="more"></div>'],
    [
      "a page with a toast on it",
      '<div id="root"></div><div data-kumiki-toast-stack><p>Saved</p></div>',
    ],
  ])("are the app's in %s", (_, body) => {
    expect(taken(body)).toBe(true);
  });

  it.each([
    ["beside other content", '<h1>Host</h1><div id="root"></div>'],
    ["inside other content", '<main><div id="root"></div></main>'],
    ["beside a text", 'Host <div id="root"></div>'],
    ["beside an element of its own kind", '<site-header></site-header><div id="root"></div>'],
  ])("stay the page's for an app %s", (_, body) => {
    expect(taken(body)).toBe(false);
  });

  it("are the app's in a page it is served into itself", async () => {
    document.body.innerHTML = (await renderToString(cardApp())).html;
    const { dispose } = mount(cardApp(), document.body, { served: true });
    expect(pageSheet()).not.toBeNull();
    dispose();
  });

  it.each([
    ["shows more once it is read to its end", "<h1>Host</h1>", false],
    ["shows no more by its end", "", true],
  ])("wait for a page that is still being read, which %s", (_, rest, theirs) => {
    document.body.innerHTML = '<div id="root"></div>';
    const reading = vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
    const { dispose } = mount(cardApp(), document.getElementById("root") as HTMLElement);
    expect(pageSheet()).toBeNull();
    document.body.insertAdjacentHTML("beforeend", rest);
    reading.mockRestore();
    document.dispatchEvent(new Event("DOMContentLoaded"));
    expect(pageSheet() !== null).toBe(theirs);
    dispose();
    document.dispatchEvent(new Event("DOMContentLoaded"));
    expect(pageSheet()).toBeNull();
    document.body.replaceChildren();
  });

  it("stay the page's where the mount throws", () => {
    document.body.innerHTML = '<div id="root"></div>';
    const sheets = (): number => document.querySelectorAll("style").length;
    const before = sheets();
    const refuse = (): never => {
      throw new Error("no such host");
    };
    const target = document.getElementById("root") as HTMLElement;
    expect(() => mount(cardApp(), target, { builtins: [refuse] })).toThrow("no such host");
    expect(sheets()).toBe(before);
    document.body.replaceChildren();
  });

  it("stay the apps' until the last one is gone", () => {
    document.body.innerHTML = '<div id="a"></div><div id="b"></div>';
    const [a, b] = ["a", "b"].map((id) =>
      mount(cardApp(), document.getElementById(id) as HTMLElement),
    );
    a?.dispose();
    expect(pageSheet()).not.toBeNull();
    b?.dispose();
    expect(pageSheet()).toBeNull();
    document.body.replaceChildren();
  });

  it("stay the page's for an app in a shadow root", () => {
    document.body.innerHTML = '<div id="root"></div>';
    const root = document.querySelector("#root") as HTMLElement;
    const shadow = root.attachShadow({ mode: "open" });
    const { dispose } = mount(cardApp(), root, { styleRoot: shadow });
    expect(pageSheet()).toBeNull();
    dispose();
    document.body.replaceChildren();
  });
});

/** The rules of `css`, each for the tiles of any app. */
const forAnyApp = (css: string | null | undefined): string | undefined =>
  css?.replace(/:where\(\[data-kumiki-(?:root|served)=.*?(?=(?:::?[a-z]+| p)? \{)/g, "");

it("serves what the page's theme makes of the tiles and the page, and nothing that ends the sheet", async () => {
  const app = () =>
    bareApp({
      slots: { look: { value: "Dark" } },
      themes: {
        Light: { colors: { bg: "#ffffff" } },
        Dark: {
          colors: { bg: "#0a0a0a", fg: "#ffffff" },
          typography: { family: "</style><b>" },
        },
      },
      themeName: "look",
      root: () => ({ kind: "card", children: [] }),
    });
  const root = freshRoot();
  root.innerHTML = (await renderToString(app())).html;
  expect(root.querySelector("b")).toBeNull();
  const served = root.querySelector("style")?.textContent;
  const { dispose } = mount(app(), root, { served: true });
  onTestFinished(() => {
    dispose();
    root.remove();
    document.body.removeAttribute("style");
  });
  expect(forAnyApp(served)).toContain(forAnyApp(ownSheet(root, "theme")?.textContent));
  expect(served).toContain("body { background: #0a0a0a !important; color: #ffffff !important;");
});

it("serves what the theme makes of the page to the host the mount is to have", async () => {
  const { html } = await renderToString(
    bareApp({
      themes: { Dark: { colors: { bg: "#0a0a0a" } } },
      themeName: "Dark",
      root: () => ({ kind: "card", children: [] }),
    }),
    { styleHost: "#shop" },
  );
  expect(html).toContain("#shop { background: #0a0a0a !important;");
  expect(html).not.toContain("body {");
});

it("answers the rules by themselves, for a tile that is rendered alone", async () => {
  const card: TileNode = { kind: "card", children: [] };
  const app = bareApp({ root: () => card });
  const { html } = await renderToString(app);
  expect(`${renderStylesToString(app)}${renderTileToString(card)}`).toBe(html);
});

it("serves the defaults the page has once it is mounted, and leaves one copy of them", async () => {
  const root = freshRoot();
  root.innerHTML = (await renderToString(cardApp())).html;
  const served = root.querySelector("style")?.textContent;
  const { dispose } = mount(cardApp(), root, { served: true });
  onTestFinished(() => {
    dispose();
    root.remove();
  });
  expect(served).toContain(document.getElementById("kumiki-base")?.textContent);
  expect([...root.children].map((el) => el.tagName)).toEqual(["DIV"]);
});

/** An element in a shadow root of its own, and the ids of the style nodes in that root. */
function inShadow(): { target: HTMLElement; sheets: () => string[] } {
  const host = freshRoot();
  const root = host.attachShadow({ mode: "open" });
  const target = document.createElement("div");
  root.append(target);
  onTestFinished(() => host.remove());
  return { target, sheets: () => [...root.querySelectorAll("style")].map(({ id }) => id) };
}

it("puts them in the shadow root a target is in, with no `styleRoot` given", () => {
  const { target, sheets } = inShadow();
  onTestFinished(mount(cardApp(), target).dispose);
  expect(sheets()).toContain("kumiki-base");
});

it("puts them in the shadow root of a second view as well", () => {
  const app = cardApp();
  const first = freshRoot();
  onTestFinished(mount(app, first).dispose);
  const { target, sheets } = inShadow();
  onTestFinished(mount(app, target).dispose);
  expect(sheets()).toContain("kumiki-base");
});

describe("a page whose Content-Security-Policy names a nonce", () => {
  const styled = (): AppShape =>
    bareApp({
      themes: { Look: { colors: { bg: "#fff" } } },
      themeName: "Look",
      motions: { Rise: {} },
      root: () => ({
        kind: "column",
        children: [
          { kind: "spinner", props: { motion: "Rise", transition: "fade" } },
          { kind: "text", text: "a", props: { hover: { color: "red" } } },
        ],
      }),
    });

  it("has it on each `<style>` a mount writes", () => {
    const { target } = inShadow();
    onTestFinished(mount(styled(), target, { nonce: "abc" }).dispose);
    const nodes = [...(target.getRootNode() as ShadowRoot).querySelectorAll("style")];
    expect(nodes.length).toBeGreaterThan(4);
    for (const node of nodes) expect(node.nonce, node.id).toBe("abc");
  });

  it("has it on the one it is served", async () => {
    const { html } = await renderToString(styled(), { nonce: 'a"b' });
    expect(html).toMatch(/^<style nonce="a&quot;b"[ >]/);
  });
});
