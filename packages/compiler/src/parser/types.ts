import type { NumberLiteral, Pos, Refinement, RefinementNumber, TypeExpr } from "../ast.ts";
import { isRefinementPred } from "../refinements.ts";
import { isPrimTypeName } from "../stdlib-types.ts";
import { ParseError, TokenStream } from "./token-stream.ts";

export class TypeParser extends TokenStream {
  protected parseTypeExpr(): TypeExpr {
    return this.descend(() => this.parseTypeExprNested());
  }

  protected parseTypeExprNested(): TypeExpr {
    const chain = this.startChain();
    const first = this.parseTypeUnionAtom();
    if (this.matchOp("|")) {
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
      const fields: { name: string; type: TypeExpr; pos: Pos }[] = [];
      if (!this.matchOp("}")) {
        fields.push(this.parseTypeField());
        while (this.matchOp(",")) {
          this.next();
          fields.push(this.parseTypeField());
        }
      }
      this.eat("op", "}");
      return { kind: "TypeRecord", fields, pos: start.pos };
    }
    const t = this.eat("ident");
    const name = t.value;
    if (this.matchOp("(")) {
      this.next();
      const args: TypeExpr[] = [];
      if (!this.matchOp(")")) {
        args.push(this.parseTypeExpr());
        while (this.matchOp(",")) {
          this.next();
          args.push(this.parseTypeExpr());
        }
      }
      this.eat("op", ")");
      return { kind: "TypeApp", name, args, pos: t.pos };
    }
    if (isPrimTypeName(name)) return { kind: "TypePrim", name, pos: t.pos };
    return { kind: "TypeRef", name, pos: t.pos };
  }

  protected parseTypeField(): { name: string; type: TypeExpr; pos: Pos } {
    const name = this.eatFieldName();
    this.eat("op", ":");
    const type = this.parseTypeExpr();
    return { name: name.value, type, pos: name.pos };
  }

  protected parseRefinement(): Refinement {
    const t = this.eat("ident");
    const name = t.value;
    if (!isRefinementPred(name)) {
      throw new ParseError(`Unknown refinement predicate "${name}"`, t.pos);
    }
    const args: (number | string)[] = [];
    const numbers: RefinementNumber[] = [];
    const parseArg = (): void => {
      const arg = this.parseRefinementArg();
      if (typeof arg === "string") {
        args.push(arg);
        return;
      }
      numbers.push({ ...arg, index: args.length });
      args.push(arg.value);
    };
    if (this.matchOp("(")) {
      this.next();
      if (!this.matchOp(")")) {
        parseArg();
        while (this.matchOp(",")) {
          this.next();
          parseArg();
        }
      }
      this.eat("op", ")");
    }
    return { kind: "Refinement", pred: name, args, numbers, pos: t.pos };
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
