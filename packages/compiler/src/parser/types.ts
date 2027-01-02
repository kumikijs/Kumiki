import type {
  Expr,
  NumberLiteral,
  Pos,
  Refinement,
  RefinementNumber,
  TypeExpr,
  TypeField,
} from "../ast.ts";
import { didYouMean, meantBy } from "../other-names.ts";
import { isRefinementPred, REFINEMENT_FORMS } from "../refinements.ts";
import { isPrimTypeName } from "../stdlib-types.ts";
import { ParseError, TokenStream } from "./token-stream.ts";

export abstract class TypeParser extends TokenStream {
  /** Whether a record type being read may give a field a default: in a `type` definition alone. */
  private takesDefaults = false;

  protected abstract parseExpr(): Expr;

  /** The right-hand side of a `type` definition. */
  protected parseTypeBody(): TypeExpr {
    this.takesDefaults = true;
    try {
      return this.parseTypeExpr();
    } finally {
      this.takesDefaults = false;
    }
  }

  protected parseTypeExpr(): TypeExpr {
    return this.descend(() => this.parseTypeExprNested());
  }

  protected parseTypeExprNested(): TypeExpr {
    const chain = this.startChain();
    // A union may open with the `|` its other variants have, and one of a single variant has to.
    const opened = this.matchOp("|");
    if (opened) this.next();
    const first = this.parseTypeUnionAtom();
    if (opened || this.matchOp("|")) {
      const variants: { name: string; payloads: TypeExpr[]; pos: Pos }[] = [
        this.typeAsVariant(first),
      ];
      while (this.matchOp("|")) {
        this.next();
        variants.push(this.typeAsVariant(this.parseTypeUnionAtom()));
      }
      this.endChain(chain);
      return { kind: "TypeUnion", variants, pos: first.pos };
    }
    let refined = first;
    while (this.matchKw("where")) {
      this.chainStep(chain);
      this.next();
      const ref = this.parseRefinement();
      refined = { kind: "TypeRefinement", inner: refined, refinement: ref, pos: refined.pos };
    }
    this.endChain(chain);
    return refined;
  }

  /** In a union a primitive's name is a nullary variant, as any other bare name is. */
  protected typeAsVariant(t: TypeExpr): { name: string; payloads: TypeExpr[]; pos: Pos } {
    switch (t.kind) {
      case "TypeRef":
      case "TypePrim":
        return { name: t.name, payloads: [], pos: t.pos };
      case "TypeApp":
        return { name: t.name, payloads: t.args, pos: t.pos };
      case "TypeRecord":
        throw this.notAVariant("a record", t.pos);
      case "TypeNominal":
        throw this.notAVariant("a `nominal` type", t.pos);
      case "TypeRefinement":
        throw this.notAVariant("a refinement (`… where …`)", t.pos);
      case "TypeUnion":
        throw this.notAVariant("a union", t.pos);
    }
  }

  private notAVariant(form: string, pos: Pos): ParseError {
    return new ParseError(
      `Unsupported variant form: a variant is a name, optionally with a payload (\`Name\` or \`Name(T, …)\`), not ${form}`,
      pos,
    );
  }

  protected parseTypeUnionAtom(): TypeExpr {
    if (this.matchKw("nominal")) {
      const start = this.next();
      const inner = this.parseTypeAtom();
      let refinement: Refinement | undefined;
      if (this.matchKw("where")) {
        this.next();
        refinement = this.parseRefinement();
      }
      const node: TypeExpr = { kind: "TypeNominal", inner, pos: start.pos };
      if (refinement) (node as { refinement?: Refinement }).refinement = refinement;
      return node;
    }
    const enclosing = this.measure();
    const atom = this.parseTypeAtom();
    const below = this.measured(enclosing);
    if (this.matchKw("where")) {
      // A run's first `where` is a node over the atom, as each later one is over the one before.
      this.charge(below + 1, this.peek().pos);
      this.next();
      const ref = this.parseRefinement();
      return { kind: "TypeRefinement", inner: atom, refinement: ref, pos: atom.pos };
    }
    return atom;
  }

  protected parseTypeAtom(): TypeExpr {
    if (this.matchOp("{")) {
      const start = this.next();
      const fields: TypeField[] = [];
      this.eatItems("}", () => fields.push(this.parseTypeField()));
      return { kind: "TypeRecord", fields, pos: start.pos };
    }
    const t = this.eatNameOf("a type");
    const name = t.value;
    if (this.matchOp("(")) {
      this.next();
      const args: TypeExpr[] = [];
      this.eatItems(")", () => args.push(this.parseTypeExpr()));
      return { kind: "TypeApp", name, args, pos: t.pos };
    }
    if (isPrimTypeName(name)) return { kind: "TypePrim", name, pos: t.pos };
    return { kind: "TypeRef", name, pos: t.pos };
  }

  protected parseTypeField(): TypeField {
    const name = this.eatFieldName();
    this.eat("op", ":");
    const type = this.parseTypeExpr();
    const field: TypeField = { name: name.value, type, pos: name.pos };
    if (!this.matchOp("=")) return field;
    if (!this.takesDefaults) {
      throw new ParseError(
        `The default of "${name.value}" is read by \`Decoder.Json\` of a named type: write this record as a \`type\` definition and the default there`,
        this.peek().pos,
      );
    }
    this.next();
    return { ...field, default: this.parseExpr() };
  }

  protected parseRefinement(): Refinement {
    const t = this.eatNameOf("a condition, as in `between(A, B)`");
    const name = t.value;
    if (!isRefinementPred(name)) {
      this.refusePredicate(t.pos, name);
    }
    const args: (number | string)[] = [];
    const numbers: RefinementNumber[] = [];
    if (this.matchOp("(")) {
      this.next();
      this.eatItems(")", () => {
        const arg = this.parseRefinementArg();
        if (typeof arg === "string") {
          args.push(arg);
          return;
        }
        numbers.push({ ...arg, index: args.length });
        args.push(arg.value);
      });
    }
    return { kind: "Refinement", pred: name, args, numbers, pos: t.pos };
  }

  private refusePredicate(pos: Pos, name: string): never {
    const meant = meantBy(name, "predicate", REFINEMENT_FORMS.keys());
    const bound = this.matchOp("(") && this.peek(1);
    const n = bound && bound.kind === "num" ? bound.value : undefined;
    const write = meant.write?.replace(/N ([-+]) 1/, (text, sign) =>
      n === undefined ? text : String(sign === "-" ? n - 1 : n + 1),
    );
    const shown = (pred: string): string => REFINEMENT_FORMS.get(pred) ?? pred;
    throw new ParseError(
      `There is no condition "${name}"${didYouMean(write === undefined ? meant : { ...meant, write }, shown)} (the conditions are ${[...REFINEMENT_FORMS.values()].join(", ")})`,
      pos,
    );
  }

  /** A text literal, or a number literal as written and where it starts, its sign included. */
  protected parseRefinementArg(): string | (NumberLiteral & { pos: Pos }) {
    const t = this.peek();
    const n = this.tryEatSignedNumberLit();
    if (n !== undefined) return { ...n, pos: t.pos };
    if (t.kind === "str") {
      this.next();
      return t.value;
    }
    throw new ParseError("Refinement argument must be a literal", t.pos);
  }
}
