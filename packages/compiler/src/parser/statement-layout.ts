import type { LaidOutPast, Pos, StatementPart, Token } from "../ast.ts";

type OpenBody = {
  readonly part: StatementPart;
  /** The index of its first token. */
  readonly start: number;
  /** The column at or left of which a line is laid out after it. */
  readonly column: number;
  /** Whether the lines so far are laid out after it. */
  past: boolean;
};

/**
 * What the lines of a reducer's statements say of where each belongs, beside what the grammar says:
 * a body without braces takes every statement up to the next `|`, `else` or `}`, wherever it stands.
 */
export class StatementLayout {
  private readonly tokens: readonly Token[];
  /** The index of the first token on the line of each. */
  private readonly lineStarts: readonly number[];
  private open: OpenBody[] = [];
  private found: LaidOutPast[] = [];

  constructor(tokens: readonly Token[]) {
    this.tokens = tokens;
    let start = 0;
    this.lineStarts = tokens.map((t, i) => {
      if (t.pos.line !== tokens[start]?.pos.line) start = i;
      return start;
    });
  }

  /** Reads a reducer's statements, with each one a body took from the lines after it. */
  reading<T>(read: () => T): { read: T; past: LaidOutPast[] } {
    this.open = [];
    this.found = [];
    return { read: read(), past: this.found };
  }

  /** Reads a body in braces, which ends where they close. */
  inBraces<T>(read: () => T): T {
    const around = this.open;
    this.open = [];
    const body = read();
    this.open = around;
    return body;
  }

  /** Reads a body without braces from the token `start`, of the statement at the token `statement`. */
  inBody<T>(name: StatementPart["name"], statement: number, start: number, read: () => T): T {
    const part = { name, pos: this.posOf(statement) };
    this.open.push({ part, start, column: this.endColumn(statement, start), past: false });
    const body = read();
    this.open.pop();
    return body;
  }

  /**
   * Notes the statement at `index` when its line is laid out after bodies that take it. The one
   * before it ends at the token `after`, which may be a `;`.
   */
  statementAt(index: number, after: number): void {
    if (!this.onNewLine(index) && !this.onNewLine(after)) return;
    this.note(index, this.leftAt(this.columnOf(index)).at(-1));
  }

  /** Notes the `else` at `index`, which the `if` at `taker` takes, when it is laid out as another's. */
  elseAt(index: number, taker: number): void {
    if (!this.onNewLine(index)) return;
    const owners = this.leftAt(this.columnOf(index)).filter(
      (body) => body.part.name === "consequent",
    );
    this.note(index, owners.at(-1), { taker: this.posOf(taker) });
  }

  private note(index: number, body: OpenBody | undefined, more: { taker?: Pos } = {}): void {
    if (body === undefined) return;
    for (const inner of this.open.slice(this.open.indexOf(body))) inner.past = true;
    const bodyTokens = index - body.start;
    this.found.push({ pos: this.posOf(index), part: body.part, bodyTokens, ...more });
  }

  /** The bodies a line at `column` is laid out after, from the innermost one. */
  private leftAt(column: number): OpenBody[] {
    const within = this.open.filter((body) => !body.past).reverse();
    const stays = within.findIndex((body) => column > body.column);
    return stays === -1 ? within : within.slice(0, stays);
  }

  /**
   * A body ends at the column of its statement. One on lines of its own may be indented from the
   * line the statement is on and not from the statement, so it ends left of where it starts too. One
   * beside a `then`, `else` or `->` on another line than the statement ends where that line starts.
   */
  private endColumn(statement: number, start: number): number {
    const { col, line } = this.posOf(statement);
    if (this.onNewLine(start)) return Math.min(col, this.posOf(start).col - 1);
    const opener = start - 1;
    return this.posOf(opener).line === line ? col : Math.min(col, this.columnOf(opener));
  }

  private onNewLine(index: number): boolean {
    return this.posOf(index).line !== this.posOf(index - 1).line;
  }

  /** The column the line of the token at `index` starts at. */
  private columnOf(index: number): number {
    return this.posOf(this.lineStarts[index]!).col;
  }

  private posOf(index: number): Pos {
    return this.tokens[index]!.pos;
  }
}
