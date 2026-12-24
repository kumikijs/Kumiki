import { type AppShape, type CapabilityProvider, renderToString } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { texts, waitUntil, withMounted } from "./helpers/dom.ts";
import { recordOne, replayEpisode } from "./helpers/episodes.ts";
import { loadSource, writeSource } from "./helpers/load.ts";
import { outcomesOf } from "./helpers/outcomes.ts";

const program = (init: string, tests = ""): string => `slot heard : Text = "nothing"
effect ping cap=storage.write in=Unit out=Result(Unit, Text) map-request={key: "p", value: 1}
reducer go     on=ui.click(Go)       do= emit ping()
reducer ponged on=ping.ok(_, $sent)  do= heard := if $sent == () then "unit" else "something else"
tile Go  = button(text="ping") {id: "go"}
tile App = column(Go, text(heard))
app A
    caps   = [storage.write]
    routes = {"/" -> App, "/404" -> App}
    init   = [${init}]
${tests}`;

const providers = (): Record<string, CapabilityProvider> => ({
  "storage.write": async () => ({ kind: "ok", value: null }),
});

describe("the input of an emit that passes nothing is ()", () => {
  it("on a mount", async () => {
    await withMounted(
      await loadSource(program("ping()")),
      async (root) => {
        await waitUntil(() => !texts(root).includes("nothing"));
        expect(texts(root)).toContain("unit");
      },
      { providers: providers() },
    );
  });

  it("on the server", async () => {
    const { snapshot } = await renderToString(await loadSource(program("ping()")), {
      providers: providers(),
    });
    expect(snapshot.slots).toMatchObject({ heard: "unit" });
  });

  it("in a replay", async () => {
    const load = (): Promise<AppShape> => loadSource(program(""));
    const recorded = await recordOne(load, { do: { click: "#go" } });
    const { finalSlots } = await replayEpisode(load, recorded, { ping: { policy: "from-log" } });
    expect(finalSlots).toMatchObject({ heard: "unit" });
  });

  it("in a reducer-test, mocked or written as the event", async () => {
    const tests = `test mocked =
    reducer-test go
        given  = {event: {type: ui.click, target: Go}, mocks: {ping: ok(())}}
        expect = {slots: {heard: "unit"}, effects: []}
test written =
    reducer-test ponged
        given  = {event: {type: ping.ok, value: (), key: ()}}
        expect = {slots: {heard: "unit"}, effects: []}
`;
    expect(await outcomesOf(writeSource("unit-input", program("", tests)))).toEqual([
      ["mocked", true, ""],
      ["written", true, ""],
    ]);
  });
});
