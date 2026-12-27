// A whole number a definition takes outside any expression is an `int` too (language.md), so a
// literal written with a point is refused there as `0.5` is, whatever number it is read as:
// `0.99999999999999999` is read as 1.

import { lex, ParseError, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { type Pointed, pointedErrorsOf, textAt } from "./helpers/diagnostics.ts";
import { withApp, withButtonApp } from "./helpers/programs.ts";
import { withTest } from "./helpers/test-layer.ts";

/** What `src` is refused with: its parse error, or else each error `check` reports. */
function refusalsOf(src: string): Pointed[] {
  try {
    parse(lex(src));
  } catch (e) {
    if (!(e instanceof ParseError)) throw e;
    const message = e.message.slice(`Parse error at ${e.pos.line}:${e.pos.col}: `.length);
    return [{ code: "parse", message, text: textAt(src, e.pos) }];
  }
  return pointedErrorsOf(src);
}

const retry = (policy: string): string =>
  withButtonApp(
    `effect e cap=http.get in=Unit out=Result(Text, HttpError) map-request={url: "/x"} retry=${policy}`,
    {
      caps: "http.get",
    },
  );

const propertyTest = (count: string): string =>
  withTest(`    property-test
        for-all   = {n: Int}
        given     = {slots: {count: n}, event: {type: ui.click, target: B}}
        invariant = run-reducer(inc).slots.count == n + 1
        count     = ${count}`);

const motion = (timing: string): string =>
  withApp(`motion Fade = {keyframes: {from: {opacity: 0}, to: {opacity: 1}}, ${timing}}
tile App = box(text("hi")) {motion: "Fade"}`);

const MOTION_AT = "motion Fade = {keyframes: {from: {opacity: 0}, to: {opacity: 1}}, ";

const policy = (window: string): string =>
  withButtonApp(
    `effect e cap=http.get in=Unit out=Result(Text, HttpError) map-request={url: "/x"} policy=${window}`,
    {
      caps: "http.get",
    },
  );

const timer = (interval: string): string =>
  withButtonApp(`slot c : Int = 0\nreducer tick on=timer(${interval}) do= c := c + 1`);

/** A duration's refusal: the parse error at its number, which shows it as written. */
const duration =
  (after: string) =>
  (n: string): Pointed => ({
    code: "parse",
    message: `Duration must be a whole number, 0 or more (got ${n})`,
    text: `${n}ms${after}`,
  });

const length = (pred: string, n: string): string =>
  withButtonApp(`slot s : Text where ${pred}(${n}) = "ab"`);

type Site = {
  /** The program with `n` written where the whole number goes. */
  readonly src: (n: string) => string;
  /** What the site refuses `n` with, `0.5` included. */
  readonly refusal: (n: string) => Pointed;
  /**
   * What `0` gets there: nothing, the refusal any other literal it does not take gets, or the
   * error a legal count of 0 still gets. There can be no retries or no wait, but no run has 0 cases.
   */
  readonly zero: "taken" | "refused" | Pointed;
};

const SITES: Record<string, Site> = {
  "a linear retry count": {
    src: (n) => retry(`linear(${n}, 100ms)`),
    refusal: (n) => ({
      code: "parse",
      message: `Retry count must be a whole number, 0 or more (got ${n})`,
      text: `${n}, 100ms)`,
    }),
    zero: "taken",
  },
  "an exponential retry count": {
    src: (n) => retry(`exponential(${n}, 100ms, 2.0)`),
    refusal: (n) => ({
      code: "parse",
      message: `Retry count must be a whole number, 0 or more (got ${n})`,
      text: `${n}, 100ms, 2.0)`,
    }),
    zero: "taken",
  },
  "a property-test count": {
    src: propertyTest,
    refusal: (n) => ({
      code: "parse",
      message: `property-test "t" count must be a whole number, 1 or more (got ${n})`,
      text: n,
    }),
    zero: "refused",
  },
  "a motion duration": {
    src: (n) => motion(`duration: ${n}`),
    refusal: (n) => ({
      code: "E0402",
      message: `motion "Fade": duration must be a positive Int (ms) or one of fast/normal/slow`,
      text: `${MOTION_AT}duration: ${n}}`,
    }),
    zero: "refused",
  },
  "a motion iteration": {
    src: (n) => motion(`iteration: ${n}`),
    refusal: (n) => ({
      code: "E0402",
      message: `motion "Fade": iteration must be a positive Int or "infinite"`,
      text: `${MOTION_AT}iteration: ${n}}`,
    }),
    zero: "refused",
  },
  ...Object.fromEntries(
    ["len-eq", "len-lt", "len-gt"].map((pred): [string, Site] => [
      `a ${pred} length`,
      {
        src: (n) => length(pred, n),
        refusal: (n) => ({
          code: "E0804",
          message: `Refinement "${pred}" takes a whole number of characters, zero or more but argument 1 is ${n}`,
          text: `${pred}(${n}) = "ab"`,
        }),
        zero:
          pred === "len-lt"
            ? {
                code: "E0804",
                message: `Refinement len-lt(0) is shorter than every text, so no value satisfies it`,
                text: `len-lt(0) = "ab"`,
              }
            : "taken",
      },
    ]),
  ),
  "a debounce window": {
    src: (n) => policy(`debounce(${n}ms)`),
    refusal: duration(")"),
    zero: "taken",
  },
  "a throttle window": {
    src: (n) => policy(`throttle(${n}ms)`),
    refusal: duration(")"),
    zero: "taken",
  },
  "a linear retry delay": {
    src: (n) => retry(`linear(2, ${n}ms)`),
    refusal: duration(")"),
    zero: "taken",
  },
  "an exponential retry's first delay": {
    src: (n) => retry(`exponential(2, ${n}ms, 2.0)`),
    refusal: duration(", 2.0)"),
    zero: "taken",
  },
  "a timer interval": {
    src: (n) => timer(`${n}ms`),
    refusal: duration(") do= c := c + 1"),
    zero: "taken",
  },
};

const rows = (literals: readonly string[]): [string, string, Site][] =>
  Object.entries(SITES).flatMap(([what, site]) =>
    literals.map((n): [string, string, Site] => [what, n, site]),
  );

describe("a whole number a definition takes", () => {
  it.each(
    rows(["1.0", "2.0", "0.99999999999999999"]),
  )("refuses %s written as %s, as it refuses 0.5", (_, n, site) => {
    expect(refusalsOf(site.src(n))).toEqual([site.refusal(n)]);
  });

  it.each(rows(["0.5"]))("refuses %s written as %s, which is no whole number", (_, n, site) => {
    expect(refusalsOf(site.src(n))).toEqual([site.refusal(n)]);
  });

  it.each(rows(["-1.0"]))("refuses %s written as %s, naming it with its sign", (_, n, site) => {
    expect(refusalsOf(site.src(n))).toEqual([site.refusal(n)]);
  });

  it.each(rows(["1", "2"]))("takes %s written as %s, with no point", (_, n, site) => {
    expect(refusalsOf(site.src(n))).toEqual([]);
  });

  it.each(rows(["0"]))("gives %s written as %s what a count of 0 gets there", (_, n, site) => {
    const { zero } = site;
    const expected = zero === "taken" ? [] : zero === "refused" ? [site.refusal(n)] : [zero];
    expect(refusalsOf(site.src(n))).toEqual(expected);
  });

  // Only the motion's own keys are timing: a record inside it holds numbers of its own.
  it("judges a motion duration by the motion's own key, not one a record inside it holds", () => {
    const src =
      withApp(`motion Fade = {duration: 300, keyframes: {from: {opacity: 0}, to: {opacity: 1, duration: 1.0}}}
tile App = box(text("hi")) {motion: "Fade"}`);
    expect(refusalsOf(src).map(({ code, message }) => ({ code, message }))).toEqual([
      {
        code: "E0401",
        message: `motion "Fade": unknown keyframe property "duration" (allowed: opacity, translate-x, translate-y, scale, rotate)`,
      },
    ]);
  });

  // A repeated key keeps its last value, so the number written before it is not what is checked.
  it("judges a motion duration by its last value when the key is repeated", () => {
    const src = motion(`duration: 300, duration: "soon"`);
    expect(refusalsOf(src).map(({ code, message }) => ({ code, message }))).toEqual([
      { code: "E0402", message: SITES["a motion duration"]?.refusal("").message },
      { code: "E0008", message: `motion key "duration" is written more than once` },
    ]);
  });
});

describe("the longest wait a duration takes", () => {
  const PLACES: [string, (duration: string) => string][] = [
    ["a debounce window", (d) => policy(`debounce(${d})`)],
    ["a throttle window", (d) => policy(`throttle(${d})`)],
    ["a linear retry delay", (d) => retry(`linear(2, ${d})`)],
    ["an exponential retry's first delay", (d) => retry(`exponential(2, ${d}, 2.0)`)],
    ["a timer interval", timer],
  ];
  const at = (durations: readonly string[]) =>
    PLACES.flatMap(([where, src]) => durations.map((d) => ({ where, src, d })));

  it.each(at(["2147483647ms", "2147483s", "35791m"]))("$d is taken by $where", ({ src, d }) => {
    expect(refusalsOf(src(d))).toEqual([]);
  });

  it.each(at(["2147483648ms", "2147484s", "35792m"]))("$d is refused in $where, at its number", ({
    src,
    d,
  }) => {
    const [refusal, ...others] = refusalsOf(src(d));
    expect(others).toEqual([]);
    expect(refusal?.code).toBe("parse");
    expect(refusal?.message).toBe(
      `Duration must be at most 2147483647ms, about 24.8 days (got ${d})`,
    );
    expect(refusal?.text.startsWith(d)).toBe(true);
  });
});
