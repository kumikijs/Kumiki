import { mount, renderToString } from "@kumikijs/runtime";
import { expect, it, onTestFinished } from "vitest";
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
