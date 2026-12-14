import { describe, expect, it } from "vitest";
import { mountSource, served } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

/** Fields a tile would read as its own props if a record holding them were its props' prototype. */
const RECORD = '{pad: "lg", id: "proto-id", class: "proto-class"}';

type Path = "client" | "server";

/** The markup `call` renders inside a column, mounted on the client or rendered on the server. */
async function rendered(call: string, path: Path): Promise<string> {
  const src = withApp(`tile Card = text("c")\ntile App = column(${call})`);
  const host =
    path === "client" ? (await mountSource(src)).root : await served(await loadSource(src));
  return host.innerHTML;
}

describe.each<Path>(["client", "server"])("a prop named __proto__, on the %s", (path) => {
  it.each<[string, string, string]>([
    ["a built-in tile's block", `text("k") {__proto__: ${RECORD}}`, `text("k") {foo: ${RECORD}}`],
    [
      "a built-in tile's named argument",
      `text("k", __proto__=${RECORD})`,
      `text("k", foo=${RECORD})`,
    ],
    ["a user tile's block", `Card {__proto__: ${RECORD}}`, `Card {foo: ${RECORD}}`],
  ])("renders in %s as an unknown prop does", async (_, proto, unknown) => {
    const html = await rendered(proto, path);
    expect(html).not.toMatch(/proto-id|proto-class|padding/);
    expect(html).toBe(await rendered(unknown, path));
  });
});
