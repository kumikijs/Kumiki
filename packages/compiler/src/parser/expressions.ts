import {
  type BinOp,
  type EndsOuterArm,
  type Expr,
  isNameAlone,
  type Pattern,
  type Pos,
  type Token,
} from "../ast.ts";
import { qualifiedCallee, readsBareMemberAsCall } from "../builtin-calls.ts";
import { ParseError } from "./token-stream.ts";
import { TypeParser } from "./types.ts";

type MatchNode<K, B> = {
  kind: K;
  scrutinee: Expr;
  arms: { pattern: Pattern; body: B }[];
  pos: Pos;
} & EndsOuterArm;

/** Stays in step with the AST's spelling of the prefix operators. */
type UnaryOp = Extract<Expr, { kind: "UnaryOp" }>["op"];

// Being a whole expression is what keeps these from naming a record field, so `{true: "on"}` is a
// Map. `null` is no value, but is read here so the checker reports it wherever it is written.
const EXPRESSION_KEYWORDS: ReadonlyMap<string, (pos: Pos) => Expr> = new Map([
  ["true", (pos: Pos): Expr => ({ kind: "Bool", value: true, pos })],
  ["false", (pos: Pos): Expr => ({ kind: "Bool", value: false, pos })],
  ["now", (pos: Pos): Expr => ({ kind: "Call", callee: "now", args: [], pos })],
  ["null", (pos: Pos): Expr => ({ kind: "Null", pos })],
]);

function calledKeywordMessage(keyword: string): string {
  return keyword === "null"
    ? "`null` takes no parentheses, and is not a value — Kumiki has no null"
    : `\`${keyword}\` is a value and takes no parentheses — write \`${keyword}\``;
}

function fieldNameOf(t: Token): string | undefined {
  if (t.kind === "ident") return t.value;
  if (t.kind === "kw" && !EXPRESSION_KEYWORDS.has(t.value)) return t.value;
  return undefined;
}

/** The call `Q.member` is where `member` belongs to a type or a namespace, never to a value. */
function memberCall(base: Expr, member: string, args: Expr[]): Expr | null {
  if (!isNameAlone(base) || !readsBareMemberAsCall(base.name, member)) return null;
  return { kind: "Call", callee: qualifiedCallee(base.name, member), args, pos: base.pos };
}

/** How a record literal reads the value of a field that has a grammar of its own, if `name` has one. */
export type FieldReader = (name: string) => (() => Expr) | undefined;

export class ExpressionParser extends TypeParser {
  /** The {@link FieldReader} of the record literal read next; taken by that literal alone. */
  private nextRecordFields: FieldReader | undefined;

  parseExpr(): Expr {
    return this.descend(() => this.parseExprNested());
  }

  protected parseExprNested(): Expr {
    if (this.matchKw("emit")) {
      const start = this.next();
      const effectTok = this.eat("ident");
      const effect = effectTok.value;
      this.eat("op", "(");
      const args: Expr[] = [];
      if (!this.matchOp(")")) {
        args.push(this.parseExpr());
        while (this.matchOp(",")) {
          this.next();
          args.push(this.parseExpr());
        }
      }
      this.eat("op", ")");
      return { kind: "EmitExpr", effect, args, effectPos: effectTok.pos, pos: start.pos };
    }
    return this.parseLogicOr();
  }

  protected parseLogicOr(): Expr {
    const chain = this.startChain();
    let lhs = this.parseLogicAnd();
    while (this.matchOp("||") || (this.matchOp("|") && !this.looksLikeMatchArm())) {
      this.chainStep(chain);
      const op = "|" as BinOp;
      this.next();
      const rhs = this.under(() => this.parseLogicAnd());
      lhs = { kind: "BinOp", op, lhs, rhs, pos: lhs.pos };
    }
    this.endChain(chain);
    return lhs;
  }

