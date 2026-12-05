import { feature } from "@kumikijs/examples";
import {
  type AppShape,
  createEpisodeLogger,
  type EpisodeLogger,
  KumikiPanic,
  mount,
} from "@kumikijs/runtime";
import { beforeEach, describe, expect, it } from "vitest";
import { hotSwap, type Running, type SwapHost } from "../src/dev/hot-swap.ts";
import { installDevPanel } from "../src/dev/panel.ts";
import { buildAndLoad } from "./helpers/build-and-load.ts";
import { printed } from "./helpers/console.ts";
import { setupHost } from "./helpers/dev-host.ts";
import { APP_A, seed } from "./helpers/files.ts";

/** A click on Write sets `note` and leaves a save waiting on its debounce. */
const SAVING = feature("323-hot-update-after-dispose-throws");

/** The code the update brings. */
const UPDATED = `tile App = text("new code")

${APP_A}`;

/** Code an update brings whose `app.start` reducer commits an episode as it mounts. */
const STARTING = `slot started : Bool = false

reducer boot on=app.start do= started := true

tile App = text("new code, started")

${APP_A}`;

/** Code an update brings whose More commits an episode once it is mounted. */
const CLICKING = `slot count : Int = 0

reducer more on=ui.click(More) do= count := count + 1

tile More = button(text="More") {id: "more"}
tile App  = column(text("new code"), More)

${APP_A}`;

/** A click on More adds one to `count`. */
const KEEPING = feature("321-hot-update-keeps-slots");

/** {@link KEEPING} with a slot the update drops, and the page reworded. */
const COUNTING = `slot count : Int  = 0
slot gone  : Text = "gone"

reducer more on=ui.click(More) do= count := count + 1

tile More = button(text="More") {id: "more"}
tile App  = column(text("old count=" + count + ", " + gone) {id: "shown"}, More)

${APP_A}`;

/**
 * The counter after a save that rewords the page, starts `count` at 10, drops `gone` and adds
 * `added`.
 */
const RECOUNTING = `slot count : Int  = 10
slot added : Text = "added"

reducer more on=ui.click(More) do= count := count + 1

tile More = button(text="More") {id: "more"}
tile App  = column(text("new count=" + count + ", " + added) {id: "shown"}, More)

${APP_A}`;

/** Code an update brings that still declares {@link SAVING}'s `note`. */
const NOTED = `slot note : Text = ""

tile App = text("new note=" + note)

${APP_A}`;

/**
 * A counter whose `count` is declared `: <declared>`: a click on More adds one to it. `more` adds
 * definitions.
 */
const counter = (declared: string, more = ""): string => `slot count : ${declared} = 0

reducer more on=ui.click(More) do= count := count + 1
${more}
tile More = button(text="More") {id: "more"}
tile App  = column(text("count=" + count) {id: "shown"}, More)

${APP_A}`;

/** A click on More pushes "kumiki", six letters long, onto `tags`, a `List(<tag>)`. */
const tagger = (tag: string): string => `slot tags : List(${tag}) = []

reducer more on=ui.click(More) do= tags := tags.push("kumiki")

tile More = button(text="More") {id: "more"}
tile App  = column(text("tags=" + tags.length) {id: "shown"}, More)

${APP_A}`;

const LOG_REFUSED = "log refused the cancelled save";
const START_REFUSED = "log refused the new app's start";
const MOUNT_REFUSED = "the new app refused to mount";

/** Which episodes the page's log throws on: the cancelled save's, and the new app's start. */
type Refuse = { cancel?: boolean; start?: boolean };

type Page = {
  root: HTMLElement;
  running: Running;
  /** The host `kumiki dev`'s client hands a hot update; its `mount` throws when `throws`. */
  host: (throws: boolean) => SwapHost;
};

/**
 * Mount {@link SAVING} as `kumiki dev`'s client does, with the panel following the episode log,
 * and click Write, so disposing the app cancels the save. The log's `onCommit` throws on the
 * episodes `refuse` names.
 */
