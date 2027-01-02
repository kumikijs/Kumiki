import type { Pos, Token } from "./ast.ts";
import { isOneOf, UI_EVENTS } from "./event-names.ts";
import { listing } from "./listing.ts";

/** The words that start a definition, in the order the specification lists them. */
export const DEFINITION_WORDS = [
  "type",
  "slot",
  "effect",
  "reducer",
  "tile",
  "fn",
  "app",
  "theme",
  "motion",
  "test",
] as const;

type DefinitionWord = (typeof DEFINITION_WORDS)[number];

export const wordOf = (t: Token | undefined): string | undefined =>
  t?.kind === "ident" || t?.kind === "kw" ? t.value : undefined;

/** `t`, where it is a word a definition starts with. */
export function definitionWordOf(t: Token | undefined): DefinitionWord | undefined {
  const word = wordOf(t);
  return word !== undefined && isOneOf(DEFINITION_WORDS, word) ? word : undefined;
}

/** Whether a definition starts at `at`: a name follows its word, as none does a field's. */
export function opensDefinition(tokens: readonly Token[], at: number): boolean {
  return definitionWordOf(tokens[at]) !== undefined && tokens[at + 1]?.kind === "ident";
}

/** Whether the word at `at` is the first of its line and starts a definition in another language. */
function opensOtherDefinition(tokens: readonly Token[], at: number): boolean {
  const word = wordOf(tokens[at]);
  const starts = word !== undefined && OTHER_DEFINITIONS.some(([words]) => words.includes(word));
  return starts && wordOf(tokens[at + 1]) !== undefined;
}

const startsLine = (tokens: readonly Token[], at: number): boolean =>
  tokens[at - 1]?.pos.line !== tokens[at]?.pos.line;

/** Whether what follows the name of the definition that opens at `at` is what its layer has there. */
function goesOnAsDefined(tokens: readonly Token[], at: number): boolean {
  const isOp = (t: Token | undefined, ...values: string[]) =>
    t?.kind === "op" && values.includes(t.value);
  const after = tokens[at + 2];
  return (
    isOp(after, ":", "=", "(") || (wordOf(after) !== undefined && isOp(tokens[at + 3], "=", "."))
  );
}

/** Whether the line that `at` starts reads as a definition whose word is misspelt: `slto n : Int`. */
function opensMisspelt(tokens: readonly Token[], at: number): boolean {
  const isOnLine = (t: Token | undefined) => t?.pos.line === tokens[at]?.pos.line;
  const named = tokens[at]?.kind === "ident" && wordOf(tokens[at + 1]) !== undefined;
  return named && isOnLine(tokens[at + 2]) && goesOnAsDefined(tokens, at);
}

/**
 * The index of the first token from `from` on that another definition than the one at `start` starts
 * at, or the `eof` of its file. The words of a text that lacks its quotes may look like one, so
 * amid a line it has to go on as one too.
 */
export function nextDefinition(tokens: readonly Token[], start: number, from: number): number {
  const column = tokens[start]?.pos.col ?? 1;
  for (let at = from; at < tokens.length; at++) {
    const t = tokens[at]!;
    if (t.kind === "eof") return at;
    const first = startsLine(tokens, at);
    const named = t.pos.line === tokens[at + 1]?.pos.line && opensDefinition(tokens, at);
    if (named && (first || goesOnAsDefined(tokens, at))) return at;
    if (!first || t.pos.col > column) continue;
    if (opensOtherDefinition(tokens, at) || opensMisspelt(tokens, at)) return at;
  }
  return tokens.length - 1;
}

/** Whether the text at `at` starts no definition, and is part of the one at `start` before it. */
export function continuesDefinition(tokens: readonly Token[], start: number, at: number): boolean {
  const [t, before] = [tokens[at], tokens[start]];
  if (opensDefinition(tokens, at)) return false;
  if (t === undefined || before === undefined || t.pos.file?.path !== before.pos.file?.path) {
    return false;
  }
  return wordOf(t) === undefined || !startsLine(tokens, at) || t.pos.col > before.pos.col;
}

