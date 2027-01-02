import {
  type AppShape,
  defineKumikiElement,
  hydrate,
  type KumikiElementOptions,
  type MountOptions,
  mount,
  renderToString,
} from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { find, freshRoot, press, settled, shown, tick, typeInto } from "./helpers/dom.ts";
import { freshTag, type SlotElement } from "./helpers/element.ts";
import { loadSource } from "./helpers/load.ts";

const PROGRAM = `
type Shade = Light | Dark | Custom(Text)
type Todo = {id: Int, title: Text, due: Option(Time)}
slot count  : Int = 3
slot rate   : Float = 0.5
slot open   : Bool = true
slot label  : Text = "none"
slot shade  : Shade = Light
slot level  : Int where between(0, 10) = 5
slot todos  : List(Todo) = []
slot note   : Option(Text) = None
slot started : Int = 0
slot pin    : Text where len-eq(4) volatile = "0000"

reducer start  on=app.start       do= started := count
reducer bump   on=ui.click(Bump)  do= count := count + 1
reducer same   on=ui.click(Same)  do= todos := todos.filter(true)
reducer both   on=ui.click(Both)  do= count := count + 1
                                      label := "both"
reducer go     on=ui.click(Go)    do= emit navigate({path: "/next", params: {}})

tile Bump = button(text="bump")
tile Same = button(text="same")
tile Both = button(text="both")
tile Go   = button(text="go")
tile App = column(
    Bump, Same, Both, Go,
    text("count=" + count.show + " started=" + started.show) {id: "count"},
    input(bind=label) {id: "label"},
    input(type="number", bind=rate) {id: "rate"}
)
app Widget
    caps   = [nav.push]
    routes = {"/" -> App, "/next" -> App, "/404" -> App}
    init   = []
`;

/** What the console is told of misuse until the test is over. */
function warned(): () => string[] {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  return () => warn.mock.calls.map(([line]) => String(line));
}

/** `PROGRAM` in an element of its own, or one more view of a `running` app of it. */
async function hosted(options: MountOptions = {}, running?: AppShape) {
  const root = freshRoot();
  const handle = running
    ? mount(running, root, options)
    : mount(await loadSource(PROGRAM), root, { router: "memory", ...options });
  onTestFinished(() => {
    handle.dispose();
    root.remove();
  });
  return { root, handle };
}

describe("the slots a host gives `mount`", () => {
  it("are there as the app starts", async () => {
    const { root, handle } = await hosted({ slots: { count: 7, label: "Kitchen" } });
    expect(shown(root, "count")).toBe("count=7 started=7");
    expect(handle.getSlot("label")).toBe("Kitchen");
    expect(handle.slots).toMatchObject({ count: 7, rate: 0.5, started: 7 });
  });

  it("are read as their types, as JSON writes them too", async () => {
    const { handle } = await hosted({
      slots: {
        shade: "Dark",
        note: "hello",
        todos: [{ id: 1, title: "tea", due: "2027-01-02T03:04:05Z", extra: 1 }],
      },
    });
    expect(handle.slots).toMatchObject({
      shade: { _tag: "Dark" },
      note: { _tag: "Some", _0: "hello" },
      todos: [{ id: 1, title: "tea", due: { _tag: "Some", _0: Date.UTC(2027, 0, 2, 3, 4, 5) } }],
    });
  });

  it("are copies, which the host may go on writing to", async () => {
    const todos = [{ id: 1, title: "tea", due: null }];
    const { handle } = await hosted({ slots: { todos } });
    todos.pop();
    expect(handle.getSlot("todos")).toHaveLength(1);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ["no such slot", { conut: 1 }, 'no slot named "conut"'],
    ["a value of another type", { count: "7" }, 'slot "count" cannot hold "7" (expected Int)'],
    [
      "a part of another type",
      { todos: [{ id: 1, title: 2 }] },
      'slot "todos" cannot hold [{"id":1,"title":2}] (expected Text at [0].title)',
    ],
    ["a value its refinement refuses", { level: 11 }, "cannot hold 11 (between(0, 10))"],
    ["where it starts", { route: {} }, "`initialPath`"],
  ])("are left out and reported where there is %s", async (_, slots, why) => {
    const told = warned();
    const { handle } = await hosted({ slots: { ...slots, label: "kept" } });
    expect(told()).toEqual([expect.stringContaining(why)]);
    expect(handle.slots).toMatchObject({ count: 3, level: 5, todos: [], label: "kept" });
  });

  it("do not say what a volatile slot was given", async () => {
    const told = warned();
    await hosted({ slots: { pin: "12345" } });
    expect(told()).toEqual([expect.stringContaining('slot "pin"')]);
    expect(told().join()).not.toContain("12345");
  });

  it("are written to an app that another mount shows", async () => {
    const app = await loadSource(PROGRAM);
    const first = await hosted({}, app);
    const told = warned();
    await hosted({ slots: { count: 9, level: 11 } }, app);
    expect(shown(first.root, "count")).toBe("count=9 started=3");
    expect(told()).toEqual([expect.stringContaining("between(0, 10)")]);
  });

  it("are in what a server renders, and the page goes on from there", async () => {
    const rendered = await renderToString(await loadSource(PROGRAM), { slots: { count: 7 } });
    expect(rendered.html).toContain("count=7 started=0");
    const root = freshRoot();
    root.innerHTML = rendered.html;
    const handle = hydrate(await loadSource(PROGRAM), root, rendered, { router: "memory" });
    expect(shown(root, "count")).toBe("count=7 started=7");
    handle.dispose();
    root.remove();
  });
});

