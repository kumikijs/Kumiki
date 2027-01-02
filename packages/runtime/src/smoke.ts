import { type ChainGuard, guardChains } from "./chain-limit.ts";
import { type ControlVerb, readControl, refusesControl } from "./control-check.ts";
import { type CapabilityProvider, own, type ParsedRoute } from "./core/types.ts";
import { reportPanic } from "./core.ts";
import type {
  AppShape,
  NeverEqualCause,
  ReconcileFallback,
  RuntimeDiagnostic,
  UnmatchableCancel,
} from "./index.ts";
import { mount } from "./index.ts";
import type { KeyChord } from "./key-chord.ts";
import { pressKey } from "./press-key.ts";
import { type EffectScripts, replaceInvokes, scriptedInvokes } from "./scenario/scripts.ts";
import { settle } from "./settle.ts";

export type SmokePhase = "mount" | "initial-render" | "interaction" | "async" | "dispose";

export type SmokeIssue = {
  phase: SmokePhase;
  message: string;
  trigger?: string | undefined;
  /** The path the app was at. */
  route?: string | undefined;
};

export type SmokeDiagnostic = {
  phase: SmokePhase;
  trigger?: string | undefined;
  diagnostic: RuntimeDiagnostic;
};

export type SmokeReport = {
  ok: boolean;
  mounted: boolean;
  rendered: boolean;
  interactions: number;
  issues: SmokeIssue[];
  diagnostics: SmokeDiagnostic[];
  /** The effects that ran and got no answer, as only the host of the app has one for them. */
  waiting: { effect: string; cap: string }[];
};

export type SmokeOptions = {
  /** Drive interactive elements after the initial render. Default: true. */
  interact?: boolean;
  /** Max interactive elements to exercise. Default: 40. */
  maxInteractions?: number;
  /** Milliseconds to let async effects/timers settle after each step. Default: 30. */
  settleMs?: number;
  /**
   * Also record every other diagnostic as an issue, so any identity-losing rebuild fails the run. A
   * call that fails for want of a provider is one either way.
   */
  diagnosticsAsIssues?: boolean;
  /** What answers an effect in place of what would, as a scenario's `effects` do. */
  effects?: EffectScripts;
  /** What the host answers with, as `mount` takes them. A script goes before one. */
  providers?: Readonly<Record<string, CapabilityProvider>>;
  /** The capabilities the host is known to answer: an effect on one waits, with no script for it. */
  hostCapabilities?: ReadonlySet<string>;
  /** Ends the run at its current wait: the app is disposed, and the signal's reason is thrown. */
  signal?: AbortSignal | undefined;
};

/** Position + tag + text signature: stable across re-renders of the same element. */
function signature(el: Element, index: number): string {
  const tag = el.tagName.toLowerCase();
  const label = (el.textContent ?? "").trim().slice(0, 24);
  return label ? `${tag}[${index}] ("${label}")` : `${tag}[${index}]`;
}

