import { regression } from "@kumikijs/examples";
import { createEpisodeLogger } from "@kumikijs/runtime";
import { afterEach, describe, expect, it } from "vitest";
import { click, mountApp, waitUntil } from "./helpers/dom.ts";
import { type FetchDouble, type Held, holdEach, stubFetch } from "./helpers/http-double.ts";
import { loadApp } from "./helpers/load.ts";
import { thrownBy } from "./helpers/thrown.ts";

let double: FetchDouble | undefined;

afterEach(() => {
  double?.restore();
  double = undefined;
});

describe("disposing the app with two requests in flight under a logger that throws on each commit", () => {
  it("commits both episodes, aborts both requests, and throws what each commit threw", async () => {
    const held: Held[] = [];
    double = stubFetch(holdEach(held));
    let disposing = false;
    const committed: string[] = [];
    const logger = createEpisodeLogger({
      onCommit: (ep) => {
        if (!disposing) return;
        committed.push(String(ep.trigger.target));
        throw new Error(`log refused ${ep.trigger.target}`);
      },
    });
    const shape = await loadApp(regression("dispose-throws-every-commit-throw"));
    const { root, handle } = mountApp(shape, { episodeLogger: logger });
    click(root, "Load quote");
    click(root, "Load author");
    await waitUntil(() => held.length === 2);

    disposing = true;
    const thrown = thrownBy(handle.dispose);
    root.remove();

    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).message).toBe(
      "2 throws disposing the app: log refused QuoteBtn; log refused AuthorBtn",
    );
    expect(committed).toEqual(["QuoteBtn", "AuthorBtn"]);
    expect(held.map((h) => h.signal?.aborted)).toEqual([true, true]);
    expect(shape.live).toMatchObject({ quote: "loading", author: "loading" });
  });
});