  // No expression continues with `->`, so a name, a name with `(…)`, or a `(…)` followed by `->`
  // can only start the next arm, whatever the name's case.
  protected looksLikeMatchArm(): boolean {
    const next = this.peek(1);
    // `_` never starts an expression, so `| _` is an arm even before its `->` is seen.
    if (next.kind === "ident" && next.value === "_") return true;
    if (next.kind === "ident") {
      const after = this.peek(2);
      if (after.kind === "op" && after.value === "->") return true;
      if (after.kind === "op" && after.value === "(") return this.arrowClosesParens(3);
    }
    if (next.kind === "op" && next.value === "(") return this.arrowClosesParens(2);
    return false;
  }

  protected arrowClosesParens(from: number): boolean {
    let depth = 1;
    let i = from;
    while (depth > 0) {
      const tok = this.peek(i);
      if (tok.kind === "eof") return false;
      if (tok.kind === "op" && tok.value === "(") depth++;
      else if (tok.kind === "op" && tok.value === ")") depth--;
      i++;
    }
    const after = this.peek(i);
    return after.kind === "op" && after.value === "->";
  }

  protected parseLogicAnd(): Expr {
    const chain = this.startChain();
    let lhs = this.parseCmp();
    while (this.matchOp("&&") || this.matchOp("&")) {
      this.chainStep(chain);
      this.next();
      const rhs = this.under(() => this.parseCmp());
      lhs = { kind: "BinOp", op: "&", lhs, rhs, pos: lhs.pos };
    }
    this.endChain(chain);
    return lhs;
  }

  protected parseCmp(): Expr {
    const chain = this.startChain();
    let lhs = this.parseAdd();
    while (this.matchAnyOp(["==", "!=", "<", ">", "<=", ">="])) {
      this.chainStep(chain);
      const op = this.eat("op").value as BinOp;
      const rhs = this.under(() => this.parseAdd());
      lhs = { kind: "BinOp", op, lhs, rhs, pos: lhs.pos };
    }
    this.endChain(chain);
    return lhs;
  }

  protected parseAdd(): Expr {
    const chain = this.startChain();
    let lhs = this.parseMul();
    while (this.matchAnyOp(["+", "-"])) {
      this.chainStep(chain);
      const op = this.eat("op").value as BinOp;
      const rhs = this.under(() => this.parseMul());
      lhs = { kind: "BinOp", op, lhs, rhs, pos: lhs.pos };
    }
    this.endChain(chain);
    return lhs;
  }

  protected parseMul(): Expr {
    const chain = this.startChain();
    let lhs = this.parseUnary();
    while (this.matchAnyOp(["*", "/", "%"])) {
      this.chainStep(chain);
      const op = this.eat("op").value as BinOp;
      const rhs = this.under(() => this.parseUnary());
      lhs = { kind: "BinOp", op, lhs, rhs, pos: lhs.pos };
    }
    this.endChain(chain);
    return lhs;
  }

  protected parseUnary(): Expr {
    const prefixes: { op: UnaryOp; pos: Pos }[] = [];
    while (true) {
      if (this.matchOp("-")) prefixes.push({ op: "-", pos: this.next().pos });
      else if (this.matchOp("!")) prefixes.push({ op: "!", pos: this.next().pos });
      else if (this.matchT("ident", "not")) prefixes.push({ op: "!", pos: this.next().pos });
      else break;
    }
    // The run's nodes sit over an operand read at this level, whose depth is known only once it
    // is read: the run is charged alone first, then on top of the operand, both at the operand's
    // first token.
    const at = this.peek().pos;
    this.charge(prefixes.length, at);
    if (prefixes.length === 0) return this.parsePostfix();
    const enclosing = this.measure();
    let e = this.parsePostfix();
    this.charge(this.measured(enclosing) + prefixes.length, at);
    for (const prefix of prefixes.reverse()) {
      e = { kind: "UnaryOp", op: prefix.op, rhs: e, pos: prefix.pos };
    }
    return e;
  }

