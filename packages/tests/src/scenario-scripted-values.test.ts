import { runScenarioSource } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";

const SOURCE = `type Item = {id: Int, name: Text}
type Failure = {why: Text}
slot items : List(Item) = []
effect load cap=http.get in=Unit out=Result(List(Item), HttpError)
    map-request={url: "/api/items", decode: Decoder.Json(List(Item))}
effect ring cap=bell.ring in=Unit out=Result(Unit, Failure)
effect ask cap=http.get in=Unit out=Stream(Item, HttpError)
    map-request={url: "/api/ask", decode: Decoder.Json(Item)}
reducer go on=ui.click(Load) do= { emit load(); emit ring(); emit ask() }
reducer ok on=load.ok($xs, _) do= items := $xs
reducer no on=load.err(_, _) do= ()
reducer rang on=ring.ok(_, _) do= ()
reducer unrung on=ring.err(_, _) do= ()
reducer part on=ask.item($x, _) do= items := items.push($x)
reducer asked on=ask.ok(_, _) do= ()
reducer unasked on=ask.err(_, _) do= ()
tile Load = button(text="load")
tile Home = page(Load, for i in items text(i.name))
app A
    caps   = [http.get, bell.ring]
    routes = {"/" -> Home}
    init   = []
`;

const run = (scenario: object) =>
  runScenarioSource(
    SOURCE,
    { steps: [{ do: { clickText: "load" }, expect: { noErrors: true } }], ...scenario },
    ["bell.ring"],
  );

const ok = (value: unknown) => ({ outcome: "ok" as const, value });
const err = (value: unknown) => ({ outcome: "err" as const, value });

describe("a scripted result that the out= of its effect declares no such value of", () => {
  it.each<[string, object, string]>([
    [
      "a field of another type",
      { load: [ok([{ id: "1", name: "a" }])] },
      'effects.load[0].value does not fit the out= of "load": expected Int at [0].id',
    ],
    [
      "a field that is not there, in a later result",
      { load: [ok([]), ok([{ id: 1, nam: "a" }])] },
      'effects.load[1].value does not fit the out= of "load": missing at [0].name',
    ],
    [
      "another value altogether",
      { load: [ok("nope")] },
      'effects.load[0].value does not fit the out= of "load": expected List(Item)',
    ],
    [
      "no value",
      { load: [{ outcome: "ok" }] },
      'effects.load[0].value does not fit the out= of "load": expected List(Item)',
    ],
    [
      "an error of the program's own",
      { ring: [err({ message: "no" })] },
      'effects.ring[0].value does not fit the out= of "ring": missing at .why',
    ],
    [
      "an item of a stream",
      { ask: [{ items: [{ value: { id: 1, name: "a" } }, { value: { id: 1 } }] }] },
      'effects.ask[0].items[1].value does not fit the out= of "ask": missing at .name',
    ],
  ])("is refused before the app is mounted: %s", async (_, effects, line) => {
    const { ok, steps } = await run({ effects });
    expect(ok).toBe(false);
    expect(steps.map((s) => [s.label, s.failures])).toEqual([["scenario document", [line]]]);
  });

  it("takes what its out= says, and an HttpError without what it can do without", async () => {
    const effects = {
      load: [err({ status: 503, message: "busy" })],
      ring: [{ outcome: "ok" as const }],
      ask: [{ items: [{ value: { id: 7, name: "g", more: true } }], outcome: "ok" as const }],
    };
    const { ok, steps } = await run({ effects });
    expect(ok).toBe(true);
    expect(steps[0]?.state).toEqual({ items: [{ id: 7, name: "g" }] });
  });

  it("is not looked for in `defaultEffect`, which stands for effects of several types", async () => {
    expect((await run({ defaultEffect: ok([]) })).ok).toBe(true);
  });
});
