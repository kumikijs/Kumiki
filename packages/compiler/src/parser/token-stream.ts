import { isIntLiteral, type Pos, type Token } from "../ast.ts";
import { shownToken } from "../mistakes.ts";
import { SourceError } from "../source-error.ts";
import { MAX_TIMER_MS } from "../timer-limit.ts";

export class ParseError extends SourceError {
  /** The one symbol or word that can stand at `pos`, where there is one. */
  readonly expected: string | undefined;

  constructor(reason: string, pos: Pos, expected?: string) {
    super("Parse", reason, pos);
    this.expected = expected;
  }
}

/** What a message calls a token that is required for its kind alone. */
const TOKEN_KINDS: Readonly<Record<Token["kind"], string>> = {
  ident: "a name",
  kw: "a word",
  num: "a number",
  str: 'a text in `"`',
  op: "a symbol",
  bad: "a token",
  eof: "the end of the file",
};

// The typechecker holds a tile tree to this bound too, once its user tiles are inlined (E0237).
export const MAX_NESTING_DEPTH = 256;

/** Each unit of a `duration`, in milliseconds. */
const DURATION_UNITS: ReadonlyMap<string, number> = new Map([
  ["ms", 1],
  ["s", 1000],
  ["m", 60_000],
]);

const EXPRESSION_KEYWORDS = ["true", "false", "now", "null"] as const;

/** A reserved word that is a whole expression, which is what keeps it from naming a record field. */
export type ExpressionKeyword = (typeof EXPRESSION_KEYWORDS)[number];

export function isExpressionKeyword(word: string): word is ExpressionKeyword {
  return EXPRESSION_KEYWORDS.some((keyword) => keyword === word);
}

/** Whether `t` is spelled as a name, one the language reserves included. */
export function isWord(t: Token): t is Token & { kind: "ident" | "kw" } {
  return t.kind === "ident" || t.kind === "kw";
}

export function fieldNameOf(t: Token): string | undefined {
  return isWord(t) && !(t.kind === "kw" && isExpressionKeyword(t.value)) ? t.value : undefined;
}

/** A chain the parser is reading with a loop; see `TokenStream.startChain`. */
export interface Chain {
  /**
   * The measurement around the chain, with the steps so far folded in; `endChain` hands it back.
   */
  enclosing: number;
  /** How many levels under the chain's own level its operands and the steps so far reach. */
  below: number;
}

export class TokenStream {
  protected i = 0;
  /** How many nested parses deep the parser is, which the budget keeps off the stack's end. */
  protected depth = 0;
  /** The level of the tree being built that the node read next sits at. */
  protected level = 0;
  /** The deepest level a node of the part being measured sits at. */
  protected reached = 0;
  protected tokens: Token[];
  /** The names that written alone are a tag's value, which a first reading of the program tells. */
  protected readonly values: ReadonlySet<string>;
  /** Every name written alone that a member is called on with an argument list. */
  readonly calledNames = new Set<string>();

  /** The names the program declares a `fn` or a tile by, once one is asked for. */
  private declared: ReadonlySet<string> | undefined;

  constructor(tokens: Token[], values: ReadonlySet<string> = new Set()) {
    this.tokens = tokens;
    this.values = values;
  }

  /**
   * The one place the budget is refused, so every caller reports alike. A tile node's refusal
   * says what to change differently: a tile it moves out is inlined back where it is called.
   */
  protected refuseDepth(at: Pos, tile = false): never {
    const change = tile
      ? "moving part of a tile tree into another tile does not help, since every call to a tile is inlined back (E0237): repeat with a `for` over a collection, and choose between alternatives with `when` or `match`"
      : "extract part of this into a definition of its own";
    throw new ParseError(`Nesting is deeper than ${MAX_NESTING_DEPTH} levels — ${change}`, at);
  }

  /** Reads a node nested in the one being built: one parse deeper and one level deeper. */
  protected descend<T>(parseNested: () => T, tile = false): T {
    if (this.depth >= MAX_NESTING_DEPTH || this.level >= MAX_NESTING_DEPTH) {
      this.refuseDepth(this.peek().pos, tile);
    }
    this.depth += 1;
    this.level += 1;
    if (this.level > this.reached) this.reached = this.level;
    try {
      return parseNested();
    } finally {
      this.depth -= 1;
      this.level -= 1;
    }
  }