/** `t` as a message shows it. */
export function shownToken(t: Token): string {
  switch (t.kind) {
    case "eof":
      return "the end of the file";
    case "str":
      return `the text "${t.value.length > 20 ? `${t.value.slice(0, 20)}…` : t.value}"`;
    case "num":
      return `\`${t.raw}\``;
    default:
      return `\`${t.value}\``;
  }
}

const OPEN: Readonly<Record<string, string>> = { "(": ")", "[": "]", "{": "}", "<": ">" };

/** The text of `tokens`, spaced as a type or a call is. */
function textOf(tokens: readonly Token[]): string {
  const text = tokens.map((t) => {
    if (t.kind === "eof") return "";
    if (t.kind === "str") return JSON.stringify(t.value);
    if (t.kind === "num") return t.raw;
    return t.value === "," || t.value === ":" ? `${t.value} ` : t.value;
  });
  return text.join("").trim();
}

/** Where the parser stopped, read by the tokens around it: 0 is the one it could not take. */
class Stop {
  private readonly tokens: readonly Token[];
  private readonly at: number;
  /** The token the parser required there, where it was one. */
  readonly expected: string | undefined;
  /** The word of the definition being read, and where it is from the stop. */
  readonly definition: { word: DefinitionWord; from: number } | undefined;

  constructor(tokens: readonly Token[], at: number, expected: string | undefined) {
    this.tokens = tokens;
    this.at = at;
    this.expected = expected;
    let start = at - 1;
    while (start >= 0 && !opensDefinition(tokens, start)) start--;
    const word = wordOf(tokens[start]) as DefinitionWord | undefined;
    this.definition = word === undefined ? undefined : { word, from: start - at };
  }

  token(offset: number): Token | undefined {
    return this.tokens[this.at + offset];
  }

  /** Whether the symbols or the words from `offset` on are `values`. */
  is(offset: number, ...values: string[]): boolean {
    return values.every((value, i) => {
      const t = this.token(offset + i);
      return t !== undefined && t.kind !== "eof" && t.kind !== "str" && t.value === value;
    });
  }

  word(offset: number): string | undefined {
    return wordOf(this.token(offset));
  }

  /** Whether the two symbols from `offset` on are written as one. */
  touches(offset: number): boolean {
    const [a, b] = [this.token(offset)?.pos, this.token(offset + 1)?.pos];
    return a !== undefined && b !== undefined && a.line === b.line && a.col + 1 === b.col;
  }

  /** The offset of the symbol that closes the one at `offset`, in the same definition. */
  closing(offset: number): number | undefined {
    const open = this.token(offset);
    if (open?.kind !== "op") return undefined;
    const close = OPEN[open.value];
    for (let i = offset, depth = 0; ; i++) {
      const t = this.token(i);
      if (t === undefined || t.kind === "eof") return undefined;
      if (opensDefinition(this.tokens, this.at + i)) return undefined;
      if (t.kind !== "op") continue;
      if (t.value === open.value) depth++;
      if (t.value === close && --depth === 0) return i;
    }
  }

  /** The offset of the symbol that the one at `offset` closes. */
  opening(offset: number, open: string, close: string): number | undefined {
    const from = this.definition?.from ?? 0;
    for (let i = offset, depth = 0; i > from; i--) {
      if (this.is(i, close)) depth++;
      if (this.is(i, open) && --depth === 0) return i;
    }
    return undefined;
  }

  /** The offset of the bracket the stop is inside of, in its definition. */
  enclosing(): number | undefined {
    const from = this.definition?.from ?? 0;
    for (let i = -1, closed = 0; i > from; i--) {
      if (this.is(i, ")") || this.is(i, "]") || this.is(i, "}")) closed++;
      if ((this.is(i, "(") || this.is(i, "[") || this.is(i, "{")) && closed-- === 0) return i;
    }
    return undefined;
  }

  isInside(open: string): boolean {
    const at = this.enclosing();
    return at !== undefined && this.is(at, open);
  }

  /** Whether the stop is in a definition of `word`. */
  isIn(word: DefinitionWord): boolean {
    return this.definition?.word === word;
  }

