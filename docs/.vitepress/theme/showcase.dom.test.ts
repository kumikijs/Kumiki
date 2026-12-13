import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest";
import type { ExamplePreview } from "./preview";
import { serveShowcase } from "./serve";
import { previewApp } from "./showcase";

// Registered rather than set as the test environment: under a DOM environment Vitest resolves
// modules as a browser would, and cannot import the app modules written to the temp directory.
beforeAll(() => {
  GlobalRegistrator.register({ url: "http://localhost/" });
});
afterAll(async () => {
  await GlobalRegistrator.unregister();
});

type Preview = { root: HTMLElement; scripts: () => Promise<void>; requested: string[] };

/**
 * Lay out `srcdoc` as its iframe parses it: the root as served, and its scripts held until
 * `scripts()` runs the classic one and then imports the module, as the parser reaches them.
 * `requested` lists every URL the page fetches from then on.
 */
function openPreview(srcdoc: string): Preview {
  const page = new DOMParser().parseFromString(srcdoc, "text/html");
  const served = page.getElementById("root");
  const [classic, module] = [...page.querySelectorAll("script")];
  if (!served || !classic || !module) throw new Error("the preview has no root or no scripts");
  const root = document.importNode(served, true);
  document.body.replaceChildren(root);
  const requested: string[] = [];
  const realFetch = globalThis.fetch;
  onTestFinished(() => {
    globalThis.fetch = realFetch;
    root.remove();
  });
  return {
    root,
    requested,
    scripts: async () => {
      new Function(classic.textContent ?? "")();
      const answer = globalThis.fetch;
      globalThis.fetch = (input, init) => {
        requested.push(String(input instanceof Request ? input.url : input));
        return answer(input, init);
      };
      const dir = mkdtempSync(join(tmpdir(), "kumiki-showcase-preview-"));
      onTestFinished(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
      const file = join(dir, "app.mjs");
      writeFileSync(file, module.textContent ?? "");
      await import(pathToFileURL(file).href);
    },
  };
}

it("shows the SSR app's server render before any script runs, then hydrates it without asking for /api/me", async () => {
  const preview = openPreview(srcdocOf(previewApp("08-ssr-hydration", await serveShowcase())));
  expect(preview.root.textContent).toContain("Hi Ada");

  await preview.scripts();
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(preview.requested).toEqual([]);
  expect(preview.root.querySelectorAll("button")).toHaveLength(1);
  const plus = [...preview.root.querySelectorAll("button")].find((b) => b.textContent === "+");
  plus?.click();
  expect(preview.root.textContent).toContain("count: 1");
  expect(preview.root.textContent).toContain("Hi Ada");
  const draft = preview.root.querySelector("input");
  if (!draft) throw new Error("the hydrated page has no input");
  draft.value = "hello";
  draft.dispatchEvent(new Event("input", { bubbles: true }));
  const app = (globalThis as { __kumikiApp?: { live?: Record<string, unknown> } }).__kumikiApp;
  expect(app?.live?.draft).toBe("hello");
});

function srcdocOf(preview: ExamplePreview): string {
  if (preview.kind === "err") throw new Error(preview.message);
  return preview.srcdoc;
}
