import {
  type AppShape,
  bindLabel,
  type Episode,
  type EpisodeLogger,
  type EpisodeStep,
  isUnhandledPanic,
  type MountedApp,
  type PanicStep,
  type TileNode,
} from "@kumikijs/runtime";

type Options = {
  logger: EpisodeLogger;
  getApp: () => AppShape;
  /** `false` leaves the overlay of errors alone on the page. */
  panel?: boolean;
};

type Tab = "timeline" | "inspector";

/** How much of the panel the page shows, and the tab it is at. */
type PanelState = { shown: "badge" | "panel" | "nothing"; tab: Tab };

/** Kept for the browser tab, so that one of its own brings a hidden panel back. */
const STATE_KEY = "kumiki-dev-panel";

const STYLE = `
  #kumiki-dev-panel * { box-sizing: border-box; }
  #kumiki-dev-panel [hidden] { display: none; }
  .kdp-badge {
    position: fixed; right: 8px; bottom: 8px; width: 28px; height: 28px; padding: 0; border: 0;
    border-radius: 50%; background: rgba(20,20,28,0.96); color: #e6e6ea; cursor: pointer;
    font: bold 14px/28px ui-monospace, Menlo, Consolas, monospace; z-index: 2147483646;
  }
  .kdp-root {
    position: fixed; right: 12px; bottom: 12px; width: min(360px, calc(100vw - 24px)); max-height: 60vh;
    background: rgba(20,20,28,0.96); color: #e6e6ea; font: 12px/1.45 ui-monospace, Menlo, Consolas, monospace;
    border-radius: 8px; box-shadow: 0 6px 24px rgba(0,0,0,0.4); display: flex; flex-direction: column;
    z-index: 2147483646; overflow: hidden;
  }
  .kdp-tabs { display: flex; border-bottom: 1px solid #2c2c38; }
  .kdp-tab { flex: 1; padding: 6px 10px; cursor: pointer; user-select: none; background: transparent; color: inherit; border: 0; }
  .kdp-tab.active { background: #2c2c38; }
  .kdp-tool { width: 30px; padding: 0; cursor: pointer; background: transparent; color: inherit; border: 0; }
  .kdp-body { overflow: auto; padding: 8px 10px; flex: 1; }
  .kdp-episode { border-bottom: 1px dashed #2c2c38; padding: 6px 0; }
  .kdp-episode-head { cursor: pointer; display: flex; gap: 6px; align-items: baseline; }
  .kdp-status { font-size: 10px; padding: 1px 6px; border-radius: 4px; background: #444; }
  .kdp-status.completed { background: #2f6f3f; }
  .kdp-status.panic { background: #883333; }
  .kdp-status.cancelled { background: #555; }
  .kdp-status.ongoing { background: #4a6098; }
  .kdp-steps { margin: 4px 0 0 12px; list-style: none; padding: 0; }
  .kdp-step { padding: 1px 0; opacity: 0.9; }
  .kdp-step.panic { color: #ff8b8b; }
  .kdp-empty { opacity: 0.6; padding: 8px 0; }
  .kdp-json { white-space: pre-wrap; word-break: break-word; margin: 0; }
  .kdp-section { margin-bottom: 10px; }
  .kdp-section h4 { margin: 0 0 4px; font-size: 11px; opacity: 0.7; text-transform: uppercase; letter-spacing: 0.5px; }
  .kdp-overlay {
    position: fixed; inset: 0; background: rgba(120,20,20,0.92); color: #fff; z-index: 2147483647;
    display: flex; align-items: center; justify-content: center; padding: 24px;
    font: 13px/1.5 ui-monospace, Menlo, Consolas, monospace;
  }
  .kdp-overlay-card { max-width: 720px; background: rgba(0,0,0,0.35); padding: 20px 24px; border-radius: 8px; }
  .kdp-overlay-title { font-size: 16px; margin: 0 0 8px; }
  .kdp-overlay-loc { opacity: 0.8; margin: 0 0 12px; }
  .kdp-overlay-hint { opacity: 0.7; margin-top: 12px; font-size: 11px; }
`;

