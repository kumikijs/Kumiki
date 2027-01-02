import { guardChains } from "./chain-limit.ts";
import { chooseOption, refuseChoice } from "./choose-check.ts";
import {
  ActionNotRun,
  type ControlVerb,
  controlFault,
  judgeRefusal,
  notRun,
  readControl,
  type StepFault,
} from "./control-check.ts";
import { own } from "./core/types.ts";
import { reportPanic } from "./core.ts";
import { dispatchFault } from "./dispatch-check.ts";
import { sleep, standInValue } from "./effects.ts";
import type { EpisodeLogger } from "./episode.ts";
import type {
  AppShape,
  CaughtPanic,
  EffectResult,
  EffectSpec,
  RuntimeDiagnostic,
} from "./index.ts";
import { mount } from "./index.ts";
import { isKeyChord, readKeyChord } from "./key-chord.ts";
import { navigateFault } from "./navigate-check.ts";
import { RUNTIME_OVERLAY_SELECTORS } from "./overlays.ts";
import { pressKey } from "./press-key.ts";
import { emitMismatches, stateMismatches, textMismatches } from "./scenario/expect.ts";
import { readScripted } from "./scenario/scripts.ts";
import { createShower, type PageText, type Shower, type ShownStep } from "./scenario/shown.ts";
import {
  type Action,
  describeAction,
  type EffectScript,
  type Expect,
  type ScenarioStep,
  type ScriptedResult,
  type StepOutcome,
  textsOf,
  unhandledAction,
  validateScenario,
} from "./scenario/vocabulary.ts";
import { settle } from "./settle.ts";
import { STANDARD_EFFECTS } from "./standard-effects.ts";
import { submitFault } from "./submit-check.ts";
import { drawnText } from "./tiles/input/editable.ts";

export type Scenario = {
  steps: ScenarioStep[];
  /** Per-effect queues of scripted results (keeps the loop hermetic). */
  effects?: Record<string, EffectScript[]>;
  /** Default result for effects with no script. Default: { outcome: "ok", value: null }. */
  defaultEffect?: ScriptedResult;
};

export type StepResult = StepOutcome & {
  expectedErrors: string[];
  emits: { effect: string; args: unknown[] }[];
  domText: string;
  diagnostics: RuntimeDiagnostic[];
  /** What an `error-boundary` caught since the previous step, each panic once. */
  caughtPanics: CaughtPanic[];
  shown: ShownStep;
};

export type ScenarioReport<S = StepResult> = {
  ok: boolean;
  steps: S[];
  /** What the first step found: the app as it mounted, and what its `init` emitted. */
  mounted?: ShownStep;
};

const OVERLAYS = RUNTIME_OVERLAY_SELECTORS.join(", ");

type Dispatchable = AppShape & {
  _dispatch?: (name: string, el: Record<string, unknown>) => void;
  _navigate?: (path: string, replace?: boolean) => void;
  _submitHeldBy?: (e: Event) => readonly string[] | undefined;
};