export async function smoke(
  app: AppShape,
  root: HTMLElement,
  opts: SmokeOptions = {},
): Promise<SmokeReport> {
  const {
    interact = true,
    maxInteractions = 40,
    settleMs = 30,
    diagnosticsAsIssues = false,
    effects: scripts = {},
    hostCapabilities = new Set<string>(),
    providers,
    signal,
  } = opts;
  const issues: SmokeIssue[] = [];
  const diagnostics: SmokeDiagnostic[] = [];
  let currentTrigger: string | undefined;
  let phase: SmokePhase = "mount";

  const report = (message: string, during: SmokePhase = phase): void => {
    const route = (app.live?.route as ParsedRoute | undefined)?.path;
    issues.push({ phase: during, message, trigger: currentTrigger, route });
  };

  const onDiagnostic = (d: RuntimeDiagnostic): void => {
    diagnostics.push({ phase, trigger: currentTrigger, diagnostic: d });
    if (!diagnosticsAsIssues && d.kind !== "capability-without-provider") return;
    report(describeDiagnostic(d));
  };

  const onError = (ev: ErrorEvent): void => report(ev.message || String(ev.error));
  const onRejection = (ev: PromiseRejectionEvent): void => {
    report(`unhandled rejection: ${String(ev.reason)}`, "async");
  };
  const origConsoleError = console.error;
  console.error = (...args: unknown[]): void => report(args.map(String).join(" "));
  const w = globalThis as unknown as {
    addEventListener?: (t: string, h: unknown) => void;
    removeEventListener?: (t: string, h: unknown) => void;
  };
  w.addEventListener?.("error", onError);
  w.addEventListener?.("unhandledrejection", onRejection);

  const waiting = new Map<string, string>();
  const scripted = scriptedInvokes(scripts, { outcome: "ok" });
  const restoreEffects = replaceInvokes(app, (eff) => {
    if (own(scripts, eff.name)) return scripted(eff);
    if (!hostCapabilities.has(eff.cap)) return eff.invoke;
    return (input, caps, signal, item) => {
      if (caps.provider(eff.cap)) return eff.invoke(input, caps, signal, item);
      waiting.set(eff.name, eff.cap);
      return new Promise(() => {});
    };
  });

  const { reducers } = app;
  const chains: ChainGuard = guardChains(reducers);
  app.reducers = chains.reducers;
  /** Reports a chain that was cut, after which the app is not what it would be. */
  const wasCut = (): boolean => {
    const cut = chains.cut();
    if (cut) report(cut.message, "async");
    return cut !== undefined;
  };

  let mounted = false;
  let rendered = false;
  let interactions = 0;
  let dispose: (() => void) | undefined;

  try {
    phase = "mount";
    try {
      dispose = mount(app, root, { onDiagnostic, ...(providers && { providers }) }).dispose;
      mounted = true;
    } catch (e) {
      report(errStr(e));
      return finish();
    }

    phase = "async";
    await settle(settleMs, signal);
    if (wasCut()) return finish();

    phase = "initial-render";
    rendered = hasContent(root);
    if (!rendered) {
      report("root is empty after mount");
    }

    if (interact && mounted) {
      phase = "interaction";
      const fired = new Set<string>();
      const untaken = claimedKeys(app);
      for (let round = 0; round < maxInteractions; round++) {
        const next = interactionsIn(root, untaken).find(({ trigger }) => !fired.has(trigger));
        if (!next) break;
        currentTrigger = next.trigger;
        fired.add(next.trigger);
        try {
          next.fire();
        } catch (e) {
          report(errStr(e));
        }
        interactions++;
        await settle(settleMs, signal);
        if (wasCut()) break;
        if (!hasContent(root)) {
          report("root became empty after interaction");
          break;
        }
      }
      currentTrigger = undefined;
    }

    return finish();
  } finally {
    // Unhooked first: nothing after this can leave them hooked, and what disposing reports reaches
    // the console.
    console.error = origConsoleError;
    chains.release();
    app.reducers = reducers;
    w.removeEventListener?.("error", onError);
    w.removeEventListener?.("unhandledrejection", onRejection);
    // `finish` has disposed the mount already, unless the run threw before it got there. That
    // throw is what the caller gets, and what disposing throws has no report to go into, so the
    // console reports it.
    try {
      dispose?.();
    } catch (e) {
      reportPanic("disposing the mount of a run that threw", e);
    }
    // After the dispose, whose `app.stop` reducers emit to the scripts too.
    restoreEffects();
  }

  function finish(): SmokeReport {
    disposeMount();
    return {
      ok: issues.length === 0 && mounted && rendered,
      mounted,
      rendered,
      interactions,
      issues,
      diagnostics,
      waiting: Array.from(waiting, ([effect, cap]) => ({ effect, cap })),
    };
  }

  /** Dispose the mount, once. What disposing throws or logs is an issue of the `dispose` phase. */
  function disposeMount(): void {
    const disposeNow = dispose;
    if (!disposeNow) return;
    dispose = undefined;
    phase = "dispose";
    try {
      disposeNow();
    } catch (e) {
      report(errStr(e));
    }
  }
}

export function describeDiagnostic(d: RuntimeDiagnostic): string {
  if (d.kind === "unmatchable-cancel") {
    return `the cancel of ${JSON.stringify(d.targetId)} can match no request: ${describeUnmatchable(d)}`;
  }
  if (d.kind === "capability-without-provider") {
    return `effect "${d.effect}" fails on every call: the runtime has no ${d.cap} of its own, and mount() was given no provider for it`;
  }
  const where = d.tile ? `${d.tile} (${d.tileKind})` : d.tileKind;
  if (d.kind === "never-equal-prop") {
    return `${where}'s ${d.field} ${describeNeverEqualCause(d.cause)} — this tile re-applies its props on every render`;
  }
  if (d.reason === "wrapped-children") {
    return `reconcile could not key-match ${where}'s children: ${describeFallback(d)}`;
  }
  return `reconcile rebuilt ${where} instead of reusing it: ${describeFallback(d)}`;
}

function describeUnmatchable(c: UnmatchableCancel): string {
  switch (c.reason) {
    case "unknown-effect":
      return `the app has no effect "${c.effect}"`;
    case "policy-mismatch":
      return `no emit of "${c.effect}" yields an id of that form under the effect's policy`;
    case "key-never-run":
      return `no emit of "${c.effect}" has run under that key since the app mounted, while ${c.running.join(", ")} is in flight`;
    default:
      return ((r: never) => String(r))(c);
  }
}