export function installDevPanel(opts: Options): {
  /** Refresh for `committed`, the episode that just committed; the overlay follows it. */
  push(committed: Episode): void;
  onRemount(): void;
  showError(message: string, location?: string): void;
} {
  // Beside the body, whose one content the app is to be, as it is on the page of a build.
  const host = document.createElement("div");
  host.id = "kumiki-dev-panel";
  host.dataset.kumikiAbove = "";
  document.documentElement.append(host);

  const styleEl = document.createElement("style");
  styleEl.textContent = STYLE;
  host.appendChild(styleEl);

  const panel = opts.panel === false ? undefined : installPanel(host, opts);
  const overlay = installOverlay(host);
  return {
    push(committed) {
      panel?.refresh();
      overlay.follow(committed);
    },
    onRemount() {
      panel?.refresh();
      overlay.dismiss();
    },
    showError(message, location) {
      overlay.show("Kumiki error", message, location ?? "", false);
    },
  };
}

/** What a browser tab last had of the panel: one that says nothing has the badge. */
function savedState(): PanelState {
  const first: PanelState = { shown: "badge", tab: "timeline" };
  try {
    return { ...first, ...JSON.parse(sessionStorage.getItem(STATE_KEY) ?? "{}") };
  } catch {
    return first;
  }
}

function saveState(state: PanelState): void {
  try {
    sessionStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    // A page that may store nothing has the badge again after a reload.
  }
}

function installPanel(host: HTMLElement, opts: Options): { refresh(): void } {
  const badge = button("K", "kdp-badge", "Open the Kumiki panel");
  const root = el("div", "kdp-root");
  const tabsBar = el("div", "kdp-tabs");
  const timelineTab = button("Timeline", "kdp-tab");
  timelineTab.dataset.tab = "timeline";
  const inspectorTab = button("Inspector", "kdp-tab");
  inspectorTab.dataset.tab = "inspector";
  const collapse = button("–", "kdp-tool", "Collapse the Kumiki panel");
  const hide = button("×", "kdp-tool", "Hide the Kumiki panel in this tab");
  tabsBar.append(timelineTab, inspectorTab, collapse, hide);
  const timelineBody = el("div", "kdp-body");
  timelineBody.dataset.pane = "timeline";
  const inspectorBody = el("div", "kdp-body");
  inspectorBody.dataset.pane = "inspector";
  const slotsPre = el("pre", "kdp-json");
  const treePre = el("pre", "kdp-json");
  for (const [title, body] of [
    ["Slots (app.live)", slotsPre],
    ["Tile tree", treePre],
  ] as const) {
    const part = section(title);
    part.append(body);
    inspectorBody.append(part);
  }
  root.append(tabsBar, timelineBody, inspectorBody);
  host.append(badge, root);

  const state = savedState();

  function show(change: Partial<PanelState>): void {
    Object.assign(state, change);
    saveState(state);
    badge.hidden = state.shown !== "badge";
    root.hidden = state.shown !== "panel";
    for (const [tab, name, body] of [
      [timelineTab, "timeline", timelineBody],
      [inspectorTab, "inspector", inspectorBody],
    ] as const) {
      tab.classList.toggle("active", state.tab === name);
      body.hidden = state.tab !== name;
    }
    refresh();
  }

  badge.addEventListener("click", () => show({ shown: "panel" }));
  collapse.addEventListener("click", () => show({ shown: "badge" }));
  hide.addEventListener("click", () => show({ shown: "nothing" }));
  timelineTab.addEventListener("click", () => show({ tab: "timeline" }));
  inspectorTab.addEventListener("click", () => show({ tab: "inspector" }));

  const expanded = new Set<string>();
  function renderTimeline(): void {
    const episodes = opts.logger.list().slice().reverse();
    timelineBody.replaceChildren();
    if (episodes.length === 0) {
      const empty = el("div", "kdp-empty");
      empty.textContent = "no episodes yet";
      timelineBody.appendChild(empty);
      return;
    }
    for (const ep of episodes) {
      const item = el("div", "kdp-episode");
      const head = el("div", "kdp-episode-head");
      const statusChip = el("span", `kdp-status ${cssToken(ep.status)}`);
      statusChip.textContent = ep.status;
      const title = el("span");
      title.textContent = `${ep.trigger.kind}${ep.trigger.target ? ` ${ep.trigger.target}` : ""}`;
      const count = el("span");
      count.style.opacity = "0.5";
      count.textContent = `${ep.steps.length} step${ep.steps.length === 1 ? "" : "s"}`;
      head.append(statusChip, title, count);
      head.addEventListener("click", () => {
        if (expanded.has(ep.id)) expanded.delete(ep.id);
        else expanded.add(ep.id);
        renderTimeline();
      });
      item.appendChild(head);
      if (expanded.has(ep.id)) {
        const ul = document.createElement("ul");
        ul.className = "kdp-steps";
        for (const step of ep.steps) {
          const li = document.createElement("li");
          li.className = `kdp-step${step.kind === "panic" ? " panic" : ""}`;
          li.textContent = formatStep(step);
          ul.appendChild(li);
        }
        item.appendChild(ul);
      }
      timelineBody.appendChild(item);
    }
  }

  function renderInspector(): void {
    const app = opts.getApp();
    inspected = drawnTree(app);
    write(slotsPre, safeStringify(app.live ?? {}, 2));
    write(treePre, inspected ? tileLines(inspected, 0).join("\n") : "(no page is drawn)");
  }

  const inspects = (): boolean => state.shown === "panel" && state.tab === "inspector";

  function refresh(): void {
    if (inspects()) {
      renderInspector();
      if (isFollowing) return;
      isFollowing = true;
      requestAnimationFrame(followPage);
    } else if (state.shown === "panel") {
      renderTimeline();
    }
  }

  /** The tree the inspector shows. Each render of the app makes another one. */
  let inspected: TileNode | undefined;
  let isFollowing = false;

  // A navigation writes `route` and draws another page in no episode, so nothing tells the panel.
  function followPage(): void {
    isFollowing = inspects();
    if (!isFollowing) return;
    if (drawnTree(opts.getApp()) !== inspected) renderInspector();
    requestAnimationFrame(followPage);
  }

  show({});
  return { refresh };
}

