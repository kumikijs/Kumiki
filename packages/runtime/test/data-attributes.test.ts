import { renderToString, type TileNode } from "@kumikijs/runtime";
import { expect, it } from "vitest";
import { appOf, mountApp } from "./helpers/app.ts";

it("writes only the names that are data-* out of the attributes a node carries", async () => {
  const attrs = { "data-on": "true", onclick: "x()", "data-x y": "z", database: "b" };
  const node: TileNode = { kind: "text", text: "x", props: { "data-*": attrs } };
  mountApp(appOf(() => node));
  const mounted = document.querySelector('[data-kumiki-tile="text"]');
  expect(mounted?.getAttributeNames()).toEqual(["data-kumiki-tile", "data-on"]);

  const { html } = await renderToString(appOf(() => node));
  expect(html).toContain('<span data-kumiki-tile="text" data-on="true">');
});
