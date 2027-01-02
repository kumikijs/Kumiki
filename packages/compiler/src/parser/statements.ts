import type {
  EventPattern,
  Expr,
  Lvalue,
  NamedRef,
  Pos,
  Statement,
  StatementPart,
  Token,
  WrittenKey,
} from "../ast.ts";
import {
  EFFECT_OUTCOMES,
  HEAD_EVENTS,
  isOneOf,
  ROUTE_EVENTS,
  TILE_EVENTS,
  UI_EVENTS,
} from "../event-names.ts";
import { ANSWER_EVENT, isStatusEvent } from "../handed-over.ts";
import { opensDefinition } from "../mistakes.ts";
import { ExpressionParser } from "./expressions.ts";
import { StatementLayout } from "./statement-layout.ts";
import { ParseError } from "./token-stream.ts";

type NameToken = Extract<Token, { kind: "ident" | "kw" }>;

/** A token an event's name can start with: `ui`, `app`, `tile`, `route`, or an effect's name. */
function isEventHead(t: Token): t is NameToken {
  return t.kind === "ident" || (t.kind === "kw" && (t.value === "app" || t.value === "tile"));
}

/** What a test's event `type` that names no event is refused with. */
const EVENT_TYPE_FORMS =
  "`type` names an event as a trigger does: `ui.<kind>` with the tile as `target`, `timer` with " +
  "the timer as `target`, `<effect>.ok`, `<effect>.err` or `<effect>.item`, `app.<event>`, " +
  '`tile.<event>(<tile>)` or `route.<event>("<pattern>")`';

export class StatementParser extends ExpressionParser {
  protected readonly layout = new StatementLayout(this.tokens);

  protected statementLookahead(): boolean {
    if (
      this.matchOp("{") ||
      this.matchKw("let") ||
      this.matchKw("emit") ||
      this.matchKw("for") ||
      this.matchKw("if") ||
      this.matchKw("match")
    ) {
      return true;
    }
    if (this.peek().kind === "ident") {
      const j = this.i + 1;
      while (j < this.tokens.length) {
        const t = this.tokens[j]!;
        if (t.kind === "op" && (t.value === ":=" || t.value === "[" || t.value === "."))
          return true;
        if (t.kind === "op" && (t.value === ":=" || t.value === "(")) return true;
        if (t.kind === "kw") return false;
        if (t.kind === "ident") return false;
        if (t.kind === "eof") return false;
        return false;
      }
    }
    return false;
  }

  private readKey(): WrittenKey {
    const t = this.peek();
    if (t.kind !== "str") {
      throw new ParseError('A key is written in quotes, such as "Enter" or "shift+Enter"', t.pos);
    }
    this.next();
    return { text: t.value, pos: t.pos };
  }

  protected parseEventPattern(): EventPattern {
    const t = this.peek();
    // Special case: timer(<duration>) — a periodic lifecycle event
    if (t.kind === "ident" && t.value === "timer") {
      this.next();
      this.eat("op", "(");
      const intervalMs = this.parseDuration();
      let name: string | undefined;
      if (this.matchOp(",")) {
        this.next();
        const kw = this.eat("ident");
        if (kw.value !== "name") throw new ParseError(`Expected "name=" in timer(...)`, kw.pos);
        this.eat("op", "=");
        name = this.eat("ident").value;
      }
      this.eatClose(")");
      return name === undefined
        ? { kind: "TimerEvent", intervalMs, pos: t.pos }
        : { kind: "TimerEvent", intervalMs, name, pos: t.pos };
    }
    if (isEventHead(t)) {
      const { name, sub } = this.readEventName(t);
      if (name === "ui" && isOneOf(UI_EVENTS, sub)) {
        this.eat("op", "(");
        const tileTok = this.eat("ident");
        const tile = tileTok.value;
        let id: string | undefined;
        if (this.matchOp("#")) {
          this.next();
          id = this.eat("ident").value;
        }
        const keys: WrittenKey[] = [];
        if (this.matchOp(",")) {
          const { pos } = this.next();
          if (sub !== "key") {
            throw new ParseError(
              `\`ui.${sub}\` takes a tile only: \`ui.key\` is what takes keys`,
              pos,
            );
          }
          this.eatItems(")", () => keys.push(this.readKey()));
        } else {
          this.eat("op", ")");
        }
        const sel: { tile: string; id?: string; tilePos: Pos } = { tile, tilePos: tileTok.pos };
        if (id) sel.id = id;
        const on = { kind: "UiEvent", ev: sub, selector: sel, pos: t.pos } as const;
        return keys.length > 0 ? { ...on, keys } : on;
      }
      if (name === "app") {
        const on: EventPattern = { kind: "LifecycleEvent", name: `app.${sub}`, pos: t.pos };
        if (isStatusEvent(on) && this.matchOp("(")) on.binds = this.readBinds();
        return on;
      }
      if (name === "tile" && isOneOf(TILE_EVENTS, sub)) {
        this.eat("op", "(");
        const tileTok = this.eat("ident");
        this.eat("op", ")");
        return {
          kind: "LifecycleEvent",
          name: `tile.${sub}(${JSON.stringify(tileTok.value)})`,
          tileTarget: { event: `tile.${sub}`, name: tileTok.value, pos: tileTok.pos },
          pos: t.pos,
        };
      }
      if (name === "route" && isOneOf(ROUTE_EVENTS, sub)) {
        this.eat("op", "(");
        const patternTok = this.eat("str");
        this.eat("op", ")");
        return {
          kind: "LifecycleEvent",
          name: `route.${sub}(${JSON.stringify(patternTok.value)})`,
          routePattern: { event: `route.${sub}`, pattern: patternTok.value, pos: patternTok.pos },
          pos: t.pos,
        };
      }
      if (`${name}.${sub}` === ANSWER_EVENT) {
        const on: EventPattern = { kind: "LifecycleEvent", name: ANSWER_EVENT, pos: t.pos };
        if (this.matchOp("(")) on.binds = this.readBinds();
        const [, second] = on.binds ?? [];
        if (second) {
          throw new ParseError(
            `"${ANSWER_EVENT}" hands over one value, so it takes no second name "${second.name}". ` +
              `Give the \`value\` of the confirm a record to hand over more`,
            second.pos,
          );
        }
        return on;
      }
      if (isOneOf(EFFECT_OUTCOMES, sub)) {
        return {
          kind: "EffectEvent",
          effect: name,
          outcome: sub,
          binds: this.readBinds(),
          // `t` is the effect name itself — the pattern starts with it.
          effectPos: t.pos,
          pos: t.pos,
        };
      }
      const form = isOneOf(UI_EVENTS, sub) ? `: write \`ui.${sub}(${name})\`` : "";
      throw new ParseError(`There is no event "${name}.${sub}"${form}`, t.pos);
    }
    this.refuse("an event, as in `ui.click(Btn)`");
  }

