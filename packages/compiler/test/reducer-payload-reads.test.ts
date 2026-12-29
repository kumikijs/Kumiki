import { describe, expect, it } from "vitest";
import { loadReducer } from "./helpers/module.ts";
import { withApp } from "./helpers/programs.ts";

/** The fields the reducer `r`, on `event` and running `body`, reads off the payload it is run with. */
async function payloadReads(event: string, body: string): Promise<string[]> {
  const reducer = await loadReducer(
    withApp(`slot seen : Text = ""
reducer r on=${event} do= ${body}
tile I = input(value=seen) {tag: "t"}
tile App = column(I)`),
    "r",
  );
  const read = new Set<string>();
  const payload = new Proxy(
    { $el: { tag: "el" }, $event: { value: "event" }, $route: { path: "/route" } },
    {
      get(target, key, receiver) {
        if (typeof key === "string") read.add(key);
        return Reflect.get(target, key, receiver);
      },
    },
  );
  reducer.apply({}, payload);
  return [...read].sort();
}

describe("what a reducer reads off the payload it is run with", () => {
  it.each<[string, string, string, string[]]>([
    ["nothing, when its body names none of it", "ui.input(I)", 'seen := "x"', []],
    ["the tile's props, for `$el`", "ui.input(I)", "seen := $el.tag", ["$el"]],
    ["the event, for `$event`", "ui.input(I)", "seen := $event.value", ["$event"]],
    ["the route, for `$route`", 'route.enter("/")', "seen := $route.path", ["$route"]],
    [
      "each of them a nested body names",
      "ui.input(I)",
      'if $event.value == "x" then seen := $el.tag',
      ["$el", "$event"],
    ],
  ])("is %s", async (_, event, body, fields) => {
    expect(await payloadReads(event, body)).toEqual(fields);
  });

  it("gives `$el` and `$event` their values as it did when every reducer read them", async () => {
    const reducer = await loadReducer(
      withApp(`slot seen : Text = ""
reducer r on=ui.input(I) do= seen := $el.tag + $event.value
tile I = input(value=seen) {tag: "t"}
tile App = column(I)`),
      "r",
    );
    const run = (payload: Record<string, unknown>): unknown =>
      reducer.apply({}, payload).slots.seen;
    expect(run({ $el: { tag: "a" }, $event: { value: "b" } })).toBe("ab");
    // A payload with no `$event` is itself the event, as an effect's result is.
    expect(run({ $el: { tag: "a" }, value: "c" })).toBe("ac");
  });
});