  protected parsePostfix(): Expr {
    const chain = this.startChain();
    let e = this.parsePrimary();
    while (true) {
      if (this.matchOp(".")) {
        this.chainStep(chain);
        const dotTok = this.next();
        const fldTok = this.peek();
        if (e.kind === "Num" && fldTok.pos.line !== dotTok.pos.line) {
          throw new ParseError(
            `A float needs digits after the decimal point — write "${e.raw}.0"`,
            e.pos,
          );
        }
        if (fldTok.kind !== "ident" && fldTok.kind !== "kw") {
          if (e.kind === "Num") {
            throw new ParseError(
              `A float needs digits after the decimal point — write "${e.raw}.0"`,
              e.pos,
            );
          }
          throw new ParseError(`Expected field or method name`, fldTok.pos);
        }
        this.next();
        const fld = fldTok.value;
        if (this.matchOp("(")) {
          this.next();
          const args: Expr[] = [];
          const isCopyKwargs =
            fld === "copy" &&
            this.matchT("ident") &&
            this.matchTAt(1, "op", "=") &&
            !this.matchTAt(2, "op", "=");
          if (isCopyKwargs) {
            const fields: { kind: "RecordField"; name: string; value: Expr; pos: Pos }[] = [];
            const firstPos = this.peek().pos;
            const readKwarg = (): void => {
              const nameTok = this.eat("ident");
              this.eat("op", "=");
              const value = this.parseExpr();
              fields.push({ kind: "RecordField", name: nameTok.value, value, pos: nameTok.pos });
            };
            readKwarg();
            while (this.matchOp(",")) {
              this.next();
              readKwarg();
            }
            args.push({ kind: "RecordLit", fields, pos: firstPos } as Expr);
          } else if (!this.matchOp(")")) {
            args.push(this.parseExpr());
            while (this.matchOp(",")) {
              this.next();
              args.push(this.parseExpr());
            }
          }
          this.eat("op", ")");
          e = memberCall(e, fld, args) ?? {
            kind: "MethodCall",
            receiver: e,
            method: fld,
            args,
            pos: e.pos,
          };
        } else {
          e = memberCall(e, fld, []) ?? { kind: "FieldAccess", base: e, field: fld, pos: e.pos };
        }
      } else if (this.matchOp("[")) {
        this.chainStep(chain);
        this.next();
        const idx = this.parseExpr();
        this.eat("op", "]");
        e = { kind: "Index", base: e, index: idx, pos: e.pos };
      } else {
        break;
      }
    }
    this.endChain(chain);
    return e;
  }

  /**
   * Throws at a `(` written right after the value keyword just read. Nothing continues one with `(`,
   * so without this the `(` is reported by whatever reads next.
   */
  protected rejectCalledKeyword(keyword: string): void {
    if (this.matchOp("(")) throw new ParseError(calledKeywordMessage(keyword), this.peek().pos);
  }