  private readBinds(): NamedRef[] {
    this.eat("op", "(");
    const binds: NamedRef[] = [];
    this.eatItems(")", () => binds.push(this.readBind()));
    return binds;
  }

  /**
   * `<head>.<name>`, from the head the next token is, refused as `on=` refuses a name its head does
   * not have. Under any other head it is an effect's outcome, which the trigger and a test each
   * check in their own way.
   */
  private readEventName(head: NameToken): { name: string; sub: string; pos: Pos } {
    this.next();
    this.eat("op", ".");
    const sub = this.eat("ident").value;
    const events = HEAD_EVENTS.get(head.value);
    if (events !== undefined && !isOneOf(events.names, sub)) {
      throw new ParseError(events.unknown(sub), head.pos);
    }
    return { name: head.value, sub, pos: head.pos };
  }

  /**
   * A test's `given.event.type`: an event as `on=` names it. A name under `ui`, `app`, `tile` or
   * `route` is refused as `on=` refuses a name its head does not have; an effect's outcome is left
   * to the checker. It is written without the trigger's arguments — a test aims a ui event or a
   * timer with `target` and binds nothing — except where they are part of the event's name, as
   * `tile.mount(Card)`'s and `route.enter("/")`'s are, which a test may also leave out. `null` and
   * a wildcard are the expressions they are anywhere; anything else names no event, and is refused
   * at its first token with the forms an event takes.
   */
  protected parseEventType(): Expr {
    const t = this.peek();
    if (this.matchKw("null") || this.matchOp("<")) return this.parseExpr();
    const named = isEventHead(t);
    if (named && t.value === "timer" && !this.matchTAt(1, "op", ".")) {
      this.next();
      this.refuseEventArguments("timer");
      return { kind: "Ref", name: "timer", pos: t.pos };
    }
    if (!named || t.value === "timer" || !this.matchTAt(1, "op", ".")) {
      throw new ParseError(EVENT_TYPE_FORMS, t.pos);
    }
    const { name, sub, pos } = this.readEventName(t);
    const head: Expr = { kind: "Ref", name, pos };
    if ((name === "tile" || name === "route") && this.matchOp("(")) {
      this.next();
      const arg = this.peek();
      const named: Expr =
        name === "tile"
          ? { kind: "Ref", name: this.eat("ident").value, pos: arg.pos }
          : { kind: "Str", value: this.eat("str").value, pos: arg.pos };
      this.eat("op", ")");
      return { kind: "MethodCall", receiver: head, method: sub, args: [named], pos };
    }
    this.refuseEventArguments(
      `${name}.${sub}`,
      name === "ui" ? " and name the tile with `target`" : "",
    );
    return { kind: "FieldAccess", base: head, field: sub, pos };
  }

  private refuseEventArguments(event: string, hint = ""): void {
    if (!this.matchOp("(")) return;
    throw new ParseError(
      `\`type\` names the event alone, without the trigger's arguments: write \`type: ${event}\`${hint}`,
      this.peek().pos,
    );
  }

  protected readBind(): NamedRef {
    if (this.matchOp("_")) {
      const tok = this.next();
      return { name: "_", pos: tok.pos };
    }
    if (this.matchT("ident", "_")) {
      const tok = this.next();
      return { name: "_", pos: tok.pos };
    }
    const tok = this.eat("ident");
    return { name: tok.value, pos: tok.pos };
  }