function installOverlay(host: HTMLElement): {
  follow(committed: Episode): void;
  show(title: string, message: string, location: string, fromEpisode: boolean): void;
  dismiss(): void;
} {
  let overlay: HTMLElement | null = null;
  let overlayKeyHandler: ((e: KeyboardEvent) => void) | null = null;
  // A panic's overlay is settled by the next episode that commits. What a hot update threw is not
  // an episode's, so the new app's episodes leave it up until it is dismissed or an update mounts.
  let overlayFromEpisode = false;

  function dismissOverlay(): void {
    if (overlay) {
      overlay.remove();
      overlay = null;
    }
    if (overlayKeyHandler) {
      window.removeEventListener("keydown", overlayKeyHandler, { capture: true });
      overlayKeyHandler = null;
    }
  }

  function showOverlay(
    title: string,
    message: string,
    location: string,
    fromEpisode: boolean,
  ): void {
    dismissOverlay();
    overlayFromEpisode = fromEpisode;
    overlay = el("div", "kdp-overlay");
    const card = el("div", "kdp-overlay-card");
    const titleEl = el("h3", "kdp-overlay-title");
    titleEl.textContent = title;
    const loc = el("p", "kdp-overlay-loc");
    loc.textContent = location;
    const msg = el("pre", "kdp-json");
    msg.textContent = message;
    const hint = el("p", "kdp-overlay-hint");
    hint.textContent = fromEpisode
      ? "press Esc to dismiss (a successful next episode also clears this)"
      : "press Esc to dismiss (the next hot update that mounts also clears this)";
    card.append(titleEl, loc, msg, hint);
    overlay.appendChild(card);
    overlay.addEventListener("click", dismissOverlay);
    overlayKeyHandler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // The overlay is over the app's own dialogs, which are not to close with it.
      e.stopPropagation();
      e.preventDefault();
      dismissOverlay();
    };
    window.addEventListener("keydown", overlayKeyHandler, { capture: true });
    host.append(overlay);
  }

  // The episode that committed last, not the last one `list()` holds: that one is the episode
  // whose trigger began last, and an earlier episode that waited on an effect commits after it.
  function maybeShowOverlay(committed: Episode): void {
    // By `handled`, not by status or the last step: an episode whose only panic a boundary caught
    // is `status: "panic"`, a dispatch records steps after an unhandled panic, and a caught one
    // can land last.
    const panic = committed.steps.find(isUnhandledPanic);
    if (panic) {
      if (overlay) return;
      showOverlay("Kumiki panic", panic.message, panicPlace(panic), true);
    } else if (overlayFromEpisode) {
      dismissOverlay();
    }
  }

  return { follow: maybeShowOverlay, show: showOverlay, dismiss: dismissOverlay };
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function button(text: string, className: string, name?: string): HTMLButtonElement {
  const b = el("button", className);
  b.type = "button";
  b.textContent = text;
  if (name !== undefined) {
    b.title = name;
    b.setAttribute("aria-label", name);
  }
  return b;
}

