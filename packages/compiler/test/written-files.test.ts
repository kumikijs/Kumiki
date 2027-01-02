import { describe, expect, it } from "vitest";
import { parseSource, writtenFiles } from "../src/index.ts";

const filesOf = (source: string) => writtenFiles(parseSource(source).program);

describe("the files a program writes out the URL of", () => {
  it.each([
    ["an image", 'image(src="/a.png", alt="")'],
    ["an image whose src is in its block", 'image(alt="") {src: "/a.png"}'],
    ["a video", 'video(src="/a.png")'],
    ["what a link shows of the page", 'page(text("a"), og-image="/a.png")'],
    ["one in a loop, under a check", 'column(for t in ts when(t, image(src="/a.png")))'],
  ])("has the one of %s", (_, tile) => {
    expect(filesOf(`tile T = ${tile}`).map(({ url }) => url)).toEqual(["/a.png"]);
  });

  it("has each that an expression can come to", () => {
    const value = 'if a then "/a.png" else match b with | Some(_) -> "/b.png" | None -> c';
    expect(filesOf(`tile T = image(src=${value}, alt="")`).map(({ url }) => url)).toEqual([
      "/a.png",
      "/b.png",
    ]);
  });

  it("has those of app.meta, and no text that is none", () => {
    const app = `tile Home = page(text("/t.png"), title="/u.png")
app A caps=[] routes={"/" -> Home} init=[] meta={title: "/v.png", favicon: "/f.ico", og-image: "https://a.example/o.png"}`;
    expect(filesOf(app).map(({ url }) => url)).toEqual(["/f.ico", "https://a.example/o.png"]);
  });

  it("says where one is first written", () => {
    expect(filesOf('tile A = image(src="/a.png")\ntile B = image(src="/a.png")')).toEqual([
      { url: "/a.png", pos: { line: 1, col: 20 } },
    ]);
  });
});
