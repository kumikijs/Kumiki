import { describe, expect, it } from "vitest";
import { byOrigin, editsOf, emptyRequest, endOf } from "./transcript.mjs";

describe("editsOf", () => {
  const nothing = { cli: false, whole: false };
  const cli = { cli: true, whole: false };
  const whole = { cli: false, whole: true };
  it.each([
    ["kumiki patch apply app.kumiki /tmp/ops.jsonl", cli],
    ["subprocess.run(['kumiki', 'replace', 'app.kumiki', name])", cli],
    ["cat > src/App.tsx <<'E'\nexport {}\nE", whole],
    ["cat <<'E' > /work/app.kumiki\nslot a : Int = 0\nE", whole],
    ["sed -i 's/a/b/' app.kumiki", nothing],
    ["kumiki check app.kumiki && kumiki list app.kumiki add", nothing],
    ["cat > src/App.test.tsx <<'E'\ntest()\nE", nothing],
    ["cat > app.scenario.json <<'E'\n{}\nE\nkumiki run app.kumiki app.scenario.json", nothing],
  ])("of %j", (command, edits) => {
    expect(editsOf(command)).toEqual(edits);
  });
});

describe("byOrigin", () => {
  const docs = "A slot holds one value of its type.\n";
  const program = "slot draft : Text = nothing\n";

  it("sorts lines by the text they come from, whatever grep or cat put before them", () => {
    const output = [
      "12:A slot holds one value of its type.",
      "app.kumiki:3:slot draft : Text = nothing",
      "     4\tslot draft : Text = nothing",
      "ok: no problem was found",
    ].join("\n");
    const parts = byOrigin(output, docs, program);
    expect(parts.docs).toBe("12:A slot holds one value of its type.\n");
    expect(parts.program.split("\n")).toHaveLength(3);
    expect(parts.tools).toBe("ok: no problem was found\n");
  });

  it("keeps a line too short to tell with the one before it", () => {
    expect(byOrigin("slot draft : Text = nothing\n}", docs, program).program).toBe(
      "slot draft : Text = nothing\n}\n",
    );
  });
});

describe("endOf", () => {
  const asked = [
    { name: "first", criteria: ["a"] },
    { name: "second", criteria: ["a", "b"] },
  ];
  const first = { name: "first", usd: 0.1, passed: 1, total: 1, failed: [] };
  const second = { name: "second", usd: 0.1, passed: 2, total: 2, failed: [] };

  it("takes a session with every request scored as it is", () => {
    expect(endOf([first, second], asked)).toEqual({ end: "done", requests: [first, second] });
  });

  it("counts what a session stopped at the limit did not reach as missed", () => {
    const limit = { ...first, stopped: true };
    expect(endOf([limit], asked)).toEqual({
      end: "stopped",
      requests: [limit, { ...emptyRequest("second"), passed: 0, total: 2, failed: ["a", "b"] }],
    });
  });

  it.each([
    ["between requests", [first]],
    ["before a score", [first, { name: "second", usd: 0.1 }]],
    ["before its first request", []],
  ])("tells a session that broke off %s apart", (_, requests) => {
    expect(endOf(requests, asked).end).toBe("broke off");
  });
});