function describeNeverEqualCause(cause: NeverEqualCause): string {
  switch (cause) {
    case "function-identity":
      return "holds a function whose identity changed (a handler rebuilt per render never compares equal; memoising it fixes that)";
    case "non-plain-object":
      return "holds a non-plain object (Date / Map / Set / class instance), which never compares equal to a freshly built one";
    case "nan":
      return "is NaN, which never compares equal to itself";
    default:
      return ((c: never) => String(c))(cause);
  }
}

function describeFallback(f: ReconcileFallback): string {
  switch (f.reason) {
    case "no-patcher":
      return "no-patcher (its data props changed and its kind has no patcher registered)";
    case "child-count-change":
      return `child-count-change (${f.oldCount} unkeyed children became ${f.newCount})`;
    case "child-hole":
      return `child-hole (children[${f.index}] was empty)`;
    case "child-unmapped":
      return `child-unmapped (children[${f.index}], a ${f.childKind}, was built outside ctx.render)`;
    case "wrapped-children":
      return `wrapped-children (children[${f.index}], a ${f.childKind}, is wrapped by its parent's renderer instead of sitting directly under it, so reorder fell back to positional matching)`;
    default:
      return ((r: never) => String(r))(f);
  }
}

export const SMOKE_CONTENT_SELECTORS = [
  "img",
  "svg",
  "video",
  "input",
  "textarea",
  "select",
  "button",
  "progress",
  "hr",
  "[contenteditable]:not([contenteditable='false'])",
  "[role='status']",
  "[aria-busy='true']",
] as const;

const CONTENT_ELEMENTS = SMOKE_CONTENT_SELECTORS.join(", ");

function hasContent(root: HTMLElement): boolean {
  if ((root.textContent ?? "").trim().length > 0) return true;
  return root.querySelector(CONTENT_ELEMENTS) !== null;
}

/** The keys the app's reducers name, by how each is written. */
function claimedKeys(app: AppShape): Map<string, KeyChord> {
  const chords = app.reducers.flatMap(({ event }) => (event.kind === "ui" && event.keys) || []);
  return new Map(chords.map((chord) => [[...chord.held, chord.key].join("+"), chord]));
}

type Interaction = { readonly trigger: string; fire(): void };

/**
 * What a user can do with the controls in `root`, and then with its forms. A key that a reducer
 * names is pressed last, in one control after another until a reducer takes it, which takes it out
 * of `untaken`.
 */
function interactionsIn(root: HTMLElement, untaken: Map<string, KeyChord>): Interaction[] {
  const used = [collectInteractive(root), collectForms(root)].flatMap((els) =>
    els.map((el, i) => ({
      trigger: `${actionFor(el)} ${signature(el, i)}`,
      fire: () => fire(el),
    })),
  );
  const focusable = untaken.size > 0 ? collectFocusable(root) : [];
  const pressed = [...untaken].flatMap(([written, chord]) =>
    focusable.map((el, i) => ({
      trigger: `press ${written} in ${signature(el, i)}`,
      fire: () => {
        if (pressKey(el, chord)) untaken.delete(written);
      },
    })),
  );
  return [...used, ...pressed];
}

function collectForms(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>("form"));
}

const FOCUSABLE = "a[href], button, input, textarea, select, [contenteditable], [tabindex], video";

function collectFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !refusesControl("key", readControl(el)),
  );
}

function collectInteractive(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>("button, input, textarea, select, [data-kumiki-bind]"),
  ).filter((el) => {
    if (el.tagName.toLowerCase() === "input" && (el as HTMLInputElement).type === "file") {
      return false;
    }
    return !refusesControl(smokeVerbFor(el), readControl(el));
  });
}

function smokeVerbFor(el: HTMLElement): ControlVerb {
  const tag = el.tagName.toLowerCase();
  if (tag === "select") return "choose";
  if (tag === "textarea") return "fill";
  if (tag === "input") {
    const type = (el as HTMLInputElement).type;
    // `fire` clicks these rather than typing into them.
    return type === "checkbox" || type === "radio" ? "click" : "fill";
  }
  return "click";
}

function actionFor(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (tag === "form") return "submit";
  if (tag === "select") return "change";
  if (tag === "input" || tag === "textarea") return "input";
  return "click";
}

function fire(el: HTMLElement): void {
  const tag = el.tagName.toLowerCase();
  if (tag === "form") {
    el.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    return;
  }
  if (tag === "select") {
    const sel = el as HTMLSelectElement;
    sel.selectedIndex = sel.options.length - 1;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  if (tag === "textarea") {
    (el as HTMLTextAreaElement).value = "smoke";
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  if (tag === "input") {
    const inp = el as HTMLInputElement;
    if (inp.type === "checkbox" || inp.type === "radio") {
      el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    } else {
      inp.value = "smoke";
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return;
  }
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
}

function errStr(e: unknown): string {
  if (e instanceof Error)
    return e.stack ? `${e.message}\n${e.stack.split("\n")[1]?.trim() ?? ""}` : e.message;
  return String(e);
}