  /**
   * Reads what a pair of parentheses holds: one parse deeper, at the same level, since parentheses
   * build no node.
   */
  protected group<T>(parseInner: () => T): T {
    if (this.depth >= MAX_NESTING_DEPTH) this.refuseDepth(this.peek().pos);
    this.depth += 1;
    try {
      return parseInner();
    } finally {
      this.depth -= 1;
    }
  }

  /**
   * Reads an operand of a node the caller's loop builds over it: one level deeper, no parse deeper.
   * The loop's step has just charged that level, so the budget and `reached` already hold it.
   */
  protected under<T>(parseOperand: () => T): T {
    this.level += 1;
    try {
      return parseOperand();
    } finally {
      this.level -= 1;
    }
  }

  /**
   * Starts measuring the part read from here; returns the enclosing measurement for `measured` to
   * fold back in.
   */
  protected measure(): number {
    const enclosing = this.reached;
    this.reached = this.level;
    return enclosing;
  }

  /**
   * Ends the measurement `measure` started at this level: how many levels under it the part
   * reached, with `enclosing` folded back in.
   */
  protected measured(enclosing: number): number {
    const below = this.reached - this.level;
    if (enclosing > this.reached) this.reached = enclosing;
    return below;
  }

  /**
   * Accounts for a node the caller builds `below` levels under the current one without recursing.
   */
  protected charge(below: number, at: Pos): void {
    if (this.level + below >= MAX_NESTING_DEPTH) this.refuseDepth(at);
    if (this.level + below > this.reached) this.reached = this.level + below;
  }

  /**
   * Starts a chain the caller reads with a loop. A loop costs the parser no stack, but each step's
   * node sits over every operand read before it, and everything downstream walks those nodes by
   * recursion.
   */
  protected startChain(): Chain {
    return { enclosing: this.measure(), below: 0 };
  }

  protected chainStep(chain: Chain): void {
    chain.below = Math.max(chain.below, this.measured(chain.enclosing)) + 1;
    this.charge(chain.below, this.peek().pos);
    chain.enclosing = this.measure();
  }

  protected endChain(chain: Chain): void {
    this.measured(chain.enclosing);
  }

  protected peek(offset = 0): Token {
    return this.tokens[this.i + offset] ?? this.tokens[this.tokens.length - 1]!;
  }

  protected next(): Token {
    return this.tokens[this.i++] ?? this.tokens[this.tokens.length - 1]!;
  }

  protected eat<K extends Token["kind"]>(kind: K, value?: string): Extract<Token, { kind: K }> {
    const t = this.peek();
    if (t.kind !== kind || (value !== undefined && "value" in t && t.value !== value)) {
      this.refuse(value === undefined ? TOKEN_KINDS[kind] : `\`${value}\``, value);
    }
    this.next();
    return t as Extract<Token, { kind: K }>;
  }

  /** The name that stands for `what`, such as a tile or a type. */
  protected eatNameOf(what: string): Extract<Token, { kind: "ident" }> {
    if (!this.matchT("ident")) this.refuse(what);
    return this.eat("ident");
  }

  /** Refuses the next token, where `want` is required: the token `expected`, if it is one. */
  protected refuse(want: string, expected?: string): never {
    const t = this.peek();
    const reserved = t.kind === "kw" && expected === undefined ? ", a reserved word" : "";
    throw new ParseError(`Expected ${want}, got ${shownToken(t)}${reserved}`, t.pos, expected);
  }

  /** Whether the program declares a `fn` or a tile called `name`, before this token or after it. */
  protected isDeclared(name: string): boolean {
    this.declared ??= new Set(
      this.tokens.flatMap((t, i) => {
        const named = this.tokens[i + 1];
        const opens = t.kind === "kw" && (t.value === "fn" || t.value === "tile");
        return opens && named?.kind === "ident" ? [named.value] : [];
      }),
    );
    return this.declared.has(name);
  }

  /**
   * The items of a list whose opening was just read, through its `close`. A comma may follow the
   * last one, so an item can be added, moved or removed by its line alone.
   */
  protected eatItems(close: string, readItem: () => void): void {
    while (!this.matchOp(close)) {
      this.rejectEmptyItem();
      readItem();
      if (!this.matchOp(",")) {
        if (!this.matchOp(close)) this.refuse(`\`,\` or \`${close}\``, close);
        break;
      }
      this.next();
    }
    this.eat("op", close);
  }

  /** The `close` of a list with a fixed number of items, which a comma may come before too. */
  protected eatClose(close: string): void {
    if (this.matchOp(",")) this.next();
    this.rejectEmptyItem();
    this.eat("op", close);
  }