export async function runScenario(
  app: AppShape,
  root: HTMLElement,
  scenario: Scenario,
  opts: {
    settleMs?: number;
    router?: "history" | "memory";
    initialPath?: string;
    episodeLogger?: EpisodeLogger | null;
    /** Ends the run at its current wait: the app is disposed, and the signal's reason is thrown. */
    signal?: AbortSignal | undefined;
  } = {},
): Promise<ScenarioReport> {
  const settleMs = opts.settleMs ?? 25;
  const steps: StepResult[] = [];
  const shower = createShower(app);
  let mounted: ShownStep | undefined;

  // An overlay already in the document was left by an earlier run or test, and must not answer this run's assertions.
  const preexisting = new Set(Array.from(document.querySelectorAll(OVERLAYS)));
  const opened = (): Element[] =>
    Array.from(document.querySelectorAll(OVERLAYS)).filter((el) => !preexisting.has(el));
  const rendered = (): PageText => [root, ...opened()].map(textNodesOf);

  let errorBuf: string[] = [];
  const onError = (ev: ErrorEvent): void => {
    errorBuf.push(ev.message || String(ev.error));
  };
  const onRejection = (ev: PromiseRejectionEvent): void => {
    errorBuf.push(`unhandled rejection: ${String(ev.reason)}`);
  };
  const origConsoleError = console.error;
  console.error = (...args: unknown[]): void => {
    errorBuf.push(args.map(String).join(" "));
  };
  const w = globalThis as unknown as {
    addEventListener?: (t: string, h: unknown) => void;
    removeEventListener?: (t: string, h: unknown) => void;
  };
  w.addEventListener?.("error", onError);
  w.addEventListener?.("unhandledrejection", onRejection);

  const emitBuf: { effect: string; args: unknown[] }[] = [];
  const scripts = scenario.effects ?? {};
  const cursors: Record<string, number> = {};
  const def = scenario.defaultEffect ?? { outcome: "ok" as const, value: null };
  const scriptedInvoke =
    (name: string, eff: EffectSpec): EffectSpec["invoke"] =>
    async (input, _caps, signal, item) => {
      // Only `defaultEffect`, one value for effects of several types, can be none of this one's.
      const given = (outcome: ScriptedResult["outcome"], value: unknown): unknown => {
        const read = readScripted(eff, outcome, value);
        return read.ok ? read.value : standInValue(eff, outcome, value);
      };
      const answer = async (s: EffectScript): Promise<EffectResult> => {
        const { outcome, value } = s;
        for (const scripted of "items" in s ? s.items : []) {
          if (scripted.after) await sleep(scripted.after, signal);
          if (!signal.aborted) item(given("ok", scripted.value));
        }
        if (outcome === undefined) return new Promise(() => {});
        if (s.after) await sleep(s.after, signal);
        return {
          kind: outcome,
          value: eff.stream && outcome === "ok" ? (value ?? null) : given(outcome, value),
        };
      };
      emitBuf.push({ effect: name, args: [input] });
      const queue = scripts[name];
      if (queue && queue.length > 0) {
        const idx = cursors[name] ?? 0;
        const scripted = queue[Math.min(idx, queue.length - 1)] ?? def;
        cursors[name] = idx + 1;
        return answer(scripted);
      }
      return answer(def);
    };
  const recorded = (eff: EffectSpec): EffectSpec => {
    if (own(scripts, eff.name)) return { ...eff, invoke: scriptedInvoke(eff.name, eff) };
    const invoke: EffectSpec["invoke"] = (input, caps, signal, item) => {
      emitBuf.push({ effect: eff.name, args: [input] });
      // A standard effect stands in for the provider of its capability, and knows itself by its invoke.
      const provider = (cap: string) => {
        const found = caps.provider(cap);
        return found === invoke ? eff.invoke : found;
      };
      return eff.invoke(input, { ...caps, provider }, signal, item);
    };
    return { ...eff, invoke };
  };
  for (const [name, eff] of Object.entries(app.effects)) eff.invoke = scriptedInvoke(name, eff);

  const { effects, reducers } = app;
  // The mount installs the standard effects over what stands under their names, and runs `app.init`
  // before it returns, so each is recorded as it is put there.
  app.effects = new Proxy(effects, {
    set: (target, name, eff: EffectSpec) => Reflect.set(target, name, recorded(eff)),
  });
  // Noted as a reducer runs: a `volatile` slot may be written and cleared within one step.
  const chains = guardChains(reducers);
  app.reducers = chains.reducers.map((r) => ({
    ...r,
    apply: (live, payload) => {
      shower.note();
      const batch = r.apply(live, payload);
      shower.note(batch);
      return batch;
    },
  }));

  const dispatchable = app as Dispatchable;

  const diagBuf: RuntimeDiagnostic[] = [];
  let caught: CaughtPanic[] = [];

  let dispose: (() => void) | undefined;

  const mountOpts: {
    router?: "history" | "memory";
    initialPath?: string;
    episodeLogger?: EpisodeLogger | null;
    onDiagnostic: (d: RuntimeDiagnostic) => void;
    onCaughtPanic: (p: CaughtPanic) => void;
  } = {
    onDiagnostic: (d) => diagBuf.push(d),
    onCaughtPanic: (p) => {
      // A render that keeps the fallback up catches the same panic again.
      if (!caught.some((c) => c.message === p.message && c.tile === p.tile)) caught.push(p);
    },
  };
  if (opts.router) mountOpts.router = opts.router;
  if (opts.initialPath !== undefined) mountOpts.initialPath = opts.initialPath;
  if (opts.episodeLogger) mountOpts.episodeLogger = opts.episodeLogger;

  try {
    const standard = Object.fromEntries([...STANDARD_EFFECTS].map((name) => [name, {}]));
    const problems = validateScenario(scenario, "headless", { ...standard, ...app.effects });
    if (problems.length > 0) {
      steps.push(mkStep(shower, "scenario document", undefined, [], [], app, rendered(), problems));
      return finish();
    }
    try {
      dispose = mount(app, root, mountOpts).dispose;
    } catch (e) {
      // What the mount logged before it threw, stopping the app it had started among it.
      steps.push(
        mkStep(
          shower,
          undefined,
          "mount",
          [...errorBuf, `mount threw: ${errStr(e)}`],
          [...emitBuf],
          app,
          rendered(),
          [],
          [...diagBuf],
        ),
      );
      return finish();
    }
    await settle(settleMs, opts.signal);
    const cutAtMount = chains.cut();
    if (cutAtMount) errorBuf.push(cutAtMount.message);
    mounted = shower.step(observe(app, [...emitBuf], rendered()));

    if (errorBuf.length > 0) {
      const reported = mkStep(
        shower,
        "mount",
        undefined,
        [...errorBuf],
        [...emitBuf],
        app,
        rendered(),
        [],
        [...diagBuf],
      );
      // `mounted` shows them.
      reported.shown = { ...reported.shown, emits: [] };
      steps.push(reported);
    }
    if (cutAtMount) return finish();

    for (const step of scenario.steps) {
      errorBuf = [];
      // A step that only checks is of what the last action did, or the mount.
      if (step.do) emitBuf.length = 0;
      diagBuf.length = 0;
      const actionDesc = step.do ? describeAction(step.do) : undefined;
      let fault: StepFault | undefined;
      let threw: ReportedError | undefined;
      if (step.do) {
        try {
          performAction(step.do, root, opened, dispatchable);
        } catch (e) {
          if (e instanceof ActionNotRun) fault = notRun(e);
          else {
            threw = { said: errStr(e), line: `${actionDesc} threw: ${errStr(e)}` };
            errorBuf.push(threw.line);
          }
        }
        await settle(settleMs + ("wait" in step.do ? step.do.wait : 0), opts.signal);
      }
      const all = errorBuf.map((line) => (line === threw?.line ? threw : { said: line, line }));
      const claimed = (e: ReportedError): boolean =>
        textsOf(step.expect?.errorIncludes).some((s) => e.said.includes(s));
      const expected = all.filter(claimed).map((e) => e.line);
      const cut = chains.cut();
      const unexpected = [
        ...all.filter((e) => !claimed(e)).map((e) => e.line),
        ...(cut ? [cut.message] : []),
      ];
      const verdict = judgeRefusal(textsOf(step.expect?.actionErrorIncludes), fault);
      // Read once: the assertions match this text, and the trace's `domText` shows it with whitespace collapsed.
      const page = rendered();
      const text = textOf(page);
      const result = mkStep(
        shower,
        step.label,
        actionDesc,
        unexpected,
        step.do ? [...emitBuf] : [],
        app,
        page,
        [
          ...verdict.failures,
          ...evaluateExpect(step.expect, { all, unexpected, caught }, app, text),
          ...emitMismatches(step.expect?.emits, emitBuf, shower.emits(emitBuf)),
        ],
        [...diagBuf],
        expected,
        verdict.claimed === undefined ? fault?.message : undefined,
        verdict.claimed,
      );
      result.caughtPanics = caught;
      // Emptied here rather than as a step starts, so the first step has what the mount caught.
      caught = [];
      steps.push(result);
      // The app is not what it would be, so no step after this one can be judged.
      if (cut) break;
    }
    return finish();
  } finally {
    // Unhooked first: nothing after this can leave them hooked, and what disposing reports reaches
    // the console.
    console.error = origConsoleError;
    app.effects = effects;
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
  }

  function finish(): ScenarioReport {
    const disposeErrors = disposeMount();
    if (disposeErrors.length > 0) {
      steps.push(mkStep(shower, undefined, "dispose", disposeErrors, [], app, rendered(), []));
    }
    return {
      ok: steps.every((s) => s.ok),
      steps,
      ...(mounted === undefined ? {} : { mounted }),
    };
  }

  /** Dispose the mount, once, and hand back what disposing threw and logged. */
  function disposeMount(): string[] {
    const disposeNow = dispose;
    if (!disposeNow) return [];
    dispose = undefined;
    errorBuf = [];
    try {
      disposeNow();
    } catch (e) {
      errorBuf.push(`dispose threw: ${errStr(e)}`);
    }
    return errorBuf;
  }
}

