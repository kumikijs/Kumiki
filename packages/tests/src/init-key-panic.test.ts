import { regression } from "@kumikijs/examples";
import type { CapabilityProvider, RequestTarget } from "@kumikijs/runtime";
import { mount, requestUrl } from "@kumikijs/runtime";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { click, freshRoot, settled, withMounted } from "./helpers/dom.ts";
import { loadFactory } from "./helpers/load.ts";
import { reports } from "./helpers/reports.ts";

const EXAMPLE = regression("init-key-panic-reported");

const PANIC = "get called on None";

/**
 * Mount a fresh instance of the example with an `http.get` that answers each URL with its own
 * name, sign out, and mount the same app again. Hands back the page the second mount shows once
 * it settles, what reached the console during that mount, and every URL either mount asked for.
 */
async function remountSignedOut(): Promise<{ text: string; errors: string[]; asked: string[] }> {
  const asked: string[] = [];
  const answer: CapabilityProvider = (input) => {
    const url = requestUrl(input as RequestTarget);
    asked.push(url);
    return { kind: "ok", value: `from ${url}` };
  };
  const app = (await loadFactory(EXAMPLE))();
  const first = freshRoot();
  const signedIn = mount(app, first, { providers: { "http.get": answer } });
  await settled();
  click(first, "Sign out");
  signedIn.dispose();
  first.remove();

  const errors: string[] = [];
  const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  });
  try {
    const text = await withMounted(
      app,
      async (root) => {
        await settled();
        return root.textContent ?? "";
      },
      { providers: { "http.get": answer } },
    );
    return { text, errors, asked };
  } finally {
    spy.mockRestore();
  }
}

describe("a panic in an app.init entry's key, on a mount after sign-out", () => {
  let remounted: Awaited<ReturnType<typeof remountSignedOut>>;
  beforeAll(async () => {
    remounted = await remountSignedOut();
  });

  it("is told to app.error as the effect's, and the page still renders", () => {
    expect(remounted.text).toContain(`crash: effect in effect "load": ${PANIC}`);
  });

  it("runs no request for the entry whose key panicked", () => {
    expect(remounted.asked).toEqual(["/api/notes"]);
  });

  it("reaches the console once", () => {
    expect(reports(remounted.errors)).toEqual([
      expect.stringContaining(`[kumiki] panic in effect "load": ${PANIC}`),
    ]);
  });
});
