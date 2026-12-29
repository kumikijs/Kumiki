import { describe, expect, it } from "vitest";
import { codesOf, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const declaring = (types: string): string =>
  withApp(`${types}
tile App = text("x")`);

const E0248 = (message: string, text: string) => ({ code: "E0248", message, text });

describe("a type's tag=", () => {
  it.each([
    `type Shape tag="type" = Circle({r: Float}) | Square({side: Float}) | Origin`,
    `type Role tag="role" = Admin | Member`,
    `type Event(T) tag="kind" = Added({item: T}) | Cleared`,
    `type Round = {r: Float}
type Named = nominal Round
type Box(T) = {held: T}
type Shape tag="@type" = Circle(Named) | Holds(Box(Int)) | Failed(HttpError)`,
    `type Tree tag="type" = Leaf | Node({left: Tree, right: Tree})`,
  ])("is taken in %s", (types) => {
    expect(codesOf(declaring(types))).toEqual([]);
  });

  it.each([
    [
      `type Todo tag="type" = {id: Int}`,
      'tag= names the key that holds a union\'s variant, but "Todo" is {id: Int}: write it on the definition that lists the variants',
      '"type" = {id: Int}',
    ],
    [
      `type Shape = Circle({r: Float}) | Origin
type Alias tag="type" = Shape`,
      'tag= names the key that holds a union\'s variant, but "Alias" is Shape: write it on the definition that lists the variants',
      '"type" = Shape',
    ],
    [`type Shape tag="" = Circle | Origin`, 'tag="" on "Shape" is no key', '"" = Circle | Origin'],
    [
      `type Shape tag="_tag" = Circle | Origin`,
      'tag="_tag" on "Shape" is the key the runtime marks a variant with',
      '"_tag" = Circle | Origin',
    ],
    [
      `type Shape tag="type" = Circle(Float) | Origin`,
      'Variant "Circle" of "Shape" carries Float, which has no fields to stand beside the "type" that tag= names: carry one record, or nothing',
      "Circle(Float) | Origin",
    ],
    [
      `type Shape tag="type" = Origin | Square({w: Int}, {h: Int})`,
      'Variant "Square" of "Shape" carries {w: Int}, {h: Int}, which has no fields to stand beside the "type" that tag= names: carry one record, or nothing',
      "Square({w: Int}, {h: Int})",
    ],
    // A parameter can be applied to a type that is no record.
    [
      `type Event(T) tag="type" = Added(T) | Cleared`,
      'Variant "Added" of "Event" carries T, which has no fields to stand beside the "type" that tag= names: carry one record, or nothing',
      "Added(T) | Cleared",
    ],
    [
      `type T = {x: Int}
type Event(T) tag="type" = Added(T) | Cleared`,
      'Variant "Added" of "Event" carries T, which has no fields to stand beside the "type" that tag= names: carry one record, or nothing',
      "Added(T) | Cleared",
    ],
    [
      `type Input tag="kind" = Field({kind: Text, name: Text}) | Gap`,
      'Variant "Field" of "Input" carries a record with a field "kind", the key tag= names for the variant',
      "Field({kind: Text, name: Text}) | Gap",
    ],
  ])("is refused in %s", (types, message, text) => {
    expect(pointedDiagnosticsOf(declaring(types))).toEqual([E0248(message, text)]);
  });

  it("leaves a payload whose type is not defined to the report of that name", () => {
    expect(codesOf(declaring(`type Shape tag="type" = Circle(Rond) | Origin`))).toEqual(["E0117"]);
  });

  it("leaves `tag` a name a program can use", () => {
    const src = `type tag = {tag: Text}
slot tags : List(tag) = [{tag: "a"}]`;
    expect(codesOf(declaring(src))).toEqual([]);
  });
});
