import { type AppShape, createEpisodeLogger, type EpisodeLogger, mount } from "@kumikijs/runtime";
import { beforeEach, describe, expect, it } from "vitest";
import { hotSwap, type Running, type SwapHost } from "../src/dev/hot-swap.ts";
import { installDevPanel } from "../src/dev/panel.ts";
import { buildAndLoad } from "./helpers/build-and-load.ts";
import { setupHost } from "./helpers/dev-host.ts";
import { APP_A, seed } from "./helpers/files.ts";

/** A click on Write sets `note` and leaves a save waiting on its debounce. */
const SAVING = `slot note : Text = ""

effect save cap=storage.write
            in=Text
            out=Result(Unit, Text)
            policy=debounce(300ms)
            map-request={key: "note", value: $1}

reducer write on=ui.click(Write)
    do= note := "draft"
        emit save(note)

tile Write = button(text="Write") {id: "write"}
tile App   = column(text("old note=" + note), Write)

app Saving
    caps   = [storage.write]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

/** The code the update brings. */
const UPDATED = `tile App = text("new code")

${APP_A}`;

const LOG_REFUSED = "log refused the cancelled save";
const MOUNT_REFUSED = "the new app refused to mount";

type Throws = { dispose: boolean; mount: boolean };

type Page = {
  root: HTMLElement;
  running: Running;
  /** The host `kumiki dev`'s client hands a hot update; its `mount` throws when `throws`. */
  host: (throws: boolean) => SwapHost;
};

/**
 * Mount {@link SAVING} as `kumiki dev`'s client does, with the panel following the episode log,
 * and click Write, so disposing the app cancels the save. With `refuse`, the log's `onCommit`
 * throws on the episode the cancel commits.
 */
async function savingPage(refuse: boolean): Promise<Page> {
  const root = document.getElementById("app") as HTMLElement;
  const running: Running = { app: await buildAndLoad(seed(SAVING), "app"), handle: null };
  const logger: EpisodeLogger = createEpisodeLogger({
    onCommit: (ep) => {
      if (refuse && ep.steps.some((s) => s.kind === "effect-cancel")) throw new Error(LOG_REFUSED);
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

/** The message the error overlay shows, or `null` with no overlay open. */
const overlayMessage = (): string | null =>
  document.querySelector(".kdp-overlay pre")?.textContent ?? null;

describe("a hot update in kumiki dev", () => {
  beforeEach(setupHost);

  it.each<{ throwing: string; throws: Throws; page: string; shown: string | null }>([
    {
      throwing: "nothing",
      throws: { dispose: false, mount: false },
      page: "new code",
      shown: null,
    },
    {
      throwing: "disposing the old app",
      throws: { dispose: true, mount: false },
      page: "new code",
      shown: `disposing the old app threw: ${LOG_REFUSED}`,
    },
    {
      throwing: "mounting the new app",
      throws: { dispose: false, mount: true },
      page: "",
      shown: `mounting the new app threw: ${MOUNT_REFUSED}`,
    },
    {
      throwing: "each step",
      throws: { dispose: true, mount: true },
      page: "",
      shown: `disposing the old app threw: ${LOG_REFUSED}\nmounting the new app threw: ${MOUNT_REFUSED}`,
    },
  ])("with $throwing throwing, the page shows '$page' and the overlay what was thrown", async ({
    throws,
    page,
    shown,
  }) => {
    const { root, running, host } = await savingPage(throws.dispose);
    const next = await buildAndLoad(seed(UPDATED), "app");
    hotSwap(running, next, host(throws.mount));
    expect(root.textContent).toBe(page);
    expect(overlayMessage()).toBe(shown);
    expect(running.app).toBe(next);
  });

  it("mounts the next update after one whose mount threw", async () => {
    const { root, running, host } = await savingPage(true);
    hotSwap(running, await buildAndLoad(seed(UPDATED), "app"), host(true));
    hotSwap(running, await buildAndLoad(seed(UPDATED), "app"), host(false));
    expect(root.textContent).toBe("new code");
    expect(overlayMessage()).toBeNull();
  });
});
