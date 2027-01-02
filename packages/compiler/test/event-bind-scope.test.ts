import { describe, expect, it } from "vitest";
import { codesOf, pointedErrorsOf } from "./helpers/diagnostics.ts";

type Parts = { on: string; body: string; tiles?: string; defs?: string };

/** A program whose reducer `subject` runs `body` on `on`, with `tiles` rendered beside a button `B`. */
const program = ({ on, body, tiles = "", defs = "" }: Parts): string => `slot n : Int = 0
slot t : Text = ""
effect ping cap=log.write in=Unit out=Result(Unit, Text) map-request={level: "info", message: "m"}
${defs}
reducer subject on=${on} do= ${body}
tile B = button(text="b") {id: "b", variant: "v"}
tile App = column(B, text(n.show), text(t)${tiles && `, ${tiles}`})
app A
    caps   = [log.write, notification.show, nav.push]
    routes = {"/" -> App, "/items/:id" -> App, "/404" -> App}
    init   = []
`;

const READS = { $el: "t := $el.id", $event: "t := $event.variant" } as const;
type Bind = keyof typeof READS;

const CARRIED = {
  $el: "the props of the tile a ui event fired on",
  $event: "the payload of a ui event, an app.error or a route.error",
};

const noneFrom = (name: Bind, trigger: string, remedy = "Read a slot instead") => [
  {
    code: "E0245",
    message:
      `"${name}" is ${CARRIED[name]}, and \`${trigger}\` carries none, ` +
      `so every field off it reads undefined. ${remedy}`,
    text: expect.stringMatching(new RegExp(`^\\${name}\\.`)),
  },
];

describe("$el and $event in a reducer whose trigger carries none", () => {
  it.each<[string, readonly Bind[], string?]>([
    ["app.start", ["$el", "$event"]],
    ["app.stop", ["$el", "$event"]],
    ["timer(50ms)", ["$el", "$event"], "timer"],
    ["tile.mount(B)", ["$el", "$event"]],
    ["tile.unmount(B)", ["$el", "$event"]],
    ['route.enter("/")', ["$el", "$event"]],
    ['route.leave("/")', ["$el", "$event"]],
    ["app.error", ["$el"]],
    ['route.error("/")', ["$el"]],
  ])("is E0245 at the read, on %s", (on, names, trigger = on) => {
    for (const name of names) {
      expect(pointedErrorsOf(program({ on, body: READS[name] }))).toEqual(noneFrom(name, trigger));
    }
  });

  it.each<[string, string, string]>([
    ["ping.ok(_, _)", "ping.ok", "on=ping.ok($value, $input)"],
    ["ping.err(_, _)", "ping.err", "on=ping.err($error, $input)"],
  ])("names the binds that hold what %s hands over", (on, trigger, binds) => {
    expect(pointedErrorsOf(program({ on, body: READS.$event }))).toEqual(
      noneFrom("$event", trigger, `Name what the effect hands over in the trigger: ${binds}`),
    );
  });

  it("reports each read, in a nested body and in an index too", () => {
    const body = `if $event.ok then t := $el.name else { () }
        for x in [1] { n := x + $el.count }`;
    expect(codesOf(program({ on: "app.start", body }))).toEqual(["E0245", "E0245", "E0245"]);
  });

  it("leaves a name the body declares alone", () => {
    const body = `let $el = "x"
        t := $el + (let $event = "y" in $event)`;
    expect(codesOf(program({ on: "app.start", body }))).toEqual([]);
  });
});

describe("the triggers that carry them", () => {
  it.each<[string, string]>([
    ["ui.click(B)", READS.$el],
    ["ui.click(B)", READS.$event],
    ["app.error", "t := $event.message"],
    ['route.error("/")', "t := $event.pattern + $route.path"],
  ])("%s takes `%s`", (on, body) => {
    expect(codesOf(program({ on, body }))).toEqual([]);
  });
});

describe("a reducer something else calls too is held to every caller", () => {
  const without = (caller: string) =>
    expect.stringContaining(`${caller} calls this reducer without one`);

  it("a tile's handler prop does not make up for the trigger", () => {
    const src = program({
      on: "app.start",
      body: READS.$el,
      tiles: 'button(text="again", onClick=subject) {id: "again"}',
    });
    expect(codesOf(src)).toEqual(["E0245"]);
  });

  it.each<Bind>(["$el", "$event"])("a confirm that names it hands over no %s", (name) => {
    const src = program({
      on: "ui.click(B)",
      body: READS[name],
      defs: `reducer ask on=ui.submit(F) do= emit confirm(if n > 0 then {title: "?", onYes: subject, onNo: no} else {title: "!", onYes: no, onNo: no})
reducer no on=ui.click(B) do= n := 0
tile F = form(button(text="f", type="submit"))`,
      tiles: "F",
    });
    expect(pointedErrorsOf(src)).toEqual([
      expect.objectContaining({
        code: "E0245",
        message: without("a `confirm` that names it"),
      }),
    ]);
  });

  it("a link that prefetches it hands over a $route alone", () => {
    const src = program({
      on: "ui.click(B)",
      body: "t := $route.path + $el.id",
      tiles: 'link("7", to="/items/7", prefetch=subject, prefetch-args={"id": "7"})',
    });
    expect(pointedErrorsOf(src)).toEqual([
      expect.objectContaining({ code: "E0245", message: without("a link's `prefetch`") }),
    ]);
  });

  const CALLERS: [string, Partial<Parts>][] = [
    ["a tile's handler prop", { tiles: 'button(text="again", onClick=subject)' }],
    [
      "a `confirm` that names it",
      {
        defs: `reducer ask on=ui.click(B) do= emit confirm({title: "?", onYes: subject, onNo: subject})`,
      },
    ],
  ];

  it.each(
    CALLERS.flatMap(([caller, parts]) =>
      ['route.enter("/")', "ui.click(B)"].map((on) => ({ caller, parts, on })),
    ),
  )("$caller calls a prefetched reducer on $on without a $$route, and it needs another", (row) => {
    const { caller, parts, on } = row;
    const ahead = 'link("7", to="/items/7", prefetch=subject, prefetch-args={"id": "7"})';
    const src = program({
      on,
      body: "t := $route.path",
      ...parts,
      tiles: [ahead, ...(parts.tiles ? [parts.tiles] : [])].join(", "),
    });
    expect(pointedErrorsOf(src)).toEqual([
      expect.objectContaining({
        code: "E0119",
        message: expect.stringMatching(
          new RegExp(`${caller} calls this reducer without one.*Name a reducer of its own there`),
        ),
      }),
    ]);
  });

  it.each(
    CALLERS,
  )("%s calls a route reducer without a $route, and the slot holds it", (caller, parts) => {
    const src = program({ on: 'route.enter("/")', body: "t := $route.path", ...parts });
    expect(pointedErrorsOf(src)).toEqual([
      {
        code: "E0119",
        message: expect.stringMatching(
          new RegExp(`${caller} calls this reducer without one.*Read the "route" slot instead`),
        ),
        text: expect.stringMatching(/^\$route\.path/),
      },
    ]);
  });
});