describe("the handle of a mount", () => {
  it("writes the slots that take their value, in one drawing of the page", async () => {
    const { root, handle } = await hosted();
    const told = warned();
    const label = find(root, "#count");
    const drawn: (string | null)[] = [];
    const observer = new MutationObserver(() => drawn.push(label.textContent));
    observer.observe(root, { subtree: true, childList: true, characterData: true });
    expect(handle.setSlots({ count: 8, label: "x", level: 11 })).toBe(false);
    expect(told()).toEqual([]);
    expect(handle.slots).toMatchObject({ count: 8, label: "x", level: 5 });
    await settled();
    observer.disconnect();
    expect(drawn.at(-1)).toBe("count=8 started=3");
  });

  it("answers whether a write was made", async () => {
    const { handle } = await hosted();
    warned();
    expect(handle.setSlot("count", 8)).toBe(true);
    expect(handle.setSlot("count", 8)).toBe(true);
    expect(handle.setSlot("count", "8")).toBe(false);
    expect(handle.setSlot("conut", 8)).toBe(false);
    handle.dispose();
    expect(handle.setSlot("count", 9)).toBe(false);
  });

  it("leaves what the user is typing when it is given back what the slot holds", async () => {
    const heard: unknown[] = [];
    const { root, handle } = await hosted({
      onSlots: {
        rate: (rate) => {
          heard.push(rate);
          handle.setSlots({ rate });
        },
      },
    });
    await tick(0);
    const field = find<HTMLInputElement>(root, "#rate");
    field.focus();
    for (const text of ["1", "1.0", "1.05", "1.050"]) typeInto(field, text);
    expect(field.value).toBe("1.050");
    expect(heard).toEqual([1, 1.05]);
  });
});

describe("what `onSlots` hears", () => {
  it("is each change the app makes to a slot, and none that the host makes", async () => {
    const count = vi.fn();
    const label = vi.fn();
    const { root, handle } = await hosted({ onSlots: { count, label } });
    await press(root, "bump");
    handle.setSlots({ count: 20, label: "host" });
    await press(root, "both");
    expect(count.mock.calls).toEqual([[4], [21]]);
    expect(label.mock.calls).toEqual([["both"]]);
  });

  it("is no write that leaves the slot as it was", async () => {
    const todos = vi.fn();
    const given = [{ id: 1, title: "tea", due: null }];
    const { root } = await hosted({ slots: { todos: given }, onSlots: { todos } });
    await press(root, "same");
    expect(todos).not.toHaveBeenCalled();
  });

  it("is what the app's own start changed, once the host has the handle", async () => {
    const at: string[] = [];
    await hosted({ onSlots: { started: (value) => at.push(`heard ${value}`) } }).then(() =>
      at.push("mounted"),
    );
    await tick(0);
    expect(at).toEqual(["heard 3", "mounted"]);
  });

  it("is where the app has gone, and not where it started", async () => {
    const route = vi.fn();
    const { root } = await hosted({ onSlots: { route } });
    await tick(0);
    expect(route).not.toHaveBeenCalled();
    await press(root, "go");
    expect(route.mock.calls).toEqual([[expect.objectContaining({ path: "/next" })]]);
  });

  it("is told to each mount of one app, but for the one that wrote", async () => {
    const app = await loadSource(PROGRAM);
    const [first, second] = [vi.fn(), vi.fn()];
    const one = await hosted({ onSlots: { count: first } }, app);
    const other = await hosted({ onSlots: { count: second } }, app);
    await tick(0);
    one.handle.setSlot("count", 9);
    expect([first.mock.calls, second.mock.calls]).toEqual([[], [[9]]]);
    other.handle.dispose();
    await press(one.root, "bump");
    expect([first.mock.calls, second.mock.calls]).toEqual([[[10]], [[9]]]);
  });

  it("does not stop the app when it throws", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => error.mockRestore());
    const label = vi.fn();
    const fails = () => {
      throw new Error("host");
    };
    const { root } = await hosted({ onSlots: { count: fails, label } });
    await press(root, "both");
    expect(shown(root, "count")).toBe("count=4 started=3");
    expect(label).toHaveBeenCalledOnce();
    expect(error.mock.calls.flat().join()).toContain("host");
  });

  it("is nothing of a name that is no slot, which is reported", async () => {
    const told = warned();
    await hosted({ onSlots: { conut: () => {} } });
    expect(told()).toEqual([expect.stringContaining('no slot named "conut"')]);
  });
});

