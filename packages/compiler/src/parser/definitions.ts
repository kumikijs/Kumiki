import { isPositiveInt } from "@kumikijs/runtime/positive-int";
import {
  type Def,
  type DuplicateName,
  type EffectDef,
  type Expr,
  type FnDef,
  isIntLiteral,
  type MotionDef,
  type NumberLiteral,
  type PolicyExpr,
  type Pos,
  type Program,
  type ReducerDef,
  type RetryExpr,
  type SlotDef,
  type TestDef,
  type ThemeDef,
  type ThemeLeaf,
  type ThemeValue,
  type TileDef,
  type Token,
  type TypeDef,
  type TypeExpr,
} from "../ast.ts";
import { listing } from "../listing.ts";
import { noDefinition } from "../mistakes.ts";
import { AppParser } from "./app.ts";
import { ParseError } from "./token-stream.ts";

const EFFECT_FORM = 'cap=http.get in=Unit out=Result(Text, HttpError) map-request={url: "/…"}';

/** What a request has, and an effect written like one in another language has beside its `cap`. */
const REQUEST_FIELDS = new Set([
  "url",
  "method",
  "headers",
  "query",
  "body",
  "decode",
  "key",
  "value",
]);

/** What reading a `theme` or `motion` body collects beside the record itself. */
type ThemeRecordReading = { duplicates: DuplicateName[]; leaves: ThemeLeaf[] };

export class Parser extends AppParser {
  /** Where the definition being read starts, by the index of its first token. */
  start = 0;

  parseProgram(): Program {
    const defs: Def[] = [];
    for (let def = this.nextDef(); def !== undefined; def = this.nextDef()) defs.push(def);
    return { kind: "Program", defs };
  }

  /** The next definition, none at the end of the program. */
  nextDef(): Def | undefined {
    while (this.matchT("eof")) {
      if (this.atEnd()) return undefined;
      this.next();
    }
    this.start = this.i;
    if (this.matchT("ident", "theme")) return this.parseThemeDef();
    if (this.matchT("ident", "motion")) return this.parseMotionDef();
    return this.parseDef();
  }

  /** Reads on from the token at `index`, wherever the definition before it stopped. */
  resumeAt(index: number): void {
    this.i = index;
    this.depth = 0;
    this.level = 0;
    this.reached = 0;
  }

  private parseThemeDef(): Def {
    const start = this.eat("ident", "theme");
    const name = this.eat("ident").value;
    this.eat("op", "=");
    const base = this.matchT("ident") ? this.eat("ident") : undefined;
    const record: ThemeRecordReading = { duplicates: [], leaves: [] };
    const body = this.parseThemeRecord(record, []);
    const def: ThemeDef = { kind: "ThemeDef", name, body, leaves: record.leaves, pos: start.pos };
    if (base) def.base = { name: base.value, pos: base.pos };
    if (record.duplicates.length > 0) def.duplicateKeys = record.duplicates;
    return def;
  }

  private parseMotionDef(): Def {
    const start = this.eat("ident", "motion");
    const name = this.eat("ident").value;
    this.eat("op", "=");
    const record: ThemeRecordReading = { duplicates: [], leaves: [] };
    const written = new Map<string, NumberLiteral>();
    const body = this.parseThemeRecord(record, [], written);
    // A null-prototype record, as `body` is, so a key such as `constructor` is only its own.
    const numbers: Record<string, NumberLiteral> = Object.create(null);
    for (const [key, n] of written) numbers[key] = n;
    const def: MotionDef = { kind: "MotionDef", name, body, numbers, pos: start.pos };
    if (record.duplicates.length > 0) def.duplicateKeys = record.duplicates;
    return def;
  }

  /** A `{ … }` of theme values; `numbers`, when given, gets its own number entries as written. */
  private parseThemeRecord(
    record: ThemeRecordReading,
    path: readonly string[],
    numbers?: Map<string, NumberLiteral>,
  ): { [k: string]: ThemeValue } {
    return this.descend(() => this.parseThemeRecordNested(record, path, numbers));
  }