  /** Whether the definition being read has `word` before the stop. */
  follows(word: string): boolean {
    for (let i = -1; i > (this.definition?.from ?? 0); i--) if (this.is(i, word)) return true;
    return false;
  }

  /** The name of the definition being read. */
  get name(): string {
    return (this.definition && this.word(this.definition.from + 1)) ?? "";
  }

  /** The offset of the definition's name. */
  get nameAt(): number {
    return (this.definition?.from ?? 0) + 1;
  }

  text(from: number, to: number): string {
    return textOf(this.tokens.slice(this.at + from, this.at + to));
  }

  /** Whether the token at `offset` can be the last of a value. */
  endsValue(offset: number): boolean {
    const t = this.token(offset);
    if (t === undefined || t.kind === "eof") return false;
    if (t.kind === "op") return t.value === ")" || t.value === "]" || t.value === "}";
    return t.kind !== "kw" || t.value === "true" || t.value === "false" || t.value === "now";
  }
}

type Mistake = string | { readonly said: string; readonly at: number } | undefined;

export const COMMENT_FORM = "A comment starts with `#` and ends with its line";

const isCapitalised = (name: string | undefined): name is string =>
  name !== undefined && /^[A-Z]/.test(name);

const LAMBDA =
  "There is no function value: where one is taken, write an expression of `$1`, as in `.map($1.title)`";

/** A type's arguments in `<…>` or `[…]`, which the parser stops at or, in an expression, after. */
function typeArguments(s: Stop): Mistake {
  const open = s.is(0, "<") ? 0 : s.is(-1, ">") ? s.opening(-1, "<", ">") : undefined;
  if (open !== undefined && isCapitalised(s.word(open - 1))) {
    const close = s.closing(open);
    const args = close === undefined ? "…" : rewritten(s.text(open + 1, close));
    return {
      said: `The arguments of a type go in parentheses: \`${s.word(open - 1)}(${args})\``,
      at: open,
    };
  }
  const name = s.word(-1);
  if (!s.is(0, "[") || name === undefined) return undefined;
  if (s.is(1, "]")) return `A list type is written \`List(${name})\``;
  const close = s.closing(0);
  const args = close === undefined ? "…" : rewritten(s.text(1, close));
  return `The arguments of a type go in parentheses: \`${name}(${args})\``;
}

const rewritten = (args: string): string => args.replace(/[<[]/g, "(").replace(/[>\]]/g, ")");

const RECORD_WORDS = ["record", "struct", "object", "interface", "Record", "Object"];

const BOOLEAN_WORDS: Readonly<Record<string, string>> = { and: "&&", or: "||" };

