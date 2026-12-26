import type { PanicStep, Scenario } from "@kumikijs/runtime";
import { createEpisodeLogger, runScenario } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { freshRoot } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";
import { failureDetail } from "./helpers/scenario.ts";

/** `/shell/a` renders `Boom` in the shell's outlet, and `Boom` panics whenever it renders. */
const shell = (boundary: string): string => `
slot xs    : List(Int) = []
slot count : Int       = 0
tile Fallback in=PanicInfo = column(text("caught: " + $1.message))
tile Boom  = column(text(xs.head.get.show))
tile Calm  = column(text("calm"))
tile Shell ${boundary} sub-routes={"/shell/a" -> Boom, "/shell/b" -> Calm} = column(route-outlet())
reducer inc on=ui.click(Shell) do= count := count + 1
app M caps=[] routes={"/shell/*" -> Shell, "/404" -> Calm} init=[]
`;
const GUARDED = shell("error-boundary=Fallback");

async function run(source: string, scenario: Scenario, initialPath = "/shell/b") {
  const logger = createEpisodeLogger();
  window.history.replaceState(null, "", initialPath);
  const report = await runScenario(await loadSource(source), freshRoot(), scenario, {
    episodeLogger: logger,
  });
  const panics = logger
    .list()
    .flatMap((ep) => ep.steps.filter((s): s is PanicStep => s.kind === "panic"));
  return { report, panics };
}

describe("a render panic in the episode log names the route target it escaped", () => {
  it.each([
    { name: "with no boundary, beside the phase", source: shell(""), location: "render" },
    { name: "under a shell's boundary", source: GUARDED, location: "Boom" },
  ])("$name", async ({ source, location }) => {
    const { panics } = await run(source, { steps: [{ do: { dispatch: "inc" } }] }, "/shell/a");
    expect(panics).toMatchObject([{ location, tile: "Boom", message: "get called on None" }]);
  });
});

describe("boundaryFired", () => {
  const toBoom = { navigate: "/shell/a" };

  it("holds for the step a boundary catches a panic in, which noErrors passes on", async () => {
    const { report } = await run(GUARDED, {
      steps: [
        { do: { dispatch: "inc" }, expect: { boundaryFired: false } },
        { do: toBoom, expect: { noErrors: true, boundaryFired: true } },
        { do: { navigate: "/shell/b" }, expect: { boundaryFired: false } },
      ],
    });
    expect(report.ok, failureDetail(report)).toBe(true);
    expect(report.steps.map((s) => s.caughtPanics)).toEqual([
      [],
      [{ message: "get called on None", tile: "Boom" }],
      [],
    ]);
  });

  it("holds again for a step whose render keeps the fallback up", async () => {
    const { report } = await run(GUARDED, {
      steps: [{ do: toBoom }, { do: { dispatch: "inc" }, expect: { boundaryFired: true } }],
    });
    expect(report.ok, failureDetail(report)).toBe(true);
  });

  it("holds for the first step when the mount's own render panicked", async () => {
    const { report } = await run(
      GUARDED,
      { steps: [{ expect: { boundaryFired: true } }, { expect: { boundaryFired: false } }] },
      "/shell/a",
    );
    expect(report.ok, failureDetail(report)).toBe(true);
  });

  it.each([
    {
      name: "true where nothing panicked",
      source: GUARDED,
      steps: [{ do: { dispatch: "inc" }, expect: { boundaryFired: true } }],
      failure: "expected an error-boundary to catch a panic, but none did",
    },
    {
      name: "true for a panic no boundary caught",
      source: shell(""),
      steps: [{ do: toBoom, expect: { boundaryFired: true, errorIncludes: ["panic in render"] } }],
      failure: "expected an error-boundary to catch a panic, but none did",
    },
    {
      name: "false where one fired, naming the panic",
      source: GUARDED,
      steps: [{ do: toBoom, expect: { boundaryFired: false } }],
      failure: "expected no error-boundary to catch a panic, but got: get called on None at Boom",
    },
  ])("fails $name", async ({ source, steps, failure }) => {
    const { report } = await run(source, { steps });
    expect(report.steps.at(-1)?.failures).toEqual([failure]);
  });
});
