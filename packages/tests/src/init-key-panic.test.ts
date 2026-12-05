import { feature } from "@kumikijs/examples";
import { type CapabilityProvider, mount } from "@kumikijs/runtime";
import { describe, expect, it, vi } from "vitest";
import { click, freshRoot, settled } from "./helpers/dom.ts";
import { loadFactory } from "./helpers/load.ts";
import { reports } from "./helpers/reports.ts";

const EXAMPLE = feature("334-init-key-panic-reported");

const PANIC = "get called on None";

/**
 * Mount a fresh instance of example 334 with an `http.get` that answers each URL with its own
 * name, sign out, and mount the same app again. Hands back the page the second mount shows once
 * it settles, what reached the console during that mount, and every URL either mount asked for.
 */
async function remountSignedOut(): Promise<{ text: string; errors: string[]; asked: string[] }> {
  const asked: string[] = [];
  const answer: CapabilityProvider = (input) => {
    const { url } = input as { url: string };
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
  const root = freshRoot();
  try {
    const signedOut = mount(app, root, { providers: { "http.get": answer } });
    await settled();
    const text = root.textContent ?? "";
    signedOut.dispose();
    return { text, errors, asked };
  } finally {
    root.remove();
    spy.mockRestore();
  }
}

describe("a panic in an app.init entry's key, on a mount after sign-out (example 334)", () => {
  it("is told to app.error as the effect's, and the page still renders", async () => {
    const { text } = await remountSignedOut();
    expect(text).toContain("notes: from /api/notes");
    expect(text).toContain(`crash: effect in effect "load": ${PANIC}`);
  });

  it("runs no request for the entry whose key panicked", async () => {
    const { asked } = await remountSignedOut();
    expect(asked).toEqual(["/api/notes"]);
  });

  it("reaches the console once", async () => {
    const { errors } = await remountSignedOut();
    expect(reports(errors)).toEqual([
      expect.stringContaining(`[kumiki] panic in effect "load": ${PANIC}`),
    ]);
  });
});
