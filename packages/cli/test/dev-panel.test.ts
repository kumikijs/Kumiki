import type { AppShape, Episode, EpisodeLogger } from "@kumikijs/runtime";
import { createEpisodeLogger, mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installDevPanel } from "../src/dev/panel.ts";
import { buildAndLoad } from "./helpers/build-and-load.ts";
import { setupHost } from "./helpers/dev-host.ts";
import { APP_A, seed } from "./helpers/files.ts";

/** The smallest app the panel can be handed: no slots, no reducers, nothing running. */
function emptyApp(over: Partial<AppShape> = {}): AppShape {
  return { slots: {}, caps: [], reducers: [], effects: {}, init: [], ...over };
}

/** The episode `logger` committed last, which is what the panel is handed as it commits. */
function lastOf(logger: EpisodeLogger): Episode {
  const ep = logger.list().at(-1);
  if (!ep) throw new Error("the logger has committed no episode");
  return ep;
}

/** A panel that is opened, as a click on its badge does. */
function openedPanel(
  opts: Parameters<typeof installDevPanel>[0],
): ReturnType<typeof installDevPanel> {
  const panel = installDevPanel(opts);
  document.querySelector<HTMLElement>(".kdp-badge")?.click();
  return panel;
}

describe("installDevPanel", () => {
  beforeEach(() => {
    setupHost();
  });

  it("renders 'no episodes yet' before the first push", () => {
    const logger = createEpisodeLogger();
    openedPanel({ logger, getApp: emptyApp });
    expect(document.documentElement.textContent).toContain("no episodes yet");
  });

  it("opens the panic overlay when the latest episode ended in a panic", () => {
    const logger = createEpisodeLogger();
    logger.beginTrigger({ kind: "ui.click", target: "B" });
    logger.recordPanic({ message: "boom", location: "tile App" });
    logger.endTrigger();
    const panel = openedPanel({
      logger,
      getApp: emptyApp,
    });
    panel.push(lastOf(logger));
    const overlay = document.querySelector(".kdp-overlay");
    expect(overlay).toBeTruthy();
    expect(overlay?.textContent).toContain("Kumiki panic");
    expect(overlay?.textContent).toContain("boom");
    expect(overlay?.textContent).toContain("tile App");
  });

  it("auto-clears the overlay on the next completed episode", () => {
    const logger = createEpisodeLogger();
    logger.beginTrigger({ kind: "ui.click", target: "B" });
    logger.recordPanic({ message: "boom" });
    logger.endTrigger();
    const panel = openedPanel({
      logger,
      getApp: emptyApp,
    });
    panel.push(lastOf(logger));
    expect(document.querySelector(".kdp-overlay")).toBeTruthy();

    logger.beginTrigger({ kind: "ui.click", target: "B" });
    logger.recordReducer("inc", [], []);
    logger.endTrigger();
    panel.push(lastOf(logger));
    expect(document.querySelector(".kdp-overlay")).toBeNull();
  });

  it("dismisses the overlay on Escape and removes the keydown listener (no leak)", () => {
    const logger = createEpisodeLogger();
    const panel = openedPanel({
      logger,
      getApp: emptyApp,
    });
    panel.showError("boom", "tile App");
    expect(document.querySelector(".kdp-overlay")).toBeTruthy();

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(document.querySelector(".kdp-overlay")).toBeNull();

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    panel.showError("second", "tile B");
    const overlays = document.querySelectorAll(".kdp-overlay");
    expect(overlays).toHaveLength(1);
    expect(overlays[0]?.textContent).toContain("second");
  });

  it("keeps the Escape that dismisses the overlay from the app under it", () => {
    const panel = openedPanel({ logger: createEpisodeLogger(), getApp: emptyApp });
    const heard = vi.fn();
    document.addEventListener("keydown", heard);
    const press = (): KeyboardEvent => {
      const key = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
      document.body.dispatchEvent(key);
      return key;
    };
    panel.showError("boom", "tile App");
    expect(press().defaultPrevented).toBe(true);
    expect(heard).not.toHaveBeenCalled();
    expect(press().defaultPrevented).toBe(false);
    expect(heard).toHaveBeenCalledOnce();
    document.removeEventListener("keydown", heard);
  });

  it("showError surfaces an arbitrary error through the overlay (HMR remount fallback)", () => {
    const logger = createEpisodeLogger();
    const panel = openedPanel({
      logger,
      getApp: emptyApp,
    });
    panel.showError("mount() failed at HMR", "stack here");
    const overlay = document.querySelector(".kdp-overlay");
    expect(overlay).toBeTruthy();
    expect(overlay?.textContent).toContain("Kumiki error");
    expect(overlay?.textContent).toContain("mount() failed at HMR");
  });

  it("leaves the overlay showError opened up through an episode that commits, until the app mounts again", () => {
    const logger = createEpisodeLogger();
    const panel = openedPanel({ logger, getApp: emptyApp });
    panel.showError("disposing the old app threw: boom", "stack here");
    logger.beginTrigger({ kind: "ui.click", target: "B" });
    logger.recordReducer("inc", [], []);
    logger.endTrigger();
    panel.push(lastOf(logger));
    expect(document.querySelector(".kdp-overlay")?.textContent).toContain(
      "disposing the old app threw: boom",
    );
    panel.onRemount();
    expect(document.querySelector(".kdp-overlay")).toBeNull();
  });

  it("expands an episode's step list when its head is clicked", () => {
    const logger = createEpisodeLogger();
    logger.beginTrigger({ kind: "ui.click", target: "B" });
    logger.recordReducer("inc", [{ name: "count", before: 0, after: 1 }], []);
    logger.endTrigger();
    const panel = openedPanel({
      logger,
      getApp: emptyApp,
    });
    panel.push(lastOf(logger));
    const head = document.querySelector(".kdp-episode-head") as HTMLElement;
    expect(head).toBeTruthy();
    expect(document.querySelector(".kdp-steps")).toBeNull();
    head.click();
    expect(document.querySelector(".kdp-steps")).toBeTruthy();
    expect(document.querySelector(".kdp-steps")?.textContent).toContain("[reducer] inc");
  });

  it.each([
    {
      to: "the slot itself",
      write: { slot: "draft", written: "milk", before: "", after: "milk" },
      label: "draft",
      diff: 'draft: "" → "milk"',
    },
    {
      to: "a path",
      write: {
        slot: "form",
        path: ["title"],
        written: "milk",
        before: { title: "" },
        after: { title: "milk" },
      },
      label: "form.title",
      diff: 'form: {"title":""} → {"title":"milk"}',
    },
  ])("lists a bind write to $to by its bind path, and the slot it moved", ({
    write,
    label,
    diff,
  }) => {
    const logger = createEpisodeLogger();
    logger.recordBind({ control: document.createElement("input"), ...write });
    const panel = openedPanel({ logger, getApp: emptyApp });
    panel.push(lastOf(logger));
    const head = document.querySelector(".kdp-episode-head") as HTMLElement;
    expect(head.textContent).toContain(`ui.input ${label}`);
    head.click();
    expect(document.querySelector(".kdp-steps")?.textContent).toBe(`[bind] ${label}  ${diff}`);
  });

  it("re-renders the timeline (newest first) after each push", () => {
    const logger = createEpisodeLogger();
    const panel = openedPanel({
      logger,
      getApp: emptyApp,
    });
    logger.beginTrigger({ kind: "ui.click", target: "A" });
    logger.recordReducer("a", [], []);
    logger.endTrigger();
    panel.push(lastOf(logger));
    logger.beginTrigger({ kind: "ui.click", target: "B" });
    logger.recordReducer("b", [], []);
    logger.endTrigger();
    panel.push(lastOf(logger));

    const heads = document.querySelectorAll(".kdp-episode-head");
    expect(heads).toHaveLength(2);
    const text = Array.from(heads).map((h) => h.textContent ?? "");
    const bIdx = text.findIndex((t) => t.includes("B"));
    const aIdx = text.findIndex((t) => t.includes("A"));
    expect(bIdx).toBeLessThan(aIdx);
  });

  it("keeps one line for a run of typing, showing the last value", () => {
    let panel: ReturnType<typeof installDevPanel> | undefined;
    const logger = createEpisodeLogger({ onCommit: (ep) => panel?.push(ep) });
    panel = openedPanel({ logger, getApp: emptyApp });
    const control = document.createElement("input");
    const type = (before: string, after: string) =>
      logger.recordBind({ control, slot: "draft", written: after, before, after });
    type("", "m");
    document.querySelector<HTMLElement>(".kdp-episode-head")?.click();
    type("m", "mi");
    expect(document.querySelectorAll(".kdp-episode-head")).toHaveLength(1);
    expect(document.querySelector(".kdp-steps")?.textContent).toBe(
      '[bind] draft  draft: "" → "mi"',
    );
  });

  describe("while an episode begun earlier still waits on its effect", () => {
    /** A panel handed each episode as it commits, as `kumiki dev`'s client wires it. */
    function wired(): EpisodeLogger {
      let panel: ReturnType<typeof installDevPanel> | undefined;
      const logger = createEpisodeLogger({ onCommit: (ep) => panel?.push(ep) });
      panel = openedPanel({ logger, getApp: emptyApp });
      return logger;
    }
    /** Open an episode for `target` that waits on an effect, and return the effect's token. */
    function waitingOn(logger: EpisodeLogger, target: string): string {
      logger.beginTrigger({ kind: "ui.click", target });
      const token = logger.recordEffectStart("save", null);
      logger.endTrigger();
      return token;
    }

    it("lists an episode as soon as it commits", () => {
      const logger = wired();
      waitingOn(logger, "A");
      logger.beginTrigger({ kind: "ui.click", target: "B" });
      logger.endTrigger();

      const heads = document.querySelectorAll(".kdp-episode-head");
      expect(Array.from(heads, (h) => h.textContent)).toEqual([
        expect.stringContaining("ui.click B"),
      ]);
    });

    it("opens the overlay for a panic nothing handled in that episode once it commits", () => {
      const logger = wired();
      const save = waitingOn(logger, "A");
      logger.beginTrigger({ kind: "ui.click", target: "B" });
      logger.endTrigger();
      expect(document.querySelector(".kdp-overlay")).toBeNull();

      const exit = logger.recordEffectEnd(save, "save", "ok", null);
      logger.recordPanic({ message: "saved badly", location: "reducer savedOk" });
      exit();

      expect(document.querySelector(".kdp-overlay")?.textContent).toContain("saved badly");
    });
  });

  it("renders the current app.live snapshot in the inspector tab", () => {
    const logger = createEpisodeLogger();
    const live = { count: 42, route: { name: "home" } };
    const app = emptyApp({ slots: { count: { value: 0 } }, live });
    const panel = openedPanel({ logger, getApp: () => app });
    const inspectorTab = document.querySelector('[data-tab="inspector"]') as HTMLButtonElement;
    inspectorTab.click();
    const inspector = document.querySelector('[data-pane="inspector"]') as HTMLElement;
    expect(inspector.textContent).toContain("count");
    expect(inspector.textContent).toContain("42");

    live.count = 99;
    panel.onRemount();
    expect(inspector.textContent).toContain("99");
    expect(inspector.textContent).not.toContain("42");
  });
});

