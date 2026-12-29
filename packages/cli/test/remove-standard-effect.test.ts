import { writeFileSync } from "node:fs";
import {
  addDef,
  load,
  patchApplyFile,
  patchRevert,
  readOpLog,
  removeDef,
  renameDef,
} from "@kumikijs/cli";
import { check } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { read, seed } from "./helpers/files.ts";

const RESTATED = "effect navigate cap=nav.push in={path: Text} out=Unit";
const LOGGED =
  "effect log cap=log.write in={level: Text, message: Text, data: Map(Text, Text)} out=Unit";

const program = (declaration: string, body: string, caps: string, init = ""): string =>
  `${declaration}
${body}
tile B = button(text="b", onClick=go)
app A
  caps = [${caps}]
  routes = {"/" -> B, "/404" -> B}
  init = [${init}]
`;

const GO = 'reducer go on=ui.click(B) do= emit navigate({path: "/"})';

describe("removing an effect declared under a standard effect's name", () => {
  it.each([
    ["an emit", program(RESTATED, GO, "nav.push"), "effect.navigate"],
    [
      "an app.init entry",
      program(
        LOGGED,
        'reducer go on=ui.click(B) do= emit log({level: "info", message: "go", data: {}})',
        "log.write",
        'log({level: "info", message: "up", data: {}})',
      ),
      "effect.log",
    ],
    [
      "an effect a test expects",
      program(
        RESTATED,
        `${GO}
test goes =
  reducer-test go
    given  = {slots: {}, event: {type: ui.click, target: B}}
    expect = {effects: [navigate({path: "/"})]}`,
        "nav.push",
      ),
      "effect.navigate",
    ],
    [
      "reducers of its result",
      program(
        RESTATED,
        `${GO}
slot moves : Int = 0
reducer moved on=navigate.ok(_) do= moves := moves + 1
reducer stayed on=navigate.err(_) do= moves := moves - 1`,
        "nav.push",
      ),
      "effect.navigate",
    ],
  ])("leaves %s to the built-in", (_what, source, qname) => {
    const file = seed(source);
    expect(check(load(file).program).map((d) => d.code)).toEqual(["E0234"]);

    expect(removeDef(file, qname, false).removed).toEqual([qname]);

    expect(read(file).trimStart()).toBe(source.slice(source.indexOf("\n") + 1));
    expect(check(load(file).program)).toEqual([]);
  });

  it("takes nothing else with --cascade", () => {
    const file = seed(program(RESTATED, GO, "nav.push"));
    expect(removeDef(file, "effect.navigate", true).removed).toEqual(["effect.navigate"]);
    expect(check(load(file).program)).toEqual([]);
  });

  it("stops a cascade that reaches it", () => {
    const file = seed(
      program(
        `type Target = {path: Text}
effect navigate cap=nav.push in=Target out=Unit`,
        GO,
        "nav.push",
      ),
    );
    expect(removeDef(file, "type.Target", true).removed).toEqual([
      "type.Target",
      "effect.navigate",
    ]);
    expect(check(load(file).program)).toEqual([]);
  });

  it("cannot be reverted, since that would declare the reserved name again", () => {
    const file = seed(program(RESTATED, GO, "nav.push"));
    const { opId } = removeDef(file, "effect.navigate", false);
    const removed = read(file);
    expect(() => patchRevert(file, opId)).toThrowError(
      /^ {2}new: E0234 at \d+:\d+ in effect\.navigate: /m,
    );
    expect(read(file)).toBe(removed);
  });

  it("leaves a second effect declared under a standard name, and says so", () => {
    const file = seed(program(`${RESTATED}\n${LOGGED}`, GO, "nav.push, log.write"));
    const { remaining } = removeDef(file, "effect.navigate", false);
    expect(remaining).toMatchObject([{ error: { code: "E0234" }, definition: "effect.log" }]);
  });

  it("can be given another name instead, which leaves the error of an emit meant for the built-in", () => {
    const file = seed(
      program(
        "effect log cap=log.write in=Text out=Unit",
        'reducer go on=ui.click(B) do= emit log({level: "info", message: "go", data: {}})',
        "log.write",
      ),
    );
    const { remaining } = renameDef(file, "effect.log", "fetchLog");
    expect(new Set(remaining.map((e) => `${e.error.code} ${e.definition}`))).toEqual(
      new Set(["E0202 reducer.go"]),
    );
    expect(read(file)).toContain("emit fetchLog({");
  });

  it.each([
    [
      "an emit passes an argument the built-in does not take",
      program(
        "effect navigate cap=nav.push in=Text out=Unit",
        'reducer go on=ui.click(B) do= emit navigate("/")',
        "nav.push",
      ),
      "E0202",
    ],
    [
      "an app.init entry passes an argument the built-in does not take",
      program(
        "effect navigate cap=nav.push in=Text out=Unit",
        "slot n : Int = 0\nreducer go on=ui.click(B) do= n := n + 1",
        "nav.push",
        'navigate("/")',
      ),
      "E0202",
    ],
    [
      "app.caps lacks the built-in's capability",
      program("effect navigate cap=log.write in={path: Text} out=Unit", GO, "log.write"),
      "E0301",
    ],
  ])("is refused, writing nothing, when %s", (_what, source, code) => {
    const file = seed(source);
    expect(() => removeDef(file, "effect.navigate", true)).toThrowError(
      new RegExp(`^remove rejected: Validation failed: .*\n {2}new: ${code} at `),
    );
    expect(read(file)).toBe(source);
    expect(readOpLog(file)).toEqual([]);
  });

  it("is applied from a patch that recorded what it removed", () => {
    const source = program(RESTATED, GO, "nav.push");
    const first = seed(source);
    removeDef(first, "effect.navigate", true);
    const second = seed(source);
    const ops = `${second}.ops`;
    writeFileSync(ops, `${JSON.stringify(readOpLog(first)[0])}\n`);
    patchApplyFile(second, ops);
    expect(read(second)).toBe(read(first));
    expect(load(second).byQName.has("reducer.go")).toBe(true);
  });

  it("still counts the uses of an effect under any other name", () => {
    const file = seed(program(RESTATED, GO, "nav.push").replaceAll("navigate", "goTo"));
    expect(() => removeDef(file, "effect.goTo", false)).toThrowError(
      "Cannot remove effect.goTo: 1 references (reducer.go:2). Name what refers to it in the same remove, or re-run with --cascade.",
    );
  });

  it("still counts the uses of another layer's definition under such a name", () => {
    const file = seed('slot log : Text = "a"\n');
    addDef(file, "tile", "Show", "text(log)");
    expect(() => removeDef(file, "slot.log", false)).toThrowError(
      "Cannot remove slot.log: 1 references",
    );
  });
});