  private parseThemeRecordNested(
    record: ThemeRecordReading,
    path: readonly string[],
    numbers: Map<string, NumberLiteral> | undefined,
  ): { [k: string]: ThemeValue } {
    this.eat("op", "{");
    const out: { [k: string]: ThemeValue } = Object.create(null);
    this.eatItems("}", () => this.parseThemeEntry(out, record, path, numbers));
    return out;
  }

  private parseThemeEntry(
    out: { [k: string]: ThemeValue },
    record: ThemeRecordReading,
    path: readonly string[],
    numbers: Map<string, NumberLiteral> | undefined,
  ): void {
    const keyTok = this.peek();
    if (keyTok.kind !== "ident" && keyTok.kind !== "kw" && keyTok.kind !== "str") {
      throw new ParseError(`Expected theme key`, keyTok.pos);
    }
    this.next();
    const key = keyTok.value as string;
    if (Object.hasOwn(out, key)) record.duplicates.push({ name: key, pos: keyTok.pos });
    this.eat("op", ":");
    // A repeated key keeps its last value (E0008 reports the repeat), and only a number is held.
    numbers?.delete(key);
    const at = [...path, key];
    const v = this.peek();
    if (v.kind === "op" && v.value === "{") {
      out[key] = this.parseThemeRecord(record, at);
      return;
    }
    let value: string | number;
    if (v.kind === "str") {
      this.next();
      value = v.value;
    } else {
      const n = this.tryEatSignedNumberLit();
      if (n === undefined) {
        throw new ParseError(`Theme values must be string, number, or nested record`, v.pos);
      }
      value = n.value;
      numbers?.set(key, n);
    }
    out[key] = value;
    record.leaves.push({ path: at, value, pos: v.pos });
  }

  private parseDef(): Def {
    const t = this.peek();
    switch (t.kind === "kw" ? t.value : undefined) {
      case "type":
        return this.parseType();
      case "slot":
        return this.parseSlot();
      case "reducer":
        return this.parseReducer();
      case "tile":
        return this.parseTile();
      case "fn":
        return this.parseFn();
      case "effect":
        return this.parseEffect();
      case "app":
        return this.parseApp();
      case "test":
        return this.parseTest();
      default:
        throw new ParseError(noDefinition(this.tokens, t), t.pos);
    }
  }

  private parseType(): TypeDef {
    const start = this.eat("kw", "type");
    const name = this.eat("ident").value;
    const params: string[] = [];
    if (this.matchOp("(")) {
      this.next();
      this.eatItems(")", () => params.push(this.eat("ident").value));
    }
    let tag: TypeDef["tag"];
    if (this.matchT("ident", "tag")) {
      this.next();
      this.eat("op", "=");
      const key = this.eat("str");
      tag = { key: key.value, pos: key.pos };
    }
    this.eat("op", "=");
    const body = this.parseTypeBody();
    return { kind: "TypeDef", name, params, ...(tag && { tag }), body, pos: start.pos };
  }

  private parseSlot(): SlotDef {
    const start = this.eat("kw", "slot");
    const name = this.eat("ident").value;
    this.eat("op", ":");
    const type = this.parseTypeExpr();
    let modifier: SlotDef["modifier"];
    if (this.matchT("ident", "transient")) {
      this.next();
      modifier = "transient";
    } else if (this.matchT("ident", "volatile")) {
      this.next();
      modifier = "volatile";
    }
    this.eat("op", "=");
    const init = this.parseExpr();
    const def: SlotDef = { kind: "SlotDef", name, type, init, pos: start.pos };
    if (modifier) def.modifier = modifier;
    return def;
  }

  private parseReducer(): ReducerDef {
    const start = this.eat("kw", "reducer");
    const name = this.eat("ident").value;
    this.eat("kw", "on");
    this.eat("op", "=");
    const on = this.parseEventPattern();
    const does = this.eat("kw", "do");
    this.eat("op", "=");
    if (this.endsBody()) {
      throw new ParseError(
        "`do=` has no statement after it: write `()` for a reducer that does nothing",
        does.pos,
      );
    }
    const { read, past } = this.layout.reading(() => this.parseStatements());
    const def: ReducerDef = { kind: "ReducerDef", name, on, do: read, pos: start.pos };
    if (past.length > 0) def.laidOutPast = past;
    return def;
  }

