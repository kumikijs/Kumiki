import { feature } from "@kumikijs/examples";
import { createEpisodeLogger, type EpisodeLogEntry, runScenario, smoke } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { withRoot } from "./helpers/dom.ts";
import { loadApp, loadSource } from "./helpers/load.ts";
import { failureDetail } from "./helpers/scenario.ts";
import { withApp } from "./helpers/source.ts";

describe("a key that a trigger names", () => {
  it("is in the log with what was held", async () => {
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const app = await loadApp(feature("101-keys-of-a-trigger"));
    const steps = [{ do: { key: "#help", value: "mod+k" } }];
    const report = await withRoot((root) =>
      runScenario(app, root, { steps }, { episodeLogger: logger }),
    );
    expect(report.ok, failureDetail(report)).toBe(true);
    const logged = JSON.parse(JSON.stringify(logger.list())) as EpisodeLogEntry[];
    expect(logged.map(({ trigger }) => trigger)).toContainEqual(
      expect.objectContaining({
        kind: "ui.key",
        payload: expect.objectContaining({
          $event: expect.objectContaining({ key: "k", code: "KeyK", ctrl: true, shift: false }),
        }),
      }),
    );
  });

  it("is not asked for by another event of the tile, whatever data the tile has", async () => {
    const app = await loadSource(
      withApp(`slot chosen : Text = ""
reducer pick on=ui.key(Country, "Enter") do= chosen := chosen + $el.code
tile Country = button(text="Japan", onClick=pick) {code: "JP"}
tile App = column(Country, text(chosen))`),
    );
    const report = await withRoot((root) =>
      runScenario(app, root, {
        steps: [
          { do: { click: "button" }, expect: { domIncludes: "JP" } },
          { do: { key: "button", value: "Escape" }, expect: { domExcludes: "Escape" } },
          { do: { key: "button", value: "Enter" }, expect: { domIncludes: "JPEnter" } },
          {
            do: { dispatch: "pick", payload: { code: "FR" } },
            expect: { domIncludes: "JPEnterFR" },
          },
        ],
      }),
    );
    expect(report.ok, failureDetail(report)).toBe(true);
  });

  it("is pressed by smoke in a control that hears it, once", async () => {
    const app = await loadSource(
      withApp(`slot rows : List(Text) = []
slot sent : Int = 0
reducer send on=ui.key(Area, "shift+Enter", "mod+s") do=
    sent := sent + 1
    if sent > 1 then panic("sent twice: " + rows[3])
tile Area = textarea(aria-label="Message")
tile App = column(button(text="Other"), Area, input(aria-label="Name"), text(sent))`),
    );
    const report = await withRoot((root) => smoke(app, root, { settleMs: 1 }));
    expect(report.issues).toEqual([
      expect.objectContaining({ trigger: "press mod+s in textarea[1]" }),
    ]);
  });
});
