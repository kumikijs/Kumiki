import { regression } from "@kumikijs/examples";
import { hydrate, renderToString } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { find, freshRoot, hydrateSource, mountSource, press, textOf, tick } from "./helpers/dom.ts";
import { loadApp } from "./helpers/load.ts";

const EXAMPLE = regression("init-standard-effect-on-the-server");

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

const LOOKUP =
  "cap=storage.read in=Text out=Result(Option(Text), Text) map-request={key: $1, decode: Decoder.Text}";

const withInit = (init: string, defs = ""): string => `effect loadDraft ${LOOKUP}
effect loadPrefs ${LOOKUP}
slot trail : Text = "began"
slot absent : Option(Int) = None
${defs}
reducer goBack on=ui.click(BackBtn) do= emit navigate-back()
tile BackBtn = button(text="Back", onClick=goBack)
tile Episode in=PanicInfo = text(match $1.episode-id with | Some(_) -> "failed in an episode" | None -> "failed in no episode")
tile Broken error-boundary=Episode = text(absent.get.show)
tile Home = column(heading("Home"), text(trail + "."))
tile Dash = column(heading("Dash"), text(trail + "."), BackBtn, Broken)
tile Last = heading("Last")
app A
    caps   = [log.write, nav.back, nav.push, nav.replace, notification.show, storage.read]
    routes = {"/" -> Home, "/dash" -> Dash, "/last" -> Last, "/404" -> Home}
    init   = [${init}]
`;

const logged = (message: string): string => `log({level: "info", message: "${message}", data: {}})`;

describe("a page hydrated from an init chain that emits a standard effect ends where a mount does", () => {
  it.each([
    ["toast", 'toast({kind: "info", text: "Welcome back"})', "", ["Home", "Welcome back"]],
    ["navigate", 'navigate({path: "/dash"})', "", ["Dash"]],
    [
      "toast from the reducer of an init effect's result",
      'loadDraft("draft")',
      'reducer loaded on=loadDraft.ok(_, $key) do= emit toast({kind: "info", text: "Looked for " + $key})',
      ["Home", "Looked for draft"],
    ],
    [
      "confirm from the reducer of an init effect's result",
      'loadDraft("draft")',
      `reducer restore on=app.error do= emit ${logged("restored")}
reducer loaded on=loadDraft.ok(_, $key) do= emit confirm({title: "Restore " + $key + "?", onYes: restore, onNo: restore})`,
      ["Home", "Restore draft?"],
    ],
    [
      "two navigates, the second from an effect emitted before the first",
      'loadDraft("draft")',
      `reducer loaded on=loadDraft.ok(_, _) do= emit loadPrefs("prefs"); emit navigate({path: "/dash"})
reducer preferred on=loadPrefs.ok(_, _) do= emit navigate({path: "/last"})`,
      ["Last"],
    ],
  ])("for %s", async (_, init, defs, expected) => {
    const src = withInit(init, defs);
    const shown = (): string => {
      const page = document.body.cloneNode(true) as HTMLElement;
      // A toast is there for a screen reader too, for a moment that a timer starts.
      for (const heard of page.querySelectorAll('[role="status"], [role="alert"]')) heard.remove();
      return page.textContent ?? "";
    };

    const { html, leave } = await hydrateSource(src);
    await tick(0);
    expect(textOf(html)).toContain("Home");
    for (const text of expected) expect(shown()).toContain(text);
    const hydrated = shown();
    // Its timers would put the toasts of the page back.
    leave();
    document.body.replaceChildren();

    await mountSource(src);
    await tick(0);
    expect(hydrated).toBe(shown());
  });
});

const PAGES = [
  ["hydrated", hydrateSource],
  ["mounted", mountSource],
] as const;

describe.each(PAGES)("the standard effects of an init chain, on a %s page", (page, open) => {
  it("run in the order the chain emits them", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const src = withInit(
      `${logged("first")}, loadDraft("draft")`,
      `reducer loaded on=loadDraft.ok(_, _) do= emit loadPrefs("prefs"); emit ${logged("second")}
reducer preferred on=loadPrefs.ok(_, _) do= emit ${logged("third")}`,
    );
    await open(src);
    await tick(0);
    expect(log.mock.calls.map(([, entry]) => entry)).toEqual([
      { level: "info", message: "first", data: {} },
      { level: "info", message: "second", data: {} },
      { level: "info", message: "third", data: {} },
    ]);
  });

  it.each([
    ["navigate", "Home"],
    ["navigate-replace", "Dash"],
  ])("move to /dash by %s, from where Back shows %s", async (effect, back) => {
    const { root } = await open(withInit(`${effect}({path: "/dash"})`));
    await tick(0);
    expect(find(root, "h1").textContent).toBe("Dash");
    await press(root, "Back");
    expect(find(root, "h1").textContent).toBe(back);
  });

  it("enter once the route that a result's reducer navigates to", async () => {
    const steps = {
      hydrated: "began, entered /, started, left /, entered /dash.",
      mounted: "began, started, entered /, left /, entered /dash.",
    };
    const src = withInit(
      'loadDraft("draft")',
      `reducer loaded on=loadDraft.ok(_, _) do= emit navigate({path: "/dash"})
reducer started on=app.start do= trail := trail + ", started"
reducer enterHome on=route.enter("/") do= trail := trail + ", entered /"
reducer leaveHome on=route.leave("/") do= trail := trail + ", left /"
reducer enterDash on=route.enter("/dash") do= trail := trail + ", entered /dash"`,
    );
    const { root } = await open(src);
    await tick(0);
    expect(root.textContent).toContain(steps[page]);
  });

  it.each([
    ["init", withInit('navigate({path: "/dash"})')],
    ["app.start", withInit("", 'reducer go on=app.start do= emit navigate({path: "/dash"})')],
  ])("leave a boundary on the route %s navigates to with no episode to name", async (_, src) => {
    const { root } = await open(src);
    await tick(0);
    expect(root.textContent).toContain("failed in no episode");
  });
});
