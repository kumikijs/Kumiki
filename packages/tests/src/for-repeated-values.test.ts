import type { AppShape } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { click, mountApp, typeInto } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";

const program = (lists: string, body: string) => `
${lists}
slot n     : Int  = 0
slot draft : Text = ""
reducer tick on=ui.click(Tick) do= n := n + 1
tile Tick = button(text="tick")
tile App = column(Tick, input(bind=draft), text("n=" + n.show), ${body})
app A
  caps   = []
  routes = {"/" -> App, "/404" -> App}
  init   = []`;

let disposers: Array<() => void> = [];
afterEach(() => {
  for (const d of disposers) d();
  disposers = [];
  vi.restoreAllMocks();
});

async function mounted(src: string): Promise<{ root: HTMLElement; app: AppShape }> {
  const app = await loadSource(src);
  const { root, handle } = mountApp(app);
  disposers.push(() => {
    handle.dispose();
    root.remove();
  });
  return { root, app };
}

/** Every `console.error` line the runtime writes from here on. */
function errors(): string[] {
  const seen: string[] = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    seen.push(args.map(String).join(" "));
  });
  return seen;
}

const SCORES = `slot scores : List(Int) = [7, 3, 7]`;
const LOOP = `column(for s in scores text("score " + s.show))`;

describe("a for over a list that repeats a value", () => {
  it("re-renders without a reconcile panic", async () => {
    const { root } = await mounted(program(SCORES, LOOP));
    const seen = errors();
    click(root, "tick");
    expect(seen).toEqual([]);
    expect(root.textContent).toContain("n=1");
    expect(root.textContent?.match(/score 7/g)?.length).toBe(2);
  });

  it("keeps the input beside the list across keystrokes", async () => {
    const { root, app } = await mounted(program(SCORES, LOOP));
    const seen = errors();
    const input = root.querySelector("input") as HTMLInputElement;
    typeInto(input, "a");
    typeInto(input, "ab");
    expect(app.live?.draft).toBe("ab");
    expect(root.querySelector("input")).toBe(input);
    expect(input.isConnected).toBe(true);
    expect(seen).toEqual([]);
  });

  it("keeps each list item's element across an unrelated re-render", async () => {
    const { root } = await mounted(program(SCORES, LOOP));
    const before = Array.from(root.querySelectorAll("*")).filter((e) =>
      e.textContent?.startsWith("score "),
    );
    click(root, "tick");
    for (const el of before) expect(el.isConnected).toBe(true);
  });
});

describe("two for loops under one parent that share a value", () => {
  it("re-render without a reconcile panic", async () => {
    const lists = `slot evens : List(Int) = [2, 4]\nslot primes : List(Int) = [2, 3]`;
    const body = `column(for e in evens text("even " + e.show), for p in primes text("prime " + p.show))`;
    const { root } = await mounted(program(lists, body));
    const seen = errors();
    click(root, "tick");
    expect(seen).toEqual([]);
    expect(root.textContent).toContain("even 2");
    expect(root.textContent).toContain("prime 2");
  });
});

describe("a keyed reorder", () => {
  it.each([
    ["distinct values", "[1, 2, 3]", [2, 1, 0]],
    ["a repeated value", "[7, 7, 3]", [2, 0, 1]],
  ])("reuses every element for %s", async (_what, init, permutation) => {
    const lists = `slot xs : List(Int) = ${init}\nreducer flip on=ui.click(Flip) do= xs := xs.reverse\ntile Flip = button(text="flip")`;
    const { root } = await mounted(
      program(lists, `Flip, column(for x in xs text("item " + x.show))`),
    );
    const seen = errors();
    const items = () =>
      Array.from(root.querySelectorAll("*")).filter(
        (e) => e.childElementCount === 0 && e.textContent?.startsWith("item "),
      );
    const before = items();
    click(root, "flip");
    const after = items();
    expect(seen).toEqual([]);
    expect(after.map((e) => before.indexOf(e))).toEqual(permutation);
  });
});

