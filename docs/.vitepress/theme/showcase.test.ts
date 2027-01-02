import { beforeAll, describe, expect, it } from "vitest";
import type { ExamplePreview } from "./preview";
import { SERVED_APPS, type ServedPage, serveApp, serveShowcase } from "./serve";
import { parseReadme, previewApp, previewSource, showcaseApps } from "./showcase";

const SSR_APP = "08-ssr-hydration";

/** The globals the page's first script leaves for the bundle to read as it mounts. */
function pageGlobals(srcdoc: string): Record<string, unknown> {
  const script = /<script>([\s\S]*?)<\/script>/.exec(srcdoc)?.[1] ?? "";
  const global: Record<string, unknown> = {};
  new Function("globalThis", script)(global);
  return global;
}

/** The markup the page holds before its first script, which is what paints first. */
const firstPaint = (srcdoc: string): string => srcdoc.slice(0, srcdoc.indexOf("<script"));

function srcdocOf(preview: ExamplePreview): string {
  if (preview.kind === "err") throw new Error(preview.message);
  return preview.srcdoc;
}

let served: Record<string, ServedPage>;
beforeAll(async () => {
  served = await serveShowcase();
});

function servedPage(name: string): ServedPage {
  const page = served[name];
  if (!page) throw new Error(`the docs build served no page for ${name}`);
  return page;
}

describe("the showcase catalog", () => {
  it("lists every app once, in order, with the title, summary and lessons of its README", () => {
    const apps = showcaseApps("en");
    expect(apps.map((a) => a.name)).toEqual([...apps.map((a) => a.name)].sort());
    expect(apps.length).toBeGreaterThanOrEqual(8);
    const counter = apps.find((a) => a.name === "01-counter");
    expect(counter?.title).toBe("Counter");
    expect(counter?.summary).not.toBe("");
    expect(counter?.learn.length).toBeGreaterThan(0);
    expect(counter?.lines).toBe(counter?.source.trimEnd().split("\n").length);
  });

  it("shows the source of an app under the name of each of its files", () => {
    const filesOf = (name: string) =>
      showcaseApps("en")
        .find((a) => a.name === name)
        ?.files.map((f) => f.path);
    expect(filesOf("01-counter")).toEqual(["app.kumiki"]);
    expect(filesOf("05-project-management")).toEqual(
      expect.arrayContaining(["app.kumiki/app.kumiki", "app.kumiki/tasks/task.kumiki"]),
    );
  });

  it("reads the Japanese README for the Japanese page", () => {
    const counter = showcaseApps("ja").find((a) => a.name === "01-counter");
    expect(counter?.summary).toMatch(/[ぁ-んァ-ン一-龥]/);
    expect(counter?.learn.join("")).toMatch(/[ぁ-んァ-ン一-龥]/);
  });

  it.each(
    showcaseApps("en").map((a) => a.name),
  )("compiles %s into a previewable document", (name) => {
    const preview = previewApp(name);
    expect(preview.kind, preview.kind === "err" ? preview.message : "").toBe("ok");
  });

  it("serves an app's HTTP fixture inside its preview, and only that app's", () => {
    const blog = previewApp("03-blog");
    const counter = previewApp("01-counter");
    expect(blog.kind === "ok" && blog.srcdoc).toContain("/api/posts");
    expect(counter.kind === "ok" && counter.srcdoc).not.toContain("globalThis.fetch");
  });

  it("reports an app it does not know", () => {
    expect(previewApp("nope")).toEqual({ kind: "err", message: "unknown app: nope" });
  });

  it("answers saving either blog post", () => {
    const blog = previewApp("03-blog");
    expect(blog.kind === "ok" && blog.srcdoc).toContain(
      "PUT /api/posts/9f1c2a54-0e2b-4d6e-9a71-1b2c3d4e5f60",
    );
    expect(blog.kind === "ok" && blog.srcdoc).toContain(
      "PUT /api/posts/3a7b8c91-4d5e-4f60-8a1b-2c3d4e5f6071",
    );
  });

  it("reports a source the compiler throws on instead of throwing", () => {
    const preview = previewSource("tile = = =", undefined);
    expect(preview.kind).toBe("err");
    expect(preview.kind === "err" && preview.message).not.toBe("");
  });

  it("reports a fixture that is not JSON instead of throwing", () => {
    const counter = showcaseApps("en").find((a) => a.name === "01-counter");
    const preview = previewSource(counter?.source ?? "", "{ not json");
    expect(preview.kind).toBe("err");
    expect(preview.kind === "err" && preview.message).toMatch(/app\.http\.json/);
  });
});

