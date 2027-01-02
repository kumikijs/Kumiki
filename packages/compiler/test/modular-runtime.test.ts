import { readFileSync } from "node:fs";
import { compile } from "@kumikijs/compiler";
import { app } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { compileOrFail } from "./helpers/module.ts";
import { withApp } from "./helpers/programs.ts";

const COUNTER_PATH = app("01-counter");

const COUNTER = readFileSync(COUNTER_PATH, "utf8");

const ROUTED = `
slot n : Int = 0
tile Home = column(link(to="/about", text="go"))
tile About = column(text("about"))
app A caps=[nav.push] routes={"/" -> Home, "/about" -> About, "/404" -> Home} init=[]
`;

const STORED = `
slot v : Text = ""
effect save cap=storage.write in={key: Text, value: Text} out=Unit
reducer go on=ui.click(B) do= emit save({key: "k", value: v})
tile B = button(text="save")
tile App = column(B)
app A caps=[storage.write] routes={"/" -> App, "/404" -> App} init=[]
`;

const SESSIONED = `
slot v : Text = ""
effect save cap=session.write in={key: Text, value: Text} out=Unit
reducer go on=ui.click(B) do= emit save({key: "k", value: v})
tile B = button(text="save")
tile App = column(B)
app A caps=[session.write] routes={"/" -> App, "/404" -> App} init=[]
`;

function modular(src: string, options: { includeTests?: boolean; exportApp?: boolean } = {}) {
  const result = compile(src, {
    runtimeSpecifier: "unused",
    runtimeModulesDir: "./runtime",
    ...options,
  });
  expect(result.kind).toBe("ok");
  if (result.kind !== "ok") throw new Error("compile failed");
  return result;
}

