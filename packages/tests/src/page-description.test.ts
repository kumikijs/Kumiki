import { feature } from "@kumikijs/examples";
import { hydrate, renderToString, routing } from "@kumikijs/runtime";
import { beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { click, followLink, freshRoot, mountApp, mountExample } from "./helpers/dom.ts";
import { loadApp, loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

const EXAMPLE = feature("120-what-a-shared-link-shows");

const DESCRIPTION = 'meta[name="description"]';
const PICTURE = 'meta[property="og:image"]';
const ADDRESS = 'link[rel="canonical"]';

const attr = (selector: string, name: string): string | undefined =>
  document.head.querySelector(selector)?.getAttribute(name) ?? undefined;

/** What the `<head>` says of the page. */
const described = () => ({
  description: attr(DESCRIPTION, "content"),
  picture: attr(PICTURE, "content"),
  address: attr(ADDRESS, "href"),
});

const SHOP = {
  description: "手作りの器の店",
  picture: "https://utsuwa.example/shop.jpg",
  address: undefined,
};
const KOHI = {
  description: "白い化粧土がやわらかい、毎日の鉢",
  picture: "https://utsuwa.example/kohi.jpg",
  address: "https://utsuwa.example/bowls/kohi",
};

beforeEach(() => {
  document.head.innerHTML = "";
  for (const name of ["lang", "dir"]) document.documentElement.removeAttribute(name);
});

describe("what a page says of itself in the head", () => {
  it("is its own while it is shown, and the app's on a page that says none", async () => {
    const { root } = await mountExample(EXAMPLE, { router: "memory", document: true });
    expect(described()).toEqual(SHOP);
    followLink(root, "粉引の鉢");
    expect(described()).toEqual(KOHI);
    followLink(root, "一覧へ");
    expect(described()).toEqual(SHOP);
  });

  it("follows a slot", async () => {
    const { root } = mountApp(
      await loadSource(
        withApp(`slot n : Int = 1
reducer more on=ui.click(More) do= n := n + 1
tile More = button(text="more")
tile App = page(More, description="Page " + n.show)`),
      ),
    );
    expect(described().description).toBe("Page 1");
    click(root, "more");
    expect(described().description).toBe("Page 2");
  });

  it("is of the page inside, where a page holds another", async () => {
    mountApp(
      await loadSource(
        withApp(`tile Inner = page(text("a"), description="inner")
tile App = page(Inner, description="outer", canonical="https://a.example/")`),
      ),
    );
    expect(described()).toMatchObject({
      description: "inner",
      address: "https://a.example/",
    });
  });

  it("is what the host had again once the app is gone, in the tag the host made", async () => {
    document.head.innerHTML = '<meta name="description" content="Host">';
    const tag = document.head.querySelector(DESCRIPTION);
    const { handle } = mountApp(
      await loadSource(
        withApp('tile App = page(text("a"), description="Mine", og-image="/mine.png")'),
      ),
    );
    expect(described()).toMatchObject({ description: "Mine", picture: "/mine.png" });
    expect(document.head.querySelector(DESCRIPTION)).toBe(tag);
    handle.dispose();
    expect(described()).toEqual({ description: "Host", picture: undefined, address: undefined });
  });
});

describe("the head a server is handed", () => {
  it("has what the page served says, or else the app", async () => {
    const at = async (route: string) =>
      (await renderToString(await loadApp(EXAMPLE), { route, routing })).head;
    expect(await at("/")).toBe(
      [
        "<title>うつわ</title>",
        '<meta name="description" content="手作りの器の店">',
        '<meta property="og:title" content="うつわ">',
        '<meta property="og:image" content="https://utsuwa.example/shop.jpg">',
      ].join(""),
    );
    expect(await at("/bowls/kohi")).toBe(
      [
        "<title>粉引の鉢 | うつわ</title>",
        '<meta name="description" content="白い化粧土がやわらかい、毎日の鉢">',
        '<meta property="og:title" content="粉引の鉢 | うつわ">',
        '<meta property="og:image" content="https://utsuwa.example/kohi.jpg">',
        '<link rel="canonical" href="https://utsuwa.example/bowls/kohi">',
      ].join(""),
    );
  });

  it("has the language and the direction beside it", async () => {
    const { lang, dir } = await renderToString(await loadApp(EXAMPLE));
    expect({ lang, dir }).toEqual({ lang: "ja", dir: undefined });
  });

  it("ends no tag early, whatever a value holds", async () => {
    const app = await loadSource(
      withApp(
        `tile App = page(text("a"), title="</title><b>", description=${JSON.stringify('"><script>&')})`,
      ),
    );
    document.head.innerHTML = (await renderToString(app)).head;
    expect(document.title).toBe("</title><b>");
    expect(described().description).toBe('"><script>&');
    expect(document.head.querySelector("script, b")).toBeNull();
  });

  it("is taken over by the page that hydrates, which uses the tags there are", async () => {
    const route = "/bowls/kohi";
    const rendered = await renderToString(await loadApp(EXAMPLE), { route, routing });
    document.head.innerHTML = rendered.head;
    const tags = () => [...document.head.children].map((el) => el.outerHTML).sort();
    const served = tags();
    const root = freshRoot();
    root.innerHTML = rendered.html;
    const handle = hydrate(await loadApp(EXAMPLE), root, rendered, {
      router: "memory",
      document: true,
      initialPath: route,
    });
    onTestFinished(() => {
      handle.dispose();
      root.remove();
    });
    expect(tags().filter((tag) => !tag.startsWith("<style"))).toEqual(served);
    followLink(root, "一覧へ");
    expect(described()).toEqual(SHOP);
  });
});

describe("the language and the direction of the app", () => {
  const rtl = async () => {
    const app = 'app A caps=[] routes={"/" -> Home} init=[] meta={lang: "ar", dir: "rtl"}';
    mountApp(await loadSource(`tile Home = page(text("a"))\n${app}\n`));
    const { lang, dir } = document.documentElement;
    return { lang, dir };
  };

  it("are the document's where the host has given none", async () => {
    expect(await rtl()).toEqual({ lang: "ar", dir: "rtl" });
  });

  it("leave the ones the host has given", async () => {
    document.documentElement.lang = "he";
    document.documentElement.dir = "auto";
    expect(await rtl()).toEqual({ lang: "he", dir: "auto" });
  });
});
