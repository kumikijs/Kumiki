import { describe, expect, it } from "vitest";
import { codesOf, locatedSummariesOf, pointedErrorsOf } from "./helpers/diagnostics.ts";

/** A program that asks with `ask` and holds the reducers `answers`. */
const program = (ask: string, answers: string, more = ""): string => `slot items : List(Text) = []
slot n : Int = 0
slot t : Text = ""
tile Del in=Text = button(text="Delete") {item: $1}
tile Other = button(text="Other")
reducer ask on=ui.click(Del) do= emit confirm({${ask}})
${answers}
reducer kept on=confirm.answer do= ()
tile Home = column(for i in items Del(i), Other, text(n.show), text(t))
${more}
app A
    caps   = [notification.show]
    routes = {"/" -> Home}
    init   = []
`;

const ASK = `title: "Delete?", value: $el.item, onYes: gone, onNo: kept`;

describe("a reducer that runs on the answer to a confirm", () => {
  it.each([
    ["the value, by a name", "confirm.answer(item)", "items := items.filter($1 != item)"],
    ["the value, as $1", "confirm.answer($1)", "t := $1"],
    ["nothing, with no name", "confirm.answer", "n := 1"],
    ["nothing, under _", "confirm.answer(_)", "n := 1"],
  ])("reads %s", (_, on, body) => {
    expect(codesOf(program(ASK, `reducer gone on=${on} do= ${body}`))).toEqual([]);
  });

  it("reads the value as the type it has where the confirm asks", () => {
    const gone = "reducer gone on=confirm.answer(item) do= n := item";
    expect(pointedErrorsOf(program(ASK, gone))).toEqual([
      { code: "E0201", message: "Expected Int but got Text", text: "item" },
    ]);
  });

  it("is typed wherever it is written beside the confirm that asks", () => {
    const first = `reducer gone on=confirm.answer(item) do= n := item
reducer again on=ui.click(Other) do= emit confirm({title: "?", value: "x", onYes: gone, onNo: kept})`;
    expect(codesOf(program(ASK, first))).toEqual(["E0201"]);
  });

  it("is typed through an answer that asks again with the value it got", () => {
    const chain = `reducer sure on=confirm.answer(item) do= n := item
reducer gone on=confirm.answer(item) do= emit confirm({title: "Sure?", value: item, onYes: sure, onNo: kept})`;
    expect(pointedErrorsOf(program(ASK, chain))).toEqual([
      { code: "E0201", message: "Expected Int but got Text", text: "item" },
    ]);
  });

  it.each([
    ["before", (a: string, b: string) => `${a}\n${b}`],
    ["after", (a: string, b: string) => `${b}\n${a}`],
  ])("is typed where two answers ask each other, the one asked first written %s", (_, order) => {
    const gone = `reducer gone on=confirm.answer(item)
    do= { n := item; emit confirm({title: "Sure?", value: item, onYes: sure, onNo: kept}) }`;
    const sure = `reducer sure on=confirm.answer(item)
    do= emit confirm({title: "Sure?", value: item, onYes: gone, onNo: kept})`;
    expect(pointedErrorsOf(program(ASK, order(gone, sure)))).toEqual([
      {
        code: "E0201",
        message: "Expected Int but got Text",
        text: expect.stringMatching(/^item;/),
      },
    ]);
  });

  it("takes one name for the one value", () => {
    expect(
      pointedErrorsOf(program(ASK, "reducer gone on=confirm.answer(a, b) do= t := a")),
    ).toEqual([
      {
        code: "E0000",
        message: expect.stringContaining('"confirm.answer" hands over one value'),
        text: expect.stringMatching(/^b\)/),
      },
    ]);
  });

  it("may ask with the value again, naming itself", () => {
    const again = `reducer gone on=confirm.answer(item)
    do= if n > 2 then { t := item } else { n := n + 1; emit confirm({title: "Sure?", value: item, onYes: gone, onNo: kept}) }`;
    expect(codesOf(program(ASK, again))).toEqual([]);
  });

  it("reads the value of a confirm in a branch, and of one app.init emits", () => {
    const branch = `reducer ask2 on=ui.click(Other)
    do= emit confirm(if n > 0 then {title: "?", value: 1, onYes: count, onNo: kept} else {title: "!", value: 2, onYes: count, onNo: kept})
reducer count on=confirm.answer(k) do= t := k`;
    expect(codesOf(program(ASK, `${branch}\nreducer gone on=confirm.answer do= ()`))).toEqual([
      "E0201",
    ]);
    const init = program(ASK, "reducer gone on=confirm.answer(item) do= t := item").replace(
      "init   = []",
      `init   = [confirm({title: "?", value: 3, onYes: gone, onNo: kept})]`,
    );
    expect(codesOf(init)).toEqual(["E0201"]);
  });
});

