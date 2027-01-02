import { type CapabilityProvider, renderToString } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { clickContaining, mountApp, settled } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";

/** A program that asks `shop.find` for a `gives`, and shows what it and an err hand it. */
const asking = (gives: string, fails = "{message: Text}", failed = "$e.message"): string => `
type Size = Small | Large(Int)
type Item = {name: Text, price: Int, note: Option(Text), size: Size}
type Refusal = Closed | Banned(Text)
slot taken : List(${gives}) = []
slot crashed : Bool = false
slot error : Text = ""
effect find cap=shop.find in=Unit out=Result(${gives}, ${fails})
reducer ask    on=ui.click(AskBtn)  do= emit find()
reducer found  on=find.ok($r, _)    do= taken := taken.push($r)
reducer failed on=find.err($e, _)   do= error := ${failed}
reducer broke  on=app.error         do= crashed := true
tile AskBtn = button(text="Ask")
tile App = column(AskBtn, text("error " + error))
app Shop
    caps   = [shop.find]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

async function asked(src: string, answer: CapabilityProvider): Promise<Record<string, unknown>> {
  const app = await loadSource(src, ["shop.find"]);
  const { root, handle } = mountApp(app, { providers: { "shop.find": answer } });
  onTestFinished(() => {
    handle.dispose();
    root.remove();
  });
  clickContaining(root, "Ask");
  await settled();
  return app.live as Record<string, unknown>;
}

/** What the console is told of errors until the test is over. */
function toldErrors(): () => string {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => error.mockRestore());
  return () => error.mock.calls.flat().join("\n");
}

const ok = (value: unknown) => () => ({ kind: "ok", value }) as const;
const err = (value: unknown) => () => ({ kind: "err", value }) as const;

const BOWL = { name: "Bowl", price: 12, note: null, size: "Small" };
const HELD = { ...BOWL, note: { _tag: "None" }, size: { _tag: "Small" } };

describe("what a provider answers an effect", () => {
  it.each<[string, string, unknown, unknown]>([
    ["a value of its type", "Item", BOWL, HELD],
    [
      "an Option and a union as the runtime holds them",
      "Item",
      { ...BOWL, note: { _tag: "Some", _0: "blue" }, size: { _tag: "Large", _0: 3 } },
      { ...HELD, note: { _tag: "Some", _0: "blue" }, size: { _tag: "Large", _0: 3 } },
    ],
    ["a record without an optional field", "Item", { ...BOWL, note: undefined }, HELD],
    ["anything, where it declares a Unit", "Unit", { ok: true }, null],
  ])("reaches the program as %s", async (_, type, value, taken) => {
    const live = await asked(asking(type), ok(value));
    expect(live.error).toBe("");
    expect(live.taken).toEqual([taken]);
  });

  it.each([
    ["Text", { not: "text" }, 'expected Text, not {"not":"text"}'],
    ["Int", "12", 'expected Int, not "12"'],
    ["List(Item)", [BOWL, { ...BOWL, price: "12" }], "expected Int at [1].price"],
    ["Int where between(0, 9)", 12, "between(0, 9), not 12"],
    ["Text", undefined, "expected Text, not null"],
  ])("is an err for a %s where it is %o", async (type, value, why) => {
    const live = await asked(asking(type), ok(value));
    expect(live.taken).toEqual([]);
    expect(live.error).toContain('the ok of effect "find" (shop.find) does not fit its out=: ');
    expect(live.error).toContain(why);
  });

  it("is held to the error it declares", async () => {
    const text = await asked(asking("Int", "Text", "$e"), err({ code: 4 }));
    expect(text.error).toContain('the err of effect "find" (shop.find) does not fit its out=: ');
    const tag = await asked(asking("Int", "Refusal", "$e.show"), err({ _tag: "Banned", _0: "x" }));
    expect(tag.error).toBe("Banned");
  });

  it("is the text of what was thrown for an error that is a Text", async () => {
    const live = await asked(asking("Int", "Text", "$e"), () => {
      throw new Error("offline");
    });
    expect(live.error).toBe("Error: offline");
  });

  it.each<[string, CapabilityProvider, string]>([
    ["an ok of another type", ok("12"), "the ok of effect"],
    ["another error", err({ message: "closed" }), '{"message":"closed"}'],
  ])("is an error of the app where no declared error can say so, for %s", async (_, answer, why) => {
    const told = toldErrors();
    const live = await asked(asking("Int", "Refusal", "$e.show"), answer);
    expect(live.error).toBe("");
    expect(live.crashed).toBe(true);
    expect(told()).toContain(why);
  });

  it("ends the stream at an item of another type, and tells the provider", async () => {
    const src = asking("Int")
      .replace("out=Result", "out=Stream")
      .replace(
        "reducer found  on=find.ok($r, _)    do= taken := taken.push($r)",
        "reducer found  on=find.item($r, _)  do= taken := taken.push($r)",
      );
    let stopped = false;
    const live = await asked(src, (_input, _caps, signal, item) => {
      signal.addEventListener("abort", () => {
        stopped = true;
      });
      for (const value of [1, 2, "three", 4]) item(value);
      return new Promise(() => {});
    });
    expect(live.taken).toEqual([1, 2]);
    expect(live.error).toContain('expected Int, not "three"');
    expect(stopped).toBe(true);
  });

  it("is held to it on the server too", async () => {
    const told = toldErrors();
    const render = async (src: string): Promise<Record<string, unknown>> => {
      const app = await loadSource(src.replace("init   = []", "init   = [find()]"), ["shop.find"]);
      return (await renderToString(app, { providers: { "shop.find": ok("12") } })).snapshot.slots;
    };
    expect((await render(asking("Int"))).error).toContain('expected Int, not "12"');
    expect(told()).toBe("");
    expect((await render(asking("Int", "Refusal", "$e.show"))).error).toBe("");
    expect(told()).toContain('expected Int, not "12"');
  });
});
