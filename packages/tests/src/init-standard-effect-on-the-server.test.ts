import { feature } from "@kumikijs/examples";
import { hydrate, renderToString } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { freshRoot, hydrateSource, mountSource, textOf, tick } from "./helpers/dom.ts";
import { loadApp } from "./helpers/load.ts";

const EXAMPLE = feature("263-init-standard-effect-on-the-server");

afterEach(() => {
  vi.restoreAllMocks();
});

const consoleLines = (method: "error" | "log"): string[] => {
  const lines: string[] = [];
  vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  });
  return lines;
};

describe("a compiled init that emits a standard effect, served by renderToString", () => {
  it("runs nothing on the server, and leaves the emit to the page in a bootstrap that completes", async () => {
    const errors = consoleLines("error");
    const logs = consoleLines("log");

    const { html, snapshot } = await renderToString(await loadApp(EXAMPLE));

    expect(errors).toEqual([]);
    expect(logs).toEqual([]);
    expect(textOf(html)).toContain("logged 0");
    expect(snapshot.bootstrap.status).toBe("completed");
    expect(snapshot.bootstrap.deferred).toEqual([
      { effect: "log", args: [{ level: "info", message: "boot", data: { phase: "init" } }] },
    ]);
  });

  it("runs it once on the page that hydrates the snapshot's JSON, and delivers its result", async () => {
    const rendered = await renderToString(await loadApp(EXAMPLE));
    const logs = consoleLines("log");
    const root = freshRoot();
    root.innerHTML = rendered.html;
    const { dispose } = hydrate(
      await loadApp(EXAMPLE),
      root,
      JSON.parse(JSON.stringify(rendered)) as typeof rendered,
    );
    onTestFinished(() => {
      dispose();
      root.remove();
    });
    await tick(0);

    expect(logs).toHaveLength(1);
    expect(root.textContent).toContain("logged 1");
  });
});

const withInit = (
  init: string,
  defs = "",
): string => `effect loadDraft cap=storage.read in=Text out=Result(Option(Text), Text) map-request={key: $1, decode: Decoder.Text}
${defs}
tile Home = heading("Home")
tile Dash = heading("Dash")
app A
    caps   = [log.write, nav.push, nav.replace, notification.show, storage.read]
    routes = {"/" -> Home, "/dash" -> Dash, "/404" -> Home}
    init   = [${init}]
`;

describe("a page hydrated from an init chain that emits a standard effect ends where a mount does", () => {
  it.each([
    ["toast", 'toast({kind: "info", text: "Welcome back"})', "", ["Home", "Welcome back"]],
    ["navigate", 'navigate({path: "/dash"})', "", ["Dash"]],
    ["navigate-replace", 'navigate-replace({path: "/dash"})', "", ["Dash"]],
    [
      "toast from the reducer of an init effect's result",
      'loadDraft("draft")',
      'reducer loaded on=loadDraft.ok(_, $key) do= emit toast({kind: "info", text: "Looked for " + $key})',
      ["Home", "Looked for draft"],
    ],
    [
      "confirm from the reducer of an init effect's result",
      'loadDraft("draft")',
      `reducer restore on=app.error do= emit log({level: "info", message: "restored", data: {}})
reducer loaded on=loadDraft.ok(_, $key) do= emit confirm({title: "Restore " + $key + "?", onYes: restore, onNo: restore})`,
      ["Home", "Restore draft?"],
    ],
  ])("for %s", async (_, init, defs, expected) => {
    const src = withInit(init, defs);
    const shown = (): string => document.body.textContent ?? "";

    const { html } = await hydrateSource(src);
    await tick(0);
    expect(textOf(html)).toContain("Home");
    for (const text of expected) expect(shown()).toContain(text);
    const hydrated = shown();
    document.body.replaceChildren();

    await mountSource(src);
    await tick(0);
    expect(hydrated).toBe(shown());
  });
});
