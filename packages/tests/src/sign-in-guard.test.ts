import { app as appExample, feature } from "@kumikijs/examples";
import { type CapabilityProvider, hydrate, mount, renderToString } from "@kumikijs/runtime";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { freshRoot } from "./helpers/dom.ts";
import { loadApp } from "./helpers/load.ts";

beforeEach(() => localStorage.clear());

/** The program in `file` opened at `path`, with every text its page has shown since. */
async function opened(
  file: string,
  path: string,
  providers: Record<string, CapabilityProvider> = {},
) {
  const app = await loadApp(file);
  const root = freshRoot();
  const shown = new Set<string>();
  const watching = new MutationObserver(() => shown.add(root.textContent ?? ""));
  watching.observe(root, { childList: true, subtree: true, characterData: true });
  const handle = mount(app, root, {
    router: "memory",
    initialPath: path,
    providers,
  });
  onTestFinished(() => {
    watching.disconnect();
    handle.dispose();
    root.remove();
  });
  return { app, root, shown };
}

const GUARD = feature("343-sign-in-guard");
const answers: Record<string, CapabilityProvider> = {
  "http.post": async () => ({ kind: "ok", value: "s-1" }),
  "http.get": async () => ({ kind: "ok", value: ["Welcome aboard"] }),
};

describe("a guard over a session kept in storage", () => {
  it("leaves a visitor with one on the route a reload opened, and never shows the sign-in", async () => {
    localStorage.setItem("session", JSON.stringify("s-1"));
    const { app, root, shown } = await opened(GUARD, "/app/a%20b?tab=2", answers);
    await vi.waitFor(() => expect(root.textContent).toContain("tab 2"));
    expect(app.live?.route).toMatchObject({ pattern: "/app/*", query: { tab: "2" } });
    expect([...shown].filter((text) => text.includes("Sign in"))).toEqual([]);
  });

  it("asks one without, and leads back to the path and the query", async () => {
    const { app, root } = await opened(GUARD, "/app/a%20b?tab=2%263", answers);
    const asked = (app.live?.route as { path: string }).path;
    await vi.waitFor(() => expect(root.textContent).toContain("Sign in"));
    expect(app.live?.route).toMatchObject({ path: "/login", query: {} });
    root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await vi.waitFor(() => expect(root.textContent).toContain("Inbox"));
    expect(app.live?.route).toMatchObject({ path: asked, query: { tab: "2&3" } });
    expect(JSON.parse(localStorage.getItem("session") ?? "null")).toBe("s-1");
  });

  it("loads the page once, with the stored session", async () => {
    localStorage.setItem("session", JSON.stringify("s-1"));
    const sent: unknown[] = [];
    const { root } = await opened(GUARD, "/app/inbox", {
      "http.get": async (input) => {
        sent.push((input as { headers: unknown }).headers);
        return { kind: "ok", value: ["Welcome aboard"] };
      },
    });
    await vi.waitFor(() => expect(root.textContent).toContain("Welcome aboard"));
    expect(sent).toEqual([{ Authorization: "Bearer s-1" }]);
  });

  it("finds the stored session on a page a server rendered", async () => {
    const served = await renderToString(await loadApp(GUARD), { route: "/app/inbox?tab=2" });
    localStorage.setItem("session", JSON.stringify("s-1"));
    const app = await loadApp(GUARD);
    const root = freshRoot();
    root.innerHTML = served.html;
    const handle = hydrate(app, root, served, {
      router: "memory",
      initialPath: "/app/inbox?tab=2",
      providers: answers,
    });
    onTestFinished(() => handle.dispose());
    await vi.waitFor(() => expect(root.textContent).toContain("tab 2"));
    expect(app.live?.session).toEqual({ _tag: "SignedIn", _0: "s-1" });
  });

  it("signs a visitor who submits twice in once, and leads back", async () => {
    const signIn = vi.fn(answers["http.post"] as CapabilityProvider);
    const { app, root } = await opened(GUARD, "/app/reports?tab=2", {
      ...answers,
      "http.post": signIn,
    });
    await vi.waitFor(() => expect(root.querySelector("form")).not.toBeNull());
    for (const _ of [1, 2]) {
      root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    }
    await vi.waitFor(() => expect(root.textContent).toContain("Welcome aboard"));
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(app.live?.route).toMatchObject({ path: "/app/reports", query: { tab: "2" } });
  });
});

describe("the blog's editor, opened by a reload", () => {
  const post = {
    id: "3f7c1a2e-5b6d-4c8e-9f10-2a3b4c5d6e7f",
    title: "Keys and identity",
    body: "First draft.",
    authorId: "9c1f2b40-6d3a-4e58-9a71-0b2c3d4e5f60",
    publishedAt: 1700000000000,
    tags: ["kumiki"],
  };
  const editor = `/posts/${post.id}/edit`;
  const server: CapabilityProvider = async (input) => ({
    kind: "ok",
    value: (input as { url: string }).url.endsWith("/api/posts") ? [post.id] : post,
  });

  it("opens for a visitor with a stored session, which its request carries", async () => {
    localStorage.setItem("session", JSON.stringify({ userId: post.authorId, token: "t" }));
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url.endsWith("/api/posts")) return Response.json([]);
      sent.push(new Headers(init.headers).get("Authorization"));
      return Response.json(post);
    });
    onTestFinished(() => void vi.unstubAllGlobals());
    const { root, shown } = await opened(appExample("03-blog"), editor);
    await vi.waitFor(() => expect(root.textContent).toContain("Edit Post"));
    expect([...shown].filter((text) => text.includes("Password"))).toEqual([]);
    expect(sent).toEqual(["Bearer t"]);
  });

  it("gives way to the login for one without", async () => {
    const { app, root } = await opened(appExample("03-blog"), editor, { "http.get": server });
    await vi.waitFor(() => expect(root.textContent).toContain("Password"));
    expect(app.live?.route).toMatchObject({ pattern: "/login" });
  });
});
