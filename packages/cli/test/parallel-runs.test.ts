import { readFileSync, writeFileSync } from "node:fs";
import { runFixFromTest, runScenarioSource, runTests, smokeSource } from "@kumikijs/cli";
import { describe, expect, it, vi } from "vitest";
import { runTestsSource } from "../src/smoke.ts";
import { APP_A, seed } from "./helpers/files.ts";

const counting = (slot: string): string => `slot ${slot} : Int = 0
reducer inc on=ui.click(B) do= ${slot} := ${slot} + 1
tile B = button(text="up", onClick=inc)
tile App = column(B, text(${slot}.show))
${APP_A}`;

const tested = (slot: string): string => `${counting(slot)}
test ${slot}-counts =
    reducer-test inc
        given  = {slots: {${slot}: 1}, event: {type: ui.click, target: B}}
        expect = {slots: {${slot}: 2}}
`;

/** Its test passes when `shown` is `hello`; the repair of any other text is to write `hello`. */
const greeting = (shown: string): string => `tile Greeting = text("${shown}")
tile App = column(Greeting)
${APP_A}
test greets =
    tile-test Greeting
        given  = {slots: {}}
        expect = text("hello")
`;

/** Panics when the word it fetches is not `own`. */
const fetching = (own: string): string => `slot word : Text = "none"
effect load cap=http.get in=Unit out=Result(Text, HttpError)
            map-request={url: "/word", decode: Decoder.Json(Text)}
reducer ask on=ui.click(Load) do= emit load()
reducer got on=load.ok($w, _) do=
  word := $w
  if $w != "${own}" then panic("fetched " + $w)
tile Load = button(text="load", onClick=ask)
tile App = column(Load, text(word))
app A
    caps   = [http.get]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

/** Stores `own`, then panics when the word it reads back is another. */
const storing = (own: string): string => `slot word : Text = "none"
effect save cap=storage.write in=Text out=Result(Unit, Text)
            map-request={key: "word", value: $1}
effect load cap=storage.read in=Unit out=Result(Option(Text), Text)
            map-request={key: "word", decode: Decoder.Json(Text)}
reducer keep on=ui.click(Save) do= emit save("${own}")
reducer ask on=ui.click(Load) do= emit load()
reducer got on=load.ok($w, _) do=
  word := $w.get-or("nothing")
  if $w.get-or("nothing") != "${own}" then panic("read back " + $w.get-or("nothing"))
tile Save = button(text="save", onClick=keep)
tile Load = button(text="load", onClick=ask)
tile App = column(Save, Load, text(word))
app A
    caps   = [storage.read, storage.write]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

describe("runs started at once in one process", () => {
  it("each run their own program's tests", async () => {
    const files = ["alpha", "beta", "gamma"].map((slot) => seed(tested(slot)));
    const reports = await Promise.all(files.map((file) => runTests(file, undefined)));
    expect(reports.map((r) => r.results.map((t) => [t.name, t.pass]))).toEqual([
      [["alpha-counts", true]],
      [["beta-counts", true]],
      [["gamma-counts", true]],
    ]);
  });

  it("each count their own program's coverage", async () => {
    const files = [seed(tested("alpha")), seed(counting("beta"))];
    const reports = await Promise.all(
      files.map((file) => runTests(file, undefined, [], { coverage: true })),
    );
    expect(reports.map((r) => r.coverage?.reducers.used)).toEqual([["inc"], []]);
  });

  it("each mount their own program", async () => {
    const steps = [{ do: { clickText: "up" } }];
    const reports = await Promise.all(
      ["alpha", "beta"].map((slot) => {
        const source = counting(slot);
        return runScenarioSource(source, { steps }, [], { sourcePath: seed(source) });
      }),
    );
    expect(reports.map((r) => r.steps[0]?.state)).toEqual([{ alpha: 1 }, { beta: 1 }]);
  });

  it("each read back what they stored themselves", async () => {
    const reports = await Promise.all(["one", "two"].map((word) => smokeSource(storing(word))));
    expect(reports.map((r) => [r.interactions, r.issues])).toEqual([
      [2, []],
      [2, []],
    ]);
  });

  it("each answer their requests from the fixture beside their own source", async () => {
    const reports = await Promise.all(
      ["one", "two"].map((word) => {
        const sourcePath = seed(fetching(word));
        const fixture = sourcePath.replace(/\.kumiki$/, ".http.json");
        writeFileSync(fixture, JSON.stringify({ "GET /word": { json: word } }));
        return smokeSource(fetching(word), [], { sourcePath });
      }),
    );
    expect(reports.map((r) => [r.interactions, r.issues])).toEqual([
      [1, []],
      [1, []],
    ]);
  });

  it("go on after one that does not compile", async () => {
    const [broken, fine] = await Promise.allSettled([
      runTestsSource("slot n : Nowhere = 0\n"),
      runTestsSource(tested("alpha")),
    ]);
    expect(broken.status).toBe("rejected");
    expect(fine).toMatchObject({ status: "fulfilled", value: [{ name: "alpha-counts" }] });
  });
});

