import {
  type AppShape,
  mount,
  renderStylesToString,
  renderTileToString,
  renderToString,
  type TileNode,
} from "@kumikijs/runtime";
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
  expect(document.head.firstElementChild?.id).toBe("kumiki-base");
  expect(document.head.children[1]).toBe(own);
  expect(document.querySelectorAll("#kumiki-base")).toHaveLength(1);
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