/** An element of `PROGRAM` in the page, with the `attributes` it is written with. */
async function element(options: KumikiElementOptions, attributes: Record<string, string> = {}) {
  const tag = freshTag("host-slots");
  const app = await loadSource(PROGRAM);
  defineKumikiElement(tag, app, { router: "memory", ...options });
  const el = document.createElement(tag) as SlotElement & { getSlot(name: string): unknown };
  for (const [name, text] of Object.entries(attributes)) el.setAttribute(name, text);
  document.body.appendChild(el);
  onTestFinished(() => el.remove());
  return el;
}

describe("an attribute of an element", () => {
  const SLOTS = ["count", "rate", "open", "label", "shade", "level", "todos", "note"];
  const attributeSlots = Object.fromEntries(SLOTS.map((slot) => [slot, { slot }]));

  it.each<[string, string, unknown]>([
    ["count", "7", 7],
    ["rate", "-0.25", -0.25],
    ["open", "", true],
    ["open", "false", false],
    ["label", "7", "7"],
    ["label", "", ""],
    ["shade", "Dark", { _tag: "Dark" }],
    ["shade", '{"_tag":"Custom","_0":"#123"}', { _tag: "Custom", _0: "#123" }],
    ["note", "true", { _tag: "Some", _0: "true" }],
    ["todos", '[{"id":1,"title":"a"}]', [{ id: 1, title: "a", due: { _tag: "None" } }]],
  ])("gives %s the value of its type that %j is", async (slot, text, value) => {
    const el = await element({ attributeSlots }, { [slot]: text });
    expect(el.getSlot(slot)).toEqual(value);
  });

  it.each([
    ["count", "abc", 'the attribute "count"', 'cannot hold "abc" (expected Int)'],
    ["count", "", 'the attribute "count"', 'cannot hold "" (expected Int)'],
    ["count", "7.5", 'the attribute "count"', "cannot hold 7.5 (expected Int)"],
    ["open", "maybe", 'the attribute "open"', 'cannot hold "maybe" (expected Bool)'],
    ["level", "11", 'the attribute "level"', "cannot hold 11 (between(0, 10))"],
  ])("leaves %s as it was and says so for %j", async (slot, text, attribute, why) => {
    const el = await element({ attributeSlots });
    const before = el.getSlot(slot);
    const told = warned();
    el.setAttribute(slot, text);
    expect(el.getSlot(slot)).toBe(before);
    expect(told()).toEqual([expect.stringContaining(attribute)]);
    expect(told()).toEqual([expect.stringContaining(why)]);
  });

  it("is no number where its parse makes none of it", async () => {
    const told = warned();
    const options = { attributeSlots: { count: { slot: "count", parse: Number } } };
    const el = await element(options, { count: "abc" });
    expect(el.getSlot("count")).toBe(3);
    expect(told()).toEqual([expect.stringMatching(/"count".*"abc" is no number/)]);
  });

  it("gives its slot back the declared default once it is removed, whatever its parse", async () => {
    const parse = vi.fn(Number);
    const options = {
      attributeSlots: { count: { slot: "count", parse }, label: { slot: "label" } },
    };
    const el = await element(options, { count: "7", label: "x" });
    expect(el.getSlot("count")).toBe(7);
    el.removeAttribute("count");
    el.removeAttribute("label");
    expect([el.getSlot("count"), el.getSlot("label")]).toEqual([3, "none"]);
    expect(parse.mock.calls).toEqual([["7"]]);
  });

  it("is there as the app starts", async () => {
    const el = await element({ attributeSlots }, { count: "7" });
    expect(shown(el, "count")).toBe("count=7 started=7");
  });
});

describe("the event of a slot", () => {
  const options = {
    attributeSlots: { value: { slot: "label" } },
    slotEvents: { label: "value-change" },
  };

  it("lets a host keep the value of a field", async () => {
    const el = await element(options, { value: "a" });
    const heard: unknown[] = [];
    document.body.addEventListener("value-change", (e) => {
      heard.push((e as CustomEvent).detail);
      el.setAttribute("value", String((e as CustomEvent).detail));
    });
    await tick(0);
    typeInto(find<HTMLInputElement>(el, "#label"), "ab");
    expect(heard).toEqual(["ab"]);
    expect(find<HTMLInputElement>(el, "#label").value).toBe("ab");
    el.setAttribute("value", "host");
    el.setSlot("label", "host again");
    expect(heard).toEqual(["ab"]);
  });

  it("is said to lead nowhere for a name that is no slot, as the element is defined", async () => {
    const told = warned();
    await element({ slotEvents: { conut: "changed", count: "changed" } });
    expect(told().slice(0, 2)).toEqual([
      expect.stringContaining('no slot named "conut", so nothing fires "changed"'),
      expect.stringContaining('"changed" is the name of more than one'),
    ]);
  });
});