  protected parsePrimary(): Expr {
    const t = this.peek();
    if (t.kind === "num") {
      this.next();
      return { kind: "Num", value: t.value, raw: t.raw, pos: t.pos };
    }
    if (t.kind === "str") {
      this.next();
      return { kind: "Str", value: t.value, pos: t.pos };
    }
    const expressionKeyword = t.kind === "kw" ? EXPRESSION_KEYWORDS.get(t.value) : undefined;
    if (t.kind === "kw" && expressionKeyword) {
      this.next();
      this.rejectCalledKeyword(t.value);
      return expressionKeyword(t.pos);
    }
    if (t.kind === "kw" && t.value === "if") {
      return this.parseIfExpr();
    }
    if (t.kind === "kw" && t.value === "let") {
      return this.parseLetIn();
    }
    if (t.kind === "kw" && t.value === "match") {
      return this.parseMatchExpr();
    }
    if (t.kind === "op" && t.value === "(") {
      this.next();
      if (this.matchOp(")")) {
        this.next();
        return { kind: "Unit", pos: t.pos };
      }
      const at = this.peek().pos;
      const enclosing = this.measure();
      const inner = this.group(() => this.parseExprNested());
      const below = this.measured(enclosing);
      if (this.matchOp(",")) {
        // A tuple is a node, with its first item under it as the others are.
        this.charge(below + 1, at);
        this.next();
        const items: [Expr, Expr, ...Expr[]] = [inner, this.parseExpr()];
        while (this.matchOp(",")) {
          this.next();
          items.push(this.parseExpr());
        }
        this.eat("op", ")");
        return { kind: "TupleLit", items, pos: t.pos };
      }
      this.eat("op", ")");
      return inner;
    }
    if (t.kind === "op" && t.value === "{") {
      return this.parseRecordOrMapLit();
    }
    if (t.kind === "op" && t.value === "[") {
      return this.parseListLit();
    }
    if (t.kind === "op" && t.value === "@") {
      this.next();
      const head = this.peek();
      if (head.kind !== "ident") {
        throw new ParseError(
          "Expected a theme group name after `@` (e.g. `@colors.surface`)",
          head.pos,
        );
      }
      this.next();
      const group = head.value;
      const path: string[] = [];
      while (this.matchOp(".")) {
        this.next();
        const seg = this.peek();
        if (seg.kind !== "ident") {
          throw new ParseError("Expected an identifier in a `@` token reference path", seg.pos);
        }
        this.next();
        path.push(seg.value);
      }
      if (path.length === 0) {
        throw new ParseError(
          `Token reference \`@${group}\` is missing a name (use \`@${group}.<name>\`)`,
          t.pos,
        );
      }
      return { kind: "TokenRef", group, path, pos: t.pos };
    }
    if (t.kind === "op" && t.value === "<") {
      this.next();
      const head = this.eat("ident");
      if (head.value === "any-id") {
        this.eat("op", ">");
        return { kind: "Wildcard", wild: "any-id", pos: t.pos };
      }
      if (head.value === "slots") {
        this.eat("op", ".");
        const slot = this.eat("ident");
        this.eat("op", ">");
        return { kind: "Wildcard", wild: "slot", slot: slot.value, slotPos: slot.pos, pos: t.pos };
      }
      throw new ParseError(
        `Unknown test wildcard "<${head.value}…>" (expected <any-id> or <slots.NAME>)`,
        head.pos,
      );
    }
    if (t.kind === "ident") {
      this.next();
      const name = t.value;
      const isQualifierReceiver = !!name[0] && name[0]! >= "A" && name[0]! <= "Z";
      if (
        isQualifierReceiver &&
        this.matchOp(".") &&
        (this.matchTAt(1, "ident") || this.matchTAt(1, "kw")) &&
        this.matchTAt(2, "op", "(")
      ) {
        this.next();
        const subTok = this.next();
        const sub = "value" in subTok ? String(subTok.value) : "";
        this.eat("op", "(");
        const args: Expr[] = [];
        if (!this.matchOp(")")) {
          args.push(this.parseExpr());
          while (this.matchOp(",")) {
            this.next();
            args.push(this.parseExpr());
          }
        }
        this.eat("op", ")");
        return { kind: "Call", callee: qualifiedCallee(name, sub), args, pos: t.pos };
      }
      if (this.matchOp("(")) {
        this.next();
        const args: Expr[] = [];
        if (!this.matchOp(")")) {
          args.push(this.parseExpr());
          while (this.matchOp(",")) {
            this.next();
            args.push(this.parseExpr());
          }
        }
        this.eat("op", ")");
        if (name[0] && name[0] >= "A" && name[0] <= "Z") {
          return args.length > 0
            ? { kind: "Variant", name, payload: args, pos: t.pos }
            : { kind: "Variant", name, payload: [], pos: t.pos, emptyParens: true };
        }
        return { kind: "Call", callee: name, args, pos: t.pos };
      }
      if (name[0] && name[0] >= "A" && name[0] <= "Z") {
        return { kind: "Variant", name, payload: [], pos: t.pos };
      }
      return { kind: "Ref", name, pos: t.pos };
    }
    if (t.kind === "op" && (t.value === "$1" || t.value === "$2")) {
      // never lexed as op since `$` is not in our op set; handled separately
    }
    throw new ParseError(`Unexpected token in expression`, t.pos);
  }

