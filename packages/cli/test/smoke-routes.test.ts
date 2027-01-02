import { smokeFile, smokeLines } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { runCli, spawns } from "./helpers/cli.ts";
import { seed } from "./helpers/files.ts";

/** `/two` panics as it is drawn, and so does `/items/:id` for an id that is not there. */
const PAGES = `slot xs : List(Int) = []
slot names : Map(Text, Text) = {"1": "one"}
tile Home = page(text("home"))
tile Two  = page(text(xs[0].show))
tile One  = page(text(names[route.params.get-or("id", "-")]))
app A
    caps   = []
    routes = {"/" -> Home, "/two" -> Two, "/items/:id" -> One}
    init   = []
`;

const firstLines = (lines: string[]): string[] => lines.map((l) => l.split("\n")[0] ?? "");
const said = async (source: string, paths: string[] = []): Promise<string[]> =>
  firstLines(smokeLines(await smokeFile(seed(source), [], { paths }), { pathOption: "--path" }));

describe("smoke of an app with several routes", () => {
  it("opens each route that takes no parameter, and names the others", async () => {
    expect(await said(PAGES)).toEqual([
      "runtime smoke failed (mounted=true, rendered=true, interactions=0, routes=2 of 3):",
      "  [mount] /two: [kumiki] panic in render: Index 0 is out of range for a List of length 0",
      "  not visited: /items/:id — give a path of each with --path",
    ]);
  });

  it("opens a route with a parameter at each path given", async () => {
    const run = await smokeFile(seed(PAGES), [], { paths: ["/items/1", "/items/9?tab=a"] });
    expect(run.routes).toEqual({ visited: ["/", "/two", "/items/:id"], notVisited: [] });
    expect(run.issues.map(({ opened, message }) => [opened, message.split("\n")[0]])).toEqual([
      ["/two", "[kumiki] panic in render: Index 0 is out of range for a List of length 0"],
      ["/items/9?tab=a", '[kumiki] panic in render: Key "9" is not in {"1":"one"}'],
    ]);
  });

  it("opens each on a page of its own, with nothing left of the one before", async () => {
    const run = await smokeFile(
      seed(`slot n : Int = 0
effect save cap=storage.write in=Int out=Result(Unit, Text)
    map-request={key: "n", value: $1}
effect load cap=storage.read in=Unit out=Result(Option(Int), Text)
    map-request={key: "n", decode: Decoder.Json(Int)}
reducer bump  on=ui.click(Bump) do= { n := n + 1; emit save(n) }
reducer look  on=route.enter("/two") do= { n := if n > 0 then panic("a slot is left") else n; emit load() }
reducer kept  on=load.ok($v, _) do= n := if $v.is-some then panic("storage is left") else n
reducer saved on=save.ok(_, _) do= n := n
reducer notSaved  on=save.err(_, _) do= panic("not saved")
reducer notLoaded on=load.err(_, _) do= panic("not loaded")
tile Bump = button(text="bump")
tile Home = page(Bump)
tile Two  = page(text("two"))
app A
    caps   = [storage.read, storage.write]
    routes = {"/" -> Home, "/two" -> Two}
    init   = []
`),
    );
    expect(run.issues).toEqual([]);
    expect(run).toMatchObject({ ok: true, interactions: 1, routes: { visited: ["/", "/two"] } });
  });

  it("says once what goes wrong on every page", async () => {
    const source = `reducer stop on=ui.click(Stop) do= panic("no")
tile Stop = button(text="stop")
tile Home = page(Stop)
tile Two  = page(Stop, text("two"))
app A
    caps   = []
    routes = {"/" -> Home, "/two" -> Two}
    init   = []
`;
    expect(await said(source)).toEqual([
      "runtime smoke failed (mounted=true, rendered=true, interactions=2, routes=2 of 2):",
      '  [interaction] /: [kumiki] panic in reducer "stop": no (on click button[0] ("stop")) (and on 1 more route(s))',
    ]);
  });

  it("says where the app was opened when it breaks on another page", async () => {
    const source = `reducer go on=ui.click(Go) do= emit navigate({path: "/items/3"})
reducer look on=route.enter("/items/:id") do= panic("no")
tile Go   = button(text="go")
tile Home = page(Go)
tile One  = page(text("one"))
app A
    caps   = [nav.push]
    routes = {"/" -> Home, "/items/:id" -> One}
    init   = []
`;
    expect(await said(source)).toContain(
      '  [interaction] /items/3, opened at /: [kumiki] panic in reducer "look": no (on click button[0] ("go"))',
    );
  });

  it("starts an app whose every route takes a parameter", async () => {
    const source = (init: string): string => `slot xs : List(Int) = []
slot x  : Int = 0
reducer start on=app.start do= x := ${init}
tile One = page(text("one"))
app A
    caps   = []
    routes = {"/:id" -> One}
    init   = []
`;
    expect(await said(source("1"))).toEqual([
      "ok — mounted, rendered, 0 interaction(s) on 0 of 1 route(s), no runtime errors",
      "  not visited: /:id — give a path of each with --path",
    ]);
    expect((await smokeFile(seed(source("xs[0]")))).ok).toBe(false);
  });

  it("is what `kumiki smoke --path` does, which refuses a path of no route", spawns(2), () => {
    const file = seed(PAGES);
    expect(runCli(["smoke", file, "--path", "/items/1"])).toMatchObject({ code: 1, stdout: "" });
    expect(runCli(["smoke", file, "--path", "/nope"])).toMatchObject({
      code: 2,
      stdout: "",
      stderr: 'invalid --path: no route of the app is at "/nope" (/, /two, /items/:id)\n',
    });
  });
});
