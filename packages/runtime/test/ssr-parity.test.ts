import {
  collectionTiles,
  inputTiles,
  layoutTiles,
  mediaTiles,
  overlayTiles,
  statusTiles,
  textTiles,
} from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { EVERY_KIND } from "./helpers/every-kind.ts";
import { clientElement, serverElement, shapeOf } from "./helpers/ssr-elements.ts";

const EVERY_TILE_KIND = Object.keys({
  ...layoutTiles,
  ...textTiles,
  ...inputTiles,
  ...collectionTiles,
  ...overlayTiles,
  ...mediaTiles,
  ...statusTiles,
}).sort();

describe("the server pass renders what the client renders", () => {
  it("compares every kind the runtime renders", () => {
    expect(EVERY_TILE_KIND).toEqual(Object.keys(EVERY_KIND).sort());
  });

  for (const [kind, row] of Object.entries(EVERY_KIND)) {
    const opts = { deep: true, text: row.noText === undefined };
    describe(kind, () => {
      for (const [label, node] of row.cases) {
        it(`agrees on ${label}`, () => {
          const client = clientElement(node);
          const server = serverElement(node);
          expect(shapeOf(server, opts)).toEqual(shapeOf(client, opts));
        });
      }
    });
  }
});

// The shape comparison skips `selected`, a property on the client, so which option a select
// holds is compared on its own: the served attribute against the mounted option's property.
describe("a select holds the same option on both paths", () => {
  const onServer = (el: HTMLElement): (string | null)[] =>
    Array.from(el.querySelectorAll("option"))
      .filter((o) => o.hasAttribute("selected"))
      .map((o) => o.textContent);
  const onClient = (el: HTMLElement): (string | null)[] =>
    Array.from((el as HTMLSelectElement).options)
      .filter((o) => o.selected)
      .map((o) => o.textContent);

  for (const [label, node] of EVERY_KIND.select.cases) {
    it(`agrees on ${label}`, () => {
      const served = onServer(serverElement(node));
      expect(served).toHaveLength(1);
      expect(served).toEqual(onClient(clientElement(node)));
    });
  }
});