  protected parseIfExpr(): Expr {
    const start = this.eat("kw", "if");
    const cond = this.parseExpr();
    this.eat("kw", "then");
    const thenE = this.parseExpr();
    this.eat("kw", "else");
    const elseE = this.parseExpr();
    return { kind: "IfExpr", cond, consequent: thenE, alternate: elseE, pos: start.pos };
  }

  protected parseLetIn(): Expr {
    const start = this.eat("kw", "let");
    const nameTok = this.eat("ident");
    this.eat("op", "=");
    const value = this.parseExpr();
    this.eat("kw", "in");
    const body = this.parseExpr();
    return {
      kind: "LetIn",
      name: nameTok.value,
      namePos: nameTok.pos,
      value,
      body,
      pos: start.pos,
    };
  }

  protected parseMatchExpr(): Expr {
    return this.parseMatch("MatchExpr", () => this.parseExpr());
  }

  /**
   * The match that finished last and the index of the token after it, for a match finishing at
   * that same index to link.
   */
  private endedMatch: { node: EndsOuterArm; at: number } | undefined;

  // The value, statement and tile forms share this, so each holds a `match` to one arm or more.
  protected parseMatch<K extends string, B>(kind: K, parseBody: () => B): MatchNode<K, B> {
    const start = this.eat("kw", "match");
    const scrutinee = this.parseExpr();
    this.eat("kw", "with");
    const arms: { pattern: Pattern; body: B }[] = [];
    while (this.matchOp("|")) {
      this.next();
      const pattern = this.parsePattern();
      this.eat("op", "->");
      arms.push({ pattern, body: parseBody() });
    }
    if (arms.length === 0) throw new ParseError("match requires at least one arm", start.pos);
    const node: MatchNode<K, B> = { kind, scrutinee, arms, pos: start.pos };
    // No token lies between that match's end and this one's, so nothing closed it off: it ends
    // this match's last arm.
    if (this.endedMatch?.at === this.i) this.endedMatch.node.outer = start.pos;
    this.endedMatch = { node, at: this.i };
    return node;
  }

  protected parsePattern(): Pattern {
    return this.descend(() => this.parsePatternNested());
  }

  protected parsePatternNested(): Pattern {
    const t = this.peek();
    if (t.kind === "ident" && t.value === "_") {
      this.next();
      return { kind: "PWildcard", pos: t.pos };
    }
    if (t.kind === "ident") {
      const name = t.value;
      this.next();
      if (this.matchOp("(")) {
        this.next();
        const binds: string[] = [];
        if (!this.matchOp(")")) {
          binds.push(this.parsePatternBind());
          while (this.matchOp(",")) {
            this.next();
            binds.push(this.parsePatternBind());
          }
        }
        this.eat("op", ")");
        return { kind: "PVariant", name, binds, pos: t.pos };
      }
      // bare ident: capital → variant w/o payload, lowercase → bind
      if (name[0] && name[0] >= "A" && name[0] <= "Z") {
        return { kind: "PVariant", name, binds: [], pos: t.pos };
      }
      return { kind: "PBind", name, pos: t.pos };
    }
    if (this.matchOp("(")) {
      this.next();
      const items: Pattern[] = [this.parsePattern()];
      while (this.matchOp(",")) {
        this.next();
        items.push(this.parsePattern());
      }
      this.eat("op", ")");
      if (items.length < 2) {
        throw new ParseError("Tuple pattern requires at least 2 items", t.pos);
      }
      return { kind: "PTuple", items, pos: t.pos };
    }
    throw new ParseError("Expected pattern", t.pos);
  }