const LITERAL_TYPES: readonly (readonly [RegExp, string])[] = [
  [/^"/, "Text"],
  [/^-?\d+$/, "Int"],
  [/^-?\d+\.\d+$/, "Float"],
  [/^(true|false)$/, "Bool"],
];

const typeOfLiteral = (text: string): string =>
  LITERAL_TYPES.find(([literal]) => literal.test(text))?.[1] ?? "…";

const INITIAL_VALUES: Readonly<Record<string, string>> = {
  Int: "0",
  Float: "0.0",
  Text: '""',
  Bool: "false",
  List: "[]",
  Map: "{}",
  Set: "{}",
  Option: "None",
};

/** How the definition a word of another language starts is written here. */
const OTHER_DEFINITIONS: readonly (readonly [
  words: readonly string[],
  said: (name: string) => string,
])[] = [
  [
    ["let", "const", "var", "val", "state", "signal"],
    (name) =>
      `\`slot ${name} : Int = 0\` holds a value that changes, and \`fn ${name}() -> Int = …\` computes one`,
  ],
  [["function", "func", "def"], (name) => `a function is \`fn ${name}(x: Int) -> Int = …\``],
  [["component", "view", "widget"], (name) => `a part of the screen is \`tile ${name} = …\``],
  [["enum", "union"], (name) => `a choice is \`type ${name} = A | B\``],
  [["interface", "struct", "class", "record"], (name) => `a record is \`type ${name} = {…}\``],
  [
    ["action", "handler", "event"],
    (name) => `what an event does is \`reducer ${name} on=… do= …\``,
  ],
  [["store", "data"], (name) => `state is a \`slot ${name} : … = …\``],
  [
    ["import", "export", "module", "package", "use"],
    () => "every file of a program sees every definition, with no `import` or `export`",
  ],
  [
    ["style", "styles", "css"],
    () => 'how a tile looks is written on it, as in `{pad: "md"}`, and shared tokens in a `theme`',
  ],
];

/** What `tile Row(task: Task)` declares, as the one input a tile has. */
function tileInput(s: Stop, open: number): string {
  const close = s.closing(open);
  const params = close === undefined ? "" : s.text(open + 1, close);
  const one = /^[\w-]+: ([^,]+)$/.exec(params)?.[1];
  const type = one ?? (params.includes(": ") ? `{${params}}` : "…");
  return `A tile takes one input, declared with \`in=\` and read as \`$1\`: \`tile ${s.name} in=${type} = …\``;
}

/** The mistakes that are known by the tokens around the stop, each with the right form. */
const MISTAKES: readonly ((s: Stop) => Mistake)[] = [
  (s) => (s.is(0, "-", "-") && s.touches(0) ? COMMENT_FORM : undefined),
  (s) => {
    const op = s.is(-1, "==") ? "==" : s.is(-1, "!=") ? "!=" : undefined;
    return op !== undefined && s.is(0, "=") && !s.is(1, ">")
      ? { said: `There is no \`${op}=\`: write \`${op}\``, at: -1 }
      : undefined;
  },
  // A type that goes on as it does in another language.
  (s) => {
    if (!s.isIn("type") || s.enclosing() !== undefined || !s.endsValue(-1)) return undefined;
    if (s.follows("where") && ["&&", "and", ","].some((w) => s.is(0, w))) {
      return "A second condition has a `where` of its own: `Text where nonempty where email`";
    }
    if (s.follows("where") && ["||", "or"].some((w) => s.is(0, w))) {
      return "Every condition of a type holds: there is no `or`, and `one-of(A, B)` lists values";
    }
    const variant = s.word(s.is(0, ",") ? 1 : 0);
    return isCapitalised(variant)
      ? `The variants of a union are separated by \`|\`: \`… | ${variant}\``
      : undefined;
  },
  (s) => {
    const op = BOOLEAN_WORDS[s.word(0) ?? ""];
    return op !== undefined && s.endsValue(-1)
      ? `\`${s.word(0)}\` is no operator: write \`${op}\``
      : undefined;
  },
  typeArguments,
  (s) => {
    const word = s.word(-1);
    return s.is(0, "{") && word !== undefined && RECORD_WORDS.includes(word) && !s.is(-2, "type")
      ? {
          said: "A record type is written `{name: Text, …}`, with no word before the `{`",
          at: -1,
        }
      : undefined;
  },
  // Lambdas, before the `=` and the `|` in them are read as something else.
  (s) => {
    if (s.is(0, "=", ">") && s.touches(0)) {
      return s.expected === "->" ? "Write `->` here, not `=>`" : LAMBDA;
    }
    if (s.is(0, "fn", "(")) return LAMBDA;
    const bars = s.is(0, "|") && s.word(1) !== undefined && (s.is(2, "|") || s.is(2, ","));
    return bars && (s.is(-1, "(") || s.is(-1, ",")) ? LAMBDA : undefined;
  },
  (s) => {
    if (!s.is(0, ".", ".")) return undefined;
    const name = s.word(3) ?? "xs";
    return s.isInside("[")
      ? `There is no \`...\`: \`${name}.push(x)\` adds to a list, and \`${name}.concat(ys)\` joins two`
      : `There is no \`...\`: \`${name}.copy(name=…)\` changes fields of a record, and \`${name}.insert(key, …)\` an entry of a Map`;
  },
  (s) =>
    s.is(0, "with") && s.is(-2, "{")
      ? `A record with some fields changed is \`${s.word(-1) ?? "r"}.copy(name=…)\``
      : undefined,
  // A statement.
  (s) => {
    if (s.expected !== ":=") return undefined;
    const name = s.word(-1);
    if (name === "return")
      return { said: "There is no `return`: a reducer ends after its last statement", at: -1 };
    const declares = name === "set" || name === "const" || name === "var";
    if (declares && s.word(0) !== undefined) {
      return {
        said: `A slot is assigned with no word before it, \`${s.word(0)} := …\`, and \`let ${s.word(0)} = …\` names a value`,
        at: -1,
      };
    }
    const place = name ?? "x";
    if (s.is(0, "=")) return `A slot is assigned with \`:=\`: \`${place} := …\``;
    const op = ["+", "-", "*", "/"].find((o) => s.is(0, o));
    if (op !== undefined && s.is(1, "=")) {
      return `There is no \`${op}=\`: write \`${place} := ${place} ${op} …\``;
    }
    if (op !== undefined && s.is(1, op)) {
      return `There is no \`${op}${op}\`: write \`${place} := ${place} ${op} 1\``;
    }
    return s.is(0, "(")
      ? `A call alone is no statement: an effect is emitted with \`emit ${place}(…)\``
      : undefined;
  },
  (s) => {
    if (!s.is(0, ":=") || !s.isIn("reducer") || !s.follows("match")) return undefined;
    return (
      "An arm of a `match` that is a value is a value, with no `:=`. Put that `match` in " +
      "parentheses, `(match … with …)`, for the arms after it to be the outer one's"
    );
  },
  (s) =>
    s.is(0, ",") && s.isIn("reducer") && s.enclosing() === undefined
      ? "Statements are separated by a new line or `;`, not by `,`"
      : undefined,
  (s) =>
    s.expected === "(" && s.is(-2, "emit")
      ? `An effect is emitted by a call: \`emit ${s.word(-1)}()\``
      : undefined,
  (s) =>
    s.expected === "(" && s.is(-4, "emit") && s.is(-2, ".")
      ? `An effect is emitted by a call: \`emit ${s.word(-3)}.${s.word(-1)}()\``
      : undefined,
  // A name or a comparison with the other language's `=`.
  (s) =>
    s.is(0, "=") && (s.expected === "then" || s.expected === "," || s.expected === "with")
      ? "`=` compares nothing: write `==`"
      : undefined,
  (s) =>
    s.is(0, "=") && s.expected === ":" && s.isInside("{")
      ? `In \`{ }\` a name is followed by \`:\`: \`${s.word(-1)}: …\``
      : undefined,
  (s) =>
    s.is(0, ":") && s.word(-1) !== undefined && (s.is(-2, "(") || s.is(-2, ",")) && s.isInside("(")
      ? `An argument is named with \`=\`: \`${s.word(-1)}=…\``
      : undefined,
  (s) =>
    s.is(0, ";") && s.enclosing() !== undefined && !s.isIn("reducer")
      ? "Items are separated by `,`, not by `;`"
      : undefined,
  // The words of `if`, `match` and `for`.
  (s) =>
    s.expected === "then" ? "An `if` has `then` after its condition: `if … then …`" : undefined,
  (s) =>
    s.expected === "else"
      ? s.isIn("tile")
        ? "An `if` that chooses a tile has an `else`: `if … then … else …`. `when(…, …)` shows a tile or nothing"
        : "An `if` that is a value has an `else`: `if … then … else …`"
      : undefined,
  (s) =>
    s.expected === "with"
      ? "A `match` has `with` after its value, and a `|` before each pattern: `match … with | Some(x) -> … | None -> …`"
      : undefined,
  (s) => {
    if (s.is(-1, "for") && s.is(0, "(")) return "`for` takes no parentheses: `for x in xs …`";
    return s.expected === "in" && s.is(-2, "for")
      ? `A \`for\` has \`in\` between the name and the list: \`for ${s.word(-1)} in …\``
      : undefined;
  },
  // The head of a definition.
  (s) => {
    if (!s.isIn("tile")) return undefined;
    if (s.is(0, "(") && s.nameAt === -1) return tileInput(s, 0);
    if (s.is(0, "(") && s.is(-2, "in", "=")) return tileInput(s, 0);
    return undefined;
  },
  (s) =>
    s.isIn("reducer") && s.nameAt === -1 && s.expected === "on"
      ? s.is(0, "(")
        ? "A reducer takes no parameters: it reads what the event carries, as in `$event.id`"
        : `A reducer names its event, then its statements: \`reducer ${s.name} on=ui.click(Btn) do= …\``
      : undefined,
  (s) => {
    const event = s.word(-1);
    return s.isIn("reducer") &&
      s.expected === "." &&
      event !== undefined &&
      isOneOf(UI_EVENTS, event)
      ? { said: `What the user does to a tile is written \`ui.${event}(…)\``, at: -1 }
      : undefined;
  },
  (s) => {
    if (!s.isIn("slot") || s.enclosing() !== undefined) return undefined;
    if (s.expected === ":" && s.nameAt === -1) {
      const type = s.is(0, "=") ? typeOfLiteral(s.text(1, s.is(1, "-") ? 3 : 2)) : "Int";
      return `A slot has a type: \`slot ${s.name} : ${type} = …\``;
    }
    if (s.expected !== "=") return undefined;
    const type = s.text(s.nameAt + 2, 0);
    return `A slot has an initial value: \`slot ${s.name} : ${type} = ${INITIAL_VALUES[/^\w+/.exec(type)?.[0] ?? ""] ?? "…"}\``;
  },
  (s) => {
    if (!s.isIn("fn")) return undefined;
    if (s.expected === ":" && s.isInside("(")) {
      return `A parameter has a type: \`${s.word(-1)}: Int\``;
    }
    if (s.is(0, ":") && s.expected === "=") {
      return `The type of a \`fn\`'s result follows \`->\`: \`fn ${s.name}(…) -> Int = …\``;
    }
    if (s.is(0, "{") && s.expected === "=") {
      return "The body of a `fn` is one expression after `=`, with no braces and no `return`";
    }
    return s.is(0, ">") && s.is(-1, "=")
      ? { said: `The body of a \`fn\` follows \`=\`: \`fn ${s.name}(…) = …\``, at: -1 }
      : undefined;
  },
  (s) =>
    s.isIn("app") && s.nameAt === -1 && (s.is(0, "{") || s.is(0, "="))
      ? `The clauses of an \`app\` follow its name, with no \`=\` or braces: \`app ${s.name} caps=[] routes={…}\``
      : undefined,
  (s) =>
    s.expected === "->" && s.is(0, ":") && s.token(-1)?.kind === "str"
      ? 'A route is written with `->`: `"/" -> Home`'
      : undefined,
  (s) =>
    s.is(-1, "return") && !s.is(0, "=")
      ? { said: "There is no `return`: the body of a `fn` is its value", at: -1 }
      : undefined,
];

/** The mistake the parser stopped at, when it is a known one: what to say of it, and where. */
export function mistakeAt(
  tokens: readonly Token[],
  pos: Pos,
  expected: string | undefined,
): { said: string; pos: Pos } | undefined {
  const at = tokens.findIndex((t) => t.pos === pos);
  if (at < 0) return undefined;
  const stop = new Stop(tokens, at, expected);
  // What a definition lacks at its end is not where the next one starts.
  const here = at > 0 && (stop.token(0)?.kind === "eof" || opensDefinition(tokens, at)) ? -1 : 0;
  for (const recognise of MISTAKES) {
    const mistake = recognise(stop);
    if (mistake === undefined) continue;
    const found = typeof mistake === "string" ? { said: mistake, at: here } : mistake;
    return { said: found.said, pos: stop.token(found.at)?.pos ?? pos };
  }
  return undefined;
}

/** What is said of a token that starts no definition. */
export function noDefinition(tokens: readonly Token[], t: Token): string {
  const next = tokens[tokens.indexOf(t) + 1];
  const word = wordOf(t);
  const name = wordOf(next) ?? "name";
  const other = OTHER_DEFINITIONS.find(([words]) => word !== undefined && words.includes(word));
  if (other !== undefined) return `\`${word}\` starts no definition: ${other[1](name)}`;
  const words = DEFINITION_WORDS.map((w) => `\`${w}\``);
  return `Expected a definition, which starts with ${listing(words, "or")}, but got ${shownToken(t)}`;
}
