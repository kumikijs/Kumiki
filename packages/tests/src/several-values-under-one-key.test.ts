import { feature } from "@kumikijs/examples";
import { afterEach, describe, expect, it } from "vitest";
import { click, find, followLink, mountApp, pickFiles, waitUntil } from "./helpers/dom.ts";
import { type FetchDouble, stubFetch } from "./helpers/http-double.ts";
import { loadApp } from "./helpers/load.ts";

const image = (name: string): File => new File([name], name, { type: "image/png" });

describe("several values under one key", () => {
  let double: FetchDouble | undefined;

  afterEach(() => {
    double?.restore();
    double = undefined;
    document.body.replaceChildren();
  });

  async function opened(initialPath: string) {
    const fetched = stubFetch(({ init }) =>
      init.method === "POST" ? new Response(null, { status: 204 }) : Response.json([]),
    );
    double = fetched;
    const app = await loadApp(feature("103-several-values-under-one-key"));
    const { root } = mountApp(app, { router: "memory", initialPath });
    await waitUntil(() => fetched.calls.length === 1);
    return { root, calls: fetched.calls };
  }

  it("are read from the URL and asked for in its order", async () => {
    const { root, calls } = await opened("/?tag=sky&tag=sea");
    expect(calls.map((c) => c.url)).toEqual(["/photos?tag=sky&tag=sea"]);
    followLink(root, "+ town");
    await waitUntil(() => calls.length === 2);
    expect(calls[1]?.url).toBe("/photos?tag=sky&tag=sea&tag=town");
  });

  it("are left out of the URL once the list is empty", async () => {
    const { root, calls } = await opened("/?tag=sky");
    followLink(root, "- sky");
    await waitUntil(() => calls.length === 2);
    expect(calls[1]?.url).toBe("/photos");
  });

  it("are the files picked at once, sent as one part each under one name", async () => {
    const { root, calls } = await opened("/");
    pickFiles(find<HTMLInputElement>(root, "#photos"), [image("b.png"), image("a.png")]);
    click(root, "Send");
    await waitUntil(() => calls.length === 2);
    const body = calls[1]?.init.body as FormData;
    expect([...body.keys()]).toEqual(["title", "photos", "photos"]);
    const parts = body.getAll("photos") as File[];
    expect(await Promise.all(parts.map((f) => f.text()))).toEqual(["b.png", "a.png"]);
  });
});
