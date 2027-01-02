import type { AppShape, ParsedRoute } from "@kumikijs/runtime";
import { beforeEach, describe, expect, it } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";
import { mountAt, popTo, recordScrolls } from "./helpers/routing.ts";

const asked = (app: AppShape): string => {
  const { query, hash } = app.live?.route as ParsedRoute;
  return `${JSON.stringify(query)} ${JSON.stringify(hash)}`;
};

/** An app of one page showing the query it is at, matched as the only page is or as any other. */
const appAt = (onlyPage: boolean): AppShape => {
  const app: AppShape = bareApp({
    routes: [
      {
        pattern: "/",
        ...(onlyPage && { everyPath: true }),
        tile: () => ({ kind: "text", text: asked(app) }),
      },
    ],
  });
  return app;
};

describe("the scroll of the page an app is on", () => {
  beforeEach(() => {
    window.history.scrollRestoration = "auto";
  });

  it("is the browser's to restore for an app of one page", () => {
    const scrolls = recordScrolls();
    const root = freshRoot();
    mountAt(appAt(true), root, "history", "/?q=one");
    expect(window.history.scrollRestoration).toBe("auto");
    for (const [url, text] of [
      ["/?q=two", '"two"'],
      ["/?q=one", '"one"'],
      ["/?q=one#faq", '"faq"'],
      ["/?q=one", '"one"'],
    ] as const) {
      popTo(url)();
      expect(root.textContent).toContain(text);
    }
    expect(scrolls.made).toEqual([]);
  });

  it("keeps the user of an app of one page where they are", async () => {
    const root = freshRoot();
    mountAt(appAt(true), root, "history", "/a");
    popTo("/b")();
    await Promise.resolve();
    expect(document.activeElement).toBe(document.body);
  });

  it("is the app's to restore where a path may be another page's", () => {
    const scrolls = recordScrolls();
    mountAt(appAt(false), freshRoot(), "history", "/?q=one");
    expect(window.history.scrollRestoration).toBe("manual");
    popTo("/?q=two")();
    popTo("/?q=one")();
    expect(scrolls.made).toEqual(["to 0,0", "to 0,120"]);
  });
});