describe("an insert or remove in the middle of a list that repeats a value", () => {
  const lists = (init: string, next: string) =>
    `slot xs : List(Int) = ${init}\nreducer edit on=ui.click(Edit) do= xs := ${next}\ntile Edit = button(text="edit")`;
  const loop = `Edit, column(for x in xs text("item " + x.show))`;
  const items = (root: HTMLElement) =>
    Array.from(root.querySelectorAll("*")).filter(
      (e) => e.childElementCount === 0 && e.textContent?.startsWith("item "),
    );

  it.each([
    ["a remove between two equals", "[7, 3, 7, 5]", "[7, 7, 5]", [0, 2, 3]],
    ["a remove of the first of two equals", "[7, 3, 7]", "[3, 7]", [1, 2]],
    ["removes at both ends", "[7, 3, 7, 5, 7, 9]", "[3, 7, 5, 9]", [1, 2, 3, 5]],
    ["an insert before a repeated value", "[7, 3, 7]", "[7, 7, 3, 7]", [0, -1, 1, 2]],
  ])("moves no surviving element for %s", async (_what, init, next, permutation) => {
    const { root } = await mounted(program(lists(init, next), loop));
    const seen = errors();
    const before = items(root);
    const list = before[0]?.parentElement as HTMLElement;
    const placed = vi.spyOn(list, "insertBefore");
    click(root, "edit");
    const after = items(root);
    expect(placed.mock.calls.map(([node]) => node)).toEqual(
      after.filter((e) => !before.includes(e)),
    );
    expect(seen).toEqual([]);
    expect(after.map((e) => e.textContent)).toEqual(
      JSON.parse(next).map((x: number) => `item ${x}`),
    );
    expect(after.map((e) => before.indexOf(e))).toEqual(permutation);
  });
});

describe("an input inside a loop that repeats a value", () => {
  it.each([
    ["the last", "[7, 3]"],
    ["the first", "[3, 7]"],
  ])("keeps its focus and caret across a re-render and a remove of %s", async (_which, next) => {
    const lists = `slot xs : List(Int) = [7, 3, 7]\nreducer drop on=ui.click(Drop) do= xs := ${next}\ntile Drop = button(text="drop")`;
    const { root } = await mounted(
      program(lists, `Drop, column(for x in xs row(text("item " + x.show), input()))`),
    );
    const seen = errors();
    const inputs = () => Array.from(root.querySelectorAll("input")).slice(1);
    const field = inputs()[1] as HTMLInputElement; // the row of `3`
    field.focus();
    field.value = "abc";
    field.setSelectionRange(1, 2);
    click(root, "tick");
    expect(document.activeElement).toBe(field);
    const blurred = vi.fn();
    field.addEventListener("blur", blurred);
    click(root, "drop");
    expect(seen).toEqual([]);
    expect(inputs()).toContain(field);
    expect(blurred).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field);
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["abc", 1, 2]);
  });
});

describe("a nested for over lists that repeat a value", () => {
  it("re-renders in place", async () => {
    const lists = `slot outer : List(Int) = [1, 1]\nslot inner : List(Int) = [5, 5]`;
    const loop = `column(for o in outer row(for i in inner text("cell " + o.show + "." + i.show)))`;
    const { root } = await mounted(program(lists, loop));
    const seen = errors();
    const cells = () =>
      Array.from(root.querySelectorAll("*")).filter(
        (e) => e.childElementCount === 0 && e.textContent?.startsWith("cell "),
      );
    const before = cells();
    click(root, "tick");
    expect(seen).toEqual([]);
    expect(before.map((e) => e.textContent)).toEqual([
      "cell 1.5",
      "cell 1.5",
      "cell 1.5",
      "cell 1.5",
    ]);
    expect(cells()).toHaveLength(4);
    cells().forEach((e, i) => {
      expect(e).toBe(before[i]);
    });
  });
});