describe("the panic overlay opens for a panic nothing handled", () => {
  let quiet: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    setupHost();
    quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    quiet.mockRestore();
  });

  type Mounted = {
    /** Click the element with this id. */
    click: (id?: string) => void;
    /** The newest episode's timeline lines, as the panel lists them once its head is clicked. */
    timeline: () => (string | null)[];
  };

  /** Compile `source` and mount it with a logger wired to the panel, as `kumiki dev`'s client does. */
  async function mountWithPanel(source: string): Promise<Mounted> {
    return mountAppWithPanel(await buildAndLoad(seed(`${source}\n${APP_A}`), "app"));
  }

  function mountAppWithPanel(app: AppShape): Mounted {
    let panel: ReturnType<typeof installDevPanel> | undefined;
    const logger = createEpisodeLogger({ onCommit: (ep) => panel?.push(ep) });
    panel = openedPanel({ logger, getApp: () => app });
    mount(app, document.getElementById("app") as HTMLElement, { episodeLogger: logger });
    return {
      click: (id = "go") => (document.getElementById(id) as HTMLElement).click(),
      timeline: () => {
        (document.querySelector(".kdp-episode-head") as HTMLElement).click();
        return Array.from(document.querySelectorAll(".kdp-step"), (li) => li.textContent);
      },
    };
  }

  const overlayLocation = (): string | null | undefined =>
    document.querySelector(".kdp-overlay .kdp-overlay-loc")?.textContent;

  it.each([
    {
      name: "a reducer that wrote no slot",
      slot: "slot count : Int = 0",
      reducer: "reducer noop on=ui.click(Go) do= if count > 100 then count := 0",
    },
    {
      name: "a reducer that wrote only a volatile slot",
      slot: `slot draft : Text volatile = ""`,
      reducer: `reducer noop on=ui.click(Go) do= draft := draft + "x"`,
    },
  ])("stays closed, click after click, for a panic a boundary caught after $name", async ({
    slot,
    reducer,
  }) => {
    const { click, timeline } = await mountWithPanel(`
slot secret : Option(Text) = None
${slot}

tile Risky
    error-boundary = Fallback
    = column(text("secret: " + secret.get))

tile Fallback
    in=PanicInfo
    = text("recovered: " + $1.message)

tile Go = button(text="go", onClick=noop) {id: "go"}

tile App = column(Risky, Go)

${reducer}`);
    for (const n of [1, 2, 3]) {
      click();
      expect(document.querySelector(".kdp-overlay"), `after click ${n}`).toBeNull();
    }
    expect(document.getElementById("app")?.textContent).toContain("recovered: get called on None");
    expect(timeline()).toEqual([
      "[reducer] noop",
      "[panic] get called on None  @ Risky  (handled)",
    ]);
  });

  it.each([
    {
      name: "a render panic no boundary caught, with a signal-update after it",
      source: `
slot secret : Option(Text) = None
slot reveal : Bool         = false

tile Risky = column(when(reveal, text("secret: " + secret.get)))

tile Go = button(text="go", onClick=doReveal) {id: "go"}

tile App = column(Risky, Go)

reducer doReveal on=ui.click(Go) do= reveal := true`,
      location: "render in App",
      timeline: [
        "[reducer] doReveal  reveal: false → true",
        "[panic] get called on None  @ render in App",
        "[signal-update] dirty=[reveal]",
      ],
    },
    {
      name: "a reducer panic an app.error reducer was told about",
      source: `
slot secret : Option(Text) = None
slot caught : Text         = "-"

tile Go = button(text="go", onClick=boom) {id: "go"}

tile App = column(text("caught: " + caught), Go)

reducer boom    on=ui.click(Go) do= caught := secret.get
reducer onPanic on=app.error    do= caught := $event.message`,
      location: `reducer "boom"`,
      timeline: [
        `[panic] get called on None  @ reducer "boom"`,
        `[reducer] onPanic  caught: "-" → "get called on None"`,
        "[signal-update] dirty=[caught]",
      ],
    },
    {
      name: "a render panic after one a boundary caught, in the same render",
      source: `
slot secret : Option(Text) = None
slot reveal : Bool         = false

tile Guarded
    error-boundary = Fallback
    = column(text("secret: " + secret.get))

tile Fallback
    in=PanicInfo
    = text("recovered: " + $1.message)

tile Unguarded = column(when(reveal, text("secret: " + secret.get)))

tile Go = button(text="go", onClick=doReveal) {id: "go"}

tile App = column(Guarded, Unguarded, Go)

reducer doReveal on=ui.click(Go) do= reveal := true`,
      location: "render in App",
      timeline: [
        "[reducer] doReveal  reveal: false → true",
        "[panic] get called on None  @ Guarded  (handled)",
        "[panic] get called on None  @ render in App",
        "[signal-update] dirty=[reveal]",
      ],
    },
    {
      name: "a fallback that panics in turn",
      source: `
slot secret : Option(Text) = None
slot reason : Option(Text) = None
slot reveal : Bool         = false

tile Risky
    error-boundary = Fallback
    = column(when(reveal, text("secret: " + secret.get)))

tile Fallback
    in=PanicInfo
    = text("recovered: " + reason.get)

tile Go = button(text="go", onClick=doReveal) {id: "go"}

tile App = column(Risky, Go)

reducer doReveal on=ui.click(Go) do= reveal := true`,
      location: "render in App",
      timeline: [
        "[reducer] doReveal  reveal: false → true",
        "[panic] get called on None  @ Risky  (handled)",
        "[panic] get called on None  @ render in App",
        "[signal-update] dirty=[reveal]",
      ],
    },
  ])("opens for $name", async ({ source, location, timeline: lines }) => {
    const { click, timeline } = await mountWithPanel(source);
    click();
    const overlay = document.querySelector(".kdp-overlay");
    expect(overlay?.textContent).toContain("Kumiki panic");
    expect(overlay?.textContent).toContain("get called on None");
    expect(overlayLocation()).toBe(location);
    expect(timeline()).toEqual(lines);
  });

  it.each([
    { kind: "queue" as const },
    { kind: "debounce" as const, ms: 1 },
  ])("opens for an effect refused under a $kind policy, whose effect-cancel follows the panic", async (policy) => {
    const app = emptyApp({
      effects: {
        save: {
          name: "save",
          cap: "storage.write",
          policy,
          invoke: async () => ({ kind: "ok", value: "stored" }),
        },
      },
      reducers: [
        {
          name: "onStart",
          event: { kind: "lifecycle", name: "app.start" },
          apply: (live) => ({ slots: live, emits: [{ effect: "save", args: ["draft"] }] }),
        },
      ],
      root: () => ({ kind: "text", text: "ready" }),
    });
    const { timeline } = mountAppWithPanel(app);
    await vi.waitFor(() => expect(document.querySelector(".kdp-overlay")).not.toBeNull());
    expect(overlayLocation()).toBe(`effect "save"`);
    expect(timeline().slice(-2)).toEqual([
      `[panic] capability "storage.write" is not declared in app.caps  @ effect "save"`,
      "[effect-cancel] save",
    ]);
  });

  it("tells a cancel that released nothing from one that released a request", () => {
    const logger = createEpisodeLogger();
    logger.beginTrigger({ kind: "ui.click", target: "Cancel" });
    logger.recordEffectCancel("search#1");
    logger.recordEffectCancel("search#1", false);
    logger.recordEffectCancel("", false);
    logger.endTrigger();
    openedPanel({ logger, getApp: emptyApp });
    document.querySelector<HTMLElement>(".kdp-episode-head")?.click();
    expect(Array.from(document.querySelectorAll(".kdp-step"), (li) => li.textContent)).toEqual([
      "[effect-cancel] search#1",
      "[effect-cancel] search#1  (released nothing)",
      "[effect-cancel] EffectId.none  (released nothing)",
    ]);
  });

  it("clears on an episode whose only panic a boundary caught", async () => {
    const { click, timeline } = await mountWithPanel(`
slot secret : Option(Text) = None
slot caught : Text         = "-"
slot count  : Int          = 0

tile Risky
    error-boundary = Fallback
    = column(text("secret: " + secret.get))

tile Fallback
    in=PanicInfo
    = text("recovered: " + $1.message)

tile Boom = button(text="boom", onClick=boom) {id: "boom"}

tile Go = button(text="go", onClick=inc) {id: "go"}

tile App = column(Risky, Boom, Go)

reducer boom on=ui.click(Boom) do= caught := secret.get
reducer inc  on=ui.click(Go)   do= count := count + 1`);
    click("boom");
    expect(overlayLocation()).toBe(`reducer "boom"`);

    click("go");
    expect(document.querySelector(".kdp-overlay")).toBeNull();
    expect(timeline()).toEqual([
      "[reducer] inc  count: 0 → 1",
      "[panic] get called on None  @ Risky  (handled)",
      "[signal-update] dirty=[count]",
    ]);
    expect(document.getElementById("app")?.textContent).toContain("recovered: get called on None");
  });
});
