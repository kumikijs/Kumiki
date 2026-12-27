import { compile } from "@kumikijs/compiler";
import { parseEpisodeLogText } from "@kumikijs/compiler/node";
import type { TestResult } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { compileOrFail, importModule, LOADABLE } from "./helpers/module.ts";

describe("parseEpisodeLogText", () => {
  it("returns [] for an empty / whitespace-only file", () => {
    expect(parseEpisodeLogText("")).toEqual([]);
    expect(parseEpisodeLogText("   \n  \r\n  ")).toEqual([]);
  });

  it("parses JSONL (one Episode per line) and skips blank lines", () => {
    const raw = `{"id":"ep_0001","trigger":{"kind":"ui.click","ts":1},"steps":[],"status":"completed"}

{"id":"ep_0002","trigger":{"kind":"ui.click","ts":2},"steps":[],"status":"completed"}
`;
    const parsed = parseEpisodeLogText(raw);
    expect(parsed).toHaveLength(2);
    expect((parsed[0] as { id: string }).id).toBe("ep_0001");
    expect((parsed[1] as { id: string }).id).toBe("ep_0002");
  });

  it("parses a JSON array root", () => {
    const parsed = parseEpisodeLogText(
      '[{"id":"ep_a","trigger":{"kind":"init","ts":0},"steps":[],"status":"completed"}]',
    );
    expect(parsed).toHaveLength(1);
    expect((parsed[0] as { id: string }).id).toBe("ep_a");
  });

  it("propagates malformed JSON with the offending line number", () => {
    // Line 1 = the bad token.
    expect(() => parseEpisodeLogText("{not json}")).toThrow(/at line 1/);
    // Line 3 = the bad token after a good line + a blank line.
    const mixed = `{"id":"ok","trigger":{"kind":"init","ts":0},"steps":[],"status":"completed"}

{still bad}`;
    expect(() => parseEpisodeLogText(mixed)).toThrow(/at line 3/);
  });

  it("still parses minimal panic steps (no stack / cause / category)", () => {
    const raw =
      '{"id":"ep_old","trigger":{"kind":"ui.click","ts":1},"steps":[{"kind":"panic","message":"boom","location":"reducer \\"x\\"","ts":2}],"status":"panic"}';
    const parsed = parseEpisodeLogText(raw);
    expect(parsed).toHaveLength(1);
    const step = (parsed[0] as { steps: Array<{ kind: string; message?: string }> }).steps[0]!;
    expect(step.kind).toBe("panic");
    expect(step.message).toBe("boom");
    // No stack / cause / category fields — reader must not synthesise them.
    expect(step).not.toHaveProperty("stack");
    expect(step).not.toHaveProperty("cause");
    expect(step).not.toHaveProperty("category");
  });
});

describe("an episode-test's log, read at build time", () => {
  const src = `slot count : Int = 0
reducer inc on=ui.click(B) do= count := count + 1
tile B = button(text="+", onClick=inc)
tile App = column(B)
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
test replay =
    episode-test
        load   = "log.jsonl"
        mocks  = {}
        expect = {no-panics: true}`;
  const build = (log: string) =>
    compile(src, {
      runtimeSpecifier: "./runtime.js",
      includeTests: true,
      readEpisodeLog: () => log,
    });

  it("inlines the parsed episodes into the generated test", () => {
    const r = build('{"id":"ep_0001","steps":[]}');
    expect(r.kind === "ok" && r.js).toContain("ep_0001");
  });

  it("emits a failing test, not an empty replay, when no reader is given", () => {
    const r = compile(src, { runtimeSpecifier: "./runtime.js", includeTests: true });
    if (r.kind !== "ok") throw new Error("expected the source to compile");
    expect(r.js).not.toContain("runEpisodeTest");
    expect(r.js).toContain('"pass":false');
    expect(r.js).toContain('"expected":"the episodes in \\"log.jsonl\\""');
  });

  it("reads the log the way the CLI does, naming the line that is not JSON", () => {
    expect(() => build('{"id":"ep_0001"}\n{nope')).toThrow(/episode log: invalid JSON at line 2/);
  });
});

