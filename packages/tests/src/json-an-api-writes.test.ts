import { readHttpFixture, useHttpFixture } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import { afterEach, expect, it } from "vitest";
import { clickContaining, waitUntil, withMounted } from "./helpers/dom.ts";
import { type FetchDouble, stubFetch } from "./helpers/http-double.ts";
import { loadApp } from "./helpers/load.ts";

const EXAMPLE = feature("355-json-an-api-writes");

let double: FetchDouble | undefined;

afterEach(() => {
  double?.restore();
  double = undefined;
  useHttpFixture(null);
});

/** Mounts the example, clicks Promote once it has loaded, and answers what each showed. */
const promoted = async (): Promise<[loaded: string, saved: string]> =>
  withMounted(await loadApp(EXAMPLE), async (root) => {
    const shown = async (status: string): Promise<string> => {
      await waitUntil(() => (root.textContent ?? "").startsWith(status), { timeoutMs: 3000 });
      return root.textContent ?? "";
    };
    const loaded = await shown("loaded");
    clickContaining(root, "Promote");
    return [loaded, await shown("saved")];
  });

it("reads an account written as an API writes one, and the answer to the one it sent", async () => {
  useHttpFixture(readHttpFixture(EXAMPLE));
  expect(await promoted()).toEqual([
    "loadedno nickname is Membermail ann@example.comunreachablePromote",
    "savedAnn is Adminmail ann@example.comunreachablecall -- 555Promote",
  ]);
});

it("sends the account back in the form it came in, and reads that form as the same account", async () => {
  const account = {
    id: 7,
    nickname: null,
    role: "Member",
    contacts: [{ type: "Email", address: "ann@example.com" }, { type: "Nowhere" }],
  };
  double = stubFetch(({ init }) => new Response(String(init.body ?? JSON.stringify(account))));
  const [, saved] = await promoted();
  expect(saved).toBe("savedAnn is Adminmail ann@example.comunreachablecall -- 555Promote");
  expect(JSON.parse(String(double.calls[1]?.init.body))).toEqual({
    id: 7,
    nickname: "Ann",
    role: "Admin",
    contacts: [...account.contacts, { type: "Phone", number: "555", country: null }],
  });
});
