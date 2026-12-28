import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { generateDts, lex, parse } from "@kumikijs/compiler";
import type { MountOptions } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished } from "vitest";
import { clickContaining, mountApp, waitUntil } from "./helpers/dom.ts";
import { loadSource, TMP_ROOT } from "./helpers/load.ts";
import { tscErrors } from "./helpers/tsc.ts";

const SHOP = `
slot amount : Int = 5
slot shown : Text = "unpaid"
effect charge cap=payments.charge in={amount: Int} out=Result({id: Text}, {message: Text})
reducer pay  on=ui.click(PayBtn) do= emit charge({amount: amount})
                                     amount := 0
reducer paid on=charge.ok($r, _) do= shown := "paid " + $r.id
reducer lost on=charge.err($e, _) do= shown := "refused: " + $e.message
tile PayBtn = button(text="Pay")
tile App = column(PayBtn, text(shown))
app Shop
    caps   = [payments.charge]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

/** A host module beside the types generated for `SHOP`, in a project that has the runtime. */
function hostModule(source: string): string {
  const dir = mkdtempSync(join(TMP_ROOT, "host-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "shop.kumiki.gen.ts"), generateDts(parse(lex(SHOP))));
  const file = join(dir, "host.ts");
  writeFileSync(
    file,
    `import type { KumikiProviders } from "./shop.kumiki.gen";
import { type AppShape, type CapabilityProvider, defineKumikiElement, hydrate, mount, renderToString } from "@kumikijs/runtime";
${source}`,
  );
  return file;
}

const PROVIDERS = `
export const signals: unknown[] = [];
export const providers: KumikiProviders = {
  "payments.charge": async ({ amount }, _caps, signal) => {
    signal?.throwIfAborted();
    signals.push(signal);
    if (amount > 0) return { kind: "ok", value: { id: "r-" + amount.toFixed() } };
    return { kind: "err", value: { message: "nothing to pay" } };
  },
};
`;

describe("a provider written against the types generated for its app", { timeout: 60_000 }, () => {
  it("type-checks, answers the app and shows on the page", async () => {
    const host = hostModule(PROVIDERS);
    expect(tscErrors(host)).toEqual([]);
    const {
      providers,
      signals,
    }: Pick<Required<MountOptions>, "providers"> & {
      signals: unknown[];
    } = await import(pathToFileURL(host).href);
    const app = await loadSource(SHOP, ["payments.charge"]);
    const { root, handle } = mountApp(app, { providers });
    clickContaining(root, "Pay");
    await waitUntil(() => (root.textContent ?? "").includes("paid r-5"));
    clickContaining(root, "Pay");
    await waitUntil(() => (root.textContent ?? "").includes("refused: nothing to pay"));
    expect(signals).toEqual([expect.any(AbortSignal), expect.any(AbortSignal)]);
    handle.dispose();
    root.remove();
  });

  it.each([
    { how: "typed by the generated file", given: "providers" },
    {
      how: "written by hand with the input it takes",
      given: `{ "payments.charge": (input: { amount: number }) => ({ kind: "ok", value: { id: String(input.amount) } }) }`,
    },
  ])("is taken by every way to start an app, $how", ({ given }) => {
    const host = hostModule(`${PROVIDERS}
export async function start(app: AppShape, root: HTMLElement) {
  mount(app, root, { providers: ${given} });
  const rendered = await renderToString(app, { providers: ${given} });
  hydrate(app, root, rendered, { providers: ${given} });
  defineKumikiElement("x-shop", app, { providers: ${given} });
}`);
    expect(tscErrors(host)).toEqual([]);
  });

  it.each([
    {
      wrong: "answers with the tagged value a program matches on",
      provider: `KumikiProviders = { "payments.charge": () => ({ kind: "ok", value: { _tag: "Ok", _0: { id: "r-5" } } }) }`,
    },
    {
      wrong: "fails with a value its effect does not declare",
      provider: `KumikiProviders = { "payments.charge": () => ({ kind: "err", value: "refused" }) }`,
    },
    {
      wrong: "takes an input its effect does not send",
      provider: `KumikiProviders = { "payments.charge": (input: { total: number }) => ({ kind: "ok", value: { id: String(input.total) } }) }`,
    },
    {
      wrong: "is of a capability the app has not",
      provider: `KumikiProviders = { "payments.refund": () => ({ kind: "ok", value: null }) }`,
    },
    {
      wrong: "answers with no result, written by hand",
      provider: `CapabilityProvider = (input: { amount: number }) => ({ id: String(input.amount) })`,
    },
  ])("is a type error where it $wrong", ({ provider }) => {
    const errors = tscErrors(hostModule(`export const wrong: ${provider};`));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^TS2322|^TS2353/);
  });
});