  private parseTile(): TileDef {
    const start = this.eat("kw", "tile");
    const name = this.eat("ident").value;
    let inType: TypeExpr | undefined;
    let errorBoundary: string | undefined;
    let errorBoundaryPos: Pos | undefined;
    let subRoutes: { path: string; tile: string; tilePos?: Pos; pathPos: Pos }[] | undefined;
    let scrollRestoration: boolean | undefined;
    const duplicateClauses: DuplicateName[] = [];
    const seenClauses = new Set<string>();
    const noteClause = (tok: Token): void => {
      // Only the clause keywords matter; the loop rejects anything else.
      if (tok.kind !== "kw" && tok.kind !== "ident") return;
      if (seenClauses.has(tok.value)) duplicateClauses.push({ name: tok.value, pos: tok.pos });
      seenClauses.add(tok.value);
    };
    while (!this.matchOp("=")) {
      noteClause(this.peek());
      if (this.matchKw("in")) {
        this.next();
        this.eat("op", "=");
        inType = this.parseTypeExpr();
        continue;
      }
      if (this.matchT("ident", "error-boundary")) {
        this.next();
        this.eat("op", "=");
        const tok = this.eat("ident");
        errorBoundary = tok.value;
        errorBoundaryPos = tok.pos;
        continue;
      }
      if (this.matchT("ident", "scroll-restoration")) {
        const head = this.next();
        this.eat("op", "=");
        const t = this.peek();
        if (t.kind === "kw" && (t.value === "true" || t.value === "false")) {
          scrollRestoration = t.value === "true";
          this.next();
          this.rejectCalledKeyword(t.value);
        } else {
          throw new ParseError(
            `scroll-restoration expects a boolean literal (true or false)`,
            head.pos,
          );
        }
        continue;
      }
      if (this.matchT("ident", "sub-routes")) {
        this.next();
        this.eat("op", "=");
        subRoutes = this.parseRouteMap();
        continue;
      }
      throw new ParseError(
        `The body of a tile follows \`=\`, after its clauses: \`tile ${name} = …\``,
        this.peek().pos,
      );
    }
    this.eat("op", "=");
    const enclosing = this.measure();
    const body = this.parseTileExpr();
    const depth = this.measured(enclosing);
    const def: TileDef = { kind: "TileDef", name, body, depth, pos: start.pos };
    if (duplicateClauses.length > 0) def.duplicateClauses = duplicateClauses;
    if (inType) def.in = inType;
    if (errorBoundary) def.errorBoundary = errorBoundary;
    if (errorBoundaryPos) def.errorBoundaryPos = errorBoundaryPos;
    if (subRoutes) def.subRoutes = subRoutes;
    if (scrollRestoration === false) def.scrollRestoration = false;
    return def;
  }

  private parseFn(): FnDef {
    const start = this.eat("kw", "fn");
    const name = this.eat("ident").value;
    this.eat("op", "(");
    const params: { name: string; type: TypeExpr; pos: Pos }[] = [];
    this.eatItems(")", () => params.push(this.parseFnParam()));
    let ret: TypeExpr | undefined;
    if (this.matchOp("->")) {
      this.next();
      ret = this.parseTypeExpr();
    }
    this.eat("op", "=");
    const body = this.parseExpr();
    const def: FnDef = { kind: "FnDef", name, params, body, pos: start.pos };
    if (ret) (def as FnDef & { ret?: TypeExpr }).ret = ret;
    return def;
  }

  private parseFnParam(): { name: string; type: TypeExpr; pos: Pos } {
    const tok = this.eat("ident");
    this.eat("op", ":");
    const type = this.parseTypeExpr();
    return { name: tok.value, type, pos: tok.pos };
  }

