import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { callOnce, useWorkdir } from "./helpers/client.ts";

const ADD = "reducer add on=ui.click(Add) do= count = count + 1";
const SOURCE = `slot count : Int = 0
${ADD}
slto step : Int = 1
tile Add = button(text="Add")
tile App = column(Add, text(count.show))
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

const WHY = "A slot is assigned with `:=`: `count := …`";
const NO_LAYER =
  "Expected a definition, which starts with `type`, `slot`, `effect`, `reducer`, `tile`, `fn`, " +
  "`app`, `theme`, `motion` or `test`, but got `slto`";

describe("a program with definitions that do not parse", () => {
  const workdir = useWorkdir();
  let path: string;
  beforeEach(() => {
    path = join(workdir.path, "app.kumiki");
    writeFileSync(path, SOURCE);
  });

  it("is listed whole, each of them with its error", async () => {
    const { body } = await callOnce("kumiki_list", { path });
    expect(body.split("\n").slice(0, 4)).toEqual([
      "slot.count  (lines 1-1)",
      `reducer.add  (lines 2-2)  does not parse (E0000 at 2:40): ${WHY}`,
      `?.?  (lines 3-3)  does not parse (E0000 at 3:1): ${NO_LAYER}`,
      "tile.Add  (lines 4-4)",
    ]);
  });

  it("has one of them viewed with its error in an item of its own", async () => {
    const { items } = await callOnce("kumiki_view", { path, name: "reducer.add" });
    expect(items).toEqual([ADD, `error E0000 parse-error at 2:40: ${WHY}`]);
  });

  it("tells what may refer to a definition from what does", async () => {
    const { body } = await callOnce("kumiki_refs", { path, name: "slot.count" });
    expect(body.split("\n")).toEqual([
      "tile.App @ line 5",
      "reducer.add @ line 2  has the name, and does not parse",
    ]);
  });

  it("has one of them written again", async () => {
    const body = "on=ui.click(Add) do= count := count + 1";
    const res = await callOnce("kumiki_replace", { path, name: "reducer.add", body });
    expect(res.body).toMatch(/^replaced reducer\.add .*\n {2}already there: E0000 at 3:1: /);
    expect(readFileSync(path, "utf8")).toBe(SOURCE.replace("count = count", "count := count"));
  });
});
