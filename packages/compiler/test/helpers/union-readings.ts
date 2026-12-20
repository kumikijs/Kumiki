import { withReducer } from "./programs.ts";

const PICK = "type Pick = Some(Int) | None";
const RES = "type Res = Ok(Int) | Err(Text)";
const MAYBE = "type Maybe(T) = Some(T) | None";
const OUTCOME = "type Outcome(T, E) = Ok(T) | Err(E)";
const NOMINAL = `${PICK}\ntype Kept = nominal Pick`;

/** `decl`, a slot `v` of `type` holding `held`, and a reducer writing `call` into an `Int` slot. */
export const program = (decl: string, type: string, held: string, call: string): string =>
  withReducer(`${decl}\nslot v : ${type} = ${held}\nslot n : Int = 0`, `n := ${call}`);

/** The `Option` or `Result` a union is read as, and a value of it. */
export type Reading = { name: string; type: string; held: string };

export const AS_OPTION: Reading = { name: "Option", type: "Option(Int)", held: "Some(1)" };
export const AS_RESULT: Reading = { name: "Result", type: "Result(Int, Text)", held: "Ok(1)" };

export type Row = {
  decl: string;
  type: string;
  held: string;
  /** The name the message gives the receiver: a named type's name, else the type as written. */
  name: string;
  as: Reading;
};

/** A program's own unions that read as an `Option` or a `Result`, one per way of writing one. */
export const UNIONS: Row[] = [
  { decl: PICK, type: "Pick", held: "Some(1)", name: "Pick", as: AS_OPTION },
  { decl: RES, type: "Res", held: "Ok(1)", name: "Res", as: AS_RESULT },
  { decl: MAYBE, type: "Maybe(Int)", held: "Some(1)", name: "Maybe", as: AS_OPTION },
  { decl: OUTCOME, type: "Outcome(Int, Text)", held: "Ok(1)", name: "Outcome", as: AS_RESULT },
  { decl: "", type: "Some(Int) | None", held: "Some(1)", name: "Some(Int) | None", as: AS_OPTION },
  {
    decl: "",
    type: "Ok(Int) | Err(Text)",
    held: "Ok(1)",
    name: "Ok(Int) | Err(Text)",
    as: AS_RESULT,
  },
  { decl: PICK, type: "nominal Pick", held: "Some(1)", name: "nominal Pick", as: AS_OPTION },
  { decl: NOMINAL, type: "Kept", held: "Some(1)", name: "Kept", as: AS_OPTION },
];

/** Every union of {@link UNIONS} paired with each of `calls`. */
export const cases = (calls: string[]) =>
  UNIONS.flatMap((row) => calls.map((call) => ({ ...row, call })));
