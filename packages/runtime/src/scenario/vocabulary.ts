import type { ControlVerb } from "../control-check.ts";
import { shownResult } from "../core/effects.ts";

/** The actions both tiers perform. Exactly one field names the action. */
type CommonAction =
  | { dispatch: string; payload?: Record<string, unknown> }
  | { clickText: string }
  | { click: string }
  | { focus: string }
  | { blur: string }
  | { fill: string; value: string }
  | { choose: string; value: string }
  | { navigate: string }
  /** Submit the form at, or above, the element the selector matches. */
  | { submit: string }
  /** Settle this many milliseconds longer than the step's own settle. */
  | { wait: number };

/** One thing a headless scenario step does to the app. */
export type Action =
  | CommonAction
  /** Press a key on the element the selector matches — what a `ui.key` reducer listens for. */
  | { key: string; value: string }
  /** Enter the element the selector matches — what a `ui.hover` reducer listens for. */
  | { hover: string };

/** One thing a browser-tier step does to the page. */
export type BrowserAction =
  | CommonAction
  | { setProperty: string; property: string; value: unknown };

type CommonExpect = {
  /** No runtime errors since the previous step. */
  noErrors?: boolean;
  actionErrorIncludes?: string[];
  /** Partial match against the slot state (slot name or dotted path → expected value). */
  state?: Record<string, unknown>;
  /** Substrings that must appear in the rendered text: the mounted roots' and the runtime overlays'. */
  domIncludes?: string[];
  /** Substrings that must NOT appear in the rendered text, read as `domIncludes` reads it. */
  domExcludes?: string[];
};

/** Assertions a headless step evaluates against the snapshot taken after it. */
export type Expect = CommonExpect & {
  errorIncludes?: string[];
  /** Whether an `error-boundary` caught a panic since the previous step. */
  boundaryFired?: boolean;
};

/** Assertions a browser-tier step evaluates against the live page. */
export type BrowserExpect = CommonExpect & {
  /** A CSS selector that must be the focused element. */
  focused?: string;
  /** Text that must be actually visible (computed style, not just present). */
  visible?: string[];
  /** Text that must NOT be visible. */
  hidden?: string[];
  /** Selectors whose element must carry a running animation. */
  animating?: string[];
  /** Selector → DOM property → expected value. */
  elementState?: Record<string, Record<string, unknown>>;
};

export type ScenarioStep<A = Action, E = Expect> = { label?: string; do?: A; expect?: E };

const SCRIPT_OUTCOMES = ["ok", "err"] as const;

/** A result a scenario scripts in place of what an effect's provider would answer. */
export type EffectScript = { outcome: (typeof SCRIPT_OUTCOMES)[number]; value?: unknown };

const SCRIPT_KEYS = ["outcome", "value"] as const satisfies readonly (keyof EffectScript)[];

type ActionKind<A> = A extends unknown ? keyof A : never;

/** Fields that accompany an action kind rather than naming one. */
const ACTION_MODIFIERS = ["payload", "value", "property"] as const;

type Modifier = (typeof ACTION_MODIFIERS)[number];

export const HEADLESS_ACTION_KEYS = [
  "dispatch",
  "clickText",
  "click",
  "focus",
  "blur",
  "key",
  "hover",
  "fill",
  "choose",
  "navigate",
  "submit",
  "wait",
] as const;
HEADLESS_ACTION_KEYS satisfies readonly Exclude<ActionKind<Action>, Modifier>[];

export const BROWSER_ACTION_KEYS = [
  "dispatch",
  "clickText",
  "click",
  "focus",
  "blur",
  "fill",
  "choose",
  "navigate",
  "submit",
  "wait",
  "setProperty",
] as const;
BROWSER_ACTION_KEYS satisfies readonly Exclude<ActionKind<BrowserAction>, Modifier>[];

export const HEADLESS_EXPECT_KEYS = [
  "noErrors",
  "errorIncludes",
  "actionErrorIncludes",
  "boundaryFired",
  "state",
  "domIncludes",
  "domExcludes",
] as const;
HEADLESS_EXPECT_KEYS satisfies readonly (keyof Expect)[];

export const BROWSER_EXPECT_KEYS = [
  "noErrors",
  "actionErrorIncludes",
  "state",
  "domIncludes",
  "domExcludes",
  "focused",
  "visible",
  "hidden",
  "animating",
  "elementState",
] as const;
BROWSER_EXPECT_KEYS satisfies readonly (keyof BrowserExpect)[];

// A key the type has and its list forgot is validated as unknown and never run; these make that a type error.
type Covers<Whole extends Part, Part> = Whole;
type Verb<A> = Exclude<ActionKind<A>, Modifier>;
type _HeadlessActionsCovered = Covers<Verb<Action>, (typeof HEADLESS_ACTION_KEYS)[number]>;
type _BrowserActionsCovered = Covers<Verb<BrowserAction>, (typeof BROWSER_ACTION_KEYS)[number]>;
type _HeadlessExpectsCovered = Covers<keyof Expect, (typeof HEADLESS_EXPECT_KEYS)[number]>;
type _BrowserExpectsCovered = Covers<keyof BrowserExpect, (typeof BROWSER_EXPECT_KEYS)[number]>;
type _ScriptKeysCovered = Covers<keyof EffectScript, (typeof SCRIPT_KEYS)[number]>;
// A verb missing from `CONTROL_DEMANDS` would ask nothing of a disabled or read-only control.
type _ControlVerbsTotal = Covers<Verb<Action> | Verb<BrowserAction>, ControlVerb>;

