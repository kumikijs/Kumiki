import { runScenario } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { freshRoot } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";
import { failureDetail } from "./helpers/scenario.ts";
import { withApp } from "./helpers/source.ts";

/** A one-slot app whose reducers are dispatched by name. */
function app(decl: string, body: string, tiles = 'tile App = column(text("x"))'): string {
  return withApp(`slot draft : ${decl}
slot log : Text = "start"
${body}
${tiles}`);
}

describe("a write through .get on a Some", () => {
  const SOURCE = app(
    "Option({title: Text, body: Text}) = None",
    `reducer seed on=app.start do= draft := Some({title: "a", body: "b"})
reducer edit on=ui.click(Btn) do= draft.get.title := "edited"`,
    'tile Btn = button(text="edit")\ntile App = column(Btn)',
  );

  it("edits the payload and leaves the tag alone", async () => {
    const shape = await loadSource(SOURCE);
    const report = await runScenario(shape, freshRoot(), {
      steps: [
        { expect: { state: { draft: { _tag: "Some", _0: { title: "a", body: "b" } } } } },
        { do: { dispatch: "edit" } },
      ],
    });
    expect(report.ok, failureDetail(report)).toBe(true);
    expect(shape.live?.draft).toEqual({ _tag: "Some", _0: { title: "edited", body: "b" } });
  });
});

describe("a write through .get on a None", () => {
  const SOURCE = app(
    "Option({title: Text}) = None",
    `reducer edit on=ui.click(Btn) do=
        draft.get.title := "edited"
        log := "ran"`,
    'tile Btn = button(text="edit")\ntile App = column(Btn)',
  );

  it("changes nothing, panics on nothing, and lets the rest of the batch commit", async () => {
    const shape = await loadSource(SOURCE);
    const report = await runScenario(shape, freshRoot(), {
      steps: [{ do: { dispatch: "edit" }, expect: { noErrors: true } }],
    });
    expect(report.ok, failureDetail(report)).toBe(true);
    expect(shape.live?.draft).toEqual({ _tag: "None" });
    expect(shape.live?.log).toBe("ran");
  });
});

describe("a record whose field is named get", () => {
  const SOURCE = app(
    '{get: {title: Text}} = {get: {title: "a"}}',
    `reducer edit on=ui.click(Btn) do= draft.get.title := "edited"`,
    'tile Btn = button(text="edit")\ntile App = column(Btn)',
  );

  it("is written as that field", async () => {
    const shape = await loadSource(SOURCE);
    await runScenario(shape, freshRoot(), { steps: [{ do: { dispatch: "edit" } }] });
    expect(shape.live?.draft).toEqual({ get: { title: "edited" } });
  });
});

describe("a write through .get on a Result", () => {
  const SOURCE = app(
    'Result({title: Text}, Text) = Err("none yet")',
    `reducer seedOk on=ui.click(Btn) do= draft := Ok({title: "a"})
reducer edit on=ui.click(Btn2) do= draft.get.title := "edited"`,
    'tile Btn = button(text="ok")\ntile Btn2 = button(text="edit")\ntile App = column(Btn, Btn2)',
  );

  it("edits an Ok payload and leaves an Err alone", async () => {
    const shape = await loadSource(SOURCE);
    await runScenario(shape, freshRoot(), {
      steps: [{ do: { dispatch: "seedOk" } }, { do: { dispatch: "edit" } }],
    });
    expect(shape.live?.draft).toEqual({ _tag: "Ok", _0: { title: "edited" } });

    const errShape = await loadSource(
      app(
        'Result({title: Text}, Text) = Err("none yet")',
        `reducer seedErr on=ui.click(Btn) do= draft := Err("nope")
reducer edit on=ui.click(Btn2) do= draft.get.title := "edited"`,
        'tile Btn = button(text="err")\ntile Btn2 = button(text="edit")\ntile App = column(Btn, Btn2)',
      ),
    );
    await runScenario(errShape, freshRoot(), {
      steps: [{ do: { dispatch: "seedErr" } }, { do: { dispatch: "edit" } }],
    });
    expect(errShape.live?.draft).toEqual({ _tag: "Err", _0: "nope" });
  });
});

