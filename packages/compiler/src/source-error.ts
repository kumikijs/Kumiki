import type { Pos } from "./ast.ts";
import { placeOf } from "./program-files.ts";

/** A source the lexer or the parser cannot read, and the first place it cannot. */
export class SourceError extends Error {
  /** What is wrong there. `message` names the place as well. */
  readonly reason: string;
  readonly pos: Pos;

  constructor(stage: "Lex" | "Parse", reason: string, pos: Pos) {
    super(`${stage} error at ${placeOf(pos)}: ${reason}`);
    this.reason = reason;
    this.pos = pos;
  }
}