const observe = (app: AppShape, emits: StepResult["emits"], page: PageText) => ({
  state: snapshotState(app),
  emits,
  page,
});

/** The text of each text node in `el`, in order: together, its `textContent`. */
function textNodesOf(el: Element): string[] {
  const texts: string[] = [];
  const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (nodes.nextNode()) texts.push(nodes.currentNode.nodeValue ?? "");
  return texts;
}

/** Each surface apart, so a substring cannot match across the boundary between two of them. */
const textOf = (page: PageText): string => page.map((nodes) => nodes.join("")).join("\n");

export const describeCaughtPanic = (p: CaughtPanic): string => `${p.message} at ${p.tile}`;

function mkStep(
  shower: Shower,
  label: string | undefined,
  action: string | undefined,
  errors: string[],
  emits: StepResult["emits"],
  app: AppShape,
  page: PageText,
  failures: string[],
  diagnostics: RuntimeDiagnostic[] = [],
  expectedErrors: string[] = [],
  actionError?: string,
  expectedActionError?: string,
): StepResult {
  const observed = observe(app, emits, page);
  const step: StepResult = {
    ok: errors.length === 0 && failures.length === 0 && actionError === undefined,
    errors,
    expectedErrors,
    state: observed.state,
    emits,
    domText: textOf(page).replace(/\s+/g, " ").trim(),
    failures,
    diagnostics,
    caughtPanics: [],
    shown: shower.step(observed),
  };
  if (label !== undefined) step.label = label;
  if (action !== undefined) step.action = action;
  if (actionError !== undefined) step.actionError = actionError;
  if (expectedActionError !== undefined) step.expectedActionError = expectedActionError;
  return step;
}

