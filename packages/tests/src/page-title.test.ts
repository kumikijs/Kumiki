import { feature } from "@kumikijs/examples";
import { hydrate, renderToString, routing } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished } from "vitest";
import { click, followLink, freshRoot, mountApp, mountExample } from "./helpers/dom.ts";
import { loadApp, loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

const EXAMPLE = feature("72-page-titles");

describe("the title of a page", () => {
  it("names the document over app.meta, and follows the route and the state", async () => {
    document.title = "Before";
    const { root } = await mountExample(EXAMPLE, { router: "memory", document: true });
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
    const app = await loadApp(EXAMPLE);
    expect((await renderToString(app, { route, routing })).title).toBe(title);
  });

  it("is handed over as plain text, which the host escapes", async () => {
    const app = await loadSource(withApp('tile App = page(text("a"), title="</title> & more")'));
    expect((await renderToString(app)).title).toBe("</title> & more");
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

  it("leaves a title the host has written since once the app is gone", async () => {
    document.title = "Host";
    const { handle } = mountApp(
      await loadSource(withApp('tile App = page(text("a"), title="Mine")')),
    );
    document.title = "Settings";
    handle.dispose();
    expect(document.title).toBe("Settings");
  });

  const TWO_PAGES = `tile Inbox = page(link("Plain", to="/plain"), title="Inbox")
tile Plain = page(link("Inbox", to="/"))
app A
    caps   = []
    routes = {"/" -> Inbox, "/plain" -> Plain, "/404" -> Plain}
    init   = []
`;

  /** The titles a page served at `route`, in a document of the title `named`, takes along `links`. */
  async function hydratedTitles(route: string, named: string, links: string[]): Promise<string[]> {
    const rendered = await renderToString(await loadSource(TWO_PAGES), { route, routing });
    document.title = named;
    const root = freshRoot();
    root.innerHTML = rendered.html;
    const handle = hydrate(await loadSource(TWO_PAGES), root, rendered, {
      router: "memory",
      document: true,
      initialPath: route,
    });
    onTestFinished(() => {
      handle.dispose();
      root.remove();
    });
    return [
      document.title,
      ...links.map((link) => {
        followLink(root, link);
        return document.title;
      }),
    ];
  }

  it("does not stay for a page with none when the server wrote it", async () => {
    expect(await hydratedTitles("/", "Inbox", ["Plain", "Inbox"])).toEqual(["Inbox", "", "Inbox"]);
  });

  it.each([
    ["/", ["Inbox", "Host"], ["Plain"]],
    ["/plain", ["Host", "Inbox", "Host"], ["Inbox", "Plain"]],
  ])("gives way to the host's own on a page served at %s", async (route, titles, links) => {
    expect(await hydratedTitles(route, "Host", links)).toEqual(titles);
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