describe("a write through .get on a program's own union that names Ok", () => {
  const OUTCOME = "type Outcome = Ok({title: Text}) | Fail";
  const outcome = (start: string) =>
    app(
      `Outcome = ${start}`,
      `${OUTCOME}
reducer field on=ui.click(Btn) do=
        draft.get.title := "edited"
        log := "ran"
reducer whole on=ui.click(Btn2) do=
        draft.get := {title: "put"}
        log := "ran"`,
      'tile Btn = button(text="field")\ntile Btn2 = button(text="whole")\ntile App = column(Btn, Btn2)',
    );

  it.each([
    ["field", { title: "edited" }],
    ["whole", { title: "put" }],
  ])("writes the payload of an Ok and leaves the tag (%s)", async (reducer, payload) => {
    const shape = await loadSource(outcome('Ok({title: "a"})'));
    const report = await runScenario(shape, freshRoot(), {
      steps: [{ do: { dispatch: reducer } }],
    });
    expect(report.ok, failureDetail(report)).toBe(true);
    expect(shape.live?.draft).toEqual({ _tag: "Ok", _0: payload });
  });

  it.each([
    "field",
    "whole",
  ])("writes nothing on another variant, panics on nothing, and commits the rest (%s)", async (reducer) => {
    const shape = await loadSource(outcome("Fail"));
    const report = await runScenario(shape, freshRoot(), {
      steps: [{ do: { dispatch: reducer }, expect: { noErrors: true } }],
    });
    expect(report.ok, failureDetail(report)).toBe(true);
    expect(shape.live?.draft).toEqual({ _tag: "Fail" });
    expect(shape.live?.log).toBe("ran");
  });

  it("panics a bind= read while the union holds another variant, as on a None", async () => {
    const shape = await loadSource(
      app("Outcome = Fail", OUTCOME, "tile App = column(input(bind=draft.get.title))"),
    );
    const report = await runScenario(shape, freshRoot(), {
      steps: [{ expect: { noErrors: true } }],
    });
    expect(report.ok).toBe(false);
    expect(report.steps.flatMap((st) => st.errors).join(" ")).toContain("get called on Fail");
  });

  it("reads the payload of an Ok through a bind= and writes back into it", async () => {
    const shape = await loadSource(
      app(
        'Outcome = Ok({title: "a"})',
        OUTCOME,
        'tile App = column(input(bind=draft.get.title, id="t"))',
      ),
    );
    const report = await runScenario(shape, freshRoot(), {
      steps: [{ do: { fill: "#t", value: "edited" } }],
    });
    expect(report.ok, failureDetail(report)).toBe(true);
    expect(shape.live?.draft).toEqual({ _tag: "Ok", _0: { title: "edited" } });
  });
});

describe("a bind= path through .get", () => {
  const SOURCE = app(
    "Option({title: Text}) = None",
    `reducer seed on=app.start do= draft := Some({title: "a"})`,
    'tile App = column(input(bind=draft.get.title, id="t"))',
  );

  it("panics while the Option is empty, the way every other .get read does", async () => {
    const shape = await loadSource(
      app("Option({title: Text}) = None", "", "tile App = column(input(bind=draft.get.title))"),
    );
    const report = await runScenario(shape, freshRoot(), {
      steps: [{ expect: { noErrors: true } }],
    });
    expect(report.ok).toBe(false);
    expect(report.steps.flatMap((st) => st.errors).join(" ")).toContain("get called on None");
  });

  it("reads the payload and writes back into it", async () => {
    const shape = await loadSource(SOURCE);
    const root = freshRoot();
    const report = await runScenario(shape, root, {
      steps: [{ do: { fill: "#t", value: "edited" } }],
    });
    expect(report.ok, failureDetail(report)).toBe(true);
    expect(shape.live?.draft).toEqual({ _tag: "Some", _0: { title: "edited" } });
  });
});
