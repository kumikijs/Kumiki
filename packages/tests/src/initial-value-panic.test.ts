import { type SmokeReport, smoke } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { withRoot } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";

const SLOT_PANICS = `slot n : Int = [1, 2][5]
tile App = column(text(n.show))
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

const INIT_ARGUMENT_PANICS = `slot note : Text = ""
effect loadNote cap=storage.read
                in=Text
                out=Result(Option(Text), Text)
                map-request={key: $1, decode: Decoder.Text}
reducer gotNote on=loadNote.ok($v, _) do= note := $v.get-or("")
tile App = column(text("note: " + note))
app A
    caps   = [storage.read]
    routes = {"/" -> App, "/404" -> App}
    init   = [loadNote(["a"][3])]
`;

async function smokeOf(source: string, caps: string[] = []): Promise<SmokeReport> {
  const app = await loadSource(source, caps);
  return withRoot((root) => smoke(app, root, { settleMs: 20 }));
}

const firstLines = (report: SmokeReport): string[] =>
  report.issues.map((i) => `[${i.phase}] ${i.message.split("\n")[0]}`);

describe("smoke on a program whose slot's initial value panics", () => {
  it("loads it, and fails its mount at the slot, with the panic's stack", async () => {
    const report = await smokeOf(SLOT_PANICS);

    expect(report.ok).toBe(false);
    expect(firstLines(report)).toEqual([
      '[mount] [kumiki] panic in slot "n": Index 5 is out of range for a List of length 2',
    ]);
    expect(report.issues[0]?.message).toMatch(/\n {2}at /);
  });
});

describe("smoke on a program whose app.init argument panics", () => {
  it("loads it, mounts it, and fails it at the effect the entry names", async () => {
    const report = await smokeOf(INIT_ARGUMENT_PANICS, ["storage.read"]);

    expect(report).toMatchObject({ ok: false, mounted: true, rendered: true });
    expect(firstLines(report)).toEqual([
      '[mount] [kumiki] panic in effect "loadNote": Index 3 is out of range for a List of length 1',
    ]);
  });
});
