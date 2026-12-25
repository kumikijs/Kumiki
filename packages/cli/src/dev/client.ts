import InitialApp from "__KUMIKI_TARGET__";
import {
  type AppShape,
  createEpisodeLogger,
  describeDiagnostic,
  type Episode,
  mount,
  type RuntimeDiagnostic,
} from "@kumikijs/runtime";
import { postInOrder } from "/@kumiki-dev/episode-post.ts";
import { hotSwap, type Running, type SwapHost } from "/@kumiki-dev/hot-swap.ts";
import { installDevPanel } from "/@kumiki-dev/panel.ts";

const root = document.getElementById("app");
if (!root) throw new Error("kumiki dev: #app container missing from index.html");

// Mounted once the panel is up, since mounting can commit an episode, which the panel is handed.
const running: Running = { app: InitialApp, handle: null };

// The panel follows each episode as it commits; the log takes them in the order their triggers
// began, one request at a time, so the server appends them in that order.
const logger = createEpisodeLogger({
  onCommit: (ep: Episode) => panel.push(ep),
  onEpisode: postInOrder((body) =>
    fetch("/__kumiki/episode", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    }),
  ),
});

const panel = installDevPanel({ logger, getApp: () => running.app });

const mountOptions = {
  episodeLogger: logger,
  onDiagnostic: (d: RuntimeDiagnostic) => {
    switch (d.kind) {
      case "never-equal-prop":
        return console.warn("[kumiki] never-equal prop", d);
      case "unmatchable-cancel":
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