  private rejectEmptyItem(): void {
    if (!this.matchOp(",")) return;
    throw new ParseError(
      "This `,` has no item before it: write one `,` after each",
      this.peek().pos,
    );
  }

  protected matchTAt(offset: number, kind: Token["kind"], value?: string): boolean {
    const t = this.peek(offset);
    if (t.kind !== kind) return false;
    if (value !== undefined && "value" in t && t.value !== value) return false;
    return true;
  }

  /** Whether only the last `eof` is left: a program of several files has one at the end of each. */
  protected atEnd(): boolean {
    return this.i >= this.tokens.length - 1;
  }

  protected matchT(kind: Token["kind"], value?: string): boolean {
    return this.matchTAt(0, kind, value);
  }

  protected matchOp(value: string): boolean {
    return this.matchT("op", value);
  }

  protected matchKw(value: string): boolean {
    return this.matchT("kw", value);
  }

  protected matchAnyOp(ops: string[]): boolean {
    const t = this.peek();
    return t.kind === "op" && ops.includes(t.value);
  }

  /**
   * A number literal with an optional leading `-` and the text it is written as, or undefined
   * (nothing consumed) when no number starts here. The lexer emits the sign as its own operator,
   * so a `-` set apart from its digits is a ParseError at the `-`: only an expression has unary minus.
   */
  protected tryEatSignedNumberLit(): { value: number; raw: string } | undefined {
    if (this.matchOp("-") && this.matchTAt(1, "num")) {
      const sign = this.next();
      const t = this.eat("num");
      if (t.pos.line !== sign.pos.line || t.pos.col !== sign.pos.col + 1) {
        throw new ParseError(
          `A negative literal's "-" must touch its digits: write -${t.raw}`,
          sign.pos,
        );
      }
      return { value: -t.value, raw: `-${t.raw}` };
    }
    if (!this.matchT("num")) return undefined;
    const t = this.eat("num");
    return { value: t.value, raw: t.raw };
  }

  /** `tryEatSignedNumberLit`, where a number is required. */
  protected eatSignedNumberLit(): { value: number; raw: string } {
    // Not a number: `eat` throws the error that names what is there instead.
    return this.tryEatSignedNumberLit() ?? this.eat("num");
  }

  /** A number literal with the sign the lexer emits as its own operator. */
  protected eatSignedNumber(): number {
    return this.eatSignedNumberLit().value;
  }

  /**
   * A duration: an `int` and its unit, so a number written with a point is none. Each
   * is a wait the runtime hands a timer, so one the timer cannot hold is none either.
   */
  protected parseDuration(): number {
    const numTok = this.peek();
    const n = this.eatSignedNumberLit();
    const unitTok = this.eat("ident");
    const unit = unitTok.value;
    if (!isIntLiteral(n) || n.value < 0) {
      throw new ParseError(`Duration must be a whole number, 0 or more (got ${n.raw})`, numTok.pos);
    }
    const unitMs = DURATION_UNITS.get(unit);
    // At the unit, not at whatever follows it: the unit is what has to change.
    if (unitMs === undefined) {
      throw new ParseError(`Unknown duration unit "${unit}"`, unitTok.pos);
    }
    const ms = n.value * unitMs;
    if (ms > MAX_TIMER_MS) {
      throw new ParseError(
        `Duration must be at most ${MAX_TIMER_MS}ms, about 24.8 days (got ${n.raw}${unit})`,
        numTok.pos,
      );
    }
    return ms;
  }

  /** The name of a record's field, in a type, a literal, a `.copy` and an assigned path alike. */
  protected eatFieldName(): { value: string; pos: Pos } {
    const name = this.peekFieldName();
    this.next();
    return name;
  }

  protected peekFieldName(): { value: string; pos: Pos } {
    const t = this.peek();
    const value = fieldNameOf(t);
    if (value !== undefined) return { value, pos: t.pos };
    if (t.kind !== "kw") throw new ParseError("Expected a record field name", t.pos);
    throw new ParseError(
      t.value === "null"
        ? "`null` is not a record field name, and not a value — Kumiki has no null"
        : `\`${t.value}\` is a value, not a record field name`,
      t.pos,
    );
  }

  /** An identifier, or a keyword used where only a name can appear. */
  protected eatName(): { value: string; pos: Pos } {
    const t = this.peek();
    if (t.kind === "kw") {
      this.next();
      return { value: t.value, pos: t.pos };
    }
    return this.eat("ident");
  }
}
