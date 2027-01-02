import type { ControlVerb } from "../control-check.ts";
import { shownResult } from "../core/shown-result.ts";
import { MAX_TIMER_MS } from "../core/timer-limit.ts";
import { type AppShape, own } from "../core/types.ts";
import { didYouMean, noEffectNamed } from "../dispatch-check.ts";
import { isRandomNumber } from "../given-env.ts";
import { isKeyChord, readKeyChord } from "../key-chord.ts";
import { STANDARD_EFFECTS } from "../standard-effects.ts";
import { parseTime } from "../stdlib.ts";
import { readScripted, type ScriptedFor } from "./scripts.ts";

/** One thing a scenario step does to the app, at either tier. Exactly one field names the action. */
export type Action =
  | { dispatch: string; payload?: Record<string, unknown> }
  | { clickText: string }
  | { click: string }
  | { focus: string }
  | { blur: string }
  /** Press a key, written as a `ui.key` trigger writes it, on the element the selector matches. */
  | { key: string; value: string }
  /** Enter the element the selector matches — what a `ui.hover` reducer listens for. */
  | { hover: string }
  | { fill: string; value: string }
  | { choose: string; value: string }
  | { navigate: string }
  /** Submit the form at, or above, the element the selector matches. */
  | { submit: string }
  /** Let this many milliseconds go by, which a scenario that says its `time` does without waiting. */
  | { wait: number };

/** One thing a browser-tier step does to the page: every {@link Action}, and setting a property. */
export type BrowserAction = Action | { setProperty: string; property: string; value: unknown };

/** One text, or several: a single one is written without a list around it. */
export type Texts = string | readonly string[];

/** The texts an assertion names. */
export const textsOf = (texts: Texts | undefined): readonly string[] =>
  typeof texts === "string" ? [texts] : (texts ?? []);

type CommonExpect = {
  /** No runtime errors since the previous step. `false` asks for nothing, and is refused. */
  noErrors?: boolean;
  actionErrorIncludes?: Texts;
  /** Partial match against the slots and `route` (name or dotted path → expected value). */
  state?: Record<string, unknown>;
  /** Substrings that must appear in the rendered text: the mounted roots' and the runtime overlays'. */
  domIncludes?: Texts;
  /** Substrings that must NOT appear in the rendered text, read as `domIncludes` reads it. */
  domExcludes?: Texts;
};

/** An effect that ran: by its name, or with the input it ran with, matched as `state` matches. */
export type ExpectedEmit = string | { effect: string; input?: unknown };

/** Assertions a headless step evaluates against the snapshot taken after it. */
export type Expect = CommonExpect & {
  errorIncludes?: Texts;
  /** Every effect that ran since the last action, or since the mount ahead of any, in order. */
  emits?: readonly ExpectedEmit[];
  /** Whether an `error-boundary` caught a panic since the previous step. */
  boundaryFired?: boolean;
};

/** Assertions a browser-tier step evaluates against the live page. */
export type BrowserExpect = CommonExpect & {
  /** A CSS selector that must be the focused element. */
  focused?: string;
  /** Text that must be actually visible (computed style, not just present). */
  visible?: Texts;
  /** Text that must NOT be visible. */
  hidden?: Texts;
  /** Selectors whose element must carry a running animation. */
  animating?: Texts;
  /** Selector → DOM property → expected value. */
  elementState?: Record<string, Record<string, unknown>>;
};

export type ScenarioStep<A = Action, E = Expect> = { label?: string; do?: A; expect?: E };

const STEP_KEYS = ["label", "do", "expect"] as const satisfies readonly (keyof ScenarioStep)[];

const SCRIPT_OUTCOMES = ["ok", "err"] as const;

type Scripted = {
  value?: unknown;
  /** How many milliseconds it takes, after what is scripted before it; at once when left out. */
  after?: number;
};

/** A result a scenario scripts in place of what an effect's provider would answer. */
export type ScriptedResult = Scripted & { outcome: (typeof SCRIPT_OUTCOMES)[number] };

/** What a scenario scripts for one emit of an effect, the items of a stream ahead of its end. */
export type EffectScript =
  | ScriptedResult
  | (Partial<ScriptedResult> & {
      /** With no `outcome` beside them, the stream stays open. */
      items: readonly Scripted[];
    });

const ITEM_KEYS = ["value", "after"] as const satisfies readonly (keyof Scripted)[];

const RESULT_KEYS = ["outcome", ...ITEM_KEYS] as const satisfies readonly (keyof ScriptedResult)[];

const SCRIPT_KEYS = [...RESULT_KEYS, "items"] as const;