describe("a run given up", () => {
  const REASON = new Error("given up");
  const MINUTE = 60_000;

  /** A scenario that is in its minute of waiting, and the way to give it up. */
  async function waiting(): Promise<{ run: Promise<unknown>; giveUp: () => void }> {
    const abort = new AbortController();
    const steps = [{ do: { clickText: "up" } }, { do: { wait: MINUTE } }];
    const run = runScenarioSource(counting("held"), { steps }, [], { signal: abort.signal });
    await vi.waitFor(() => expect(document.body.textContent).toBe("up1"));
    return { run, giveUp: () => abort.abort(REASON) };
  }

  it("while it waits in a scenario lets the next one go on", async () => {
    const { run, giveUp } = await waiting();
    const next = runTests(seed(tested("alpha")), undefined);
    giveUp();
    await expect(run).rejects.toBe(REASON);
    expect(await next).toMatchObject({ passed: 1, failed: 0 });
  });

  it("while it settles in a smoke lets the next one go on", async () => {
    const abort = new AbortController();
    const run = smokeSource(counting("held"), [], { settleMs: MINUTE, signal: abort.signal });
    await vi.waitFor(() => expect(document.body.textContent).toBe("up0"));
    const next = runTests(seed(tested("alpha")), undefined);
    abort.abort(REASON);
    await expect(run).rejects.toBe(REASON);
    expect(await next).toMatchObject({ passed: 1, failed: 0 });
  });

  it.each<[string, (signal: AbortSignal) => Promise<unknown>]>([
    ["runTests", (signal) => runTests(seed(tested("alpha")), undefined, [], { signal })],
    ["smokeSource", (signal) => smokeSource(counting("alpha"), [], { signal })],
    ["runScenarioSource", (signal) => runScenarioSource("", { steps: [] }, [], { signal })],
    [
      "runFixFromTest",
      (signal) => runFixFromTest(seed(tested("alpha")), "t", true, [], { signal }),
    ],
  ])("before its turn is left out: %s", async (_, start) => {
    const { run, giveUp } = await waiting();
    const abort = new AbortController();
    const queued = start(abort.signal);
    abort.abort(REASON);
    giveUp();
    await expect(run).rejects.toBe(REASON);
    await expect(queued).rejects.toBe(REASON);
  });

  it("before its turn writes no repair, though one that is not given up does", async () => {
    const { run, giveUp } = await waiting();
    const [left, kept] = [seed(greeting("hullo")), seed(greeting("hullo"))];
    const abort = new AbortController();
    const repairs = [
      runFixFromTest(left, "greets", true, [], { signal: abort.signal }),
      runFixFromTest(kept, "greets", true),
    ];
    abort.abort(REASON);
    giveUp();
    await Promise.allSettled([run, ...repairs]);
    expect(readFileSync(left, "utf8")).toBe(greeting("hullo"));
    expect(readFileSync(kept, "utf8")).toBe(greeting("hello"));
  });
});

describe("a repair that waited for its turn", () => {
  it("starts from the file as it is by then", async () => {
    const file = seed(greeting("hullo"));
    const before = smokeSource(counting("alpha"));
    const repair = runFixFromTest(file, "greets", false);
    writeFileSync(file, greeting("hello"));
    await before;
    expect(await repair).toMatchObject({ status: "already-pass" });
  });
});
