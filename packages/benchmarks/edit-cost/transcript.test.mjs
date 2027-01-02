import { describe, expect, it } from "vitest";
import { byOrigin, editsOf } from "./transcript.mjs";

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