  /**
   * The statements from here to the end of the body they are in. A `;` may follow the last one, as
   * a `,` may the last item of a list.
   */
  protected parseStatements(): Statement[] {
    const out: Statement[] = [this.parseStatement()];
    while (this.matchOp(";") || this.statementLookahead()) {
      const after = this.i;
      if (this.matchOp(";")) this.next();
      if (this.endsBody()) break;
      this.layout.statementAt(this.i, after);
      out.push(this.parseStatement());
    }
    return out;
  }

  /** Whether the body being read ends here: what comes is its enclosing statement's, or no statement's. */
  protected endsBody(): boolean {
    const ends = ["}", "|"].some((op) => this.matchOp(op)) || this.matchKw("else");
    return ends || this.matchT("eof") || opensDefinition(this.tokens, this.i);
  }

  protected parseStatement(): Statement {
    return this.descend(() => this.parseStatementNested());
  }

  protected parseStatementNested(): Statement {
    const at = this.i;
    if (this.matchOp("{")) {
      const { pos } = this.peek();
      return { kind: "BlockStmt", body: this.parseBlock(), pos };
    }
    if (this.matchKw("for")) {
      const start = this.next();
      const bindTok = this.eat("ident");
      this.eat("kw", "in");
      const iter = this.parseExpr();
      const body = this.parseStatementBody("for", at);
      return {
        kind: "ForStmt",
        bind: bindTok.value,
        bindPos: bindTok.pos,
        iter,
        body,
        pos: start.pos,
      };
    }
    if (this.matchKw("if")) {
      const start = this.next();
      const cond = this.parseExpr();
      this.eat("kw", "then");
      const thenBody = this.parseStatementBody("consequent", at);
      let elseBody: Statement[] = [];
      if (this.matchKw("else")) {
        this.layout.elseAt(this.i, at);
        this.next();
        elseBody = this.parseStatementBody("alternate", at);
      }
      return { kind: "IfStmt", cond, consequent: thenBody, alternate: elseBody, pos: start.pos };
    }
    if (this.matchKw("match")) {
      return this.parseMatch("MatchStmt", () => this.parseStatementBody("match", at));
    }
    if (this.matchOp("(") && this.matchTAt(1, "op", ")")) {
      const tok = this.next();
      this.eat("op", ")");
      return { kind: "NoopStmt", pos: tok.pos };
    }
    if (this.matchKw("let")) {
      const start = this.next();
      const nameTok = this.eat("ident");
      this.eat("op", "=");
      const rhs = this.parseExpr();
      return { kind: "LetStmt", name: nameTok.value, namePos: nameTok.pos, rhs, pos: start.pos };
    }
    if (this.matchKw("emit")) {
      return { kind: "Emit", ...this.parseEmitted() };
    }
    // `stop-timer(N)` — clear a named timer. `stop-timer` lexes as one ident.
    const cur = this.peek();
    if (cur.kind === "ident" && cur.value === "stop-timer") {
      this.next();
      this.eat("op", "(");
      const name = this.eat("ident");
      this.eat("op", ")");
      return { kind: "StopTimer", name: name.value, namePos: name.pos, pos: cur.pos };
    }
    if (cur.kind === "ident" && cur.value === "panic" && this.matchTAt(1, "op", "(")) {
      this.next();
      this.eat("op", "(");
      const message = this.parseExpr();
      this.eat("op", ")");
      return { kind: "PanicStmt", message, pos: cur.pos };
    }
    const lvalue = this.parseLvalue();
    this.eat("op", ":=");
    const rhs = this.parseExpr();
    return { kind: "SlotAssign", lvalue, rhs, pos: cur.pos };
  }

  private parseBlock(): Statement[] {
    this.eat("op", "{");
    const out = this.matchOp("}") ? [] : this.layout.inBraces(() => this.parseStatements());
    this.eat("op", "}");
    return out;
  }

  /** The body `part` names of the statement whose first token is at the index `of`. */
  private parseStatementBody(part: StatementPart["name"], of: number): Statement[] {
    if (this.matchOp("{")) return this.parseBlock();
    return this.layout.inBody(part, of, this.i, () => this.parseStatements());
  }

  protected parseLvalue(): Lvalue {
    const chain = this.startChain();
    const tok = this.eatNameOf("a statement");
    let lv: Lvalue = { kind: "LSlot", name: tok.value, pos: tok.pos };
    while (true) {
      if (this.matchOp(".")) {
        this.chainStep(chain);
        this.next();
        const f = this.eatFieldName();
        lv = { kind: "LField", base: lv, field: f.value, pos: f.pos };
      } else if (this.matchOp("[")) {
        this.chainStep(chain);
        const t = this.next();
        const idx = this.parseExpr();
        this.eat("op", "]");
        lv = { kind: "LIndex", base: lv, index: idx, pos: t.pos };
      } else {
        break;
      }
    }
    this.endChain(chain);
    return lv;
  }
}
