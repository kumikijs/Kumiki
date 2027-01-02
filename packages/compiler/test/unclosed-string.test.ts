import { lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { joinFiles } from "../src/program-files.ts";

/** What the lexer or the parser says of `src`, without its `… error at L:C: `. */
function refusal(src: string): { at: string; message: string } {
  try {
    parse(lex(src));
  } catch (e) {
    const [, at, message] = /^(?:Lex|Parse) error at ([^ ]+): ([\s\S]*)$/.exec(
      (e as Error).message,
    ) ?? ["", "", ""];
    return { at: at as string, message: message as string };
  }
  return expect.fail("the program parsed");
}

const MISSING = (at: string) => ` — does the string that starts at ${at} lack its closing quote?`;

const PROGRAM = `slot a : Text = "abc"
slot b : Text = "x"
slot c : Int = 0
# the "count of clicks
reducer add on=ui.click(Add#one) do= c := c + 1
tile Add = button(text="add", id="one")
tile Home = page(
  text("hello"),
  text("\\"quoted\\" and more"),
  Add,
)
app A
    caps   = []
    routes = {"/" -> Home, "/404" -> Home}
    init   = []
`;

/** `src` without the quote that ends \`string\`. */
const unclosed = (string: string, src = PROGRAM): string => {
  expect(src.split(string)).toHaveLength(2);
  return src.replace(string, string.slice(0, -1));
};

describe("an error after a string that lacks its closing quote", () => {
  it.each([
    ["the first definition", '"abc"', "1:17"],
    ["the second definition", '"x"', "2:17"],
    ["an argument", '"add"', "6:24"],
    ["the last argument of a line", '"one"', "6:34"],
    ["a line of a tile", '"hello"', "8:8"],
    ["a string with quotes of its own", '"\\"quoted\\" and more"', "9:8"],
  ])("names where the string starts in %s", (_, string, at) => {
    expect(refusal(unclosed(string)).message).toContain(MISSING(at));
  });

  it("is at the string itself in the last definition, and names no other", () => {
    const src = unclosed('"/404"', PROGRAM.replace('"/" -> Home, ', ""));
    expect(refusal(src)).toEqual({ at: "14:15", message: "Unterminated string" });
  });

  it("is named on a line whose next string runs on in its place", () => {
    expect(refusal(unclosed('"/"'))).toEqual({
      at: "14:32",
      message: `Unterminated string${MISSING("14:15")}`,
    });
  });

  it("names the first of two", () => {
    expect(refusal(unclosed('"x"', unclosed('"abc"'))).message).toContain(MISSING("1:17"));
    expect(refusal(unclosed('"hello"', unclosed('"abc"'))).message).toContain(MISSING("1:17"));
  });

  it("names the one before the error past a string meant to span lines", () => {
    const src = PROGRAM.replace('"abc"', '"two\nlines"');
    expect(refusal(unclosed('"hello"', src)).message).toContain(MISSING("9:8"));
  });

  it("names the file of a program of several", () => {
    const src = joinFiles([
      { path: "a.kumiki", text: 'slot z : Text = "one\nand two"\n' },
      { path: "b.kumiki", text: unclosed('"abc"') },
    ]);
    expect(refusal(src).message).toContain(MISSING("b.kumiki:1:17"));
  });
});

describe("an error beside a string meant to span lines", () => {
  const wrong = (string: string): string =>
    PROGRAM.replace('"abc"', string).replace("slot c : Int = 0", "slot c : Int = = 0");

  it.each([
    ["of prose", '"first line\nsecond line"'],
    ["of prose that reads like the language", '"type something\nslot machine\ntest it"'],
    ["of code", '"slot x : Int = 0\nslot y : Int = 1\nslot z : Int = 2\ntile T = page()"'],
    ["of an escaped line break", '"first line\\nsecond line"'],
  ])("says nothing of a string %s", (_, string) => {
    expect(refusal(wrong(string)).message).toBe("Unexpected token in expression");
  });

  it("says nothing of one in another file", () => {
    const src = joinFiles([
      { path: "a.kumiki", text: 'slot z : Text = "one\nand two"\n' },
      { path: "b.kumiki", text: wrong('"abc"') },
    ]);
    expect(refusal(src)).toEqual({
      at: "b.kumiki:3:16",
      message: "Unexpected token in expression",
    });
  });
});
