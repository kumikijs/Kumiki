import { lex } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { soleMessageOf } from "./helpers/diagnostics.ts";
import { withRoot } from "./helpers/programs.ts";

/** `text` as a literal the lexer reads back to it: each code point as a `\u{…}` escape. */
const everyCharEscaped = (text: string): string =>
  `"${[...text].map((c) => `\\u{${(c.codePointAt(0) ?? 0).toString(16)}}`).join("")}"`;

const defs = 'slot title : Text = ""';

describe("a text literal, quoted in a message", () => {
  const quoters = [
    {
      code: "E0205",
      tile: (lit: string) => `input(type="file", bind=${lit})`,
      quoted: /bind=(".*"); receive files/s,
    },
    {
      code: "E0229",
      tile: (lit: string) => `input(bind=${lit})`,
      quoted: /the text literal (".*"): a literal is a value/s,
    },
    {
      code: "E0230",
      tile: (lit: string) => `error(field=${lit})`,
      quoted: /the text literal (".*"): a literal is a value/s,
    },
  ];
  const texts: [string, string, string][] = [
    ["plain text", "title", '"title"'],
    ["a control character", "a\u0001b", '"a\\u{1}b"'],
    ["a backspace", "\b", '"\\u{8}"'],
    ["a form feed", "\f", '"\\u{c}"'],
    ["a newline, a tab and a return", "\n\t\r", '"\\n\\t\\r"'],
    ["a quote and a backslash", 'a"b\\c', '"a\\"b\\\\c"'],
    ["delete and a C1 control", "\u007f\u0085", '"\\u{7f}\\u{85}"'],
    ["an emoji", "😀", '"😀"'],
  ];

  it.each(
    quoters.flatMap((q) =>
      texts.map(([label, text, printed]) => [q.code, label, q, text, printed] as const),
    ),
  )("%s writes %s as a literal that reads back to it", (code, _label, q, text, printed) => {
    const message = soleMessageOf(code, withRoot(q.tile(everyCharEscaped(text)), defs));
    const quoted = q.quoted.exec(message)?.[1];
    expect(quoted).toBe(printed);
    const [token, ...rest] = lex(quoted ?? "");
    expect(token).toMatchObject({ kind: "str", value: text });
    expect(rest.map((t) => t.kind)).toEqual(["eof"]);
  });
});
