import {
  type AppShape,
  type BuiltinInstaller,
  type CloseOnDispose,
  LEAVING,
  type MountedApp,
  resolveApp,
} from "./core.ts";

// The stack is what is fixed to the corner, and its flow places the banners, so two never land on
// one spot and one that leaves frees its place. Only the banners take the pointer: the gaps
// between them belong to the page underneath.
const STACK_STYLE =
  "position:fixed;bottom:24px;right:24px;z-index:9999;display:flex;flex-direction:column;align-items:flex-end;gap:8px;pointer-events:none;";

const HEARD_STYLE =
  "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;";

/** How long a region is in the page before a text comes into it, which a screen reader has to hear of. */
const SAID_AFTER_MS = 100;

/** How long a text is there for a screen reader to take it, after which only the toast has it. */
const SAID_FOR_MS = 1_000;

/**
 * What holds the toasts of every app on the page, and the regions a screen reader reads aloud from.
 * It keeps its state on the element, which every copy of the runtime on the page shares.
 */
export type Stack = HTMLElement & {
  /** The apps that are mounted, as long as which the regions are there. */
  kumikiApps?: Set<AppShape>;
  /** Where the focus was before it last came in from the page. */
  kumikiFocusCameFrom?: HTMLElement | null;
  /** The regions. An earlier version of the runtime opens a stack without. */
  kumikiHeard?: Record<Role, HTMLElement>;
};

type Role = "status" | "alert";

type Page = Document & { kumikiToasts?: Stack };

export const BANNER = "[data-kumiki-toast]";

/** The stack for a toast of `app`. The page may have taken it away since the app was mounted. */
export function stackFor(app: AppShape): Stack {
  const page: Page = document;
  let stack = page.kumikiToasts;
  if (!stack?.parentElement) {
    stack = newStack();
    page.kumikiToasts = stack;
    // An app may be mounted ahead of the body.
    (document.body as HTMLElement | null)?.append(stack);
  }
  stack.kumikiApps ??= new Set();
  stack.kumikiApps.add(app);
  if (!stack.kumikiHeard) addRegions(stack);
  return stack;
}

function newStack(): Stack {
  const stack: Stack = document.createElement("div");
  stack.dataset.kumikiToastStack = "";
  stack.dataset.kumikiAbove = "";
  stack.style.cssText = STACK_STYLE;
  stack.addEventListener("focusin", ({ relatedTarget: from }) => {
    if (from instanceof Node && stack.contains(from)) return;
    stack.kumikiFocusCameFrom = from instanceof HTMLElement ? from : null;
  });
  return stack;
}

function addRegions(stack: Stack): void {
  stack.kumikiHeard = { status: region("status"), alert: region("alert") };
  const heard = document.createElement("div");
  heard.style.cssText = HEARD_STYLE;
  heard.append(...Object.values(stack.kumikiHeard));
  stack.prepend(heard);
}

/** One in which each text that comes is read by itself, and not with those that are there still. */
function region(role: Role): HTMLElement {
  const el = document.createElement("div");
  el.setAttribute("role", role);
  el.setAttribute("aria-atomic", "false");
  // An `alert` with an `aria-live` too is read twice by VoiceOver.
  if (role === "status") el.setAttribute("aria-live", "polite");
  return el;
}

/** Takes the stack away once no app is there for it, nor a toast that outlives its own. */
export function leaveStack(app: AppShape | undefined): void {
  const stack = (document as Page).kumikiToasts;
  if (app) stack?.kumikiApps?.delete(app);
  if (!stack?.kumikiApps?.size && !stack?.querySelector(BANNER)) stack?.remove();
}

/** A text to read aloud, one of an `error` before what the reader is saying. */
type Said = { readonly text: string; readonly level?: string | undefined };

type AppWithHooks = AppShape &
  Partial<Pick<MountedApp, "_views" | "_announce" | "_noteToasts">> & {
    _closeOnDispose?: CloseOnDispose;
  };

/** Has what the toasts of `app` say read aloud, from regions that are in the page as it is mounted. */
export const installAnnouncer: BuiltinInstaller = (app: AppWithHooks) => {
  stackFor(app);
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const texts = new Set<HTMLElement>();
  const after = (ms: number, run: () => void): void => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      run();
    }, ms);
    timers.add(timer);
  };
  const announce = ({ text, level }: Said): void => {
    if (!text) return;
    after(SAID_AFTER_MS, () => {
      const el = document.createElement("div");
      el.textContent = text;
      texts.add(el);
      stackFor(app).kumikiHeard?.[level === "error" ? "alert" : "status"].append(el);
      after(SAID_FOR_MS, () => {
        texts.delete(el);
        el.remove();
      });
    });
  };
  app._announce = announce;

  /** What each toast tile said that the page showed when it was last looked at. */
  let shown: Map<HTMLElement, Said> | undefined;
  const look = (): void => {
    const before = [...(shown?.values() ?? [])];
    shown = shownBy(app);
    for (const said of shown.values()) {
      const at = before.findIndex(({ text, level }) => text === said.text && level === said.level);
      if (at === -1) announce(said);
      else before.splice(at, 1);
    }
  };
  // One can come to be shown with no render, such as in a layout for another width.
  const sizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(look);
  const followed = new WeakSet<HTMLElement>();

  let noted = false;
  app._noteToasts = () => {
    if (noted) return;
    noted = true;
    shown ??= shownBy(app);
    const there = new Set(toastTilesOf(app));
    for (const el of shown.keys()) if (!there.has(el)) shown.delete(el);
    // The render that is under way has drawn them all by then.
    queueMicrotask(() => {
      noted = false;
      look();
      for (const el of toastTilesOf(app)) {
        if (!followed.has(el)) sizes?.observe(el);
        followed.add(el);
      }
    });
  };

  app._closeOnDispose?.(() => {
    sizes?.disconnect();
    for (const timer of timers) clearTimeout(timer);
    for (const el of texts) el.remove();
    leaveStack(app);
  });
};

/** The `toast` tiles of `app`, but for one the program has made a live region itself. */
function toastTilesOf(app: AppWithHooks): HTMLElement[] {
  const tiles = (app._views ?? []).flatMap(({ target }) => [
    ...target.querySelectorAll<HTMLElement>('[data-kumiki-tile="toast"]:not([role], [aria-live])'),
  ]);
  return tiles.filter((el) => resolveApp(el) === app && !el.closest(`[${LEAVING}]`));
}

/** What those of them say that the page shows. */
function shownBy(app: AppWithHooks): Map<HTMLElement, Said> {
  const shown = toastTilesOf(app).filter(
    (el) => el.checkVisibility?.({ visibilityProperty: true }) ?? true,
  );
  return new Map(
    shown.map((el) => [el, { text: el.textContent ?? "", level: el.dataset.level }] as const),
  );
}