  private parseEffect(): EffectDef {
    const start = this.eat("kw", "effect");
    const name = this.eat("ident").value;
    let cap: string | undefined;
    let capPos = start.pos;
    let inType: TypeExpr | undefined;
    let outType: TypeExpr | undefined;
    let policy: PolicyExpr | undefined;
    let retry: RetryExpr | undefined;
    let mapRequest: Expr | undefined;

    const duplicateClauses: DuplicateName[] = [];
    const seenClauses = new Set<string>();

    while (this.isEffectField()) {
      const key = this.peek();
      if (key.kind === "kw" || key.kind === "ident") {
        if (seenClauses.has(key.value)) duplicateClauses.push({ name: key.value, pos: key.pos });
        seenClauses.add(key.value);
      }
      if (key.kind === "kw" && key.value === "cap") {
        this.next();
        this.eat("op", "=");
        capPos = this.peek().pos;
        cap = this.readQualifiedName();
      } else if (key.kind === "kw" && key.value === "in") {
        this.next();
        this.eat("op", "=");
        inType = this.parseTypeExpr();
      } else if (key.kind === "kw" && key.value === "out") {
        this.next();
        this.eat("op", "=");
        outType = this.parseTypeExpr();
      } else if (key.kind === "kw" && key.value === "policy") {
        this.next();
        this.eat("op", "=");
        policy = this.parsePolicy();
      } else if (key.kind === "kw" && key.value === "retry") {
        this.next();
        this.eat("op", "=");
        retry = this.parseRetry();
      } else if (key.kind === "ident" && key.value === "map-request") {
        this.next();
        this.eat("op", "=");
        mapRequest = this.parseExpr();
      } else {
        break;
      }
    }

    this.refuseEffectField(name);
    if (!cap || !inType || !outType) {
      const lacks = Object.entries({ cap, in: inType, out: outType }).flatMap(([clause, value]) =>
        value ? [] : [`\`${clause}\``],
      );
      throw new ParseError(
        `The effect "${name}" has no ${listing(lacks, "or")}: \`effect ${name} ${EFFECT_FORM}\``,
        start.pos,
      );
    }
    const def: EffectDef = {
      kind: "EffectDef",
      name,
      cap,
      capPos,
      inType,
      outType,
      pos: start.pos,
    };
    if (policy) def.policy = policy;
    if (retry) def.retry = retry;
    if (mapRequest) def.mapRequest = mapRequest;
    if (duplicateClauses.length > 0) def.duplicateClauses = duplicateClauses;
    return def;
  }

  /** Refuses a clause no effect has, which would otherwise be read as the next definition. */
  private refuseEffectField(name: string): void {
    const t = this.peek();
    if (t.kind !== "ident" || !this.matchTAt(1, "op", "=")) return;
    const where = REQUEST_FIELDS.has(t.value)
      ? `is a field of the request: \`map-request={${t.value}: …}\``
      : `is no clause of an effect: \`effect ${name} ${EFFECT_FORM}\``;
    throw new ParseError(`\`${t.value}\` ${where}`, t.pos);
  }

  private isEffectField(): boolean {
    const t = this.peek();
    if (t.kind === "kw" && ["cap", "in", "out", "policy", "retry"].includes(t.value)) {
      return true;
    }
    if (t.kind === "ident" && t.value === "map-request") return true;
    return false;
  }

  private parsePolicy(): PolicyExpr {
    const t = this.eat("ident");
    if (t.value === "latest") return { kind: "PolLatest" };
    if (t.value === "queue") return { kind: "PolQueue" };
    if (t.value === "once") return { kind: "PolOnce" };
    if (t.value === "skip-while-running") return { kind: "PolSkipWhileRunning" };
    if (t.value === "latest-per-key") {
      this.eat("op", "(");
      const key = this.parseExpr();
      this.eat("op", ")");
      return { kind: "PolLatestKey", key };
    }
    if (t.value === "debounce") {
      this.eat("op", "(");
      const ms = this.parseDuration();
      this.eat("op", ")");
      return { kind: "PolDebounce", ms };
    }
    if (t.value === "throttle") {
      this.eat("op", "(");
      const ms = this.parseDuration();
      this.eat("op", ")");
      return { kind: "PolThrottle", ms };
    }
    if (t.value === "share") return this.parseShare(t.pos);
    throw new ParseError(`Unknown policy "${t.value}"`, t.pos);
  }