type ActionKind<A> = A extends unknown ? keyof A : never;

/** Fields that accompany an action kind rather than naming one. */
const ACTION_MODIFIERS = ["payload", "value", "property"] as const;

type Modifier = (typeof ACTION_MODIFIERS)[number];

/** The fields each action kind takes beside its own; a kind that is not here takes none. */
const TAKES: Readonly<Record<string, readonly Modifier[]>> = {
  dispatch: ["payload"],
  key: ["value"],
  fill: ["value"],
  choose: ["value"],
  setProperty: ["property", "value"],
};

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

export const BROWSER_ACTION_KEYS: readonly [...typeof HEADLESS_ACTION_KEYS, "setProperty"] = [
  ...HEADLESS_ACTION_KEYS,
  "setProperty",
];
BROWSER_ACTION_KEYS satisfies readonly Exclude<ActionKind<BrowserAction>, Modifier>[];

export const HEADLESS_EXPECT_KEYS = [
  "noErrors",
  "errorIncludes",
  "actionErrorIncludes",
  "boundaryFired",
  "emits",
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
type _StepKeysCovered = Covers<keyof ScenarioStep, (typeof STEP_KEYS)[number]>;
// A verb missing from `CONTROL_DEMANDS` would ask nothing of a disabled or read-only control.
type _ControlVerbsTotal = Covers<Verb<Action> | Verb<BrowserAction>, ControlVerb>;

export type ScenarioTier = "headless" | "browser";

type TierRules = {
  noun: string;
  documentKeys: readonly string[];
  refusedDocumentKeys: Readonly<Record<string, string>>;
  actions: readonly string[];
  expects: readonly string[];
  /** Why an assertion the other tier owns is refused here: completes `"<key>" is …`. */
  foreignExpect: (key: string) => string;
};

/** What a scenario says of the environment, which a real browser has of its own. */
const ENV_KEYS = ["time", "random", "fresh"] as const;

const TO_E2E = "a browser-tier assertion; run this fixture with @kumikijs/e2e";

const TIERS: Record<ScenarioTier, TierRules> = {
  headless: {
    noun: "scenario",
    documentKeys: ["steps", "effects", "defaultEffect", ...ENV_KEYS],
    refusedDocumentKeys: {},
    actions: HEADLESS_ACTION_KEYS,
    expects: HEADLESS_EXPECT_KEYS,
    foreignExpect: () => TO_E2E,
  },
  browser: {
    noun: "fixture",
    documentKeys: ["steps"],
    refusedDocumentKeys: {
      ...Object.fromEntries(
        ["effects", ...ENV_KEYS].map((key) => [
          key,
          `"${key}" is not supported by the browser tier: it drives a real browser`,
        ]),
      ),
    },
    actions: BROWSER_ACTION_KEYS,
    expects: BROWSER_EXPECT_KEYS,
    foreignExpect: (key) =>
      key === "errorIncludes"
        ? "a scenario-tier assertion; this tier treats every reported error as fatal"
        : "a scenario-tier assertion; this tier reads only what the page shows",
  },
};

const OTHER_TIER: Record<ScenarioTier, ScenarioTier> = { headless: "browser", browser: "headless" };

/** What an assertion's value has to be, in the words a refused one is answered with. */
type Shape = { holds: (value: unknown) => boolean; wants: string };

const isRecord = (v: unknown): v is object =>
  typeof v === "object" && v !== null && !Array.isArray(v);

// The empty text is in every text, so asserting it asserts nothing.
const isText = (v: unknown): v is string => typeof v === "string" && v !== "";

const TEXTS: Shape = {
  holds: (v) => isText(v) || (Array.isArray(v) && v.every(isText)),
  wants: "a non-empty text or a list of them",
};

const EMIT_KEYS = ["effect", "input"] as const satisfies readonly (keyof Exclude<
  ExpectedEmit,
  string
>)[];

const isExpectedEmit = (v: unknown): v is ExpectedEmit =>
  isText(v) ||
  (isRecord(v) &&
    isText((v as { effect?: unknown }).effect) &&
    Object.keys(v).every((k) => (EMIT_KEYS as readonly string[]).includes(k)));

export const effectOf = (emit: ExpectedEmit): string =>
  typeof emit === "string" ? emit : emit.effect;

const SHAPES: Record<keyof Expect | keyof BrowserExpect, Shape> = {
  noErrors: {
    holds: (v) => v === true,
    wants: "true, or left out",
  },
  boundaryFired: { holds: (v) => typeof v === "boolean", wants: "true or false" },
  emits: {
    holds: (v) => Array.isArray(v) && v.every(isExpectedEmit),
    wants: 'a list of effects, each by its name or as {"effect": name, "input": value}',
  },
  errorIncludes: TEXTS,
  actionErrorIncludes: TEXTS,
  domIncludes: TEXTS,
  domExcludes: TEXTS,
  visible: TEXTS,
  hidden: TEXTS,
  animating: TEXTS,
  state: { holds: isRecord, wants: "an object from slot (or dotted path) to expected value" },
  focused: { holds: isText, wants: "a selector" },
  elementState: {
    holds: (v) => isRecord(v) && Object.values(v).every(isRecord),
    wants: "an object from selector to an object of its element's properties",
  },
};

const MAX_WAIT_MS = 60_000;

const isWaitable = (ms: unknown, longest: number): boolean =>
  typeof ms === "number" && ms >= 0 && ms <= longest;

/** What a scenario's `time` says, in milliseconds since 1970. */
export function readTime(time: unknown): number | undefined {
  const read = typeof time === "string" ? parseTime(time) : undefined;
  return read?._tag === "Some" ? (read._0 as number) : undefined;
}

function validateEnv({ time, random, fresh }: Record<(typeof ENV_KEYS)[number], unknown>) {
  const problems: string[] = [];
  if (time !== undefined && readTime(time) === undefined) {
    problems.push(
      `"time" must be a date and time such as "2026-03-07T09:00:00Z", not ${shownResult(time)}`,
    );
  }
  if (random !== undefined && !(Array.isArray(random) && random.every(isRandomNumber))) {
    problems.push(
      `"random" must be a list of numbers, each from 0 up to but not 1, not ${shownResult(random)}`,
    );
  }
  if (fresh !== undefined && !(Array.isArray(fresh) && fresh.every(isText))) {
    problems.push(`"fresh" must be a list of ids, each a text, not ${shownResult(fresh)}`);
  }
  return problems;
}

/** `unknown <what> "<key>" (<the known ones>)`, and the known one it is closest to. */
const unknownKey = (what: string, key: string, known: readonly string[]): string =>
  `unknown ${what} "${key}" (${known.join(", ")})${didYouMean(key, known)}`;

/**
 * Every problem with a scenario document as `tier` would run it; empty when it is runnable. With
 * the app's effects, a scripted result or an assertion for none of them is a problem too, as are
 * the items of one that answers once.
 */
export function validateScenario(
  scenario: object,
  tier: ScenarioTier = "headless",
  appEffects?: AppEffects,
): string[] {
  const rules = TIERS[tier];
  const other = TIERS[OTHER_TIER[tier]];
  const problems: string[] = [];
  for (const key of Object.keys(scenario)) {
    const refused = rules.refusedDocumentKeys[key];
    if (refused !== undefined) problems.push(refused);
    else if (!rules.documentKeys.includes(key)) {
      problems.push(unknownKey("scenario key", key, rules.documentKeys));
    }
  }
  const { effects, defaultEffect, time, random, fresh } = scenario as Record<string, unknown>;
  if (tier === "headless") problems.push(...validateEnv({ time, random, fresh }));
  // With a clock of its own, a scenario waits for nothing, up to what one timer can hold.
  const longest = time === undefined ? MAX_WAIT_MS : MAX_TIMER_MS;
  if (effects !== undefined && rules.documentKeys.includes("effects")) {
    problems.push(...validateEffectScripts(effects, appEffects, longest));
  }
  if (defaultEffect !== undefined && rules.documentKeys.includes("defaultEffect")) {
    problems.push(...validateScript(defaultEffect, "defaultEffect", RESULT_KEYS, longest));
  }
  const steps = (scenario as { steps?: unknown }).steps;
  if (!Array.isArray(steps)) {
    problems.push(`a ${rules.noun} needs a "steps" array`);
    return problems;
  }
  if (steps.length === 0) problems.push(`a ${rules.noun} with no steps asserts nothing`);
  for (const [i, step] of (steps as unknown[]).entries()) {
    if (!isRecord(step)) {
      problems.push(
        `steps[${i}] must be a step {${STEP_KEYS.join(", ")}}, not ${shownResult(step)}`,
      );
      continue;
    }
    const { label, do: action, expect } = step as { [K in (typeof STEP_KEYS)[number]]?: unknown };
    const where = `steps[${i}]${label ? ` (${label})` : ""}`;
    const unknown = Object.keys(step).filter((k) => !(STEP_KEYS as readonly string[]).includes(k));
    for (const key of unknown) problems.push(`${where}: ${unknownKey("step key", key, STEP_KEYS)}`);
    if (action === undefined && expect === undefined && unknown.length === 0) {
      problems.push(`${where}: a step needs a "do", an "expect" or both`);
    }
    if (action !== undefined) {
      if (isRecord(action)) problems.push(...validateAction(action, where, rules, other, longest));
      else
        problems.push(
          `${where}: "do" must be an object naming one action, not ${JSON.stringify(action)}`,
        );
    }
    if (expect !== undefined) {
      if (isRecord(expect))
        problems.push(...validateExpect(expect, where, rules, other, appEffects));
      else
        problems.push(
          `${where}: "expect" must be an object of assertions, not ${JSON.stringify(expect)}`,
        );
    }
  }
  return problems;
}

type AppEffects = Readonly<Record<string, ScriptedFor>>;

/** The effects a script may name: the app's, and the standard ones, which a mount installs. */
export const scriptable = (app: Pick<AppShape, "effects">): AppEffects => ({
  ...Object.fromEntries([...STANDARD_EFFECTS].map((name) => [name, {}])),
  ...app.effects,
});

/** Every problem with `effects` as the scripted results of a run of `app`. */
export const effectScriptProblems = (effects: unknown, app: Pick<AppShape, "effects">): string[] =>
  validateEffectScripts(effects, scriptable(app), MAX_WAIT_MS, "");

/** Every problem with the scripted results of `effects`, each named by its place under `at`. */
function validateEffectScripts(
  effects: unknown,
  appEffects: AppEffects | undefined,
  longest: number,
  at = "effects.",
): string[] {
  if (!isRecord(effects)) {
    return [
      `${at === "" ? "it" : '"effects"'} must map each effect's name to its scripted results, not ${shownResult(effects)}`,
    ];
  }
  const problems: string[] = [];
  for (const [name, scripts] of Object.entries(effects)) {
    const where = `${at}${name}`;
    const scripted = appEffects && own(appEffects, name);
    if (appEffects && !scripted) {
      problems.push(`${where}: the app has ${noEffectNamed(name, Object.keys(appEffects))}`);
    }
    if (!Array.isArray(scripts)) {
      problems.push(`${where} must be a list of scripted results, not ${shownResult(scripts)}`);
      continue;
    }
    for (const [i, script] of scripts.entries()) {
      problems.push(...validateScript(script, `${where}[${i}]`, SCRIPT_KEYS, longest));
      if (scripted && !scripted.stream && isRecord(script) && "items" in script) {
        problems.push(
          `${where}[${i}].items: "${name}" answers once, and only an effect with out=Stream(T, E) has items`,
        );
      } else if (scripted) {
        problems.push(...misfits(name, scripted, script, `${where}[${i}]`));
      }
    }
  }
  return problems;
}

/** Each value of `script` that is none of those the `out=` of the effect declares. */
function misfits(name: string, eff: ScriptedFor, script: unknown, where: string): string[] {
  if (!isRecord(script)) return [];
  const { outcome, value, items } = script as Partial<ScriptedResult> & { items?: unknown };
  const judge = (kind: "ok" | "err", given: unknown, at: string): string[] => {
    const read = readScripted(eff, kind, given);
    return read.ok ? [] : [`${at} does not fit the out= of "${name}": ${read.why}`];
  };
  const given = Array.isArray(items) ? items.filter(isRecord) : [];
  return [
    ...given.flatMap((item, i) =>
      judge("ok", (item as Scripted).value, `${where}.items[${i}].value`),
    ),
    ...(outcome === "err" || (outcome === "ok" && !eff.stream)
      ? judge(outcome, value, `${where}.value`)
      : []),
  ];
}

/**
 * A scripted result stands in for a provider's answer; one that is not `{outcome, value}` runs as
 * the wrong result instead of failing.
 */
function validateScript(
  script: unknown,
  where: string,
  keys: readonly string[],
  longest: number,
): string[] {
  if (!isRecord(script)) {
    return [`${where} must be a scripted result {outcome, value}, not ${shownResult(script)}`];
  }
  const problems: string[] = [];
  for (const key of Object.keys(script)) {
    if (!keys.includes(key)) problems.push(`${where}: ${unknownKey("key", key, keys)}`);
  }
  const { outcome, after, items } = script as { [K in (typeof SCRIPT_KEYS)[number]]?: unknown };
  problems.push(...validateAfter(after, where, longest));
  if (items !== undefined && keys.includes("items")) {
    problems.push(...validateItems(items, `${where}.items`, longest));
    if (outcome === undefined && !("value" in script) && after === undefined) return problems;
  }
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

function validateAfter(after: unknown, where: string, longest: number): string[] {
  if (after === undefined || isWaitable(after, longest)) return [];
  return [
    `${where}.after needs a duration in milliseconds, 0 to ${longest}, not ${shownResult(after)}`,
  ];
}

function validateItems(items: unknown, where: string, longest: number): string[] {
  if (!Array.isArray(items))
    return [`${where} must be a list of {value}, not ${shownResult(items)}`];
  return items.flatMap((item: unknown, i) => {
    const at = `${where}[${i}]`;
    if (!isRecord(item) || !("value" in item)) {
      return [`${at} must be an item {value}, not ${shownResult(item)}`];
    }
    const unknown = Object.keys(item).filter((k) => !(ITEM_KEYS as readonly string[]).includes(k));
    return [
      ...unknown.map((key) => `${at}: ${unknownKey("key", key, ITEM_KEYS)}`),
      ...validateAfter((item as Scripted).after, at, longest),
    ];
  });
}

function foreignTo(rules: TierRules, other: TierRules, key: "actions" | "expects") {
  return (k: string): boolean => other[key].includes(k) && !rules[key].includes(k);
}

function validateAction(
  action: object,
  where: string,
  rules: TierRules,
  other: TierRules,
  longest: number,
): string[] {
  const kinds = Object.keys(action).filter(
    (k) => !(ACTION_MODIFIERS as readonly string[]).includes(k),
  );
  const foreign = kinds.find(foreignTo(rules, other, "actions"));
  if (foreign !== undefined) return [`${where}: "${foreign}" is ${TO_E2E}`];
  const unknown = kinds.find((k) => !rules.actions.includes(k));
  if (unknown !== undefined) {
    return [`${where}: ${unknownKey("action", unknown, rules.actions)}`];
  }
  if (kinds.length === 0) {
    return [`${where}: "do" names no action (${rules.actions.join(", ")})`];
  }
  if (kinds.length > 1) {
    return [`${where}: "do" names ${kinds.join(" and ")}; a step does exactly one thing`];
  }
  const kind = kinds[0]!;
  const a = action as Record<string, unknown>;
  const stray = ACTION_MODIFIERS.find((m) => m in a && !TAKES[kind]?.includes(m));
  if (stray !== undefined) return [`${where}: "${kind}" takes no "${stray}"`];
  if (kind !== "wait" && !isText(a[kind])) {
    return [`${where}: "${kind}" must be a non-empty text, not ${shownResult(a[kind])}`];
  }
  if (a.payload !== undefined && !isRecord(a.payload)) {
    return [`${where}: a "payload" must be an object, not ${shownResult(a.payload)}`];
  }
  if ((kind === "fill" || kind === "choose") && typeof a.value !== "string") {
    return [`${where}: "${kind}" needs a string "value"`];
  }
  if (kind === "key") {
    if (typeof a.value !== "string")
      return [`${where}: "key" needs a string "value" (the key to press)`];
    const chord = readKeyChord(a.value);
    return isKeyChord(chord) ? [] : [`${where}: ${chord.problem}`];
  }
  if (kind === "setProperty" && typeof a.property !== "string") {
    return [`${where}: "setProperty" needs a "property" name`];
  }
  if (kind === "wait" && !isWaitable(a.wait, longest)) {
    return [`${where}: "wait" needs a duration in milliseconds, 0 to ${longest}`];
  }
  return [];
}

function validateExpect(
  expect: object,
  where: string,
  rules: TierRules,
  other: TierRules,
  appEffects: AppEffects | undefined,
): string[] {
  const isForeign = foreignTo(rules, other, "expects");
  const problems: string[] = [];
  for (const [key, value] of Object.entries(expect)) {
    if (rules.expects.includes(key)) {
      const { holds, wants } = SHAPES[key as keyof typeof SHAPES];
      if (!holds(value)) {
        problems.push(`${where}: "${key}" must be ${wants}, not ${shownResult(value)}`);
      } else if (key === "emits" && appEffects) {
        for (const name of new Set((value as readonly ExpectedEmit[]).map(effectOf))) {
          if (own(appEffects, name)) continue;
          problems.push(
            `${where}: "emits": the app has ${noEffectNamed(name, Object.keys(appEffects))}`,
          );
        }
      }
      continue;
    }
    problems.push(
      isForeign(key)
        ? `${where}: "${key}" is ${rules.foreignExpect(key)}`
        : `${where}: ${unknownKey("expect key", key, rules.expects)}`,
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
