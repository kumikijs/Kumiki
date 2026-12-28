import { mount, renderToString } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished } from "vitest";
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
    ["beside an element of its own kind", '<site-header></site-header><div id="root"></div>'],
  ])("stay the page's for an app %s", (_, body) => {
    expect(taken(body)).toBe(false);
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
