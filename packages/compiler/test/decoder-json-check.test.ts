import type { AppShape } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import { builtSummariesOf, codesOf, locatedOf, posOf } from "./helpers/diagnostics.ts";
import { type DecodeCheck, decodeHandedBy, loadApp } from "./helpers/module.ts";

const TYPES = `
type NoteId = nominal Text where uuid
type Note   = {id: NoteId, text: Text where nonempty}
type Plain  = {n: Int, s: Text}
type Page(T) = {items: List(T), next: Option(Text)}
type Notes  = List(Note)
`;

/** A program of `defs` whose app is granted `cap`. */
const granted = (cap: string, defs: string): string => `
${TYPES}
${defs}

tile App = text("x")

app D
    caps   = [${cap}]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

/** A storage read whose `map-request` is `request`, for a `delivers`. */
const storageRead = (request: string, delivers = "Text", extra = ""): string =>
  granted(
    "storage.read",
    `${extra}

effect load cap=storage.read
            in=Unit
            out=Result(Option(${delivers}), Text)
            map-request=${request}`,
  );

/** A program whose one storage read decodes a `delivers` with `decoder`, plus `extra` definitions. */
const program = (decoder: string, delivers?: string, extra?: string): string =>
  storageRead(`{key: "k", decode: ${decoder}}`, delivers, extra);

/** Each place a decoder can be written, with the program that writes `decoder` there. */
const PLACES: { place: string; src: (decoder: string, delivers?: string) => string }[] = [
  { place: "a storage read's map-request", src: program },
  {
    place: "an http request's map-request",
    src: (decoder, delivers = "Text") =>
      granted(
        "http.get",
        `effect load cap=http.get
          in=Unit
          out=Result(${delivers}, HttpError)
          map-request={url: "/note", decode: ${decoder}}`,
      ),
  },
  {
    place: "a fn that builds the request",
    src: (decoder, delivers) =>
      storageRead(
        `request("k")`,
        delivers,
        `fn request(key: Text) = {key: key, decode: ${decoder}}`,
      ),
  },
  {
    place: "a let inside a map-request",
    src: (decoder, delivers) =>
      storageRead(`let d = ${decoder} in {key: "k", decode: d}`, delivers),
  },
];

/** The `decode` the compiled `load` effect hands its capability for `Decoder.Json(t)`. */
const decodeOf = (t: string): Promise<unknown> => decodeHandedBy(program(`Decoder.Json(${t})`, t));

const UUID = "0b8f2c1e-3d4a-4f5b-8c6d-7e8f9a0b1c2d";

describe("Decoder.Json(T) carries T's check to the handler", () => {
  it("a T with no predicate is still a check, of its shape", async () => {
    const check = (await decodeOf("Map(Text, List(Plain))")) as DecodeCheck;
    expect(typeof check).toBe("function");
    expect(check({ a: [{ n: 1, s: "x" }] }).kind).toBe("ok");
  });

  it("keeps the json sentinel only for an argument that names no type", async () => {
    expect(await decodeHandedBy(program('Decoder.Json("Plain")'))).toBe("json");
  });

  it("an argument with a value inside it spells no T, so it keeps the json sentinel", async () => {
    for (const arg of ["{note: Note, n: 1}", "(Note, 1)"]) {
      expect(await decodeHandedBy(program(`Decoder.Json(${arg})`))).toBe("json");
    }
  });

  it("a container of a refined record answers the first predicate refused, and where", async () => {
    const check = (await decodeOf("Map(NoteId, Note)")) as DecodeCheck;
    expect(typeof check).toBe("function");
    expect(check({ [UUID]: { id: UUID, text: "a" } }).kind).toBe("ok");
    expect(check({ k3j9x: { id: UUID, text: "a" } })).toEqual({
      kind: "err",
      value: {
        kind: "uuid",
        args: [],
        path: [{ key: "k3j9x" }],
      },
    });
    expect(check({ [UUID]: { id: UUID, text: "" } })).toEqual({
      kind: "err",
      value: {
        kind: "nonempty",
        args: [],
        path: [{ entry: UUID }, "text"],
      },
    });
  });

  it("a T refined only on its own chain answers at the value itself", async () => {
    const check = (await decodeOf("NoteId")) as DecodeCheck;
    expect(check(UUID).kind).toBe("ok");
    expect(check("k3j9x")).toEqual({ kind: "err", value: { kind: "uuid", args: [], path: [] } });
  });

  it("answers the value it read, holding only what the type declares, its predicates held", async () => {
    const check = (await decodeOf("Note")) as DecodeCheck;
    expect(check({ id: UUID, text: "a", title: "x" })).toStrictEqual({
      kind: "ok",
      value: { id: UUID, text: "a" },
    });
    expect(check({ id: UUID, text: "", title: "x" })).toStrictEqual({
      kind: "err",
      value: { kind: "nonempty", args: [], path: ["text"] },
    });
  });

  it("holds each member of a Tuple type to its own type, at its index", async () => {
    const check = (await decodeOf("Tuple(Note, Int)")) as DecodeCheck;
    expect(check([{ id: UUID, text: "a" }, 1]).kind).toBe("ok");
    expect(check([{ id: "legacy-1", text: "a" }, 1])).toEqual({
      kind: "err",
      value: {
        kind: "uuid",
        args: [],
        path: [0, "id"],
      },
    });
  });

  it("reads a record type written in place", async () => {
    const check = (await decodeOf("{note: Note, n: Int}")) as DecodeCheck;
    expect(check({ note: { id: "x", text: "a" }, n: 1 })).toEqual({
      kind: "err",
      value: {
        kind: "uuid",
        args: [],
        path: ["note", "id"],
      },
    });
  });

  it.each([
    [
      "HttpBody(Note)",
      { _tag: "Json", _0: { id: UUID, text: "a" } },
      { _tag: "Json", _0: { id: UUID, text: "" } },
      [{ variant: "Json" }, "text"],
      "nonempty",
    ],
    [
      "IndexRange(NoteId)",
      {
        lower: { _tag: "Some", _0: UUID },
        upper: { _tag: "None" },
        lowerOpen: false,
        upperOpen: true,
      },
      {
        lower: { _tag: "Some", _0: "k3j9x" },
        upper: { _tag: "None" },
        lowerOpen: false,
        upperOpen: true,
      },
      ["lower", { variant: "Some" }],
      "uuid",
    ],
  ])("reads a standard-library generic, %s, with its argument in place", async (t, ok, refused, path, kind) => {
    const check = (await decodeOf(t)) as DecodeCheck;
    expect(typeof check).toBe("function");
    expect(check(ok).kind).toBe("ok");
    expect(check(refused)).toEqual({ kind: "err", value: { kind, args: [], path } });
  });

  it.each([
    { what: "a key", value: { k3j9x: { id: UUID, text: "a" } } },
    { what: "an entry's field", value: { [UUID]: { id: UUID, text: "" } } },
    { what: "a nominal field", value: { [UUID]: { id: "x", text: "a" } } },
  ])("refuses a predicate on $what as a slot of the same type does", async ({ value }) => {
    const type = "Map(NoteId, Note)";
    const src = program(`Decoder.Json(${type})`, type, `slot notes : ${type} = {}`);
    const decode = (await decodeHandedBy(src)) as DecodeCheck;
    const { slots } = await loadApp<AppShape>(src, "decoder-slot");
    const slot = defined(slots.notes?.refineFailure, "the slot's failure reader");
    expect(decode(value)).toStrictEqual({ kind: "err", value: slot(value) });
  });

  // A shape is checked before the predicates, so a field that is absent is `missing`, not refused
  // by the predicate its type carries.
  it("answers a missing field before any predicate", async () => {
    const check = (await decodeOf("Map(NoteId, Note)")) as DecodeCheck;
    expect(check({ [UUID]: { id: UUID } })).toEqual({
      kind: "err",
      value: {
        kind: "missing",
        args: [],
        path: [{ entry: UUID }, "text"],
      },
    });
  });
});

describe("Decoder.Json(T) resolves T as a type", () => {
  const NEAREST: Record<string, string> = {
    NoteIdd: "NoteId",
    Notte: "Note",
    Txt: "Text",
    Lst: "List",
  };
  /** One E0117 for `name`, at the one place `src` writes it. */
  const undefinedAt = (src: string, name: string) => {
    expect(src.indexOf(name), `"${name}" is written once`).toBe(src.lastIndexOf(name));
    return [
      {
        code: "E0117",
        message: `Reference to undefined type "${name}" — did you mean "${NEAREST[name]}"?`,
        ...posOf(src, name),
      },
    ];
  };

  it.each(PLACES)("reports a misspelt Map key in $place at the name", ({ src }) => {
    const written = src("Decoder.Json(Map(NoteIdd, Note))");
    expect(locatedOf(written)).toEqual(undefinedAt(written, "NoteIdd"));
  });

  it.each(PLACES)("keeps $place clean when every name is a type", ({ src }) => {
    expect(locatedOf(src("Decoder.Json(Map(NoteId, Note))", "Map(NoteId, Note)"))).toEqual([]);
  });

  it.each([
    { decoder: "Decoder.Json(Notte)", name: "Notte" },
    { decoder: "Decoder.Json(Txt)", name: "Txt" },
    { decoder: "Decoder.Json(Map(NoteId, Notte))", name: "Notte" },
    { decoder: "Decoder.Json(List(Notte))", name: "Notte" },
    { decoder: "Decoder.Json(Option(Notte))", name: "Notte" },
    { decoder: "Decoder.Json({note: Notte, n: Int})", name: "Notte" },
    { decoder: "Decoder.Json(Map(Text, List(Option(Notte))))", name: "Notte" },
    { decoder: "Decoder.Json(Lst(Note))", name: "Lst" },
  ])("reports $name in $decoder where it is written", ({ decoder, name }) => {
    const src = program(decoder);
    expect(locatedOf(src)).toEqual(undefinedAt(src, name));
  });

  it.each([
    "Text",
    "Note",
    "NoteId",
    "List(Plain)",
    "Option(Note)",
    "{note: Note, n: Int}",
    "Map(Text, List(Option(Plain)))",
    "Page(Note)",
    "Notes",
    "Result(Note, Text)",
    "HttpError",
    "Tuple(Note, Int)",
  ])("reports nothing for Decoder.Json(%s)", (t) => {
    expect(locatedOf(program(`Decoder.Json(${t})`, t))).toEqual([]);
  });

  it.each([
    { decoder: "Decoder.Json({note: Notte, n: 1})", name: "Notte" },
    { decoder: "Decoder.Json(List({note: Notte, n: 1}))", name: "Notte" },
    { decoder: 'Decoder.Json(Map(Text, {note: Notte, s: "s"}))', name: "Notte" },
  ])("reports $name in $decoder, which also holds a value", ({ decoder, name }) => {
    const src = program(decoder);
    expect(locatedOf(src)).toEqual(undefinedAt(src, name));
  });

  it("reports a part that spells a type and a value beside it, in the order written", () => {
    const src = program("Decoder.Json(Map(Notte, nowhere))");
    expect(locatedOf(src).map(({ code, line, col }) => ({ code, line, col }))).toEqual([
      { code: "E0117", ...posOf(src, "Notte") },
      { code: "E0103", ...posOf(src, "nowhere") },
    ]);
  });

  it("reports nothing for a type beside a value when every name is a type", () => {
    expect(locatedOf(program("Decoder.Json({note: Note, n: 1})"))).toEqual([]);
  });

  it("leaves an argument after the first to the count, unresolved", () => {
    expect(codesOf(program("Decoder.Json(Note, Notte)", "Note"))).toEqual(["E0213"]);
  });

  it("checks the argument as any type is checked, its arity included", () => {
    const src = program("Decoder.Json(List(Note, Int))");
    expect(locatedOf(src).map(({ code, line, col }) => ({ code, line, col }))).toEqual([
      { code: "E0210", ...posOf(src, "List(Note, Int)") },
    ]);
  });

  it("refuses the build rather than lowering the decoder without the name's check", () => {
    expect(builtSummariesOf(program("Decoder.Json(Map(NoteIdd, Note))"))).toEqual([
      'E0117 Reference to undefined type "NoteIdd" — did you mean "NoteId"?',
    ]);
  });
});

describe("Decoder.Json(T) and a tuple, which is a value", () => {
  /**
   * The E0241 for the tuple that starts at the text `at` in `src`, which the message spells as
   * `tuple` and whose type it names as `type`.
   */
  const tupleAt = (src: string, at: string, type: string, tuple = at) => ({
    code: "E0241",
    message: `The tuple \`${tuple}\` is a value, and Decoder.Json decodes by a type: write the tuple type as \`${type}\``,
    ...posOf(src, at),
  });

  it.each(PLACES)("reports a tuple in $place as E0241", ({ src }) => {
    const written = src("Decoder.Json((Note, Int))");
    expect(locatedOf(written)).toEqual([tupleAt(written, "(Note, Int)", "Tuple(Note, Int)")]);
  });

  it.each([
    { what: "no space after the comma", at: "(Note,Int)" },
    { what: "a line break inside", at: "(Note,\n                     Int)" },
  ])("reports a tuple written with $what at its (, spelt as the type prints", ({ at }) => {
    const src = program(`Decoder.Json(${at})`);
    expect(locatedOf(src)).toEqual([tupleAt(src, at, "Tuple(Note, Int)", "(Note, Int)")]);
  });

  it("reports each tuple in a record written in place", () => {
    const src = program("Decoder.Json({a: (Note, Int), b: (Text, Int)})");
    expect(locatedOf(src)).toEqual([
      tupleAt(src, "(Note, Int)", "Tuple(Note, Int)"),
      tupleAt(src, "(Text, Int)", "Tuple(Text, Int)"),
    ]);
  });

  it.each([
    {
      decoder: "Decoder.Json(((Note, Int), Text))",
      tuple: "((Note, Int), Text)",
      type: "Tuple(Tuple(Note, Int), Text)",
    },
    {
      decoder: "Decoder.Json((Text, (Note, (NoteId, Int))))",
      tuple: "(Text, (Note, (NoteId, Int)))",
      type: "Tuple(Text, Tuple(Note, Tuple(NoteId, Int)))",
    },
    {
      decoder: "Decoder.Json((Tuple(Note, Int), Text))",
      tuple: "(Tuple(Note, Int), Text)",
      type: "Tuple(Tuple(Note, Int), Text)",
    },
  ])("reports $tuple once, with the inner tuples in the type to write", ({
    decoder,
    tuple,
    type,
  }) => {
    const src = program(decoder);
    expect(locatedOf(src)).toEqual([tupleAt(src, tuple, type)]);
  });

  it("reports the inner tuple alone when the outer one holds a value", () => {
    const src = program("Decoder.Json(((Note, Int), 1))");
    expect(locatedOf(src)).toEqual([tupleAt(src, "(Note, Int)", "Tuple(Note, Int)")]);
    expect(locatedOf(program("Decoder.Json(((Note, 1), Text))"))).toEqual([]);
  });

  it("resolves the items of an inner tuple as types, reported after the tuple", () => {
    const src = program("Decoder.Json(((Notte, Int), Text))");
    expect(locatedOf(src)).toEqual([
      tupleAt(src, "((Notte, Int), Text)", "Tuple(Tuple(Notte, Int), Text)"),
      {
        code: "E0117",
        message: 'Reference to undefined type "Notte" — did you mean "Note"?',
        ...posOf(src, "Notte"),
      },
    ]);
  });

  it.each([
    { decoder: "Decoder.Json((Note, Int))", tuple: "(Note, Int)", type: "Tuple(Note, Int)" },
    {
      decoder: "Decoder.Json((NoteId, Note, Text))",
      tuple: "(NoteId, Note, Text)",
      type: "Tuple(NoteId, Note, Text)",
    },
    {
      decoder: "Decoder.Json((Map(NoteId, Note), {n: Int}))",
      tuple: "(Map(NoteId, Note), {n: Int})",
      type: "Tuple(Map(NoteId, Note), {n: Int})",
    },
    { decoder: "Decoder.Json(List((Note, Int)))", tuple: "(Note, Int)", type: "Tuple(Note, Int)" },
    {
      decoder: "Decoder.Json({pair: (Note, Int), n: Int})",
      tuple: "(Note, Int)",
      type: "Tuple(Note, Int)",
    },
  ])("reports $tuple in $decoder as a tuple type to write", ({ decoder, tuple, type }) => {
    const src = program(decoder);
    expect(locatedOf(src)).toEqual([tupleAt(src, tuple, type)]);
  });

  it("resolves each item as a type, reported after the tuple", () => {
    const src = program("Decoder.Json((Notte, Int))");
    expect(locatedOf(src)).toEqual([
      tupleAt(src, "(Notte, Int)", "Tuple(Notte, Int)"),
      {
        code: "E0117",
        message: 'Reference to undefined type "Notte" — did you mean "Note"?',
        ...posOf(src, "Notte"),
      },
    ]);
  });

  it("names no type with a value among its items, whose types are still resolved", () => {
    expect(locatedOf(program("Decoder.Json((Note, 1))"))).toEqual([]);
    const src = program("Decoder.Json((Notte, 1))");
    expect(locatedOf(src)).toEqual([
      {
        code: "E0117",
        message: 'Reference to undefined type "Notte" — did you mean "Note"?',
        ...posOf(src, "Notte"),
      },
    ]);
  });

  it("leaves a tuple in an argument after the first to the count", () => {
    expect(codesOf(program("Decoder.Json(Note, (Note, Int))", "Note"))).toEqual(["E0213"]);
  });

  it("refuses the build rather than lowering the decoder with no check", () => {
    expect(builtSummariesOf(program("Decoder.Json((Note, Int))"))).toEqual([
      "E0241 The tuple `(Note, Int)` is a value, and Decoder.Json decodes by a type: write the tuple type as `Tuple(Note, Int)`",
    ]);
  });
});