function requireSeam<K extends keyof typeof WITHOUT_SEAM>(
  app: Dispatchable,
  seam: K,
  action: string,
): NonNullable<Dispatchable[K]> {
  const fn = app[seam];
  if (!fn) {
    throw new ActionNotRun(
      `${action}: this app shape carries no \`${seam}\` seam, so ${WITHOUT_SEAM[seam]}`,
    );
  }
  return fn as NonNullable<Dispatchable[K]>;
}

/** What a step cannot do without each seam: two are driven, one is asked. */
const WITHOUT_SEAM = {
  _dispatch: "there is nothing to drive",
  _navigate: "there is nothing to drive",
  _submitHeldBy: "nothing can say whether the form held the submit back",
} as const satisfies Record<"_dispatch" | "_navigate" | "_submitHeldBy", string>;

/** The first element `selector` matches under `root`; one no engine can read fails the step. */
function find(root: Element, selector: string): HTMLElement | null {
  try {
    return root.querySelector<HTMLElement>(selector);
  } catch (e) {
    throw new ActionNotRun(errStr(e));
  }
}

/** The first element `selector` matches in `overlays`, an overlay itself included. */
function inOverlays(overlays: Element[], selector: string): HTMLElement | null {
  for (const o of overlays) {
    const hit = o.matches(selector) ? o : o.querySelector(selector);
    if (hit) return hit as HTMLElement;
  }
  return null;
}

/**
 * Where a `{focus}` on `el` lands: on a `<label>`, the control it labels, as `readControl` finds it
 * for `refuse`; on a `<details>`, its `<summary>`, where nothing listens (a browser focuses nothing
 * there); otherwise `el` itself. `focus` does not bubble, so a listener on the wrapper never runs.
 */
