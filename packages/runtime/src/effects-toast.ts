import {
  type AppShape,
  activeIn,
  type BuiltinEffects,
  type BuiltinInstaller,
  type CloseOnDispose,
  MAX_TIMER_MS,
  overridableInvoke,
} from "./core.ts";

const DEFAULT_MS: Record<string, number> = {
  info: 3000,
  success: 3000,
  warn: 5000,
  error: 0,
};
const FALLBACK_MS = 3000;

function durationMs(raw: unknown, kind: string | undefined): number {
  const some = raw as { _tag?: string; _0?: unknown } | undefined;
  const asked = some?._tag === "Some" ? some._0 : undefined;
  if (typeof asked === "number" && Number.isFinite(asked) && asked >= 0) return asked;
  return DEFAULT_MS[kind ?? ""] ?? FALLBACK_MS;
}

// The stack is what is fixed to the corner, and its flow places the banners, so two never land on
// one spot and one that leaves frees its place. Only the banners take the pointer: the gaps
// between them belong to the page underneath.
const STACK_STYLE =
  "position:fixed;bottom:24px;right:24px;z-index:9999;display:flex;flex-direction:column;align-items:flex-end;gap:8px;pointer-events:none;";
const BANNER_STYLE =
  "display:flex;align-items:center;gap:8px;padding:8px 8px 8px 16px;background:#1a1a1a;color:#fff;border-radius:8px;pointer-events:auto;";
const DISMISS_STYLE =
  "display:flex;padding:4px;border:0;border-radius:4px;background:none;color:inherit;cursor:pointer;";

/**
 * The stack, holding where focus was before it last came in from the page. Kept on the element, so
 * every runtime copy on the page that shares the stack reads the same one.
 */
type Stack = HTMLElement & { kumikiFocusCameFrom?: HTMLElement | null };

type Page = Document & { kumikiToasts?: Stack };

/**
 * The document's one stack, opened by the first toast that needs it. The page may have taken it away
 * since, and it stands in a dialog that is over the page, whichever shadow root that is in.
 */
function stack(): Stack {
  const page: Page = document;
  const open = page.kumikiToasts;
  if (open?.parentElement) return open;
  const el: Stack = document.createElement("div");
  page.kumikiToasts = el;
  el.dataset.kumikiToastStack = "";
  el.dataset.kumikiAbove = "";
  el.style.cssText = STACK_STYLE;
  el.addEventListener("focusin", (e) => {
    const from = e.relatedTarget;
    if (!(from instanceof Node && el.contains(from))) {
      el.kumikiFocusCameFrom = from instanceof HTMLElement ? from : null;
    }
  });
  document.body.appendChild(el);
  return el;
}

const SVG_NS = "http://www.w3.org/2000/svg";

function svgElement(tag: string, attrs: Record<string, string>): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

/** Drawn rather than written, so the banner's text is the toast's alone. */
function cross(): SVGElement {
  const svg = svgElement("svg", {
    width: "12",
    height: "12",
    viewBox: "0 0 12 12",
    "aria-hidden": "true",
  });
  svg.appendChild(
    svgElement("path", {
      d: "M2 2l8 8M10 2l-8 8",
      stroke: "currentColor",
      "stroke-width": "1.5",
      "stroke-linecap": "round",
    }),
  );
  return svg;
}

type ToastInput = { kind?: string; text?: string; duration?: unknown };

type AppWithHooks = AppShape & { _closeOnDispose?: CloseOnDispose };

function show(app: AppWithHooks, t: ToastInput): void {
  const banner = document.createElement("div");
  banner.style.cssText = BANNER_STYLE;
  banner.dataset.kumikiToast = "";
  if (t.kind) banner.dataset.level = t.kind;
  // The live region holds the text alone: `status` is atomic, and would read the button's name out
  // with it.
  const said = document.createElement("span");
  said.setAttribute("role", "status");
  said.setAttribute("aria-live", "polite");
  said.textContent = t.text ?? "";
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.dataset.kumikiToastDismiss = "";
  dismiss.setAttribute("aria-label", "Dismiss");
  dismiss.style.cssText = DISMISS_STYLE;
  dismiss.appendChild(cross());
  banner.append(said, dismiss);
  const home = stack();
  home.appendChild(banner);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let release: (() => void) | undefined;
  const leave = (): void => {
    clearTimeout(timer);
    release?.();
    // Focus that would fall to <body> goes to the toast taking this one's place, or back where it
    // came from when none does. It moves before the banner goes, so it never passes through <body>.
    if (banner.contains(activeIn(banner))) {
      const heir = banner.nextElementSibling ?? banner.previousElementSibling;
      const back = home.kumikiFocusCameFrom;
      const next = heir ? heir.querySelector<HTMLElement>("[data-kumiki-toast-dismiss]") : back;
      if (next?.isConnected) next.focus();
    }
    banner.remove();
    if (!home.firstElementChild) home.remove();
  };
  dismiss.addEventListener("click", leave);
  // On the banner, not the document: Escape pressed anywhere else stays the page's, and the press
  // that dismissed a toast goes no further, so a dialog listening on the document stays open.
  banner.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    // Nor does the browser take the press for one on the dialog the stack is in.
    e.preventDefault();
    leave();
  });
  const ms = durationMs(t.duration, t.kind);
  if (ms > 0) timer = setTimeout(leave, Math.min(ms, MAX_TIMER_MS));
  // Goes with the app: its timer would otherwise keep a process that ran the app alive.
  release = app._closeOnDispose?.(leave);
}

export const installToast: BuiltinInstaller = (app) => {
  const effects: BuiltinEffects = app.effects;
  effects.toast = {
    name: "toast",
    cap: "notification.show",
    invoke: overridableInvoke("notification.show", async (input) => {
      show(app, input as ToastInput);
      return { kind: "ok", value: null };
    }),
  };
};