async function savingPage(refuse: Refuse = {}): Promise<Page> {
  const root = document.getElementById("app") as HTMLElement;
  const running: Running = { app: await buildAndLoad(SAVING, "app"), handle: null };
  const logger: EpisodeLogger = createEpisodeLogger({
    onCommit: (ep) => {
      if (refuse.cancel && ep.steps.some((s) => s.kind === "effect-cancel")) {
        throw new Error(LOG_REFUSED);
      }
      if (refuse.start && ep.steps.some((s) => s.kind === "reducer" && s.name === "boot")) {
        throw new Error(START_REFUSED);
      }
      panel.push(ep);
    },
  });
  const panel = installDevPanel({ logger, getApp: () => running.app });
  running.handle = mount(running.app, root, { episodeLogger: logger });
  (document.getElementById("write") as HTMLElement).click();
  return {
    root,
    running,
    host: (throws) => ({
      mount: (app: AppShape) => {
        if (throws) throw new Error(MOUNT_REFUSED);
        return mount(app, root, { episodeLogger: logger });
      },
      onRemount: () => panel.onRemount(),
      showError: (message, location) => panel.showError(message, location),
    }),
  };
}

/** What the page's `#shown` text reads. */
const shownText = (): string | null | undefined => document.getElementById("shown")?.textContent;

const clickMore = (): void => (document.getElementById("more") as HTMLElement).click();

/** The slots the dev panel's inspector shows. */
function inspectedSlots(): Record<string, unknown> {
  (document.querySelector('[data-tab="inspector"]') as HTMLElement).click();
  const pre = document.querySelector('[data-pane="inspector"] .kdp-json') as HTMLElement;
  return JSON.parse(pre.textContent ?? "") as Record<string, unknown>;
}

/** Mount the app at `file` as `kumiki dev`'s client does, and click More twice. */
async function countedTwice(file: string): Promise<{ running: Running; host: SwapHost }> {
  const root = document.getElementById("app") as HTMLElement;
  const running: Running = { app: await buildAndLoad(file, "app"), handle: null };
  const panel = installDevPanel({ logger: createEpisodeLogger(), getApp: () => running.app });
  running.handle = mount(running.app, root);
  clickMore();
  clickMore();
  return {
    running,
    host: {
      mount: (app: AppShape) => mount(app, root),
      onRemount: () => panel.onRemount(),
      showError: (message, location) => panel.showError(message, location),
    },
  };
}

/** The message the error overlay shows, or `null` with no overlay open. */
const overlayMessage = (): string | null =>
  document.querySelector(".kdp-overlay pre")?.textContent ?? null;

