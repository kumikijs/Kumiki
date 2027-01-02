import { exampleLabel, feature, regression } from "@kumikijs/examples";
import { type AppShape, type SmokeReport, smoke } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { withRoot } from "./helpers/dom.ts";
import { loadApp, loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

async function smokeApp(app: AppShape): Promise<SmokeReport> {
  const report = await withRoot((root) => smoke(app, root, { settleMs: 20 }));
  expect(report.ok).toBe(true);
  return report;
}

const fallbacks = (report: SmokeReport) =>
  report.diagnostics.map((d) => d.diagnostic).filter((d) => d.kind === "reconcile-fallback");

describe("reconcile diagnostics reach the smoke report", () => {
  it("reports the column another takes the place of, and never the list beside it", async () => {
    const app = await loadSource(
      withApp(`slot open : Bool = false
slot tags : List(Text) = ["alpha"]
reducer toggle on=ui.click(Toggle) do=
    open := not open
    tags := tags.push("beta")
tile Toggle = button(text="toggle")
tile Short = column(text("a"))
tile Long = column(text("a"), text("b"))
tile Tags = column(heading("tags"), for t in tags text(t))
tile App = column(Toggle, if open then Long else Short, Tags)`),
    );
    const found = fallbacks(await smokeApp(app));
    expect(found.map((d) => [d.reason, d.tile])).toEqual([["child-count-change", "Long"]]);
  });

  it.each(
    [
      feature("53-keyed-list-identity"),
      regression("conditional-beside-a-field"),
      regression("empty-state-keyed-list"),
      regression("overlay-keyed-layers"),
    ].map((file) => ({ file, name: exampleLabel(file) })),
  )("reports nothing for $name", async ({ file }) => {
    expect(fallbacks(await smokeApp(await loadApp(file))).map((d) => d.reason)).toEqual([]);
  });
});