describe("a note typed into each row of a loop", () => {
  const edit = (next: string) =>
    `reducer edit on=ui.click(Edit) do= ${next}\ntile Edit = button(text="edit")`;
  const TASKS = `type Task = {id: Int, title: Text, done: Bool}
type Group = {name: Text, tasks: List(Task)}`;
  const group = (name: string, ...tasks: string[]): string =>
    `{name: "${name}", tasks: [${tasks.join(", ")}]}`;
  const task = (id: number, title: string): string => `{id: ${id}, title: "${title}", done: false}`;

  const RANKED = `type Task = Low(Text) | Normal(Text) | Urgent(Text)
fn rank(t: Task) -> Int =
  match t with
    | Urgent(x) -> 0
    | Normal(x) -> 1
    | Low(x)    -> 2
fn title(t: Task) -> Text =
  match t with
    | Urgent(x) -> x
    | Normal(x) -> x
    | Low(x)    -> x
slot tasks : List(Task) = [Normal("mail"), Urgent("fire"), Low("tidy"), Normal("call")]`;

  it.each<[string, string, string, Record<string, string>]>([
    [
      "a row is added to the group before its own",
      `${TASKS}
slot groups : List(Group) = [${group("one", task(1, "a1"))}, ${group("two", task(2, "b1"))}]
${edit(`groups[0].tasks := groups[0].tasks.push(${task(3, "a2")})`)}`,
      'column(for g in groups for t in g.tasks row(text(t.title), input(placeholder="note")))',
      { a1: "on a1", a2: "", b1: "on b1" },
    ],
    [
      "a row with the same author's key goes from the group before its own",
      `${TASKS}
slot groups : List(Group) = [${group("one", task(1, "a1"))}, ${group("two", task(1, "b1"))}]
${edit("groups[0].tasks := []")}`,
      'column(for g in groups for t in g.tasks row(text(t.title), input(placeholder="note")) {key: t.id})',
      { b1: "on b1" },
    ],
    [
      "an equal item goes from the group before its own",
      `type Shop = {name: Text, items: List(Text)}
slot shops : List(Shop) = [{name: "A", items: ["milk"]}, {name: "B", items: ["milk"]}]
${edit("shops[0].items := []")}`,
      'column(for s in shops for i in s.items row(text(s.name + i), input(placeholder="note")))',
      { Bmilk: "on Bmilk" },
    ],
    [
      "a `when` hides the row before its own and shows another",
      `${TASKS}
slot tasks : List(Task) = [${task(1, "mail")}, ${task(2, "call")}, {id: 3, title: "tidy", done: true}]
${edit("tasks := tasks.map({id: $1.id, title: $1.title, done: $1.id == 1})")}`,
      'column(for t in tasks when(!t.done, row(text(t.title), input(placeholder="note"))))',
      { call: "on call", tidy: "" },
    ],
    [
      "a sort moves rows that show one tag",
      `${RANKED}\n${edit("tasks := tasks.sort-by(rank($1))")}`,
      'column(for t in tasks row(text(title(t)), input(placeholder="note")))',
      { fire: "on fire", mail: "on mail", call: "on call", tidy: "on tidy" },
    ],
  ])("stays with its row when %s", async (_what, lists, loop, notes) => {
    const { root } = await mounted(program(lists, `Edit, ${loop}`));
    const seen = errors();
    const rows = () =>
      Array.from(root.querySelectorAll<HTMLInputElement>('input[placeholder="note"]')).map(
        (input) => ({ input, title: input.previousElementSibling?.textContent ?? "" }),
      );
    for (const { input, title } of rows()) input.value = `on ${title}`;
    click(root, "edit");
    expect(seen).toEqual([]);
    expect(rows().map(({ input, title }) => [title, input.value])).toEqual(Object.entries(notes));
  });
});

describe("a for over a list of records", () => {
  it("re-renders without a reconcile panic", async () => {
    const lists = `slot todos : List({id: Int, title: Text}) = [{id: 1, title: "a"}, {id: 2, title: "b"}]`;
    const { root } = await mounted(
      program(lists, `column(for t in todos text("todo " + t.title))`),
    );
    const seen = errors();
    click(root, "tick");
    expect(seen).toEqual([]);
    expect(root.textContent).toContain("todo a");
    expect(root.textContent).toContain("todo b");
  });
});

describe("a for whose explicit keys collide", () => {
  it("panics in reconcile on the next render, naming the key", async () => {
    const loop = `column(for s in scores text("score " + s.show) {key: s.show})`;
    const { root } = await mounted(program(SCORES, loop));
    const seen = errors();
    const input = root.querySelector("input") as HTMLInputElement;
    click(root, "tick");
    expect(seen.map((line) => line.split("\n")[0])).toEqual([
      `[kumiki] error in reconcile: reconcile: duplicate TileNode.key "7" among sibling tiles — keys must be unique within a parent's children list`,
    ]);
    // The wholesale rebuild replaced the element a keyed pass would have kept.
    expect(input.isConnected).toBe(false);
    expect(root.textContent?.match(/score 7/g)?.length).toBe(2);
  });
});
