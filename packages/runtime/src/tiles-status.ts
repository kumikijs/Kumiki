import type { BindReader, PathSegment, TileNode, TilePatchers, TileRenderers } from "./core.ts";
import {
  asDefaults,
  currentTheme,
  ensureSpinnerStyles,
  ensureStyleNode,
  failedRefinement,
  getRenderingApp,
  getRenderingView,
  judgeShownField,
} from "./core.ts";

type ErrorNode = Extract<TileNode, { kind: "error" }>;

/**
 * With a `path`, only a failure at or below it is the tile's, so a sibling that
 * fails first does not take its message.
 */
function resolveFieldError(field: string, path: readonly PathSegment[]): string {
  const app = getRenderingApp();
  if (!app) return "";
  const meta = app.slots?.[field];
  if (!meta) return "";
  const shown = judgeShownField(app, field, getRenderingView(), path);
  if (shown.valid) return "";
  const overrides = currentTheme()?.errors as Record<string, string> | undefined;
  // Text that does not read as the bound base at all is judged before any refinement.
  if (shown.unread) {
    const key = UNREAD_KEY[shown.unread];
    return overrides?.[key] ?? defaultFieldError(key, []);
  }
  const value = shown.value;
  const failed = failedRefinement(value, meta, path);
  const pred = failed.kind ?? "";
  const args = failed.args ?? [];
  return overrides?.[pred] ?? defaultFieldError(pred, args);
}

/** The reason an `error` gives for the first of the places it speaks of that is refused. */
export function errorText({ field, path = [], due = [path] }: ErrorNode): string {
  for (const at of due) {
    const reason = resolveFieldError(field, at);
    if (reason) return reason;
  }
  return "";
}

const UNREAD_KEY: Readonly<Record<BindReader["as"], string>> = {
  Int: "int",
  Float: "float",
  Time: "time",
};

function defaultFieldError(pred: string, args: (number | string)[]): string {
  switch (pred) {
    case "email":
      return "Invalid email format";
    case "url":
      return "Invalid URL";
    case "uuid":
      return "Invalid identifier";
    case "nonempty":
      return "Required";
    case "len-eq":
      return `Must be exactly ${args[0]} characters`;
    case "len-lt":
      return `Must be less than ${args[0]} characters`;
    case "len-gt":
      return `Must be more than ${args[0]} characters`;
    case "between":
      return `Must be between ${args[0]} and ${args[1]}`;
    case "positive":
      return "Must be positive";
    case "negative":
      return "Must be negative";
    case "regex":
      return "Does not match pattern";
    case "one-of":
      return `Must be one of: ${args.join(", ")}`;
    case "int":
      return "Must be a whole number";
    case "float":
      return "Must be a number";
    case "time":
      return "Must be a date";
    default:
      return "Invalid value";
  }
}

export const STATUS_CSS: string = asDefaults(`
:where([data-kumiki-tile="skeleton"]) { background: #eee }
:where([data-kumiki-tile="toast"]) { padding: 8px 12px; border-radius: 6px }
:where([data-kumiki-tile="error"]) { color: #c00 }
`);

/** A region that comes with its text is not read by every screen reader, so the text goes to another. */
const noteToasts = (): void => getRenderingApp()?._noteToasts?.();

const ensureStatusStyles = (): void => ensureStyleNode("kumiki-status", STATUS_CSS);

export const statusTiles: TileRenderers = {
  spinner(node) {
    ensureSpinnerStyles();
    const span = document.createElement("span");
    span.dataset.kumikiTile = "spinner";
    span.setAttribute("role", "status");
    span.setAttribute("aria-label", "Loading");
    const size = node.props?.size;
    const tokens: Record<string, string> = {
      sm: "0.75rem",
      md: "1rem",
      lg: "1.5rem",
      xl: "2rem",
    };
    if (typeof size === "string" && tokens[size]) span.style.fontSize = tokens[size];
    return span;
  },
  skeleton() {
    ensureStatusStyles();
    const div = document.createElement("div");
    div.dataset.kumikiTile = "skeleton";
    div.setAttribute("aria-busy", "true");
    return div;
  },
  progress(node) {
    const p = document.createElement("progress");
    p.dataset.kumikiTile = "progress";
    drawProgress(p, node);
    return p;
  },
  toast(node) {
    ensureStatusStyles();
    const div = document.createElement("div");
    div.dataset.kumikiTile = "toast";
    noteToasts();
    if (node.level) div.dataset.level = node.level;
    div.textContent = node.text ?? "";
    return div;
  },
  error(node) {
    ensureStatusStyles();
    const span = document.createElement("span");
    span.dataset.kumikiTile = "error";
    span.setAttribute("role", "alert");
    span.setAttribute("aria-live", "assertive");
    span.dataset.field = node.field;
    span.textContent = errorText(node);
    return span;
  },
};

/** Written as attributes, because the `value` that a bar answers is cut down to its `max`. */
function drawProgress(el: HTMLElement, node: Extract<TileNode, { kind: "progress" }>): void {
  for (const name of ["max", "value"] as const) {
    const value = node[name];
    if (typeof value !== "number") el.removeAttribute(name);
    else if (el.getAttribute(name) !== String(value)) el.setAttribute(name, String(value));
  }
}

export const statusPatchers: TilePatchers = {
  spinner(el, _oldNode, newNode) {
    const span = el as HTMLSpanElement;
    const size = newNode.props?.size;
    const tokens: Record<string, string> = {
      sm: "0.75rem",
      md: "1rem",
      lg: "1.5rem",
      xl: "2rem",
    };
    if (typeof size === "string" && tokens[size]) span.style.fontSize = tokens[size];
    else span.style.fontSize = "";
  },
  skeleton() {},
  progress(el, _oldNode, newNode) {
    drawProgress(el, newNode);
  },
  toast(el, oldNode, newNode) {
    const div = el as HTMLDivElement;
    if (oldNode.level !== newNode.level || oldNode.text !== newNode.text) noteToasts();
    if (newNode.level != null) {
      if (div.dataset.level !== newNode.level) div.dataset.level = newNode.level;
    } else if (div.dataset.level !== undefined) {
      delete div.dataset.level;
    }
    const nextText = newNode.text ?? "";
    if (div.textContent !== nextText) div.textContent = nextText;
  },
  error(el, _oldNode, newNode) {
    const span = el as HTMLSpanElement;
    if (span.dataset.field !== newNode.field) span.dataset.field = newNode.field;
    const nextText = errorText(newNode);
    if (span.textContent !== nextText) span.textContent = nextText;
  },
};
