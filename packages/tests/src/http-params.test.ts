import { regression } from "@kumikijs/examples";
import { afterEach, describe, expect, it } from "vitest";
import { click, mountApp, waitUntil } from "./helpers/dom.ts";
import { type FetchDouble, sentRequest, stubFetch } from "./helpers/http-double.ts";
import { loadApp, loadSource } from "./helpers/load.ts";

const EXAMPLE = regression("values-in-a-url");

const note = (): Response => new Response(JSON.stringify({ name: "n", body: "the note" }));

describe("an HTTP effect's params reach fetch", () => {
  it("as one path segment each, ahead of the query", async () => {
    const { url } = await sentRequest(await loadApp(EXAMPLE), "Load a/b?c", note);
    expect(url).toBe("/notes/a%2Fb%3Fc?by=a%26b");
  });

  it("from the argument of an emit whose effect has no map-request", async () => {
    const app = await loadSource(`
effect load cap=http.get in={url: Text, params: Map(Text, Text)} out=Result(Text, HttpError)
slot res : Text = "-"
reducer go on=ui.click(Go) do= emit load({url: "/t/{id}", params: {"id": "a/b"}})
reducer ok on=load.ok($v, _) do= res := $v
tile Go = button(text="Go")
tile App = column(Go, text(res))
app P caps=[http.get] routes={"/" -> App, "/404" -> App} init=[]
`);
    expect((await sentRequest(app, "Go", () => new Response("x"))).url).toBe("/t/a%2Fb");
  });
});

describe("a request whose url climbs out of its path", () => {
  let fetched: FetchDouble | undefined;
  afterEach(() => fetched?.restore());

  it.each([
    ["Load ..", 'failed: {name} is "..", which names no path segment'],
    ["Join ../admin", 'failed: "/notes/../admin" climbs out of a path with ".."'],
  ])("is not sent, and is the effect's err: %s", async (button, failed) => {
    fetched = stubFetch(note);
    const { root, handle } = mountApp(await loadApp(EXAMPLE));
    click(root, button);
    await waitUntil(() => root.textContent?.includes(failed) ?? false);
    handle.dispose();
    expect(fetched.calls).toEqual([]);
  });
});
