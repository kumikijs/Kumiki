import { feature } from "@kumikijs/examples";
import { renderToString, routing } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { click, followLink, mountApp, mountFeature } from "./helpers/dom.ts";
import { loadApp, loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

const EXAMPLE = "460-page-titles";

describe("the title of a page", () => {
  it("names the document over app.meta, and follows the route and the state", async () => {
    document.title = "Before";
    const { root } = await mountFeature(EXAMPLE, { router: "memory" });
    const titles = [document.title];
    const note = () => titles.push(document.title);
    followLink(root, "Mail");
    note();
    for (let i = 0; i < 2; i++) {
      click(root, "Read one");
      note();
    }
    for (const link of ["Drafts", "Home"]) {
      followLink(root, link);
      note();
    }
    expect(titles).toEqual(["Post", "Inbox (2)", "Inbox (1)", "Inbox", "Mail", "Post"]);
  });

  it.each([
    ["/", "Post"],
    ["/mail/inbox", "Inbox (2)"],
    ["/mail/drafts", "Mail"],
  ])("is handed over with the page served at %s", async (route, title) => {
    const app = await loadApp(feature(EXAMPLE));
    expect((await renderToString(app, { route, routing })).title).toBe(title);
  });

  it("is none for a page that says nothing in an app that says nothing", async () => {
    const app = await loadSource(withApp('tile App = page(text("a"))'));
    expect((await renderToString(app)).title).toBeUndefined();
  });

  it("gives the document back the title it had once the app is gone", async () => {
    document.title = "Host";
    const { handle } = mountApp(
      await loadSource(withApp('tile App = page(text("a"), title="Mine")')),
    );
    expect(document.title).toBe("Mine");
    handle.dispose();
    expect(document.title).toBe("Host");
  });

  it("is a user tile's to give at its call site, shown as its text", async () => {
    mountApp(await loadSource(withApp('tile Home = page(text("a"))\ntile App = Home(title=404)')));
    expect(document.title).toBe("404");
  });

  it("leaves a title the host writes meanwhile until its own changes", async () => {
    const src = `slot n : Int = 1
reducer bump on=ui.click(Bump) do= n := n + 1
reducer noted on=ui.click(Note) do= seen := true
slot seen : Bool = false
tile Bump = button(text="bump")
tile Note = button(text="note")
tile App = page(Bump, Note, text(seen.show), title="n is " + n.show)`;
    const { root } = mountApp(await loadSource(withApp(src)));
    document.title = "(1) n is 1";
    click(root, "note");
    expect(document.title).toBe("(1) n is 1");
    click(root, "bump");
    expect(document.title).toBe("n is 2");
  });
});