describe("a hot update in kumiki dev", () => {
  beforeEach(setupHost);

  it.each<{
    throwing: string;
    refuse: Refuse;
    hostThrows: boolean;
    next: string;
    page: string;
    shown: string | null;
  }>([
    {
      throwing: "nothing",
      refuse: {},
      hostThrows: false,
      next: UPDATED,
      page: "new code",
      shown: null,
    },
    {
      throwing: "disposing the old app",
      refuse: { cancel: true },
      hostThrows: false,
      next: UPDATED,
      page: "new code",
      shown: `disposing the old app threw: ${LOG_REFUSED}`,
    },
    {
      throwing: "mounting the new app, before the runtime mounts it",
      refuse: {},
      hostThrows: true,
      next: UPDATED,
      page: "",
      shown: `mounting the new app threw: ${MOUNT_REFUSED}`,
    },
    {
      throwing: "mounting the new app, partway through the runtime's mount",
      refuse: { start: true },
      hostThrows: false,
      next: STARTING,
      page: "",
      shown: `mounting the new app threw: ${START_REFUSED}`,
    },
    {
      throwing: "each step",
      refuse: { cancel: true },
      hostThrows: true,
      next: UPDATED,
      page: "",
      shown: `disposing the old app threw: ${LOG_REFUSED}\nmounting the new app threw: ${MOUNT_REFUSED}`,
    },
  ])("with $throwing throwing, the page shows '$page', and the overlay and the console what was thrown", async ({
    refuse,
    hostThrows,
    next: source,
    page,
    shown,
  }) => {
    const { root, running, host } = await savingPage(refuse);
    const next = await buildAndLoad(seed(source), "app");
    const { err } = await printed(() => hotSwap(running, next, host(hostThrows)));
    expect(root.textContent).toBe(page);
    expect(overlayMessage()).toBe(shown);
    expect(err).toBe(
      (shown ?? "")
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => `[kumiki] ${line}`)
        .join("\n"),
    );
    expect(running.app).toBe(next);
  });

  it.each<[string, Refuse, boolean, string]>([
    ["before the runtime mounts it", { cancel: true }, true, UPDATED],
    ["partway through the runtime's mount", { cancel: true, start: true }, false, STARTING],
  ])("mounts the next update into an empty page after one whose mount threw %s", async (_, refuse, hostThrows, source) => {
    const { root, running, host } = await savingPage(refuse);
    await printed(async () =>
      hotSwap(running, await buildAndLoad(seed(source), "app"), host(hostThrows)),
    );
    expect(root.textContent).toBe("");
    hotSwap(running, await buildAndLoad(seed(UPDATED), "app"), host(false));
    expect(root.textContent).toBe("new code");
    expect(overlayMessage()).toBeNull();
  });

  it("leaves the overlay for what disposing threw up when the new code commits an episode", async () => {
    const { running, host } = await savingPage({ cancel: true });
    await printed(async () =>
      hotSwap(running, await buildAndLoad(seed(CLICKING), "app"), host(false)),
    );
    clickMore();
    expect(overlayMessage()).toBe(`disposing the old app threw: ${LOG_REFUSED}`);
  });
});

describe("what a hot update shows of a throw", () => {
  const cause = new Error("disk full");
  const savedFailed = new Error("save failed", { cause });
  const panic = new KumikiPanic("slot gone", 'reducer "go"');
  const plain = new Error("listener stuck");

  it.each<{ thrown: string; error: unknown; message: string; where: string[] }>([
    {
      thrown: "a panic",
      error: panic,
      message: "slot gone",
      where: ['reducer "go"', panic.stack ?? ""],
    },
    {
      thrown: "an error with a cause",
      error: savedFailed,
      message: "save failed",
      where: [savedFailed.stack ?? "", "Caused by: disk full", cause.stack ?? ""],
    },
    {
      thrown: "an AggregateError",
      error: new AggregateError(
        [panic, plain],
        "2 throws disposing the app: slot gone; listener stuck",
      ),
      message: "2 throws disposing the app: slot gone; listener stuck",
      where: ['reducer "go"', panic.stack ?? "", plain.stack ?? ""],
    },
    {
      thrown: "a value String cannot read",
      error: Object.create(null),
      message: "<unstringifiable>",
      where: [],
    },
  ])("shows $thrown with its message, and where it came from as its location", async ({
    error,
    message,
    where,
  }) => {
    const app = await buildAndLoad(seed(UPDATED), "app");
    const running: Running = {
      app,
      handle: {
        dispose() {
          throw error;
        },
      },
    };
    const shown: { message: string; location: string }[] = [];
    await printed(() =>
      hotSwap(running, app, {
        mount: () => ({ dispose() {} }),
        onRemount() {},
        showError: (m, location) => shown.push({ message: m, location }),
      }),
    );
    expect(shown).toHaveLength(1);
    expect(shown[0]?.message).toBe(`disposing the old app threw: ${message}`);
    for (const part of where) expect(shown[0]?.location).toContain(part);
  });
});

