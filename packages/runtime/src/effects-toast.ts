import { BANNER, installAnnouncer, leaveStack, stackFor } from "./announcer.ts";
import {
  type AppShape,
  activeIn,
  type BuiltinEffects,
  type BuiltinInstaller,
  type CloseOnDispose,
  MAX_TIMER_MS,
  type MountedApp,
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

const BANNER_STYLE =
  "display:flex;align-items:center;gap:8px;padding:8px 8px 8px 16px;background:#1a1a1a;color:#fff;border-radius:8px;pointer-events:auto;";
const DISMISS_STYLE =
  "display:flex;align-items:center;justify-content:center;min-width:24px;min-height:24px;padding:4px;border:0;border-radius:4px;background:none;color:inherit;cursor:pointer;";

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

type ToastInput = {
  kind?: string;
  text?: string;
  duration?: unknown;
  /** The name of the button that takes it away. */
  dismiss?: string;
};

type AppWithHooks = AppShape &
  Partial<Pick<MountedApp, "_announce">> & { _closeOnDispose?: CloseOnDispose };

function show(app: AppWithHooks, t: ToastInput): void {
  const banner = document.createElement("div");
  banner.style.cssText = BANNER_STYLE;
  banner.dataset.kumikiToast = "";
  if (t.kind) banner.dataset.level = t.kind;
  const text = document.createElement("span");
  text.textContent = t.text ?? "";
  app._announce?.({ text: t.text ?? "", level: t.kind });
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.dataset.kumikiToastDismiss = "";
  dismiss.setAttribute("aria-label", t.dismiss ?? "Dismiss");
  dismiss.style.cssText = DISMISS_STYLE;
  dismiss.appendChild(cross());
  banner.append(text, dismiss);
  const home = stackFor(app);
  home.appendChild(banner);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let release: (() => void) | undefined;
  const leave = (): void => {
    clearTimeout(timer);
    release?.();
    // Focus that would fall to <body> goes to the toast taking this one's place, or back where it
    // came from when none does. It moves before the banner goes, so it never passes through <body>.
    if (banner.contains(activeIn(banner))) {
      const others = [...home.querySelectorAll<HTMLElement>(BANNER)];
      const at = others.indexOf(banner);
      const heir = others[at + 1] ?? others[at - 1];
      const back = home.kumikiFocusCameFrom;
      const next = heir ? heir.querySelector<HTMLElement>("[data-kumiki-toast-dismiss]") : back;
      if (next?.isConnected) next.focus();
    }
    banner.remove();
    leaveStack(undefined);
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

export const installToast: BuiltinInstaller = (app, nav) => {
  installAnnouncer(app, nav);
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
