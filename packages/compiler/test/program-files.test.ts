import {
  check,
  compile,
  joinFiles,
  type KumikiError,
  lex,
  parse,
  placeOf,
  rewriteFile,
  type SourceFile,
  splitFiles,
  toJsonDiagnostic,
} from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";

const APP = `app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

const file = (path: string, text: string): SourceFile => ({ path, text });

const checked = (...files: SourceFile[]): KumikiError[] => check(parse(lex(joinFiles(files))));

const summary = (d: KumikiError): string => `${d.code} ${placeOf(d.pos)}`;

/** The message the lexer or the parser refuses the program `files` make up with. */
function refusal(...files: SourceFile[]): string {
  try {
    parse(lex(joinFiles(files)));
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("the program parsed");
}

describe("the text of a program in several files", () => {
  it.each([
    ["ending in a line break", "slot a : Int = 0\n"],
    ["ending without one", "slot a : Int = 0"],
    ["with CRLF line breaks", "slot a : Int = 0\r\nslot b : Int = 1\r\n"],
    ["opening with a byte order mark", "\uFEFFslot a : Int = 0\n"],
    ["empty", ""],
    ["only line breaks", "\n\n"],
  ])("gives back a file %s as it was", (_what, text) => {
    const files = [file("a.kumiki", text), file("b/c.kumiki", text), file("d.kumiki", APP)];
    expect(splitFiles(joinFiles(files))).toEqual(files);
  });

  it("gives back no files as none", () => {
    expect(splitFiles(joinFiles([]))).toEqual([]);
  });

  it("goes in the order of the files' paths", () => {
    const files = [file("b.kumiki", "# b"), file("a/z.kumiki", "# a/z"), file("a.kumiki", "# a")];
    expect(splitFiles(joinFiles(files))?.map((f) => f.path)).toEqual([
      "a.kumiki",
      "a/z.kumiki",
      "b.kumiki",
    ]);
  });

  it("is told from the text of one file", () => {
    expect(splitFiles(APP)).toBeUndefined();
    expect(splitFiles("")).toBeUndefined();
  });

  it.each([
    ["rewrites one file and leaves the others as they are", "b.kumiki", "# b\r\n# more\r\n"],
    ["adds the file it names when there is none", "c.kumiki", "# more\r\n"],
  ])("%s", (_what, path, text) => {
    const files = [file("a.kumiki", "# a"), file("b.kumiki", "# b\r\n")];
    const next = rewriteFile(joinFiles(files), path, (was) => `${was}# more\r\n`);
    const others = files.filter((f) => f.path !== path);
    expect(splitFiles(next)).toEqual([...others, file(path, text)]);
  });

  it("rewrites the text of one file whole", () => {
    expect(rewriteFile("# a\n", undefined, (was) => `${was}# more\n`)).toBe("# a\n# more\n");
  });

  it("refuses a file with the character that marks where one starts", () => {
    expect(() => joinFiles([file("a.kumiki", `slot a : Text = "\u001C"`)])).toThrow(
      "a.kumiki holds the control character U+001C",
    );
  });
});

describe("a mark that no line break ends", () => {
  it.each([
    ["on its own", "\u001C", "1:1"],
    ["with the start of a path", "\u001Capp.kumiki", "1:1"],
    ["after a file", `${joinFiles([file("a.kumiki", "")])}\n\u001Cb.kumiki`, "a.kumiki:2:1"],
  ])("is refused %s", (_what, source, at) => {
    expect(() => lex(source)).toThrow(`Lex error at ${at}: Unexpected character "\u001C"`);
  });
});

describe("a program in several files", () => {
  const SLOTS = file("slots.kumiki", "slot n : Int = 0\n");
  const TILES = file("tiles.kumiki", "\ntile App = column(text(n))\n");

  it("is one namespace, whichever file a definition is in", () => {
    expect(checked(file("app.kumiki", APP), TILES, SLOTS)).toEqual([]);
  });

  it("compiles as the same definitions in one file do", () => {
    const opts = { runtimeSpecifier: "./runtime.js" };
    const several = compile(joinFiles([file("app.kumiki", APP), SLOTS, TILES]), opts);
    const one = compile(`${APP}\n${SLOTS.text}\n${TILES.text}`, opts);
    if (several.kind !== "ok" || one.kind !== "ok") throw new Error("compile failed");
    expect(several.js).toBe(one.js);
  });

  it("places a diagnostic at the line of its file", () => {
    const [undef, ...rest] = checked(
      file("app.kumiki", APP),
      file("tiles.kumiki", "# one\n# two\ntile App = column(text(missing))\n"),
    );
    expect(rest).toEqual([]);
    expect(undef && toJsonDiagnostic(undef)).toMatchObject({
      code: "E0103",
      file: "tiles.kumiki",
      line: 3,
      col: 24,
    });
  });

  it("names no file in the diagnostic of a program in one", () => {
    const [undef] = check(parse(lex(`${APP}tile App = column(text(missing))\n`)));
    expect(undef && toJsonDiagnostic(undef)).not.toHaveProperty("file");
  });

  it("reports a name defined in two files at the later one, and says where the first is", () => {
    const found = checked(
      file("app.kumiki", APP),
      file("a.kumiki", "\nslot n : Int = 0\n"),
      file("b.kumiki", "tile App = column(text(n))\nslot n : Int = 1\n"),
    );
    expect(found.map(summary)).toEqual(["E0007 b.kumiki:2:1"]);
    expect(found[0]?.message).toContain("first at a.kumiki:2:1");
  });

  it("reports a second app at the later file, and says where the first is", () => {
    const found = checked(
      SLOTS,
      TILES,
      file("a.kumiki", APP),
      file("b.kumiki", `# the other\n${APP.replace("app A", "app B")}`),
    );
    expect(found.map(summary)).toEqual(["E0004 b.kumiki:2:1"]);
    expect(found[0]?.message).toContain("the first at a.kumiki:1:1");
  });

  it.each([
    ["a definition its file cuts short", "tile App = column(", "Expected a value"],
    ["a string its file leaves open", 'slot t : Text = "open\n', "Unterminated string"],
  ])("does not finish in the next file %s", (_what, cut, message) => {
    const refused = refusal(
      file("a.kumiki", `# one\n${cut}`),
      file("b.kumiki", `text("x"))\n${APP}`),
    );
    expect(refused).toContain(message);
    expect(refused).toMatch(/ at a\.kumiki:2:\d+: /);
  });

  it("does not run a comment on a file's last line into the next file", () => {
    expect(checked(file("app.kumiki", `${APP}# the end`), SLOTS, TILES)).toEqual([]);
  });

  it("names the file in a message that points elsewhere in the program", () => {
    const found = checked(
      file("app.kumiki", APP),
      file(
        "tiles.kumiki",
        `type Two = A | B
slot x : Two = A
slot y : Two = A
tile App = column(text(match x with
  | A -> match y with
    | A -> "aa"
    | B -> "ab"
    | B -> "b"))
`,
      ),
    );
    expect(found.filter((d) => d.code === "W0219").map((d) => d.message)).toEqual([
      expect.stringContaining("the match at tiles.kumiki:5:"),
    ]);
  });
});
