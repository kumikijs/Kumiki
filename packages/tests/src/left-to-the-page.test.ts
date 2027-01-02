import { regression } from "@kumikijs/examples";
import { hydrate, renderToString, routing } from "@kumikijs/runtime";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { freshRoot, textOf } from "./helpers/dom.ts";
import { loadFactory } from "./helpers/load.ts";

beforeEach(() => localStorage.clear());

/** The page of `file` that a server renders and sends as JSON, each answering as `answers` says. */
async function hydrated(file: string, answers: Record<string, unknown> = {}) {
  const asked: string[] = [];
  const answering = (side: string) => ({
    "http.get": async (input: unknown) => {
      const { url } = input as { url: string };
      asked.push(`${side} ${url}`);
      return url in answers
        ? ({ kind: "ok", value: answers[url] } as const)
        : ({ kind: "err", value: { status: 503, message: `no ${url}` } } as const);
    },
  });
  const createApp = await loadFactory(file);
  const rendered = JSON.parse(
    JSON.stringify(
      await renderToString(createApp(), { routing, providers: answering("server"), route: "/" }),
    ),
  );
  const root = freshRoot();
  root.innerHTML = rendered.html;
  const handle = hydrate(createApp(), root, rendered, {
    router: "memory",
    initialPath: "/",
    providers: answering("page"),
  });
  onTestFinished(() => {
    handle.dispose();
    root.remove();
  });
  return { asked, root, served: textOf(rendered.html) };
}

it("a request that fills a volatile slot is the page's alone", async () => {
  const { asked, root, served } = await hydrated(regression("volatile-result-on-the-server"), {
    "/api/orders": ["tea", "milk"],
    "/api/title": "Your orders",
  });
  for (const text of ["Your orders", "entered 1", "loading"]) expect(served).toContain(text);
  await vi.waitFor(() => expect(root.textContent).toContain("orders tea, milk"));
  for (const text of ["Your orders", "entered 1"]) expect(root.textContent).toContain(text);
  expect(asked).toEqual(["server /api/title", "page /api/orders"]);
});

it("a request whose failure fills one is sent again by the page", async () => {
  const { asked, root, served } = await hydrated(regression("volatile-result-on-the-server"), {
    "/api/orders": [],
  });
  expect(served).toContain("problem none");
  await vi.waitFor(() => expect(root.textContent).toContain("problem no /api/title"));
  expect(root.textContent).toContain("entered 1");
  expect(asked).toEqual(["server /api/title", "page /api/orders", "page /api/title"]);
});

it.each([
  ["a Note", { title: "milk", count: 2 }, "milk 2"],
  ["no Note", { title: 1 }, "decode failed"],
])("an emit left to the page reads %s by the decoder it names", async (_, stored, shown) => {
  localStorage.setItem("note", JSON.stringify(stored));
  const { root } = await hydrated(regression("decoder-in-an-emitted-input"));
  await vi.waitFor(() => expect(root.textContent).toContain(shown));
});
