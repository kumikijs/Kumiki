import { writeFileSync } from "node:fs";
import { runScenarioSource, runTests, smokeSource } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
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