describe("the docs build's server pass", () => {
  it("renders the SSR app with app.init answered from its HTTP fixture", () => {
    const page = servedPage(SSR_APP);
    expect(page.html).toContain("Hi Ada");
    expect(page.snapshot.slots.user).toEqual({ id: "u-1", name: "Ada" });
    expect(page.snapshot.slots).not.toHaveProperty("draft");
  });

  it("reads a fixture as the client's fetch would, decoding a text body", async () => {
    const page = await serveApp(SSR_APP, { "GET /api/me": { text: '{"id":"u-2","name":"Bo"}' } });
    expect(page.snapshot.slots.user).toEqual({ id: "u-2", name: "Bo" });
  });

  it("hands the client a queue where the server pass left it", async () => {
    const answers = [{ json: { id: "u-1", name: "Ada" } }, { json: { id: "u-2", name: "Bo" } }];
    const page = await serveApp(SSR_APP, { "GET /api/me": answers });
    expect(page.cursors).toEqual({ "GET /api/me": 1 });
  });

  it("leaves the process's fetch as it found it", async () => {
    const before = globalThis.fetch;
    await serveApp(SSR_APP);
    expect(globalThis.fetch).toBe(before);
  });

  it.each([
    ["has no answer for the request", {}],
    ["answers it with an error status", { "GET /api/me": { status: 500 } }],
  ])("fails, naming the app and the step, when the fixture %s", async (_, fixture) => {
    await expect(serveApp(SSR_APP, fixture)).rejects.toThrow(
      /08-ssr-hydration.*"effect-end".*"loadUser".*"err"/,
    );
  });
});

describe("the showcase preview", () => {
  it.each(
    SERVED_APPS,
  )("holds the server's HTML for %s before any script, and leaves the snapshot on __kumikiMount for the bundle to hydrate from", (name) => {
    const page = servedPage(name);
    const srcdoc = srcdocOf(previewApp(name, served));
    expect(firstPaint(srcdoc)).toContain(`<div id="root">${page.html}</div>`);
    expect(pageGlobals(srcdoc).__kumikiMount).toEqual({
      router: "memory",
      document: true,
      hydrate: true,
      ssrSnapshot: page.snapshot.slots,
      bootstrapEpisode: page.snapshot.bootstrap,
      enteredEpisodes: page.snapshot.entered,
    });
  });

  it.each(
    showcaseApps("en")
      .map((a) => a.name)
      .filter((name) => !SERVED_APPS.includes(name)),
  )("mounts %s into an empty root, as a client app", (name) => {
    const srcdoc = srcdocOf(previewApp(name, served));
    expect(firstPaint(srcdoc)).toContain('<div id="root"></div>');
    expect(pageGlobals(srcdoc).__kumikiMount).toEqual({ router: "memory", document: true });
  });

  it("carries a fixture queue on from where the server pass left it", async () => {
    const source = showcaseApps("en").find((a) => a.name === SSR_APP)?.source ?? "";
    const queue = { "GET /api/me": [{ text: "read by the server" }, { text: "next" }] };
    const page = { ...servedPage(SSR_APP), cursors: { "GET /api/me": 1 } };
    const fetch = pageGlobals(srcdocOf(previewSource(source, JSON.stringify(queue), page))).fetch;
    expect(await (await (fetch as typeof globalThis.fetch)("/api/me")).text()).toBe("next");
  });

  it("keeps a fetched value's text from closing the script that carries the snapshot", () => {
    const payload = "</script><b>";
    const page = servedPage(SSR_APP);
    const snapshot: ServedPage["snapshot"] = JSON.parse(
      JSON.stringify(page.snapshot).replaceAll('"Ada"', JSON.stringify(payload)),
    );
    expect(JSON.stringify(snapshot.bootstrap)).toContain(payload);
    const srcdoc = srcdocOf(previewApp(SSR_APP, { [SSR_APP]: { ...page, snapshot } }));
    expect(pageGlobals(srcdoc).__kumikiMount).toEqual({
      router: "memory",
      document: true,
      hydrate: true,
      ssrSnapshot: snapshot.slots,
      bootstrapEpisode: snapshot.bootstrap,
      enteredEpisodes: snapshot.entered,
    });
  });
});

describe("a README", () => {
  it("drops the number from the title and keeps the first paragraph as the summary", () => {
    const readme = `# 07 — App HTTP

English · [日本語](./README.ja.md)

One base URL,
shared headers.

## What you'll learn

- \`app.http\`
- retries

## Run
`;
    expect(parseReadme(readme)).toEqual({
      title: "App HTTP",
      summary: "One base URL, shared headers.",
      learn: ["`app.http`", "retries"],
    });
  });
});