/** Leaves a text that is the same as it is, so what is selected in it stays so. */
function write(into: HTMLElement, text: string): void {
  if (into.textContent !== text) into.textContent = text;
}

function section(title: string): HTMLElement {
  const s = el("div", "kdp-section");
  const h = el("h4");
  h.textContent = title;
  s.appendChild(h);
  return s;
}

function cssToken(s: string): string {
  return /^[a-z][a-z0-9-]*$/i.test(s) ? s : "";
}

function safeStringify(v: unknown, indent: number): string {
  try {
    return JSON.stringify(v, null, indent);
  } catch {
    return String(v);
  }
}

/** Where a panic step says it happened, with the tile a render panic is attributed to. */
function panicPlace({ location = "", tile }: PanicStep): string {
  return tile === undefined || tile === location ? location : `${location} in ${tile}`;
}

function formatStep(step: EpisodeStep): string {
  switch (step.kind) {
    case "reducer": {
      const diffs = step["slot-diffs"]
        .map((d) => `${d.name}: ${safeStringify(d.before, 0)} → ${safeStringify(d.after, 0)}`)
        .join(", ");
      return `[reducer] ${step.name}${diffs ? `  ${diffs}` : ""}${step.refused ? "  (refused)" : ""}`;
    }
    case "bind": {
      const diffs = step["slot-diffs"]
        .map((d) => `${d.name}: ${safeStringify(d.before, 0)} → ${safeStringify(d.after, 0)}`)
        .join(", ");
      return `[bind] ${bindLabel(step.slot, step.path)}${diffs ? `  ${diffs}` : ""}`;
    }
    case "effect-start":
      return `[effect-start] ${step.name}(${safeStringify(step.args, 0)})`;
    case "effect-end":
      return `[effect-end] ${step.name} ${step.result} = ${safeStringify(step.value, 0)}`;
    case "effect-cancel":
      return `[effect-cancel] ${step.targetId || "EffectId.none"}${step.released === false ? "  (released nothing)" : ""}`;
    case "effect-skip":
      return `[effect-skip] ${step.name}(${safeStringify(step.args, 0)})  (${step.reason})`;
    case "signal-update":
      return `[signal-update] dirty=[${step["dirty-slots"].join(",")}]`;
    case "panic": {
      const at = panicPlace(step);
      const where = at ? `  @ ${at}` : "";
      return `[panic] ${step.message}${where}${isUnhandledPanic(step) ? "" : "  (handled)"}`;
    }
  }
}

/** The tiles that `app` has on the page, or `undefined` while it has drawn none. */
const drawnTree = (app: AppShape): TileNode | undefined =>
  (app as Partial<MountedApp>)._views?.[0]?.tree ?? undefined;

const SHOWN_TEXT = 40;

/** A line for `node` and for each tile in it: the tiles of the program it is, its kind, its text. */
function tileLines(node: TileNode, depth: number): string[] {
  const names = [(node.props as { _tile?: string | string[] } | undefined)?._tile ?? []].flat();
  const said = "text" in node && typeof node.text === "string" ? node.text : "";
  const text = said.length > SHOWN_TEXT ? `${said.slice(0, SHOWN_TEXT)}…` : said;
  const line = `${[...names, node.kind].join(" = ")}${text && ` ${JSON.stringify(text)}`}`;
  const children = "children" in node ? (node.children ?? []) : [];
  return [
    `${"  ".repeat(depth)}- ${line}`,
    ...children.flatMap((child) => tileLines(child, depth + 1)),
  ];
}
