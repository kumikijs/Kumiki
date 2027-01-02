import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type BuildOptions, buildFile } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { seed } from "./helpers/files.ts";

const program = (tile: string, meta = ""): string =>
  `tile Home = page(${tile})\napp A caps=[] routes={"/" -> Home} init=[] ${meta}\n`;

/** A program with `files` in the `public/` beside it, and where its builds go. */
function project(source: string, files: readonly string[] = []) {
  const file = seed(source);
  const at = (path: string): string => join(dirname(file), path);
  const put = (path: string): void => {
    mkdirSync(dirname(at(path)), { recursive: true });
    writeFileSync(at(path), path);
  };
  for (const path of files) put(`public/${path}`);
  const build = async (options: BuildOptions = {}, outdir = "out"): Promise<string[]> =>
    (await buildFile(file, at(outdir), options)).warnings.map(({ code, message, pos }) => {
      const quoted = message.match(/"[^"]*"/)?.[0];
      return `${code} ${quoted} at ${pos.line}:${pos.col}`;
    });
  const read = (path: string): string | null =>
    existsSync(at(path)) ? readFileSync(at(path), "utf8") : null;
  return { build, read, put };
}

const NO_FILE = 'text("a")';

describe("the files of public/", () => {
  it("go into the build as they are, in the directories they are in", async () => {
    const { build, read } = project(program(NO_FILE), ["a.svg", "img/deep/b.png", ".well-known/c"]);
    await build();
    expect(["a.svg", "img/deep/b.png", ".well-known/c"].map((path) => read(`out/${path}`))).toEqual(
      ["public/a.svg", "public/img/deep/b.png", "public/.well-known/c"],
    );
  });

  it.each([
    "index.html",
    "app.js",
    "runtime/core.js",
  ])("stop a build that writes a file of the name of one, %s", async (name) => {
    const { build, read } = project(program(NO_FILE), [name, "a.svg"]);
    await expect(build()).rejects.toThrow(name);
    expect(read("out/a.svg")).toBeNull();
  });

  it("may have a name that this build does not write", async () => {
    const { build, read } = project(program(NO_FILE), ["runtime/core.js"]);
    await build({ bundle: true });
    expect(read("out/runtime/core.js")).toBe("public/runtime/core.js");
  });

  it("stay where they are when the build goes into public/ itself, time after time", async () => {
    const { build, read } = project(program(NO_FILE), ["a.svg"]);
    for (const _ of [1, 2]) await build({}, "public");
    expect(read("public/a.svg")).toBe("public/a.svg");
    expect(read("public/app.js")).toContain("Home");
  });

  it("are copied into a directory of public/ without that directory", async () => {
    const { build, read } = project(program(NO_FILE), ["a.svg"]);
    for (const _ of [1, 2]) await build({}, "public/app");
    expect(read("public/app/a.svg")).toBe("public/a.svg");
    expect(read("public/app/app")).toBeNull();
  });

  it("are left to the page that a module is for", async () => {
    const { build, read } = project(program('image(src="/b.svg", alt="")'), ["a.svg"]);
    expect(await build({ module: true })).toEqual([]);
    expect(read("out/a.svg")).toBeNull();
  });
});

describe("a URL that a program writes out", () => {
  const image = (src: string) => program(`image(src=${JSON.stringify(src)}, alt="")`);

  it.each([
    "/a.svg",
    "a.svg",
    "/a.svg?v=2#x",
    "/%E5%99%A8.png",
    "/器.png",
  ])("is of a file of the build: %s", async (src) => {
    expect(await project(image(src), ["a.svg", "器.png"]).build()).toEqual([]);
  });

  it.each(["/b.svg", "b.svg", "/img"])("is warned of without one: %s", async (src) => {
    expect(await project(image(src), ["a.svg", "img/a.svg"]).build()).toEqual([
      `W0244 "${src}" at 1:28`,
    ]);
  });

  it.each([
    "https://a.example/b.svg",
    "//a.example/b.svg",
    "data:image/svg+xml,<svg/>",
    "",
  ])("is another's to have a file for: %s", async (src) => {
    expect(await project(image(src)).build()).toEqual([]);
  });

  it("may be of a file that was in the directory of the build before", async () => {
    const { build, put } = project(image("/b.svg"));
    put("out/b.svg");
    expect(await build()).toEqual([]);
  });

  it("is that of the icon of the app too", async () => {
    const source = program(NO_FILE, 'meta={favicon: "/favicon.ico"}');
    expect(await project(source).build()).toEqual(['W0244 "/favicon.ico" at 2:59']);
    expect(await project(source, ["favicon.ico"]).build()).toEqual([]);
  });

  it.each([
    ["a.svg", []],
    ["/my-app/a.svg", []],
    ["/a.svg", ['W0244 "/a.svg" at 1:28']],
    ["/shared/logo.svg", []],
    ["/my-app/b.svg", ['W0244 "/my-app/b.svg" at 1:28']],
  ])("is read from the base that the app is served under: %s", async (src, warnings) => {
    expect(await project(image(src), ["a.svg"]).build({ base: "/my-app/" })).toEqual(warnings);
  });
});