function focusTarget(el: HTMLElement): HTMLElement {
  const tag = el.tagName.toLowerCase();
  if (tag === "label") {
    const judged: { element?: Element } = {};
    readControl(el, judged);
    return judged.element instanceof HTMLElement ? judged.element : el;
  }
  if (tag === "details") {
    for (const child of Array.from(el.children)) {
      if (child.tagName.toLowerCase() === "summary" && child instanceof HTMLElement) return child;
    }
  }
  return el;
}

/**
 * Where a `{blur}` on `el` lands: nowhere for a `<label>` or a `<details>`, which never hold
 * focus, so `blur()` on either does nothing in a browser; otherwise `el` itself.
 */
function blurTarget(el: HTMLElement): HTMLElement | null {
  const tag = el.tagName.toLowerCase();
  return tag === "label" || tag === "details" ? null : el;
}

function performAction(
  a: Action,
  root: HTMLElement,
  overlays: () => Element[],
  app: Dispatchable,
): void {
  const refuse = (verb: ControlVerb, el: Element): void => {
    const fault = controlFault(verb, describeAction(a), readControl(el));
    if (fault) throw fault;
  };
  // The waiting is the caller's: this step's settle is longer by `wait`.
  if ("wait" in a) return;
  if ("submit" in a) {
    const el = find(root, a.submit);
    const form = el?.closest("form");
    if (!form) throw new ActionNotRun(`no form at or above selector ${a.submit}`);
    const heldBy = requireSeam(app, "_submitHeldBy", describeAction(a));
    const submitted = new Event("submit", { bubbles: true, cancelable: true });
    form.dispatchEvent(submitted);
    const fault = submitFault(describeAction(a), heldBy(submitted));
    if (fault) throw fault;
    return;
  }
  if ("dispatch" in a) {
    const dispatch = requireSeam(app, "_dispatch", describeAction(a));
    const payload = a.payload ?? {};
    const fault = dispatchFault(
      a.dispatch,
      payload,
      app.reducers.map((r) => ({ name: r.name, id: r.selector?.id ?? null })),
    );
    if (fault) throw new ActionNotRun(fault);
    dispatch(a.dispatch, payload);
    return;
  }
  if ("navigate" in a) {
    const fault = navigateFault(a.navigate, location);
    if (fault) throw new ActionNotRun(fault);
    requireSeam(app, "_navigate", describeAction(a))(a.navigate);
    return;
  }
  if ("clickText" in a) {
    const els = Array.from(root.querySelectorAll<HTMLElement>("button, a, [role='button']"));
    const target = els.find((e) => (e.textContent ?? "").includes(a.clickText));
    if (!target) throw new ActionNotRun(`no clickable element with text "${a.clickText}"`);
    refuse("clickText", target);
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    return;
  }
  if ("click" in a) {
    // Past the root, only the overlays this run reads: one left by an earlier run is another app's.
    const el = find(root, a.click) ?? inOverlays(overlays(), a.click);
    if (!el) throw new ActionNotRun(`no element matching selector ${a.click}`);
    refuse("click", el);
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    return;
  }
  if ("focus" in a) {
    const el = find(root, a.focus);
    if (!el) throw new ActionNotRun(`no element matching selector ${a.focus}`);
    refuse("focus", el);
    const entered = focusTarget(el);
    entered.dispatchEvent(new FocusEvent("focus"));
    entered.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    return;
  }
  if ("blur" in a) {
    const el = find(root, a.blur);
    if (!el) throw new ActionNotRun(`no element matching selector ${a.blur}`);
    refuse("blur", el);
    const left = blurTarget(el);
    if (!left) return;
    // The focus has gone from a control as its events tell of it.
    if (left.ownerDocument.activeElement === left) {
      left.blur();
      return;
    }
    left.dispatchEvent(new FocusEvent("blur"));
    left.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    return;
  }
  if ("key" in a) {
    const el = find(root, a.key);
    if (!el) throw new ActionNotRun(`no element matching selector ${a.key}`);
    refuse("key", el);
    const chord = readKeyChord(a.value);
    if (!isKeyChord(chord)) throw new ActionNotRun(chord.problem);
    pressKey(el, chord);
    return;
  }
  if ("hover" in a) {
    const el = find(root, a.hover);
    if (!el) throw new ActionNotRun(`no element matching selector ${a.hover}`);
    // The `id` of a box is on its `<input>`, which a pointer enters with the label that listens.
    const tile = el.matches("label[data-kumiki-tile] > input") ? el.parentElement : null;
    for (const entered of [tile, el]) entered?.dispatchEvent(new MouseEvent("mouseenter"));
    return;
  }
  if ("fill" in a) {
    const el = find(root, a.fill);
    if (!el) throw new ActionNotRun(`no input matching selector ${a.fill}`);
    refuse("fill", el);
    if (el.getAttribute("contenteditable") !== null) {
      el.textContent = drawnText(a.value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    const holdsText =
      el instanceof HTMLTextAreaElement ||
      (el instanceof HTMLInputElement && !/^(?:checkbox|radio)$/.test(el.type));
    if (!holdsText) {
      const type = el instanceof HTMLInputElement ? ` type=${el.type}` : "";
      throw new ActionNotRun(
        `${a.fill} matched <${el.tagName.toLowerCase()}${type}>, which holds no text to fill — ` +
          "fill targets input / textarea / editable",
      );
    }
    try {
      el.value = a.value;
    } catch (e) {
      // A file input takes no text, which only the assignment says.
      throw new ActionNotRun(`${a.fill} did not take the text: ${errStr(e)}`);
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  if ("choose" in a) {
    const el = find(root, a.choose);
    if (!el) throw new ActionNotRun(`no select matching selector ${a.choose}`);
    refuse("choose", el);
    const choice = chooseOption(el, { selector: a.choose, value: a.value });
    refuseChoice(choice, describeAction(a), a.value);
    // An option was found, so `el` is the select or a <label> of one.
    const select = (el instanceof HTMLLabelElement ? el.control : el) as HTMLSelectElement;
    select.selectedIndex = choice.index;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  unhandledAction(a);
}

/**
 * An error of a step: the `line` its trace shows, and what the app `said`, which `errorIncludes`
 * matches. They differ where the line also names the step's own action.
 */
type ReportedError = { said: string; line: string };

function evaluateExpect(
  expect: Expect | undefined,
  reported: { all: ReportedError[]; unexpected: string[]; caught: CaughtPanic[] },
  app: AppShape,
  text: string,
): string[] {
  if (!expect) return [];
  const failures: string[] = [];
  if (expect.noErrors && reported.unexpected.length > 0) {
    failures.push(`expected no errors but got: ${reported.unexpected.join("; ")}`);
  }
  for (const s of textsOf(expect.errorIncludes)) {
    if (!reported.all.some((e) => e.said.includes(s))) {
      failures.push(
        `expected an error including "${s}" but got: ${
          reported.all.map((e) => e.line).join("; ") || "none"
        }`,
      );
    }
  }
  if (expect.boundaryFired === true && reported.caught.length === 0) {
    failures.push("expected an error-boundary to catch a panic, but none did");
  }
  if (expect.boundaryFired === false && reported.caught.length > 0) {
    failures.push(
      `expected no error-boundary to catch a panic, but got: ${reported.caught.map(describeCaughtPanic).join("; ")}`,
    );
  }
  if (expect.state) {
    const route = sanitize(app.live?.route);
    failures.push(...stateMismatches(expect.state, { ...snapshotState(app), route }));
  }
  failures.push(...textMismatches(expect, text, "DOM"));
  return failures;
}

function snapshotState(app: AppShape): Record<string, unknown> {
  // An assigning loop would drop a slot named "__proto__".
  return Object.fromEntries(
    Object.entries(app.live ?? {})
      .filter(([k]) => k !== "route")
      .map(([k, v]) => [k, sanitize(v)]),
  );
}

// A `Bytes` stays bytes, so a failure line writes it as base64 and a `state` line can expect that.
function sanitize(v: unknown): unknown {
  if (v === null || typeof v !== "object") return typeof v === "function" ? "[fn]" : v;
  if (v instanceof Uint8Array) return v;
  if (Array.isArray(v)) return v.map(sanitize);
  // Object.fromEntries defines each key as an own entry, so a Map's "__proto__" key stays an entry
  // rather than going to the inherited __proto__ setter.
  return Object.fromEntries(
    Object.entries(v as Record<string, unknown>)
      .filter(([, val]) => typeof val !== "function")
      .map(([k, val]) => [k, sanitize(val)]),
  );
}

function errStr(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