describe("a hot update keeps the app's slots", () => {
  beforeEach(setupHost);

  it("keeps the count when a save brings the same code, and the page follows the next click", async () => {
    const { running, host } = await countedTwice(KEEPING);
    expect(shownText()).toBe("count=2");

    hotSwap(running, await buildAndLoad(KEEPING, "app"), host);
    expect(shownText()).toBe("count=2");

    clickMore();
    expect(shownText()).toBe("count=3");
    expect(overlayMessage()).toBeNull();
  });

  it("shows each slot the new code declares at the value it had, and the page follows clicks", async () => {
    const { running, host } = await countedTwice(seed(COUNTING));
    expect(shownText()).toBe("old count=2, gone");

    hotSwap(running, await buildAndLoad(seed(RECOUNTING), "app"), host);
    expect(shownText()).toBe("new count=2, added");

    clickMore();
    expect(shownText()).toBe("new count=3, added");
  });

  it("drops a slot the new code no longer declares, and starts one it adds at its initial value", async () => {
    const { running, host } = await countedTwice(seed(COUNTING));
    hotSwap(running, await buildAndLoad(seed(RECOUNTING), "app"), host);
    const slots = inspectedSlots();
    expect(slots).toMatchObject({ count: 2, added: "added" });
    expect(slots).not.toHaveProperty("gone");
  });

  it.each<[string, number]>([
    ["none", 2],
    ["transient", 0],
    ["volatile", 0],
  ])("shows a slot with modifier %s at %i after a save that brings the same code", async (modifier, count) => {
    const source = seed(counter(modifier === "none" ? "Int" : `Int ${modifier}`));
    const { running, host } = await countedTwice(source);
    expect(shownText()).toBe("count=2");

    hotSwap(running, await buildAndLoad(source, "app"), host);
    expect(shownText()).toBe(`count=${count}`);
  });

  it.each<{ verdict: string; old: string; next: string; shown: string }>([
    {
      verdict: "accepts",
      old: counter("Int"),
      next: counter("Int where between(0, 5)"),
      shown: "count=2",
    },
    {
      verdict: "refuses",
      old: counter("Int"),
      next: counter("Int where between(0, 1)"),
      shown: "count=0",
    },
    {
      verdict: "accepts in every element of",
      old: tagger("Text"),
      next: tagger("Text where len-lt(9)"),
      shown: "tags=2",
    },
    {
      verdict: "refuses in an element of",
      old: tagger("Text"),
      next: tagger("Text where len-lt(6)"),
      shown: "tags=0",
    },
  ])("shows '$shown' when the new code's refinement $verdict the value the slot had", async ({
    old,
    next,
    shown,
  }) => {
    const { running, host } = await countedTwice(seed(old));
    hotSwap(running, await buildAndLoad(seed(next), "app"), host);
    expect(shownText()).toBe(shown);
  });

  it("shows what the new code's app.start writes over the value a slot had", async () => {
    const { running, host } = await countedTwice(KEEPING);
    const starting = counter("Int", "reducer boot on=app.start do= count := 5");
    hotSwap(running, await buildAndLoad(seed(starting), "app"), host);
    expect(shownText()).toBe("count=5");

    clickMore();
    expect(shownText()).toBe("count=6");
  });

  it("keeps them through a save whose mount throws, for the fixed save after it", async () => {
    const { running, host } = await countedTwice(KEEPING);
    const refusing: SwapHost = {
      ...host,
      mount: () => {
        throw new Error(MOUNT_REFUSED);
      },
    };
    await printed(async () => hotSwap(running, await buildAndLoad(KEEPING, "app"), refusing));
    expect(shownText()).toBeUndefined();

    hotSwap(running, await buildAndLoad(KEEPING, "app"), host);
    expect(shownText()).toBe("count=2");
  });

  it("keeps them when disposing the old app throws", async () => {
    const { root, running, host } = await savingPage({ cancel: true });
    await printed(async () =>
      hotSwap(running, await buildAndLoad(seed(NOTED), "app"), host(false)),
    );
    expect(root.textContent).toBe("new note=draft");
    expect(overlayMessage()).toBe(`disposing the old app threw: ${LOG_REFUSED}`);
  });
});
