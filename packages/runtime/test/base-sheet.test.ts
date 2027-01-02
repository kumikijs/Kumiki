import {
  type AppShape,
  mount,
  renderStylesToString,
  renderTileToString,
  renderToString,
  type TileNode,
} from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp, userTile } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";
import { ownSheet, sheetNames, sheetsIn } from "./helpers/sheets.ts";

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
  expect(forAnyApp(served)).toContain(forAnyApp(ownSheet(root, "theme")));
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

/** An app with a sheet of each kind that the runtime writes. */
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

describe("an app whose document adopts its styles", () => {
  /** The app alone in the page, and what the page has of it with no number of its own in it. */
  const shown = (adoptStyles: boolean) => {
    document.body.innerHTML = '<div id="root"></div>';
    const target = document.getElementById("root") as HTMLElement;
    const handle = mount(styled(), target, { adoptStyles });
    const key = target.dataset.kumikiRoot ?? "";
    const sheets = sheetsIn(document).map(({ id, css }) => `${id}: ${css}`.replaceAll(key, "key"));
    return { ...handle, sheets };
  };

  it("has the rules it has in elements, in the same order, and adds no element", () => {
    const inElements = shown(false);
    inElements.dispose();
    const elements = document.querySelectorAll("style").length;
    const { dispose, sheets } = shown(true);
    expect(document.querySelectorAll("style")).toHaveLength(elements);
    expect(sheets).toEqual(inElements.sheets);
    expect(sheets.length).toBeGreaterThan(4);
    dispose();
    expect(document.adoptedStyleSheets).toEqual([]);
  });

  it("leaves those the page has adopted itself", () => {
    const own = [new CSSStyleSheet(), new CSSStyleSheet()];
    document.adoptedStyleSheets = own;
    const { dispose } = shown(true);
    const [base, page] = sheetNames(document);
    expect([base, page]).toEqual(["kumiki-base", "kumiki-page"]);
    dispose();
    expect(document.adoptedStyleSheets).toEqual(own);
    document.adoptedStyleSheets = [];
  });

  it("gives the page a margin and a font until the last such app is gone", () => {
    const first = shown(true);
    const more = freshRoot();
    const second = mount(styled(), more, { adoptStyles: true });
    first.dispose();
    expect(sheetNames(document)).toContain("kumiki-page");
    second.dispose();
    expect(sheetNames(document)).toEqual([]);
  });

  it("cannot be asked for by a second view of it", () => {
    const app = styled();
    onTestFinished(mount(app, freshRoot()).dispose);
    expect(() => mount(app, freshRoot(), { adoptStyles: true })).toThrow("adoptStyles");
  });
});

describe("a page whose Content-Security-Policy names a nonce", () => {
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

  it("is served no `style` attribute, but rules that rank as one does", async () => {
    const app = bareApp({
      root: () => ({
        kind: "column",
        children: [
          { kind: "overlay", children: [userTile("under"), userTile("over")] },
          {
            kind: "button",
            text: "b",
            props: { loading: true, color: "red", pad: { base: "sm", md: "lg" } },
          },
          { kind: "markdown", text: "```\ncode\n```" },
          { kind: "text", text: "a", props: { color: "red" } },
          { kind: "text", text: "b", props: { color: "red" } },
        ],
      }),
    });
    const [served, strict] = [
      (await renderToString(app)).html,
      (await renderToString(app, { nonce: "abc" })).html,
    ];
    const split = (html: string): [css: string, markup: HTMLElement] => {
      const markup = document.createElement("div");
      markup.innerHTML = html;
      const sheet = markup.querySelector("style");
      sheet?.remove();
      return [sheet?.textContent ?? "", markup];
    };
    const [css, markup] = split(strict);
    expect(markup.querySelector("[style]")).toBeNull();
    const inRules = [...markup.querySelectorAll("*")].map((el) => {
      const rule = `:is([data-kumiki-style="${el.getAttribute("data-kumiki-style")}"], #_#_#_) { `;
      return css.includes(rule) ? css.split(rule)[1]?.split(" }")[0] : null;
    });
    const inAttributes = [...split(served)[1].querySelectorAll("*")].map((el) =>
      el.getAttribute("style"),
    );
    expect(inRules).toEqual(inAttributes);
    expect(inAttributes.filter(Boolean).length).toBeGreaterThan(6);
  });
});