export type ScenarioTier = "headless" | "browser";

type TierRules = {
  noun: string;
  documentKeys: readonly string[];
  refusedDocumentKeys: Readonly<Record<string, string>>;
  actions: readonly string[];
  expects: readonly string[];
  /** Why a key the other tier owns is refused here: completes `"<key>" is …`. */
  foreignAction: string;
  foreignExpect: (key: string) => string;
};

const TO_E2E = "a browser-tier assertion; run this fixture with @kumikijs/e2e";

const TIERS: Record<ScenarioTier, TierRules> = {
  headless: {
    noun: "scenario",
    documentKeys: ["steps", "effects", "defaultEffect"],
    refusedDocumentKeys: {},
    actions: HEADLESS_ACTION_KEYS,
    expects: HEADLESS_EXPECT_KEYS,
    foreignAction: TO_E2E,
    foreignExpect: () => TO_E2E,
  },
  browser: {
    noun: "fixture",
    documentKeys: ["steps"],
    refusedDocumentKeys: {
      effects: '"effects" is not supported by the browser tier: it drives a real browser',
    },
    actions: BROWSER_ACTION_KEYS,
    expects: BROWSER_EXPECT_KEYS,
    foreignAction: "a scenario-tier action; run this fixture with kumiki run",
    foreignExpect: (key) =>
      key === "errorIncludes"
        ? "a scenario-tier assertion; this tier treats every reported error as fatal"
        : "a scenario-tier assertion; this tier reads only what the page shows",
  },
};

const OTHER_TIER: Record<ScenarioTier, ScenarioTier> = { headless: "browser", browser: "headless" };

const MAX_WAIT_MS = 60_000;

const isWaitable = (ms: unknown): boolean =>
  typeof ms === "number" && Number.isFinite(ms) && ms >= 0 && ms <= MAX_WAIT_MS;

/** Every problem with a scenario document as `tier` would run it; empty when it is runnable. */
export function validateScenario(scenario: object, tier: ScenarioTier = "headless"): string[] {
  const rules = TIERS[tier];
  const other = TIERS[OTHER_TIER[tier]];
  const problems: string[] = [];
  for (const key of Object.keys(scenario)) {
    const refused = rules.refusedDocumentKeys[key];
    if (refused !== undefined) problems.push(refused);
    else if (!rules.documentKeys.includes(key)) {
      problems.push(`unknown scenario key "${key}" (${rules.documentKeys.join(", ")})`);
    }
  }
  const { effects, defaultEffect } = scenario as { effects?: unknown; defaultEffect?: unknown };
  if (effects !== undefined && rules.documentKeys.includes("effects")) {
    problems.push(...validateEffectScripts(effects));
  }
  if (defaultEffect !== undefined && rules.documentKeys.includes("defaultEffect")) {
    problems.push(...validateScript(defaultEffect, "defaultEffect"));
  }
  const steps = (scenario as { steps?: unknown }).steps;
  if (!Array.isArray(steps)) {
    problems.push(`a ${rules.noun} needs a "steps" array`);
    return problems;
  }
  if (steps.length === 0) problems.push(`a ${rules.noun} with no steps asserts nothing`);
  for (const [i, step] of (steps as (ScenarioStep<object, object> | undefined)[]).entries()) {
    if (!step) continue;
    const where = `steps[${i}]${step.label ? ` (${step.label})` : ""}`;
    const { do: action, expect } = step as { do?: unknown; expect?: unknown };
    if (action !== undefined) {
      if (isRecord(action)) problems.push(...validateAction(action, where, rules, other));
      else
        problems.push(
          `${where}: "do" must be an object naming one action, not ${JSON.stringify(action)}`,
        );
    }
    if (expect !== undefined) {
      if (isRecord(expect)) problems.push(...validateExpect(expect, where, rules, other));
      else
        problems.push(
          `${where}: "expect" must be an object of assertions, not ${JSON.stringify(expect)}`,
        );
    }
  }
  return problems;
}

const isRecord = (v: unknown): v is object =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function validateEffectScripts(effects: unknown): string[] {
  if (!isRecord(effects)) {
    return [
      `"effects" must map each effect's name to its scripted results, not ${shownResult(effects)}`,
    ];
  }
  const problems: string[] = [];
  for (const [name, scripts] of Object.entries(effects)) {
    const where = `effects.${name}`;
    if (!Array.isArray(scripts)) {
      problems.push(`${where} must be a list of scripted results, not ${shownResult(scripts)}`);
      continue;
    }
    for (const [i, script] of scripts.entries()) {
      problems.push(...validateScript(script, `${where}[${i}]`));
    }
  }
  return problems;
}

