import { feature } from "@kumikijs/examples";
import type { AppShape } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { click, fill, find, mountApp, served } from "./helpers/dom.ts";
import { loadApp, loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

const example = feature("41-input-bind");

const field = (root: HTMLElement, selector: string): HTMLInputElement =>
  find<HTMLInputElement>(root, selector);

function mountInto(app: AppShape): HTMLElement {
  return mountApp(app).root;
}

/** What `error(field=<slot>)` shows. */
function errorText(root: HTMLElement, slot: string): string {
  const el = root.querySelector(`[data-kumiki-tile="error"][data-field="${slot}"]`);
  if (!el) throw new Error(`error(field=${slot}) not found`);
  return el.textContent ?? "";
}

describe("input bind reads its text as the slot's type", () => {
  it("stores an Int as an Int, and arithmetic on it adds", async () => {
    const app = await loadApp(example);
    const root = mountInto(app);
    fill(root, "#age", "5");
    expect(app.live?.age).toBe(5);
    expect(root.textContent).toContain("next=6");
  });

  it("refuses text that is no Int, keeping the slot and what was typed", async () => {
    const app = await loadApp(example);
    const root = mountInto(app);
    fill(root, "#age", "5");
    fill(root, "#age", "");
    expect(app.live?.age).toBe(5);
    expect(field(root, "#age").value).toBe("");
    fill(root, "#age", "1.5");
    expect(app.live?.age).toBe(5);
    expect(field(root, "#age").value).toBe("1.5");
  });

  it("stores a Float, and leaves text that reads as it alone", async () => {
    const app = await loadApp(example);
    const root = mountInto(app);
    fill(root, "#price", "2.50");
    expect(app.live?.price).toBe(2.5);
    // "2.50" already shows 2.5; rewriting it to "2.5" would move the caret.
    expect(field(root, "#price").value).toBe("2.50");
  });

  it("reads a record field bound through a path by the field's type", async () => {
    const app = await loadApp(example);
    const root = mountInto(app);
    fill(root, "#qty", "3");
    expect(app.live?.order).toEqual({ qty: 3, note: "" });
  });

  it("stores a date as an instant and shows the slot as a date", async () => {
    const app = await loadApp(example);
    const root = mountInto(app);
    expect(field(root, "#day").value).toBe("2026-01-01");
    fill(root, "#day", "2026-03-04");
    expect(app.live?.day).toBe(new Date(2026, 2, 4).getTime());
    click(root, "next day");
    expect(field(root, "#day").value).toBe("2026-03-05");
  });
});

describe("text that reads as no value of the bound type says why", () => {
  it("gives an unrefined Int slot a message, and keeps the slot on its last value", async () => {
    const app = await loadSource(
      withApp(`
slot age : Int = 0
tile App = column(input(bind=age, type="number", id="age"), error(field=age, when="always"))`),
    );
    const root = mountInto(app);
    fill(root, "#age", "5");
    expect(errorText(root, "age")).toBe("");
    fill(root, "#age", "");
    expect(app.live?.age).toBe(5);
    expect(errorText(root, "age")).toBe("Must be a whole number");
    fill(root, "#age", "1.5");
    expect(app.live?.age).toBe(5);
    expect(field(root, "#age").value).toBe("1.5");
    expect(errorText(root, "age")).toBe("Must be a whole number");
    fill(root, "#age", "6");
    expect(app.live?.age).toBe(6);
    expect(errorText(root, "age")).toBe("");
  });

  it("holds a read value to a refined slot's refinement, naming the reading first", async () => {
    const app = await loadSource(
      withApp(`
slot n : Int where between(0, 120) = 0
tile App = column(input(bind=n, type="number", id="n"), error(field=n, when="always"))`),
    );
    const root = mountInto(app);
    fill(root, "#n", "1.5");
    expect(app.live?.n).toBe(0);
    expect(errorText(root, "n")).toBe("Must be a whole number");
    fill(root, "#n", "7");
    expect(app.live?.n).toBe(7);
    fill(root, "#n", "130");
    expect(app.live?.n).toBe(7);
    expect(field(root, "#n").value).toBe("130");
    expect(errorText(root, "n")).toBe("Must be between 0 and 120");
  });

  it("has a message for a Float and for a Time too", async () => {
    const app = await loadSource(
      withApp(`
slot price : Float = 1.0
slot day   : Time  = Time.parse("2026-01-01").get-or(now)
tile App = column(
    input(bind=price, type="number", id="price"), error(field=price, when="always"),
    input(bind=day, type="date", id="day"), error(field=day, when="always"))`),
    );
    const root = mountInto(app);
    fill(root, "#price", "");
    fill(root, "#day", "");
    expect(app.live?.price).toBe(1);
    expect(app.live?.day).toBe(new Date(2026, 0, 1).getTime());
    expect(errorText(root, "price")).toBe("Must be a number");
    expect(errorText(root, "day")).toBe("Must be a date");
  });

  it("takes the message from theme.errors when the theme overrides it", async () => {
    const app = await loadSource(`slot age : Int = 0
tile App = column(input(bind=age, type="number", id="age"), error(field=age, when="always"))
theme Plain = { errors: { int: "Whole numbers only" } }
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
    theme  = Plain
`);
    const root = mountInto(app);
    fill(root, "#age", "1.5");
    expect(errorText(root, "age")).toBe("Whole numbers only");
  });

  it("reads a number field exactly as T.parse reads text", async () => {
    const app = await loadSource(
      withApp(`
slot price : Float = 1.0
slot n     : Int   = 0
tile App = column(
    input(bind=price, type="number", id="price"), error(field=price, when="always"),
    input(bind=n, type="number", id="n"), error(field=n, when="always"))`),
    );
    const root = mountInto(app);
    fill(root, "#price", ".5");
    expect(app.live?.price).toBe(1);
    expect(errorText(root, "price")).toBe("Must be a number");
    fill(root, "#price", "1e3");
    expect(app.live?.price).toBe(1000);
    expect(errorText(root, "price")).toBe("");
    fill(root, "#n", "1e3");
    expect(app.live?.n).toBe(0);
    expect(errorText(root, "n")).toBe("Must be a whole number");
  });

  // Before, the reader wrote the rounded number past 2^53, and Infinity past the largest finite one.
  it.each([
    ["digits past 2^53", "9007199254740993"],
    ["digits too large to be finite", `1${"0".repeat(400)}`],
  ])("refuses %s in an Int field, keeping the slot", async (_what, digits) => {
    const app = await loadSource(
      withApp(`
slot n : Int = 0
tile App = column(input(bind=n, type="number", id="n"), error(field=n, when="always"))`),
    );
    const root = mountInto(app);
    fill(root, "#n", "7");
    fill(root, "#n", digits);
    expect(app.live?.n).toBe(7);
    expect(errorText(root, "n")).toBe("Must be a whole number");
  });

  it("speaks for a path bind's field, on the slot it binds through", async () => {
    const app = await loadSource(
      withApp(`
type Order = {qty: Int, note: Text}
slot order : Order = {qty: 1, note: ""}
tile App = column(input(bind=order.qty, type="number", id="qty"), error(field=order, when="always"))`),
    );
    const root = mountInto(app);
    fill(root, "#qty", "x1");
    expect(app.live?.order).toEqual({ qty: 1, note: "" });
    expect(errorText(root, "order")).toBe("Must be a whole number");
  });
});

describe("a field bound to an Option is empty where that is None", () => {
  const SOME = (value: unknown) => ({ _tag: "Some", _0: value });
  const NONE = { _tag: "None" };
  const at = (...date: [number, number, number, number?, number?]) => new Date(...date).getTime();

  type Row = [
    of: string,
    type: string,
    start: string,
    shown: string,
    held: number,
    typed: string,
    read: number,
    refused?: string,
    why?: string,
  ];

  it.each<Row>([
    ["Int", "number", "3", "3", 3, "7", 7, "1.5", "Must be a whole number"],
    ["Float", "number", "0.5", "0.5", 0.5, "1e3", 1000, ".5", "Must be a number"],
    ["Int where positive", "number", "3", "3", 3, "7", 7, "0", "Must be positive"],
    [
      "Time",
      "date",
      'Time.parse("2026-01-02").get-or(now)',
      "2026-01-02",
      at(2026, 0, 2),
      "2026-03-04",
      at(2026, 2, 4),
    ],
    [
      "Time",
      "datetime-local",
      'Time.parse("2026-01-02T09:30").get-or(now)',
      "2026-01-02T09:30",
      at(2026, 0, 2, 9, 30),
      "2026-03-04T10:15",
      at(2026, 2, 4, 10, 15),
    ],
  ])("%s, in a field of the type %s", async (of, type, start, shown, held, typed, read, refused, why) => {
    const app = await loadSource(
      withApp(`
slot v : Option(${of}) = Some(${start})
slot none : Option(${of}) = None
reducer clear on=ui.click(Clear) do= v := None
reducer back  on=ui.click(Back)  do= v := Some(${start})
tile Clear = button(text="clear")
tile Back  = button(text="back")
tile App = column(
    input(bind=v, type="${type}", id="v"), error(field=v, when="always"),
    input(bind=none, type="${type}", id="none"), Clear, Back)`),
    );
    const root = mountInto(app);
    expect([field(root, "#v").value, field(root, "#none").value]).toEqual([shown, ""]);
    expect([app.live?.v, app.live?.none]).toEqual([SOME(held), NONE]);

    fill(root, "#v", typed);
    expect(app.live?.v).toEqual(SOME(read));
    if (refused !== undefined) {
      fill(root, "#v", refused);
      expect(app.live?.v).toEqual(SOME(read));
      expect(field(root, "#v").value).toBe(refused);
      expect(errorText(root, "v")).toBe(why);
    }

    fill(root, "#v", "");
    expect(app.live?.v).toEqual(NONE);
    expect(errorText(root, "v")).toBe("");
    click(root, "back");
    expect([app.live?.v, field(root, "#v").value]).toEqual([SOME(held), shown]);
    click(root, "clear");
    expect([app.live?.v, field(root, "#v").value]).toEqual([NONE, ""]);
  });

  // What a browser does in a date: no text for a part of one, and no `input` as the last part goes.
  it("is emptied with the last part of a date, and not with the first", async () => {
    const app = await loadSource(
      withApp(`
slot v : Option(Time) = Time.parse("2026-01-02")
tile App = column(input(bind=v, type="date", id="v"), error(field=v, when="always"))`),
    );
    const root = mountInto(app);
    const date = field(root, "#v");
    let badInput = true;
    Object.defineProperty(date, "validity", { get: () => ({ badInput }) });
    fill(root, "#v", "");
    expect(app.live?.v).toEqual(SOME(at(2026, 0, 2)));
    expect(errorText(root, "v")).toBe("Must be a date");
    date.dispatchEvent(new KeyboardEvent("keyup", { key: "Backspace", bubbles: true }));
    expect(app.live?.v).toEqual(SOME(at(2026, 0, 2)));
    badInput = false;
    date.dispatchEvent(new KeyboardEvent("keyup", { key: "Backspace", bubbles: true }));
    expect(app.live?.v).toEqual(NONE);
    expect(errorText(root, "v")).toBe("");
  });

  it("is served as it is shown", async () => {
    const source = withApp(`
slot n : Option(Int)  = Some(3)
slot t : Option(Time) = Time.parse("2026-01-02")
slot e : Option(Time) = None
tile App = column(
    input(bind=n, type="number"), input(bind=t, type="date"), input(bind=e, type="date"))`);
    const page = await served(await loadSource(source));
    const values = (root: ParentNode) =>
      [...root.querySelectorAll("input")].map((input) => input.value);
    expect(values(page)).toEqual(["3", "2026-01-02", ""]);
    expect(values(mountInto(await loadSource(source)))).toEqual(values(page));
  });

  it("is a place inside a record as well, and of a union of its own", async () => {
    const app = await loadSource(
      withApp(`
type Age = Some(Int) | None
slot form : {age: Age, seats: Option(Int)} = {age: None, seats: Some(2)}
tile App = column(
    input(bind=form.age, type="number", id="age"),
    input(bind=form.seats, type="number", id="seats"))`),
    );
    const root = mountInto(app);
    fill(root, "#age", "36");
    fill(root, "#seats", "");
    expect(app.live?.form).toEqual({ age: SOME(36), seats: NONE });
  });
});

describe("the bound position's type is followed through payloads and aliases", () => {
  it("reads an Option's payload through .get", async () => {
    const app = await loadSource(
      withApp(`
type Line = {qty: Int}
slot line  : Option(Line) = Some({qty: 1})
slot limit : Option(Int)  = Some(2)
tile App = column(
    input(bind=line.get.qty, type="number", id="qty"),
    input(bind=limit.get, type="number", id="limit"))`),
    );
    const root = mountInto(app);
    fill(root, "#qty", "3");
    expect(app.live?.line).toEqual({ _tag: "Some", _0: { qty: 3 } });
    fill(root, "#limit", "4");
    expect(app.live?.limit).toEqual({ _tag: "Some", _0: 4 });
    fill(root, "#limit", "4.5");
    expect(app.live?.limit).toEqual({ _tag: "Some", _0: 4 });
  });

  it("reads a Result's Ok payload through .get", async () => {
    const app = await loadSource(
      withApp(`
slot res : Result(Float, Text) = Ok(1.0)
tile App = column(input(bind=res.get, type="number", id="res"))`),
    );
    const root = mountInto(app);
    fill(root, "#res", "2.5");
    expect(app.live?.res).toEqual({ _tag: "Ok", _0: 2.5 });
  });

  it("reads an alias and a nominal by the base they unalias to", async () => {
    const app = await loadSource(
      withApp(`
type Qty   = Int where positive
type Cents = nominal Int
slot qty   : Qty   = 1
slot cents : Cents = 0
tile App = column(
    input(bind=qty, type="number", id="qty"), error(field=qty, when="always"),
    input(bind=cents, type="number", id="cents"))`),
    );
    const root = mountInto(app);
    fill(root, "#qty", "3");
    expect(app.live?.qty).toBe(3);
    fill(root, "#cents", "250");
    expect(app.live?.cents).toBe(250);
    fill(root, "#qty", "0");
    expect(app.live?.qty).toBe(3);
    expect(errorText(root, "qty")).toBe("Must be positive");
    fill(root, "#qty", "x");
    expect(errorText(root, "qty")).toBe("Must be a whole number");
  });
});

describe("a date field shows the local day", () => {
  it("of an evening instant, which is the next day in UTC", async () => {
    const app = await loadSource(
      withApp(`
slot at : Time = Time.parse("2026-01-01T20:00").get-or(now)
tile App = column(input(bind=at, type="date", id="at"))`),
    );
    const root = mountInto(app);
    expect(field(root, "#at").value).toBe("2026-01-01");
  });
});

describe("a datetime-local field bound to a Time", () => {
  const source = withApp(`
slot at : Time = Time.parse("2026-01-01T09:30").get-or(now)
tile LaterBtn = button(text="later")
reducer later on=ui.click(LaterBtn) do= at := at.plus(Duration.h(1))
tile App = column(input(bind=at, type="datetime-local", id="at"), LaterBtn)`);

  it("shows the instant as yyyy-MM-ddTHH:mm on the local clock", async () => {
    const app = await loadSource(source);
    const root = mountInto(app);
    expect(app.live?.at).toBe(new Date(2026, 0, 1, 9, 30).getTime());
    expect(field(root, "#at").value).toBe("2026-01-01T09:30");
  });

  it("stores what is typed as that local minute, and follows a reducer", async () => {
    const app = await loadSource(source);
    const root = mountInto(app);
    fill(root, "#at", "2026-03-04T10:15");
    expect(app.live?.at).toBe(new Date(2026, 2, 4, 10, 15).getTime());
    click(root, "later");
    expect(app.live?.at).toBe(new Date(2026, 2, 4, 11, 15).getTime());
    expect(field(root, "#at").value).toBe("2026-03-04T11:15");
  });
});

describe("a field bound to a Time that names no instant", () => {
  it.each([
    "date",
    "datetime-local",
  ])("reports it on console.error, naming the %s field, which shows nothing", async (type) => {
    const app = await loadSource(
      withApp(`
slot at : Time = Time.parse("2026-01-01").get-or(now)
tile App = column(input(bind=at, type="${type}", id="at"))`),
    );
    // Stands in for text a host provider delivered, which a reducer can write to a Time slot.
    const live = app.live;
    if (!live) throw new Error("a compiled app carries its live values");
    live.at = "next tuesday";
    const errors: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    });
    onTestFinished(() => spy.mockRestore());

    const root = mountInto(app);

    expect(field(root, "#at").value).toBe("");
    expect(errors).toEqual([
      `[kumiki] input(bind=at, type="${type}") was given "next tuesday", which names no instant, so the field shows nothing`,
    ]);
  });
});
