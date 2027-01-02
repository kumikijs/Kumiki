import { app as appExample, regression } from "@kumikijs/examples";
import { hydrate, type RenderToStringOptions, renderToString, routing } from "@kumikijs/runtime";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { freshRoot, textOf } from "./helpers/dom.ts";
import { loadApp } from "./helpers/load.ts";

const ORIGIN = "https://kumiki.example";

/** What the server at {@link ORIGIN} answers, by path; anything else is a network error. */
const ANSWERS: Readonly<Record<string, unknown>> = {
  "/api/viewer": "Ann",
  "/api/posts/1": { id: "1", title: "Hello, server" },
  "/api/me": { id: "u-1", name: "Ada" },
};

/** Takes the place of `fetch`, and keeps the address of each request. */
function answering(): string[] {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    const at = new URL(url, ORIGIN);
    if (!(at.pathname in ANSWERS)) throw new TypeError("no such address");
    return Response.json(ANSWERS[at.pathname]);
  });
  onTestFinished(() => void vi.unstubAllGlobals());
  return asked;
}

/** `file` rendered where there is no page, as on a server. */
async function served(file: string, options: RenderToStringOptions) {
  const app = await loadApp(file);
  const { location, document } = globalThis;
  vi.stubGlobal("location", undefined);
  vi.stubGlobal("document", undefined);
  try {
    return await renderToString(app, { routing, ...options });
  } finally {
    vi.stubGlobal("location", location);
    vi.stubGlobal("document", document);
  }
}

beforeEach(() => localStorage.clear());

describe("a page that loads on route.enter, rendered on a server", () => {
  const EXAMPLE = regression("route-enter-on-the-server");

  it("is served with what its URL names, and loads none of it again in the browser", async () => {
    const onServer = answering();
    const rendered = await served(EXAMPLE, { route: "/posts/1", origin: ORIGIN });

    expect(onServer).toEqual([`${ORIGIN}/api/viewer`, `${ORIGIN}/api/posts/1`]);
    const shown = textOf(rendered.html);
    for (const text of ["read by Ann", "entered 1", "Hello, server", "draft unread", "seen 0"]) {
      expect(shown).toContain(text);
    }

    const inPage = answering();
    localStorage.setItem("draft-1", "half a reply");
    const root = freshRoot();
    root.innerHTML = rendered.html;
    const { snapshot } = JSON.parse(JSON.stringify(rendered)) as typeof rendered;
    const handle = hydrate(
      await loadApp(EXAMPLE),
      root,
      { snapshot, bootstrapEpisode: snapshot.bootstrap },
      { router: "memory", initialPath: "/posts/1" },
    );
    onTestFinished(() => {
      handle.dispose();
      root.remove();
    });

    await vi.waitFor(() => expect(root.textContent).toContain("draft half a reply"));
    for (const text of ["read by Ann", "entered 1", "Hello, server", "seen 1", "problem none"]) {
      expect(root.textContent).toContain(text);
    }
    expect(inPage).toEqual([]);
  });

  it("says which option the address of a request is missing", async () => {
    const asked = answering();

    const { html } = await served(EXAMPLE, { route: "/posts/1" });

    expect(textOf(html)).toContain("names no server");
    expect(textOf(html)).toContain("give renderToString an origin");
    expect(asked).toEqual([]);
  });
});

it("apps/08-ssr-hydration is served with what its init loads from the origin it is given", async () => {
  const asked = answering();

  const { html } = await served(appExample("08-ssr-hydration"), { origin: ORIGIN });

  expect(asked).toEqual([`${ORIGIN}/api/me`]);
  expect(textOf(html)).toContain("Hi Ada");
});