  private parseShare(pos: Pos): PolicyExpr {
    if (!this.matchOp("(")) return { kind: "PolShare", freshMs: 0, pos };
    this.next();
    const key = this.isFreshTime() ? undefined : this.parseExpr();
    let freshMs = 0;
    if (key === undefined || this.matchOp(",")) {
      if (key) this.next();
      if (!this.isFreshTime()) {
        throw new ParseError(
          "After its key, `share` takes how long a result stays fresh: `share(…, fresh=30s)`",
          this.peek().pos,
        );
      }
      this.next();
      this.eat("op", "=");
      freshMs = this.parseDuration();
    }
    this.eatClose(")");
    return { kind: "PolShare", ...(key ? { key } : {}), freshMs, pos };
  }

  private isFreshTime(): boolean {
    return this.matchKw("fresh") && this.matchTAt(1, "op", "=");
  }

  private parseRetry(): RetryExpr {
    const t = this.eat("ident");
    if (t.value === "none") return { kind: "RetryNone" };
    if (t.value === "linear") {
      this.eat("op", "(");
      const n = this.eatRetryCount();
      this.eat("op", ",");
      const ms = this.parseDuration();
      this.eatClose(")");
      return { kind: "RetryLinear", n, ms };
    }
    if (t.value === "exponential") {
      this.eat("op", "(");
      const n = this.eatRetryCount();
      this.eat("op", ",");
      const ms = this.parseDuration();
      this.eat("op", ",");
      const factor = this.eatRetryFactor();
      this.eatClose(")");
      return { kind: "RetryExp", n, ms, factor };
    }
    throw new ParseError(`Unknown retry "${t.value}"`, t.pos);
  }

  private eatRetryCount(): number {
    const t = this.peek();
    const n = this.eatSignedNumberLit();
    if (!isIntLiteral(n) || !Number.isInteger(n.value) || n.value < 0) {
      throw new ParseError(`Retry count must be a whole number, 0 or more (got ${n.raw})`, t.pos);
    }
    return n.value;
  }

  private eatRetryFactor(): number {
    const t = this.peek();
    const n = this.eatSignedNumber();
    if (n <= 0) {
      throw new ParseError(`Retry factor must be greater than 0 (got ${n})`, t.pos);
    }
    return n;
  }

  private parseTest(): TestDef {
    const start = this.eat("kw", "test");
    const name = this.eat("ident").value;
    this.eat("op", "=");
    const kindTok = this.eat("ident");
    if (kindTok.value === "property-test") {
      return this.parsePropertyTest(name, start.pos);
    }
    if (kindTok.value === "episode-test") {
      return this.parseEpisodeTest(name, start.pos);
    }
    if (kindTok.value !== "reducer-test" && kindTok.value !== "tile-test") {
      throw new ParseError(
        `Unknown test kind "${kindTok.value}" (expected reducer-test, tile-test, episode-test, or property-test)`,
        kindTok.pos,
      );
    }
    const targetTok = this.eat("ident");
    const target = targetTok.value;

    const givenKw = this.eat("ident");
    if (givenKw.value !== "given") {
      throw new ParseError(`Expected "given" in test "${name}"`, givenKw.pos);
    }
    this.eat("op", "=");
    const given = this.parseTestGiven();

    const expectKw = this.eat("ident");
    if (expectKw.value !== "expect") {
      throw new ParseError(`Expected "expect" in test "${name}"`, expectKw.pos);
    }
    this.eat("op", "=");
    if (kindTok.value === "tile-test") {
      const enclosing = this.measure();
      const expect = this.parseTileExpr();
      const expectDepth = this.measured(enclosing);
      return {
        kind: "TestDef",
        name,
        testKind: kindTok.value,
        target,
        targetPos: targetTok.pos,
        given,
        expect,
        expectDepth,
        pos: start.pos,
      };
    }
    return {
      kind: "TestDef",
      name,
      testKind: kindTok.value,
      target,
      targetPos: targetTok.pos,
      given,
      expect: this.parseExpr(),
      pos: start.pos,
    };
  }