  protected parsePatternBind(): string {
    const t = this.peek();
    if (t.kind === "ident") {
      this.next();
      return t.value;
    }
    throw new ParseError("Expected pattern bind", t.pos);
  }

  /**
   * An expression whose fields, when it is a record literal, `read` may read by a grammar of their
   * own. A record nested in those fields reads its own as expressions unless `read` says otherwise.
   */
  protected parseRecordReading(read: FieldReader): Expr {
    if (this.matchOp("{")) this.nextRecordFields = read;
    try {
      return this.parseExpr();
    } finally {
      this.nextRecordFields = undefined;
    }
  }

  protected parseRecordOrMapLit(): Expr {
    const start = this.eat("op", "{");
    const readField = this.nextRecordFields;
    this.nextRecordFields = undefined;
    if (this.matchOp("}")) {
      this.next();
      return { kind: "MapLit", entries: [], pos: start.pos };
    }
    // A word followed by `=`, `,` or `}` starts no Map entry, so it is a record's first field even
    // when it cannot name one; the field loop refuses it there.
    const k0 = this.peek();
    const k1 = this.peek(1);
    const isRecord =
      (k0.kind === "ident" || k0.kind === "kw") &&
      k1.kind === "op" &&
      (k1.value === "=" ||
        k1.value === "," ||
        k1.value === "}" ||
        (k1.value === ":" && fieldNameOf(k0) !== undefined));
    if (isRecord) {
      const fields: { name: string; value: Expr; pos: Pos }[] = [];
      while (true) {
        const keyTok = this.peek();
        const fieldName = fieldNameOf(keyTok);
        if (fieldName === undefined) {
          if (keyTok.kind === "kw") {
            throw new ParseError(
              keyTok.value === "null"
                ? "`null` is not a record field name, and not a value — Kumiki has no null"
                : `\`${keyTok.value}\` is a value, not a record field name`,
              keyTok.pos,
            );
          }
          throw new ParseError("Expected a record field name", keyTok.pos);
        }
        const fieldPos = keyTok.pos;
        const read = readField?.(fieldName);
        let value: Expr;
        if (this.matchTAt(1, "op", "=") || this.matchTAt(1, "op", ":")) {
          this.next();
          this.next();
          value = read?.() ?? this.parseExpr();
        } else if (read) {
          // A shorthand field's value is its name, which a field of its own grammar reads by it.
          value = read();
        } else {
          this.next();
          value = { kind: "Ref", name: fieldName, pos: fieldPos };
        }
        fields.push({ name: fieldName, value, pos: fieldPos });
        if (!this.matchOp(",")) break;
        this.next();
      }
      this.eat("op", "}");
      return { kind: "RecordLit", fields, pos: start.pos };
    }
    const entries: { key: Expr; value: Expr }[] = [];
    entries.push(this.parseMapEntry());
    while (this.matchOp(",")) {
      this.next();
      entries.push(this.parseMapEntry());
    }
    this.eat("op", "}");
    return { kind: "MapLit", entries, pos: start.pos };
  }

  protected parseMapEntry(): { key: Expr; value: Expr } {
    const key = this.parseExpr();
    this.eat("op", ":");
    const value = this.parseExpr();
    return { key, value };
  }

  protected parseListLit(): Expr {
    const start = this.eat("op", "[");
    const items: Expr[] = [];
    if (!this.matchOp("]")) {
      items.push(this.parseExpr());
      while (this.matchOp(",")) {
        this.next();
        items.push(this.parseExpr());
      }
    }
    this.eat("op", "]");
    return { kind: "ListLit", items, pos: start.pos };
  }
}
