import type { TileNode } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { checkSource, codesOf } from "./helpers/diagnostics.ts";
import { renderedRoot } from "./helpers/module.ts";
import { withApp } from "./helpers/programs.ts";

const DEFS = `
type Post     = {title: Text where nonempty}
type Pick     = Some(Int) | Skip
type Job      = Ok(Text) | Queued | Failed(Text)
type Draft    = Some(Post) | Blank
type Maybe(a) = Some(a) | Nothing
type Two      = Some(Int) | Err(Text)
slot opt   : Option(Int)       = Some(1)
slot res   : Result(Text, Int) = Ok("a")
slot draft : Option(Post)      = None
slot pick  : Pick              = Some(1)
slot job   : Job               = Queued
slot post  : Draft             = Blank
slot mb    : Maybe(Int)        = Nothing
slot two   : Two               = Some(1)
slot picks : List(Pick)        = []
`;
const program = (tile: string) => withApp(`${DEFS}\n${tile}`);
const STEPS = `A path's steps are fields, ".get", and indices (see docs/spec/forms.md)`;

describe("error(field=) steps through .get on a program's own union as on the Option or Result it reads as", () => {
  it.each([
    ["an Option's payload", `opt.get`],
    ["a union that names Some", `pick.get`],
    ["a Result's Ok payload", `res.get`],
    ["a union that names Ok", `job.get`],
    ["a field of an Option's payload", `draft.get.title`],
    ["a field of the payload of a union that names Some", `post.get.title`],
    ["a generic union that names Some", `mb.get`],
    ["a union element of a List", `picks[0].get`],
  ])("accepts %s", (_label, field) => {
    expect(codesOf(program(`tile App = error(field=${field})`))).toEqual([]);
  });

  it("accepts it in the props block", () => {
    expect(codesOf(program(`tile App = error() {field: pick.get}`))).toEqual([]);
  });

  it.each([
    [
      ".get on a union that names both Some and Err, which reads as neither",
      `two.get`,
      ".get",
      "Two",
    ],
    ["another member of a union that names Some", `pick.is-some`, ".is-some", "Pick"],
  ])("still refuses %s", (_label, field, step, type) => {
    expect(
      checkSource(program(`tile App = error(field=${field})`)).map((e) => [e.code, e.message]),
    ).toEqual([
      ["E0230", `error(field=…) cannot step through "${step}": "${type}" has no fields. ${STEPS}`],
    ]);
  });

  it.each<[string, string, unknown[]]>([
    ["pick.get", "pick", [{ get: true }]],
    ["post.get.title", "post", [{ get: true }, "title"]],
  ])("lowers %s to the slot %s and the path %j", async (field, slot, path) => {
    const node = await renderedRoot<Extract<TileNode, { kind: "error" }>>(
      program(`tile App = error(field=${field})`),
    );
    expect([node.field, node.path]).toEqual([slot, path]);
  });
});