  /** A test's `given`, whose `event.type` is an event the trigger grammar names, not an expression. */
  private parseTestGiven(): Expr {
    return this.parseRecordReading((section) =>
      section === "event"
        ? () =>
            this.parseRecordReading((field) =>
              field === "type" ? () => this.parseEventType() : undefined,
            )
        : undefined,
    );
  }

  /** `property-test for-all={n: T, …} given={…} invariant=expr (count=int)? (shrink=bool)?` */
  private parsePropertyTest(name: string, pos: Pos): TestDef {
    this.expectIdent("for-all", name);
    this.eat("op", "=");
    const forAll = this.parseForAllRecord();

    this.expectIdent("given", name);
    this.eat("op", "=");
    const given = this.parseTestGiven();

    this.expectIdent("invariant", name);
    this.eat("op", "=");
    const invariant = this.parseExpr();

    let count: number | undefined;
    let shrink: boolean | undefined;
    // Optional `count = int` / `shrink = bool`, in any order.
    while (this.matchT("ident", "count") || this.matchT("ident", "shrink")) {
      const kw = this.next();
      this.eat("op", "=");
      if ("value" in kw && kw.value === "count") {
        count = this.eatPropertyTestCount(name);
      } else {
        const b = this.peek();
        if (b.kind === "kw" && (b.value === "true" || b.value === "false")) {
          this.next();
          this.rejectCalledKeyword(b.value);
          shrink = b.value === "true";
        } else {
          throw new ParseError(`property-test "${name}" shrink must be true/false`, b.pos);
        }
      }
    }

    return {
      kind: "TestDef",
      name,
      testKind: "property-test",
      given,
      forAll,
      invariant,
      ...(count !== undefined ? { count } : {}),
      ...(shrink !== undefined ? { shrink } : {}),
      pos,
    };
  }

  // A count of 0 runs no case and would report the property as holding having
  // checked nothing; signed so `-3` gets this message rather than `Expected num`.
  private eatPropertyTestCount(name: string): number {
    const t = this.peek();
    const n = this.eatSignedNumberLit();
    if (!isIntLiteral(n) || !isPositiveInt(n.value)) {
      throw new ParseError(
        `property-test "${name}" count must be a whole number, 1 or more (got ${n.raw})`,
        t.pos,
      );
    }
    return n.value;
  }

  /** `episode-test load="<path>" mocks={...} expect={...}`. */
  private parseEpisodeTest(name: string, pos: Pos): TestDef {
    this.expectIdent("load", name);
    this.eat("op", "=");
    const strTok = this.eat("str");
    const load = strTok.value;

    this.expectIdent("mocks", name);
    this.eat("op", "=");
    const mocks = this.parseExpr();

    this.expectIdent("expect", name);
    this.eat("op", "=");
    const expect = this.parseExpr();

    return {
      kind: "TestDef",
      name,
      testKind: "episode-test",
      given: { kind: "RecordLit", fields: [], pos },
      load,
      mocks,
      expect,
      pos,
    };
  }

  private expectIdent(word: string, testName: string): void {
    const t = this.eat("ident");
    if (t.value !== word) {
      throw new ParseError(`Expected "${word}" in test "${testName}"`, t.pos);
    }
  }

  /** `{ name: TypeExpr, … }` — the `for-all` generators (types, not values). */
  private parseForAllRecord(): { name: string; type: TypeExpr; pos: Pos }[] {
    this.eat("op", "{");
    const out: { name: string; type: TypeExpr; pos: Pos }[] = [];
    this.eatItems("}", () => {
      const id = this.eat("ident");
      this.eat("op", ":");
      const type = this.parseTypeExpr();
      out.push({ name: id.value, type, pos: id.pos });
    });
    return out;
  }
}