describe("a key named __proto__ in a value the episode log recorded", () => {
  /** `Put` writes `key` into `m`; `Load`'s result, which a `from-log` mock hands back, goes there too. */
  const program = (key: string, expectClause: string) => `slot m : Map(Text, Int) = {}
effect load cap=storage.read in=Unit out=Result(Option(Map(Text, Int)), Text)
    map-request={key: "m", decode: Decoder.Json(Map(Text, Int))}
reducer put on=ui.click(Put) do= m := m.insert(${JSON.stringify(key)}, 1)
reducer ask on=ui.click(Load) do= emit load()
reducer got on=load.ok($o, _) do= m := $o.get-or({})
tile Put = button(text="Put")
tile Load = button(text="Load")
tile App = column(Put, Load, text(m.show))
app A caps=[storage.read] routes={"/" -> App, "/404" -> App} init=[]
test replay =
    episode-test
        load   = "log.jsonl"
        mocks  = {load: from-log}
        expect = ${expectClause}`;

  const click = (target: string) => ({ kind: "ui.click", target, ts: 1 });

  /** The one episode the test replays, whose recorded value `{key: 1}` is `m` afterwards. */
  const episodes = {
    "the slot value from-log expects": (after: object) => ({
      id: "ep_put",
      trigger: click("Put"),
      steps: [{ kind: "reducer", name: "put", "slot-diffs": [{ name: "m", before: {}, after }] }],
      status: "completed",
    }),
    "the effect result a from-log mock hands back": (after: object) => ({
      id: "ep_load",
      trigger: click("Load"),
      steps: [
        { kind: "reducer", name: "ask", "slot-diffs": [], emits: ["load"] },
        { kind: "effect-start", name: "load" },
        { kind: "effect-end", name: "load", result: "ok", value: { _tag: "Some", _0: after } },
        { kind: "reducer", name: "got", "slot-diffs": [{ name: "m", before: {}, after }] },
      ],
      status: "completed",
    }),
    "the effect result an effect.ok trigger carries": (after: object) => ({
      id: "ep_got",
      trigger: { kind: "effect.ok", target: "load", payload: { $1: { _tag: "Some", _0: after } } },
      steps: [{ kind: "reducer", name: "got", "slot-diffs": [{ name: "m", before: {}, after }] }],
      status: "completed",
    }),
    "the value a bound control wrote": (after: object) => ({
      id: "ep_bind",
      trigger: { kind: "ui.input", target: "m", ts: 1 },
      steps: [
        { kind: "bind", slot: "m", value: after, "slot-diffs": [{ name: "m", before: {}, after }] },
      ],
      status: "completed",
    }),
  };
  type Path = keyof typeof episodes;

  async function run(path: Path, key: string, expectClause: string) {
    const js = compileOrFail(program(key, expectClause), {
      ...LOADABLE,
      includeTests: true,
      readEpisodeLog: () => JSON.stringify(episodes[path]({ [key]: 1 })),
    });
    const mod = await importModule<{ default: { _tests: { run: () => TestResult }[] } }>(
      js,
      "episode-proto",
    );
    return mod.default._tests[0]?.run();
  }

  // `from-log` takes the expected `m` from the log's slot diff. A record takes it from the test,
  // so there only the recorded value replay writes into `m` can lose the key: under `from-log`
  // both sides would lose it, and `{}` equals `{}`.
  it.each<[Path, string, string]>([
    ["the slot value from-log expects", "__proto__", "from-log"],
    ["the slot value from-log expects", "k", "from-log"],
    ["the effect result a from-log mock hands back", "__proto__", `{m: {"__proto__": 1}}`],
    ["the effect result a from-log mock hands back", "k", `{m: {"k": 1}}`],
    ["the effect result an effect.ok trigger carries", "__proto__", `{m: {"__proto__": 1}}`],
    ["the effect result an effect.ok trigger carries", "k", `{m: {"k": 1}}`],
    ["the value a bound control wrote", "__proto__", `{m: {"__proto__": 1}}`],
    ["the value a bound control wrote", "k", `{m: {"k": 1}}`],
  ])("keeps it in %s (key %j)", async (path, key, slots) => {
    const result = await run(path, key, `{slots-equal: ${slots}, no-panics: true}`);
    expect(result).toMatchObject({ name: "replay", pass: true });
  });
});