/**
 * A scripted result stands in for a provider's answer; one that is not `{outcome, value}` runs as
 * the wrong result instead of failing.
 */
function validateScript(script: unknown, where: string): string[] {
  if (!isRecord(script)) {
    return [`${where} must be a scripted result {outcome, value}, not ${shownResult(script)}`];
  }
  const problems: string[] = [];
  for (const key of Object.keys(script)) {
    if ((SCRIPT_KEYS as readonly string[]).includes(key)) continue;
    problems.push(`${where}: unknown key "${key}" (${SCRIPT_KEYS.join(", ")})`);
  }
  const { outcome } = script as { outcome?: unknown };
  if (!(SCRIPT_OUTCOMES as readonly unknown[]).includes(outcome)) {
    const outcomes = SCRIPT_OUTCOMES.map((o) => `"${o}"`).join(" or ");
    problems.push(
      outcome === undefined
        ? `${where}.outcome must be ${outcomes}; it is missing`
        : `${where}.outcome must be ${outcomes}, not ${shownResult(outcome)}`,
    );
  }
  return problems;
}

function foreignTo(rules: TierRules, other: TierRules, key: "actions" | "expects") {
  return (k: string): boolean => other[key].includes(k) && !rules[key].includes(k);
}

function validateAction(
  action: object,
  where: string,
  rules: TierRules,
  other: TierRules,
): string[] {
  const kinds = Object.keys(action).filter(
    (k) => !(ACTION_MODIFIERS as readonly string[]).includes(k),
  );
  const foreign = kinds.find(foreignTo(rules, other, "actions"));
  if (foreign !== undefined) return [`${where}: "${foreign}" is ${rules.foreignAction}`];
  const all = rules.actions.join(", ");
  const unknown = kinds.find((k) => !rules.actions.includes(k));
  if (unknown !== undefined) return [`${where}: unknown action "${unknown}" (${all})`];
  if (kinds.length === 0) return [`${where}: "do" names no action (${all})`];
  if (kinds.length > 1) {
    return [`${where}: "do" names ${kinds.join(" and ")}; a step does exactly one thing`];
  }
  const kind = kinds[0];
  const a = action as Record<string, unknown>;
  if ((kind === "fill" || kind === "choose") && typeof a.value !== "string") {
    return [`${where}: "${kind}" needs a string "value"`];
  }
  if (kind === "key" && (typeof a.value !== "string" || a.value.length === 0)) {
    return [`${where}: "key" needs a non-empty string "value" (the key to press)`];
  }
  if (kind === "setProperty" && typeof a.property !== "string") {
    return [`${where}: "setProperty" needs a "property" name`];
  }
  if (kind === "wait" && !isWaitable(a.wait)) {
    return [`${where}: "wait" needs a duration in milliseconds, 0 to ${MAX_WAIT_MS}`];
  }
  return [];
}

function validateExpect(
  expect: object,
  where: string,
  rules: TierRules,
  other: TierRules,
): string[] {
  const isForeign = foreignTo(rules, other, "expects");
  const problems: string[] = [];
  for (const [key, value] of Object.entries(expect)) {
    if (rules.expects.includes(key)) {
      if (key === "boundaryFired" && typeof value !== "boolean") {
        problems.push(`${where}: "boundaryFired" must be true or false, not ${shownResult(value)}`);
      }
      continue;
    }
    problems.push(
      isForeign(key)
        ? `${where}: "${key}" is ${rules.foreignExpect(key)}`
        : `${where}: unknown expect key "${key}" (${rules.expects.join(", ")})`,
    );
  }
  return problems;
}

export function describeAction(a: Action | BrowserAction): string {
  if ("dispatch" in a) return `dispatch ${a.dispatch}`;
  if ("clickText" in a) return `clickText "${a.clickText}"`;
  if ("click" in a) return `click ${a.click}`;
  if ("focus" in a) return `focus ${a.focus}`;
  if ("blur" in a) return `blur ${a.blur}`;
  if ("key" in a) return `key ${a.key} "${a.value}"`;
  if ("hover" in a) return `hover ${a.hover}`;
  if ("fill" in a) return `fill ${a.fill}="${a.value}"`;
  if ("choose" in a) return `choose ${a.choose}="${a.value}"`;
  if ("submit" in a) return `submit ${a.submit}`;
  if ("wait" in a) return `wait ${a.wait}ms`;
  if ("setProperty" in a) {
    return `setProperty ${a.setProperty}.${a.property}=${JSON.stringify(a.value)}`;
  }
  if ("navigate" in a) return `navigate ${a.navigate}`;
  return unhandledAction(a);
}

export function unhandledAction(a: never): never {
  throw new Error(`unhandled action: ${JSON.stringify(a)}`);
}

/** What every tier reports for one step. */
export type StepOutcome = {
  label?: string;
  action?: string;
  ok: boolean;
  /** Errors reported during the step that no expectation claimed. */
  errors: string[];
  actionError?: string;
  expectedActionError?: string;
  state: Record<string, unknown>;
  failures: string[];
};
