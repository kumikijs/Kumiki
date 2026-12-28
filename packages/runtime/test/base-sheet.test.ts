import { mount, renderToString } from "@kumikijs/runtime";
import { expect, it, onTestFinished } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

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

it("serves the defaults the page has once it is mounted, and leaves one copy of them", async () => {
  const root = freshRoot();
  root.innerHTML = (await renderToString(cardApp())).html;
  const served = root.querySelector("style")?.textContent;
  const { dispose } = mount(cardApp(), root, { served: true });
  onTestFinished(() => {
    dispose();
    root.remove();
  });
  expect(served).toBe(document.getElementById("kumiki-base")?.textContent);
  expect([...root.children].map((el) => el.tagName)).toEqual(["DIV"]);
});
