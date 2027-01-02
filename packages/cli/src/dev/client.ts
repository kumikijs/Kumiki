import InitialApp from "__KUMIKI_TARGET__";
import {
  type AppShape,
  createEpisodeLogger,
  describeDiagnostic,
  type Episode,
  mount,
  type RuntimeDiagnostic,
} from "@kumikijs/runtime";
import { afterQuiet, postInOrder } from "/@kumiki-dev/episode-post.ts";
import { hotSwap, type Running, type SwapHost } from "/@kumiki-dev/hot-swap.ts";
import { installDevPanel } from "/@kumiki-dev/panel.ts";
import { problem, providers } from "/@kumiki-dev/providers.ts";

const root = document.getElementById("app");
if (!root) throw new Error("kumiki dev: #app container missing from index.html");

// Mounted once the panel is up, since mounting can commit an episode, which the panel is handed.
const running: Running = { app: InitialApp, handle: null };

/** What a browser lets a request that outlives its page carry. */
const KEEPALIVE_BYTES = 64 * 1024;

// The log takes the episodes in the order their triggers began, one request at a time, so the
// server appends them in that order.
const log = postInOrder((body) =>
  fetch(`${import.meta.env.BASE_URL}__kumiki/episode`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    keepalive: new Blob([body]).size <= KEEPALIVE_BYTES,
  }),
);

// A run of typing is handed over once something else begins, which may be never: the server can
// stop, or the page be left, first.
const typed = afterQuiet(() => logger.endBindRun(), 500);
addEventListener("pagehide", () => {
  logger.endBindRun();
  log.sendAll();
});

// The panel follows each episode as it commits.
const logger = createEpisodeLogger({
  onCommit: (ep: Episode) => {
    typed();
    panel.push(ep);
  },
  onEpisode: log.post,
});

// "off" takes the panel off the page, and not the overlay of errors.
const panel = installDevPanel({
  logger,
  getApp: () => running.app,
  panel: "__KUMIKI_PANEL__" !== "off",
});

const mountOptions = {
  providers,
  episodeLogger: logger,
  onDiagnostic: (d: RuntimeDiagnostic) => {
    switch (d.kind) {
      case "never-equal-prop":
        return console.warn("[kumiki] never-equal prop", d);
      case "unmatchable-cancel":
      case "capability-without-provider":
        return console.warn(`[kumiki] ${describeDiagnostic(d)}`, d);
      case "reconcile-fallback":
        return console.warn("[kumiki] reconcile fallback", d);
      default: {
        const unlabelled: never = d;
        return console.warn("[kumiki] diagnostic", unlabelled);
      }
    }
  },
};

running.handle = mount(running.app, root, mountOptions);
if (problem !== null) panel.showError(problem);

if (import.meta.hot) {
  const host: SwapHost = {
    mount: (app) => mount(app, root, mountOptions),
    onRemount: () => panel.onRemount(),
    showError: (message, location) => panel.showError(message, location),
  };
  import.meta.hot.accept("__KUMIKI_TARGET__", (mod) => {
    if (mod) hotSwap(running, (mod as { default: AppShape }).default, host);
  });
}