describe("the confirms that name one reducer", () => {
  const gone = "reducer gone on=confirm.answer(item) do= t := item";

  it("each give it a value", () => {
    const src = program(`title: "Delete?", onYes: gone, onNo: kept`, gone);
    expect(pointedErrorsOf(src)).toEqual([
      {
        code: "E0214",
        message:
          'This confirm names reducer "gone" as "onYes", which reads the value of the answer as ' +
          'item, and has no field "value"',
        text: `{title: "Delete?", onYes: gone, onNo: kept})`,
      },
    ]);
  });

  it("give it values of one type", () => {
    const again = `${gone}
reducer again on=ui.click(Other) do= emit confirm({title: "?", value: 1, onYes: gone, onNo: kept})`;
    expect(pointedErrorsOf(program(ASK, again))).toEqual([
      {
        code: "E0201",
        message:
          'Expected Text, the type of the value another confirm hands reducer "gone", but got Int',
        text: "1, onYes: gone, onNo: kept})",
      },
    ]);
  });

  it("may give a value no reducer reads", () => {
    expect(codesOf(program(ASK, "reducer gone on=confirm.answer do= ()"))).toEqual([]);
  });

  it("are one at least, or it never runs", () => {
    const src = program(
      ASK,
      `reducer gone on=confirm.answer do= ()
reducer lone on=confirm.answer do= n := 1`,
    );
    expect(locatedSummariesOf(src)).toEqual([
      'W0242 8:17 Reducer "lone" waits for confirm.answer, and no confirm names it in "onYes" or ' +
        '"onNo", so it never runs',
    ]);
  });
});

describe("the texts of a dialog", () => {
  it.each([
    [`yes: "削除", no: "やめる"`, []],
    ["yes: 1", ["E0202"]],
    ["no: true", ["E0202"]],
    [`cancel: "x"`, ["E0215"]],
  ])("a confirm with %s", (texts, codes) => {
    expect(codesOf(program(`${ASK}, ${texts}`, "reducer gone on=confirm.answer do= ()"))).toEqual(
      codes,
    );
  });

  it.each([
    [`dismiss: "閉じる"`, []],
    ["dismiss: 1", ["E0202"]],
  ])("a toast with %s", (field, codes) => {
    const gone = `reducer gone on=confirm.answer do= emit toast({kind: "info", text: "x", ${field}})`;
    expect(codesOf(program(ASK, gone))).toEqual(codes);
  });
});

describe("a value the trigger names, in a reducer something else calls by its name", () => {
  const without = (name: string, head: string, caller: string) => ({
    code: "E0245",
    message:
      `"${name}" is what \`${head}\` hands over, and ${caller} calls this reducer without it, ` +
      "so it then reads undefined. Name a reducer of its own there",
    text: expect.stringMatching(new RegExp(`^${name}`)),
  });
  const load = `effect load cap=http.get in=Unit out=Result(Text, HttpError) map-request={url: "/t", decode: Decoder.Text}`;

  it("is E0245 for the answer to a confirm, where a handler names the reducer too", () => {
    const src = program(
      ASK,
      "reducer gone on=confirm.answer(item) do= t := item",
      `tile Extra = button(text="x", onClick=gone)`,
    ).replace("Other, text(n", "Other, Extra, text(n");
    expect(pointedErrorsOf(src)).toEqual([
      without("item", "confirm.answer", "a tile's handler prop"),
    ]);
  });

  it("is E0245 for an effect's result, where a confirm names the reducer too", () => {
    const src = program(ASK, `${load}\nreducer gone on=load.ok(v) do= t := v`).replace(
      "[notification.show]",
      "[notification.show, http.get]",
    );
    expect(pointedErrorsOf(src)).toEqual([without("v", "load.ok", "a `confirm` that names it")]);
  });

  it("is not where the body reads none of them", () => {
    const src = program(ASK, `${load}\nreducer gone on=load.ok(v) do= n := 1`).replace(
      "[notification.show]",
      "[notification.show, http.get]",
    );
    expect(codesOf(src)).toEqual([]);
  });
});

describe("a test of a reducer that an answer runs", () => {
  const gone = "reducer gone on=confirm.answer(item) do= items := items.filter($1 != item)";
  const test = (event: string, expected = "items: []") => `test t =
    reducer-test gone
        given  = {slots: {items: ["a"]}, event: {${event}}}
        expect = {slots: {${expected}}}`;

  it.each<[string, string[]]>([
    [`value: "a"`, []],
    [`type: confirm.answer, value: "a"`, []],
    ["value: 1", ["E0201"]],
    ["", ["E0214"]],
    [`value: "a", key: "b"`, ["E0108"]],
    [`type: confirm.ok, value: "a"`, ["E0716"]],
  ])("writes the value as the field `value`: {%s}", (event, codes) => {
    expect(codesOf(program(ASK, gone, test(event)))).toEqual(codes);
  });
});