describe("modular runtime emission", () => {
  it("counter imports only core + stdlib + the tiles it renders", () => {
    const r = modular(COUNTER);
    expect(r.js).toContain('import { mountCore, reportRejectedBatch } from "./runtime/core.js"');
    expect(r.js).toContain('import * as _s from "./runtime/stdlib.js"');
    expect(r.js).toContain('from "./runtime/tiles-layout.js"');
    expect(r.js).toContain('from "./runtime/tiles-text-heading.js"');
    expect(r.js).toContain('from "./runtime/tiles-input-button.js"');
    for (const unused of ["tiles-text-link", "tiles-text-icon", "tiles-input-select"]) {
      expect(r.js, `${unused} should not ship`).not.toContain(unused);
    }
    // counter neither routes nor uses effects/collections/overlays — none ship
    expect(r.js).not.toContain("router.js");
    expect(r.js).not.toContain("effects-");
    expect(r.js).not.toContain("tiles-collection.js");
    expect(r.js).not.toContain("tiles-overlay.js");
    expect(r.js).not.toContain("testkit.js");
    expect(r.runtimeModules).toEqual([
      "core",
      "stdlib",
      "tiles-layout",
      "tiles-input-button",
      "tiles-text-heading",
      "tiles-input-shared",
    ]);
    expect(r.js).toMatch(/mountCore\(App, document\.getElementById\("root"\), \{ tiles: _tiles/);
  });

  it("assembles the patcher registry alongside the renderers", () => {
    const r = modular(COUNTER);
    expect(r.js).toContain(
      'import { layoutTiles, layoutPatchers } from "./runtime/tiles-layout.js"',
    );
    expect(r.js).toContain(
      'import { headingTile, headingPatcher } from "./runtime/tiles-text-heading.js"',
    );
    // A whole family spreads in; a per-tile module lands under its own kind.
    expect(r.js).toContain(
      "const _patchers = { ...layoutPatchers, button: buttonPatcher, heading: headingPatcher };",
    );
    expect(r.js).toContain("tilePatchers: _patchers");
  });

  const N = "slot n : Int = 0\n";
  const bump = (event: string) => `${N}reducer bump on=${event} do= n := n + 1\n`;
  const root = "tile App = column(text(n))";
  const page = 'routes={"/" -> App, "/404" -> App} init=[]';

  it.each([
    ["nothing to an app that uses no part of it", `${N}${root}\napp A caps=[] ${page}`, [], []],
    [
      "the effects to an app that emits one",
      `${N}reducer say on=app.start do= emit log({level: "info", message: "up", data: {}})\n${root}\napp A caps=[log.write] ${page}`,
      ["startEffects"],
      ["effects"],
    ],
    [
      "the effects to an app whose `init` runs one",
      `${N}${root}\napp A caps=[log.write] routes={"/" -> App, "/404" -> App} init=[log({level: "info", message: "up", data: {}})]`,
      ["startEffects"],
      ["effects"],
    ],
    [
      "the effects to an app whose one emit is a key it writes at",
      `slot sent : Map(EffectId, Bool) = {}\nreducer say on=app.start do= sent[emit log({level: "info", message: "up", data: {}})] := true\ntile App = column(text(sent.size))\napp A caps=[log.write] ${page}`,
      ["startEffects"],
      ["effects"],
    ],
    [
      "the focus to an app with an `auto-focus` control",
      `${N}tile App = column(button(text="a", auto-focus=true))\napp A caps=[] ${page}`,
      ["startAutoFocus"],
      ["auto-focus"],
    ],
    [
      "the focus to an app whose one `auto_focus` is where it calls a tile",
      `${N}tile Save = button(text="a")\ntile App = column(Save() {auto_focus: true})\napp A caps=[] ${page}`,
      ["startAutoFocus"],
      ["auto-focus"],
    ],
    ...["input", "textarea", "check", "switch", "slider", "editable"].map(
      (tile): [string, string, string[], string[]] => [
        `what gives the focus back, and keeps an entry in served markup, to an app with ${tile}`,
        `${N}tile App = column(${tile}(aria-label="A"))\napp A caps=[] ${page}`,
        ["keepFocus", "keepEntries", "startFields"],
        ["keep-focus", "served-controls", "fields"],
      ],
    ),
    [
      "what gives the focus back to an app that draws one tile or another",
      `slot up : Bool = true\ntile App = if up then row(button(text="b")) else column(button(text="b"))\napp A caps=[] ${page}`,
      ["keepFocus"],
      ["keep-focus"],
    ],
    [
      "what gives the focus back to an app that draws a container as another element",
      `slot up : Bool = true\ntile App = column(button(text="b")) {as: if up then "section" else "main"}\napp A caps=[] ${page}`,
      ["keepFocus"],
      ["keep-focus"],
    ],
    [
      "what gives the focus back to an app that draws a list as an ordered one or not",
      `slot up : Bool = true\ntile App = list(list-item(button(text="b")), ordered=up)\napp A caps=[] ${page}`,
      ["keepFocus"],
      ["keep-focus"],
    ],
    [
      "neither to an app that draws the same buttons each time",
      `${N}tile App = column(button(text="b"))\napp A caps=[] ${page}`,
      [],
      [],
    ],
    [
      "the motion to an app with a `motion` prop",
      `${N}motion Spin = {keyframes: {from: {rotate: 0}, to: {rotate: 360}}, duration: "normal", easing: "linear"}\n${root} {motion: "Spin"}\napp A caps=[] ${page}`,
      ["motion"],
      ["motion"],
    ],
    [
      "the motion to an app with a `transition` prop",
      `${N}${root} {transition: "fade"}\napp A caps=[] ${page}`,
      ["motion"],
      ["motion"],
    ],
    [
      "the styles of the states to an app that styles one",
      `${N}tile App = column(button(text="a") {disabled: {color: "gray"}})\napp A caps=[] ${page}`,
      ["applyStateStyles"],
      ["state-styles", "style-rules"],
    ],
    ...[
      ["a prop with a value for each", `row(text("a")) {gap: {base: "sm", md: "lg"}}`],
      ["one of a tile's own", `grid(text("a")) {cols: {base: 1, md: 2}}`],
      ["one where it calls a tile", `Row {gap: {base: "sm", md: "lg"}}`],
      ["one in a branch", `row(text("a")) {gap: if n == 0 then {md: "lg"} else "sm"}`],
      ["one a `fn` answers", `row(text("a")) {gap: gapOf(n)}`],
      ["a prop whose type is not at hand", `row(text("a")) {color: tones.get("a").get-or("red")}`],
      [
        "one in a `let` that has a slot's name",
        `row(text("a")) {color: let tone = {base: "red", md: "blue"} in tone}`,
      ],
      [
        "one that a pattern binds by a slot's name",
        `row(text("a")) {color: match Some({base: "red", md: "blue"}) with | Some(tone) -> tone | None -> "red"}`,
      ],
      ["a tile that may be hidden", `row(text("a")) {hidden: n == 0}`],
    ].map(([what, tile]): [string, string, string[], string[]] => [
      `the styles of the breakpoints to an app with ${what}`,
      `${N}slot tone : Text = "red"
slot tones : Map(Text, Text) = {}
fn gapOf(n: Int) = if n == 0 then {base: "sm", md: "lg"} else {base: "lg", md: "lg"}
tile Row = row(text("a"))
tile App = ${tile}\napp A caps=[] ${page}`,
      ["breakpointStyles"],
      ["breakpoints", "style-rules"],
    ]),
    [
      "those of the breakpoints and of the states to an app whose block of one has the other",
      `${N}tile App = row(text("a")) {hover: {gap: {base: "sm", md: "lg"}}}\napp A caps=[] ${page}`,
      ["breakpointStyles", "applyStateStyles"],
      ["breakpoints", "state-styles", "style-rules"],
    ],
    ...[
      ["one value", `row(text("a")) {gap: "sm", color: @colors.primary, w: 100 + n}`],
      ["a value for each branch", `row(text("a")) {gap: if n == 0 then "sm" else "lg"}`],
      ["the text of a slot", `row(text("a")) {color: tone}`],
      ["the text a `fn` answers", `row(text("a")) {color: toneOf(n)}`],
      ["a `style` block", `row(text("a")) {style: {color: "red"}}`],
    ].map(([what, tile]): [string, string, string[], string[]] => [
      `no styles of the breakpoints to an app whose props have ${what}`,
      `${N}type Tone = Text
slot tone : Tone = "red"
fn toneOf(n: Int) -> Text = if n == 0 then "red" else "blue"
tile App = ${tile}\napp A caps=[] ${page}`,
      [],
      [],
    ]),
    [
      "no styles of the states to an app that only sets one",
      `${N}tile App = column(button(text="a") {disabled: true})\napp A caps=[] ${page}`,
      [],
      [],
    ],
    [
      "the page's events to an app with a reducer on one",
      `${bump("app.visible")}${root}\napp A caps=[] ${page}`,
      ["listenPageEvents"],
      ["page-events"],
    ],
    [
      "no page events to an app with a reducer on the mount's own",
      `${bump("app.start")}${root}\napp A caps=[] ${page}`,
      [],
      [],
    ],
    [
      "what tells the keys to an app with a reducer that names one",
      `${bump('ui.key(App, "mod+k")')}${root}\napp A caps=[] ${page}`,
      ["takesKey"],
      ["keys"],
    ],
    [
      "nothing that tells them to an app with a reducer on any key",
      `${bump("ui.key(App)")}${root}\napp A caps=[] ${page}`,
      [],
      [],
    ],
    [
      "the tile events to an app with a reducer on a tile's mount",
      `${bump("tile.mount(App)")}${root}\napp A caps=[] ${page}`,
      ["trackTileEvents"],
      ["tile-events"],
    ],
    [
      "the tile events to an app with a reducer on a tile's unmount",
      `${bump("tile.unmount(App)")}${root}\napp A caps=[] ${page}`,
      ["trackTileEvents"],
      ["tile-events"],
    ],
    ...["enter", "leave", "error"].map((event): [string, string, string[], string[]] => [
      `the route events, and the router that tells them, to an app with a reducer on a route's ${event}`,
      `${bump(`route.${event}("/")`)}${root}\napp A caps=[] ${page}`,
      ["createNavigation", "routeEvents", "routing"],
      ["route-events"],
    ]),
    [
      "the theming to an app with a theme",
      `${N}theme Light = {colors: {bg: "#fff"}}\n${root}\napp A caps=[] ${page} theme=Light`,
      ["theming"],
      [],
    ],
    [
      "what gives the focus back to an app that changes its theme, which draws all of it again",
      `${N}slot look : Text = "Light"\ntheme Light = {colors: {bg: "#fff"}}\n${root}\napp A caps=[] ${page} theme=look`,
      ["keepFocus", "theming"],
      ["keep-focus"],
    ],
    [
      "the document's metadata to an app with a `meta`",
      `${N}${root}\napp A caps=[] ${page} meta={title: "T"}`,
      ["pageHead: showMeta"],
      [],
    ],
    [
      "the title of the page to an app whose `page` has one",
      `${N}tile App = page(text("a"), title="T")\napp A caps=[] ${page}`,
      ["pageHead: titlePages"],
      [],
    ],
    [
      "all that the page says of itself to an app whose `page` says more",
      `${N}tile App = page(text("a"), description="D")\napp A caps=[] ${page}`,
      ["pageHead: describePages"],
      [],
    ],
    [
      "the report of a refused write to an app with a refined slot",
      `slot n : Int where between(0, 9) = 0\n${root}\napp A caps=[] ${page}`,
      ["reportRejectedBatch"],
      [],
    ],
  ])("hands the mount %s", (_what, src, parts, modules) => {
    const r = modular(src);
    const [, handed] = r.js.match(/tilePatchers: _patchers, (.*)providers: /) ?? [];
    expect(handed?.split(", ").filter(Boolean)).toEqual(parts);
    const partModules = [
      "effects",
      "keep-focus",
      "auto-focus",
      "motion",
      "breakpoints",
      "state-styles",
      "style-rules",
      "page-events",
      "tile-events",
      "route-events",
      "served-controls",
      "fields",
      "keys",
    ];
    expect(r.runtimeModules?.filter((m) => partModules.includes(m))).toEqual(modules);
  });

  it("a routing app (link + extra route + nav cap) ships the router module", () => {
    const r = modular(ROUTED);
    expect(r.js).toContain('import { createNavigation, routing } from "./runtime/router.js"');
    expect(r.js).toMatch(
      /mountCore\([\s\S]*\{ tiles: _tiles, tilePatchers: _patchers, createNavigation, keepFocus, routing,/,
    );
    expect(r.runtimeModules).toContain("router");
  });

  it("an app of one page ships the router for a reducer on /404 alone", () => {
    const modules = (pattern: string, routes = '{"/" -> Home}') =>
      modular(`slot n : Int = 0
reducer entered on=route.enter("${pattern}") do= n := n + 1
tile Home = text(n.show)
app A caps=[] routes=${routes} init=[]`).runtimeModules;
    expect(modules("/404")).toContain("router");
    expect(modules("/404", '{"/" -> Home, "/404" -> Home}')).toContain("router");
  });

  describe("an app of one page", () => {
    const ships = (defs: string) =>
      modular(`${defs}
app A caps=[] routes={"/" -> Home} init=[]`).runtimeModules?.includes("router");

    it.each([
      ["a tile", `tile Home = text(route.path)`],
      ["a tile's prop", `tile Home = text("h") {title: route.path}`],
      ["a fn", `fn at() -> Text = route.path\ntile Home = text(at())`],
      [
        "a reducer",
        `slot s : Text = ""
reducer go on=app.start do= s := route.path
tile Home = text(s)`,
      ],
      [
        "a route.enter reducer",
        `slot n : Int = 0
reducer go on=route.enter("/") do= n := n + 1
tile Home = text(n.show)`,
      ],
    ])("ships the router where %s reads the route", (_reader, defs) => {
      expect(ships(defs)).toBe(true);
    });

    it.each([
      ["nothing reads it", `tile Home = text("h")`],
      ["only a tile no page holds does", `tile Home = text("h")\ntile Spare = text(route.path)`],
      ["a bind of that name hides it", `tile Home = for route in ["a"] text(route)`],
    ])("ships none where %s", (_why, defs) => {
      expect(ships(defs)).toBe(false);
    });

    it("ships none for a test that reads it", () => {
      const src = `slot n : Int = 0
reducer go on=app.start do= n := n + 1
tile Home = text(n.show)
app A caps=[] routes={"/" -> Home} init=[]

test t =
    reducer-test go
        given  = {slots: {n: 0, route: {path: "/x", pattern: "/", params: {}, query: {}, hash: None}},
                  event: {type: app.start}}
        expect = {slots: {n: if route.path == "/x" then 1 else 2}, effects: []}
`;
      expect(modular(src, { includeTests: true }).runtimeModules).not.toContain("router");
    });
  });

  it("an app whose /404 is another tile ships the router that tells the two apart", () => {
    const modules = (notFound: string) =>
      modular(`tile Home = text("h")
tile Lost = text("l")
app A caps=[] routes={"/" -> Home, "/404" -> ${notFound}} init=[]`).runtimeModules;
    expect(modules("Lost")).toContain("router");
    expect(modules("Home")).not.toContain("router");
  });

  it("a routing app with no /404 ships what the built-in page renders", () => {
    const modules = (routes: string) =>
      modular(`tile Home = spinner()\napp A caps=[] routes=${routes} init=[]`).runtimeModules;
    const page = ["tiles-layout", "tiles-text-heading", "tiles-text-link"];
    expect(modules('{"/" -> Home, "/about" -> Home}')).toEqual(expect.arrayContaining(page));
    for (const mod of page) {
      expect(modules('{"/" -> Home, "/about" -> Home, "/404" -> Home}')).not.toContain(mod);
      // With one page and nothing that moves off it, the build has no router to miss a route.
      expect(modules('{"/" -> Home}')).not.toContain(mod);
    }
  });

  it.each([
    ["ships the box a list-bodied route target is placed in", "for x in xs text(x)", true],
    ["ships no box for a route target that is one node", `text("a")`, false],
  ])("%s", (_what, body, ships) => {
    const r = modular(withApp(`slot xs : List(Text) = ["a"]\ntile App = ${body}`));
    expect(r.runtimeModules?.includes("tiles-layout")).toBe(ships);
  });

  it("a storage app ships effects-storage (and only the handlers it uses)", () => {
    const r = modular(STORED);
    expect(r.js).toContain('import { storageWrite } from "./runtime/effects-storage.js"');
    expect(r.js).not.toContain("storageRead");
    expect(r.js).not.toContain("sessionRead");
    expect(r.js).not.toContain("sessionWrite");
    expect(r.js).not.toContain("effects-http.js");
    expect(r.runtimeModules).toContain("effects-storage");
  });

  it("a session app ships sessionWrite from the same effects-storage module", () => {
    const r = modular(SESSIONED);
    expect(r.js).toContain('import { sessionWrite } from "./runtime/effects-storage.js"');
    expect(r.js).not.toContain("sessionRead");
    expect(r.js).not.toContain("storageRead");
    expect(r.js).not.toContain("storageWrite");
    expect(r.runtimeModules).toContain("effects-storage");
  });

  it.each([
    ["clipboard.write", "in=Text out=Unit", "clipboardWrite"],
    ["file.save", "in={name: Text, text: Text} out=Unit", "fileSave"],
    ["geo.read", "in=Unit out={latitude: Float, longitude: Float, accuracy: Float}", "geoRead"],
  ])("an app on %s ships effects-device, and takes only its handler from it", (cap, decl, handler) => {
    const r = modular(
      withApp(`effect ask cap=${cap} ${decl}\ntile App = text("x")`, { caps: cap }),
    );
    expect(r.js).toContain(`import { ${handler} } from "./runtime/effects-device.js"`);
    expect(r.runtimeModules).toContain("effects-device");
    expect(modular(STORED).runtimeModules).not.toContain("effects-device");
  });

  const clearing = (cap: string, decl: string) => `
type Nothing = Unit
effect wipe cap=${cap} ${decl} out=Result(Unit, Text)
reducer go on=ui.click(B) do= emit wipe()
tile B = button(text="wipe")
tile App = column(B)
app A caps=[${cap}] routes={"/" -> App, "/404" -> App} init=[]
`;

  for (const [cap, clear, write] of [
    ["storage.write", "storageClear", "storageWrite"],
    ["session.write", "sessionClear", "sessionWrite"],
  ] as const) {
    it(`an in=Unit ${cap} with no map-request calls ${clear} and ships only it`, () => {
      for (const decl of ["in=Unit", "in=Nothing"]) {
        const r = modular(clearing(cap, decl));
        expect(r.js).toContain(`import { ${clear} } from "./runtime/effects-storage.js"`);
        expect(r.js).toContain(`: ${clear}());`);
        expect(r.js).not.toContain(write);
      }
    });

    it(`an in=Unit ${cap} WITH a map-request stays a ${write}`, () => {
      const r = modular(clearing(cap, `in=Unit map-request={key: "k"}`));
      expect(r.js).toContain(`import { ${write} } from "./runtime/effects-storage.js"`);
      expect(r.js).not.toContain(clear);
    });
  }

  it("monolith mode pulls storageClear through the one import", () => {
    const js = compileOrFail(clearing("storage.write", "in=Unit"), {
      runtimeSpecifier: "./runtime.js",
    });
    const importLines = js.split("\n").filter((l) => l.startsWith("import "));
    expect(importLines).toEqual(['import { mount, _stdlib, storageClear } from "./runtime.js";']);
  });

  it("monolith mode keeps the single-import shape for the inlining path", () => {
    const js = compileOrFail(COUNTER);
    const importLines = js.split("\n").filter((l) => l.startsWith("import "));
    expect(importLines).toHaveLength(1);
    expect(importLines[0]).toBe('import { mount, _stdlib } from "./runtime.js";');
  });

  it("monolith mode pulls the bare effect handler names through the one import", () => {
    const js = compileOrFail(STORED);
    const importLines = js.split("\n").filter((l) => l.startsWith("import "));
    expect(importLines).toHaveLength(1);
    expect(importLines[0]).toBe('import { mount, _stdlib, storageWrite } from "./runtime.js";');
  });

  it("exports what mounts the app beside the app, from a module of the runtime", () => {
    const LABEL = `slot count : Int = 1
tile App = text("n={count}")
app A caps=[] routes={"/" -> App} init=[]
`;
    const r = modular(LABEL, { exportApp: true });
    expect(r.js).not.toContain("document");
    expect(r.js).toContain("export default App;");
    expect(r.js).toContain(
      'export { defineKumikiElement, hydrate, mount } from "./runtime/embed.js";',
    );
    // Only a page that has sheets of its own needs the app's ahead of them.
    expect(new Set(r.runtimeModules)).toEqual(
      new Set([...modular(LABEL).runtimeModules, "style-elements", "embed"]),
    );
    expect(modular(LABEL).runtimeModules).not.toContain("style-elements");
  });

  it("rejects bundle: true combined with runtimeModulesDir", () => {
    expect(() =>
      compile(COUNTER, {
        runtimeSpecifier: "x",
        runtimeModulesDir: "./runtime",
        bundle: true,
        readRuntimeBundle: () => "",
      }),
    ).toThrow(/mutually exclusive/);
  });
});
