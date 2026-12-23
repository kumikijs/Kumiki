import { writeFileSync } from "node:fs";
import { addDef, load, patchApplyFile, readOpLog, removeDef } from "@kumikijs/cli";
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

  it("is refused, writing nothing, when a use does not fit the built-in", () => {
    const source = program(
      "effect navigate cap=nav.push in=Text out=Unit",
      'reducer go on=ui.click(B) do= emit navigate("/")',
      "nav.push",
    );
    const file = seed(source);
    expect(() => removeDef(file, "effect.navigate", true)).toThrowError(
      /^remove rejected: Validation failed: E0202 /,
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
      "Cannot remove effect.goTo: 1 references (reducer.go:2). Re-run with --cascade.",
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
