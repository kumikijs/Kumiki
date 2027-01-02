import { describe, expect, it } from "vitest";
import { BUILTIN_TILES } from "../src/builtins.ts";
import { UI_LIFTS, wrapperNeverReceives } from "../src/ui-lifts.ts";
import { checkSource, codesOf, soleMessageOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

describe("undefined tile in ui.* selector (E0211)", () => {
  it("reports a reducer that targets an undeclared tile", () => {
    const src = `
      slot x : Int = 0
      reducer r on=ui.click(NonExistent) do= x := x + 1
      tile B = button(text="b")
      tile App = column(B)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(errors.some((e) => e.code === "E0211" && e.message.includes("NonExistent"))).toBe(true);
  });

  it.each([
    ["Ap", ' — did you mean "App"?'],
    ["agree-box", ""],
    ["button", " — an event names a tile the program defines"],
  ])("names no element for a lifecycle event, which is a tile's own: %s", (tile, hint) => {
    const src = withApp(
      `slot done : Bool = false
reducer seen on=tile.mount(${tile}) do= done := true
tile App = column(check(bind=done, id="agree-box", aria-label="a"))`,
    );
    expect(checkSource(src).map((d) => d.message)).toEqual([
      `Reducer "seen" subscribes to tile.mount(${tile}) but tile "${tile}" is not declared${hint}`,
    ]);
  });

  it("accepts a reducer that targets a declared tile (with or without #id)", () => {
    const src = `
      slot x : Int = 0
      reducer rA on=ui.click(B)      do= x := x + 1
      reducer rB on=ui.click(B#main) do= x := x + 1
      tile B = button(text="b") {id: "main"}
      tile App = column(B)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(errors.some((e) => e.code === "E0211")).toBe(false);
  });

  it("accepts the _ wildcard selector for indirectly-dispatched reducers", () => {
    const src = `
      slot x : Int = 0
      reducer cb on=ui.click(_) do= x := x + 1
      tile App = column()
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(errors.some((e) => e.code === "E0211")).toBe(false);
  });
});

describe("W0212 ui-event-tile-mismatch", () => {
  it("flags a direct builtin mismatch (ui.focus on a box)", () => {
    const src = `
      slot f : Text = ""
      reducer rf on=ui.focus(Card) do= f := "x"
      tile Card = box(text("hi"))
      tile App = column(Card)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    const w = errors.find((e) => e.code === "W0212");
    expect(w).toBeDefined();
    expect(w?.severity).toBe("warning");
    expect(w?.message).toContain("observed in body");
    expect(w?.message).toContain("box");
  });

  it("suppresses the warning when a focusable descendant is in the cascade body", () => {
    const src = `
      slot x : Int = 0
      reducer rc on=ui.click(Outer) do= x := x + 1
      tile Outer = row(text("hi"), check(value=false))
      tile App = column(Outer)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(errors.some((e) => e.code === "W0212")).toBe(false);
  });

  it("accepts a direct builtin match (ui.focus on an input)", () => {
    const src = `
      slot f : Text = ""
      reducer rf on=ui.focus(In) do= f := "x"
      tile In = input(bind=f)
      tile App = column(In)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(errors.some((e) => e.code === "W0212")).toBe(false);
  });

  it("walks an alias chain to find the builtin root (accepts Outer = Inner = input)", () => {
    const src = `
      slot f : Text = ""
      reducer rf on=ui.focus(Outer) do= f := "x"
      tile Inner = input(bind=f)
      tile Outer = Inner
      tile App = column(Outer)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(errors.some((e) => e.code === "W0212")).toBe(false);
  });

  it("walks an alias chain to flag a mismatch (ui.click on Wrap → Box2 → box)", () => {
    const src = `
      slot x : Int = 0
      reducer rc on=ui.click(Wrap) do= x := x + 1
      tile Box2 = box(text("hi"))
      tile Wrap = Box2
      tile App = column(Wrap)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    const w = errors.find((e) => e.code === "W0212");
    expect(w).toBeDefined();
    expect(w?.message).toContain("box");
  });

  it("never warns for ui.hover (any tile is allowed)", () => {
    const src = `
      slot x : Int = 0
      reducer rh on=ui.hover(Card) do= x := x + 1
      tile Card = box(text("hi"))
      tile App = column(Card)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(errors.some((e) => e.code === "W0212")).toBe(false);
  });

  it("never warns for the wildcard selector ui.click(_)", () => {
    const src = `
      slot x : Int = 0
      reducer rc on=ui.click(_) do= x := x + 1
      tile App = column()
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(errors.some((e) => e.code === "W0212")).toBe(false);
  });

  it("emits only E0211 (no W0212) when the selector tile is undeclared", () => {
    const src = `
      slot x : Int = 0
      reducer rc on=ui.click(Missing) do= x := x + 1
      tile App = column()
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(errors.some((e) => e.code === "E0211")).toBe(true);
    expect(errors.some((e) => e.code === "W0212")).toBe(false);
  });

  it("descends into a TileFor body — `for ... box(...)` warns because box never fires click", () => {
    const src = `
      slot xs : List(Int) = [1, 2]
      slot s : Text = ""
      reducer rc on=ui.click(Dyn) do= s := "x"
      tile Dyn = for n in xs box(text("n"))
      tile App = column(Dyn)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    const w = errors.find((e) => e.code === "W0212");
    expect(w).toBeDefined();
    expect(w?.message).toContain("box");
  });

  it("suppresses the warning when a TileFor body resolves to an allowed root", () => {
    const src = `
      slot xs : List(Int) = [1, 2]
      slot s : Text = ""
      reducer rc on=ui.click(Dyn) do= s := "x"
      tile Dyn = for n in xs button(text="n")
      tile App = column(Dyn)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(errors.some((e) => e.code === "W0212")).toBe(false);
  });

  it("descends into a TileWhen body — `when(...) box(...)` warns for ui.click", () => {
    const src = `
      slot c : Bool = true
      slot s : Text = ""
      reducer rc on=ui.click(Dyn) do= s := "x"
      tile Dyn = when(c, box(text("hi")))
      tile App = column(Dyn)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(errors.some((e) => e.code === "W0212")).toBe(true);
  });

  it("descends into BOTH branches of a TileIf — accepts when either branch is allowed", () => {
    const src = `
      slot c : Bool = true
      slot v : Text = ""
      reducer rf on=ui.focus(T) do= v := "x"
      tile T = if c then input(bind=v) else button(text="b")
      tile App = column(T)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(errors.some((e) => e.code === "W0212")).toBe(false);
  });

  it("warns when BOTH branches of a TileIf are disallowed", () => {
    const src = `
      slot c : Bool = true
      slot s : Text = ""
      reducer rc on=ui.click(T) do= s := "x"
      tile T = if c then box(text("a")) else row(text("b"))
      tile App = column(T)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    const w = errors.find((e) => e.code === "W0212");
    expect(w).toBeDefined();
    expect(w?.message).toContain("box");
    expect(w?.message).toContain("row");
  });

  it("descends into all arms of a TileMatch — accepts when any arm is allowed", () => {
    const src = `
      type Mode = A | B
      slot m : Mode = A
      slot s : Text = ""
      reducer rc on=ui.click(T) do= s := "x"
      tile T = match m with
                 | A -> button(text="ok")
                 | B -> box(text("x"))
      tile App = column(T)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(errors.some((e) => e.code === "W0212")).toBe(false);
  });

  it("warns when EVERY arm of a TileMatch is disallowed", () => {
    const src = `
      type Mode = A | B
      slot m : Mode = A
      slot s : Text = ""
      reducer rc on=ui.click(T) do= s := "x"
      tile T = match m with
                 | A -> box(text("a"))
                 | B -> row(text("b"))
      tile App = column(T)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    const w = errors.find((e) => e.code === "W0212");
    expect(w).toBeDefined();
  });

  it("warns on ui.click(<link tile>) — runtime reserves link click for nav", () => {
    const src = `
      slot s : Text = ""
      reducer rc on=ui.click(L) do= s := "x"
      tile L = link(to="/x", text="x")
      tile App = column(L)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    const w = errors.find((e) => e.code === "W0212");
    expect(w).toBeDefined();
    expect(w?.message).toContain("link");
  });

  it("walks a nested tile's error-boundary fallback, which renders in its place", () => {
    // `Risky`'s own fallback replaces `Risky`'s tree, so `ui.click(Risky)` has nothing to land on.
    const src = `
      slot s : Text = ""
      reducer outer on=ui.click(Outer) do= s := "x"
      reducer risky on=ui.click(Risky) do= s := "y"
      tile Fallback in=PanicInfo = button(text="retry")
      tile Risky error-boundary = Fallback = text("risky")
      tile Outer = row(Risky)
      tile App = column(Outer)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const warned = checkSource(src)
      .filter((e) => e.code === "W0212")
      .map((e) => /Reducer "([^"]+)"/.exec(e.message)?.[1]);
    expect(warned).toEqual(["risky"]);
  });

  it.each([
    {
      depth: "the fallback of a nested tile's fallback",
      chain: `tile FbA in=PanicInfo error-boundary=Last = text("fb " + n.get.show)`,
    },
    {
      depth: "a fallback three tiers down",
      chain: `tile FbB in=PanicInfo error-boundary=Last = text("fb " + n.get.show)
tile FbA in=PanicInfo error-boundary=FbB = text("fb " + n.get.show)`,
    },
  ])("walks $depth, which renders in the place of the one that panicked", ({ chain }) => {
    // Only `Last` fires click. It renders in `Card`, where `Widget` is, but outside `FbA`.
    const src = withApp(`
slot n : Option(Int) = None
slot hits : Int = 0
reducer onCard on=ui.click(Card) do= hits := hits + 1
reducer onFallback on=ui.click(FbA) do= hits := hits + 1
tile Last in=PanicInfo = button(text="retry")
${chain}
tile Widget error-boundary=FbA = text("w " + n.get.show)
tile Card = column(text("card"), Widget)
tile App = column(Card)`);
    const warned = checkSource(src)
      .filter((e) => e.code === "W0212")
      .map((e) => /Reducer "([^"]+)"/.exec(e.message)?.[1]);
    expect(warned).toEqual(["onFallback"]);
  });

  it("walks the fallback of a lower-cased tile written as a bare child, which renders in its place", () => {
    // `column(leaf)` reads `leaf` as a name, and codegen lowers it as the call `leaf()`, boundary and all.
    const src = withApp(`
slot leaf : Text = "hello"
slot n : Option(Int) = None
slot hits : Int = 0
reducer onCard on=ui.click(Card) do= hits := hits + 1
reducer onLeaf on=ui.click(leaf) do= hits := hits + 1
tile Oops in=PanicInfo = button(text="retry")
tile leaf error-boundary=Oops = text("w " + n.get.show)
tile Card = column(text("card"), leaf)
tile App = column(Card)`);
    const warned = checkSource(src)
      .filter((e) => e.code === "W0212")
      .map((e) => /Reducer "([^"]+)"/.exec(e.message)?.[1]);
    expect(warned).toEqual(["onLeaf"]);
  });

  it("walks a tile named like a builtin, written as a bare child, as the program's tile", () => {
    // `column(spinner)` renders the program's `spinner`, a button, not the builtin, which fires no click.
    const src = withApp(`
slot spinner : Text = "x"
slot hits : Int = 0
reducer onCard on=ui.click(Card) do= hits := hits + 1
tile spinner = button(text="go")
tile Card = column(text("card"), spinner)
tile App = column(Card)`);
    expect(checkSource(src).filter((e) => e.code === "W0212")).toEqual([]);
  });

  it.each([
    [
      "a fallback that names itself",
      "tile Oops in=PanicInfo error-boundary=Oops = text(n.get.show)",
    ],
    [
      "two fallbacks that name each other",
      `tile Oops in=PanicInfo error-boundary=Mid = text(n.get.show)
tile Mid in=PanicInfo error-boundary=Oops = text(n.get.show)`,
    ],
  ])("ends a chain of fallbacks at %s, which E0005 then reports", (_label, chain) => {
    // The selector checks run before the cycle check, so they meet the loop first.
    const src = `
slot n : Option(Int) = None
slot hits : Int = 0
reducer onCard on=ui.click(Card#x) do= hits := hits + 1
${chain}
tile Widget error-boundary=Oops = text(n.get.show)
tile Card = column(Widget)
tile App = column(Card)
app A caps=[] routes={"/" -> App, "/w" -> Widget, "/404" -> App} init=[]`;
    expect(codesOf(src, { strictSelectorId: true })).toContain("E0005");
  });
});

describe("W0212 gives the reason that holds when the element fires the event", () => {
  const subscribing = (ev: string, tiles: string) => `
      type Size = S | M
      fn sizes() -> List({label: Text, value: Size})
         = [{label: "Small", value: S}, {label: "Medium", value: M}]
      slot size : Size = S
      slot done : Bool = false
      slot note : Text = ""
      slot hits : Int = 0
      reducer r on=ui.${ev}(D) do= hits := hits + 1
      ${tiles}
      tile App = column(D)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
  const w0212 = (ev: string, tiles: string) => soleMessageOf("W0212", subscribing(ev, tiles));

  describe("on a label-wrapped control, says the event does not bubble to the label", () => {
    it("names the <input>, the event and the <label> for ui.focus on a check", () => {
      expect(w0212("focus", "tile D = check(value=done)")).toBe(
        `Reducer "r" subscribes to ui.focus(D) but "focus" never reaches a listener in tile "D": ` +
          `the runtime listens for "focus" on a check's <label>, and the "focus" its <input> fires ` +
          `does not bubble to the <label> ` +
          `(DOM-allowed: input, textarea, button, select, slider, editable, link, video, scroll, any tile with a tab-stop; observed in body: check). ` +
          `The handler is silently dropped.`,
      );
    });

    const LABEL_WRAPPED = [
      ["check", "check(value=done)"],
      ["radio", 'radio(group="g", selected=done)'],
      ["switch", "switch(value=done)"],
    ] as const;
    it.each(
      LABEL_WRAPPED.flatMap(([kind, tile]) => ["focus", "blur"].map((ev) => ({ kind, tile, ev }))),
    )("gives that reason for ui.$ev on $kind", ({ kind, tile, ev }) => {
      const message = w0212(ev, `tile D = ${tile}`);
      expect(message).toContain(
        `the runtime listens for "${ev}" on a ${kind}'s <label>, and the "${ev}" its <input> fires does not bubble to the <label>`,
      );
      expect(message).not.toContain("has no descendant");
    });

    it("gives it when the control is reached through another tile", () => {
      const message = w0212("focus", "tile Inner = check(value=done)\ntile D = box(Inner)");
      expect(message).toContain(`the runtime listens for "focus" on a check's <label>`);
      expect(message).toContain("observed in body: box, check");
    });

    it("names every label-wrapped kind in the body, beside kinds that fire nothing", () => {
      const message = w0212(
        "blur",
        'tile D = row(check(value=done), switch(value=done), text("x"))',
      );
      expect(message).toContain(
        `the runtime listens for "blur" on a check / switch's <label>, and the "blur" its <input> fires`,
      );
    });

    it("keeps 'no descendant fires it' for an event the control does not fire at all", () => {
      expect(w0212("submit", "tile D = check(value=done)")).toBe(
        `Reducer "r" subscribes to ui.submit(D) but tile "D" has no descendant that fires "submit" ` +
          `(DOM-allowed: form; observed in body: check). The handler is silently dropped.`,
      );
    });

    it("keeps 'no descendant fires it' for a tile with nothing focusable in it", () => {
      expect(w0212("focus", 'tile D = box(text("hi"))')).toContain(
        `but tile "D" has no descendant that fires "focus" (`,
      );
    });
  });

  describe("on a details, says what keeps the event from a listener", () => {
    const FAQ = 'tile D = details(summary="Question", text("answer"))';

    it.each([
      "focus",
      "blur",
    ])("names the <summary>, the event and the <details> for ui.%s", (ev) => {
      const message = w0212(ev, FAQ);
      expect(message).toContain(
        `"${ev}" never reaches a listener in tile "D": ` +
          `the runtime listens for "${ev}" on a details's <details>, ` +
          `and the "${ev}" its <summary> fires does not bubble to the <details> (`,
      );
      expect(message).not.toContain("has no descendant");
    });

    it("says a control in its panel takes ui.key, and how to hear a key on its summary", () => {
      expect(w0212("key", FAQ)).toBe(
        `Reducer "r" subscribes to ui.key(D) but "key" never reaches a listener in tile "D": ` +
          `a details takes no "key" listener on the <details> around its <summary>, ` +
          `since a control in its panel takes the subscription instead — ` +
          `write onKeyDown= on the details to hear a "key" on its <summary> ` +
          `(DOM-allowed: input, textarea, button, select, slider, editable, link, video, check, radio, switch, any tile with a tab-stop; ` +
          `observed in body: details, text). ` +
          `The handler is silently dropped.`,
      );
    });

    it("gives it when the details is reached through a container and another tile", () => {
      const message = w0212(
        "focus",
        'tile Inner = details(summary="Question", text("answer"))\ntile D = box(Inner)',
      );
      expect(message).toContain(`the runtime listens for "focus" on a details's <details>`);
      expect(message).toContain("observed in body: box, details, text");
    });

    it("gives the label's reason and the summary's, one clause each, for a body holding both", () => {
      expect(
        w0212("blur", 'tile D = row(check(value=done), details(summary="Q", text("a")))'),
      ).toContain(
        `"blur" never reaches a listener in tile "D": ` +
          `the runtime listens for "blur" on a check's <label>, and the "blur" its <input> fires does not bubble to the <label>; ` +
          `the runtime listens for "blur" on a details's <details>, and the "blur" its <summary> fires does not bubble to the <details> (`,
      );
    });
  });

  describe("on a video, reports none of key / focus / blur", () => {
    it.each([
      "key",
      "focus",
      "blur",
    ])("says nothing about ui.%s on a video whose controls a slot decides", (ev) => {
      const src = `
        slot done : Bool = false
        slot hits : Int = 0
        reducer r on=ui.${ev}(V) do= hits := hits + 1
        tile V = video(src="/a.mp4", controls=done)
        tile App = column(V, text(hits.show))
        app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
      `;
      expect(codesOf(src)).toEqual([]);
    });
  });

  describe("on a scroll, reports ui.key alone, and says where it goes instead", () => {
    const PANE = 'tile D = scroll(text("a long line"))';

    it.each(["focus", "blur"])("says nothing about ui.%s, which fires on its own <div>", (ev) => {
      const src = `
        slot hits : Int = 0
        reducer r on=ui.${ev}(D) do= hits := hits + 1
        ${PANE}
        tile App = column(D, text(hits.show))
        app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
      `;
      expect(codesOf(src)).toEqual([]);
    });

    it("says a control inside it takes ui.key, and how to hear a key on the scroll", () => {
      expect(w0212("key", PANE)).toBe(
        `Reducer "r" subscribes to ui.key(D) but "key" never reaches a listener in tile "D": ` +
          `a scroll takes no "key" listener on its <div>, ` +
          `since a control inside it takes the subscription instead — ` +
          `write onKeyDown= on the scroll to hear a "key" on its <div> ` +
          `(DOM-allowed: input, textarea, button, select, slider, editable, link, video, check, radio, switch, any tile with a tab-stop; ` +
          `observed in body: scroll, text). ` +
          `The handler is silently dropped.`,
      );
    });

    it("gives the summary's reason and the scroll's, one clause each, for a body holding both", () => {
      expect(
        w0212("key", 'tile D = row(scroll(text("a")), details(summary="Q", text("a")))'),
      ).toContain(
        `"key" never reaches a listener in tile "D": ` +
          `a details takes no "key" listener on the <details> around its <summary>, ` +
          `since a control in its panel takes the subscription instead — ` +
          `write onKeyDown= on the details to hear a "key" on its <summary>; ` +
          `a scroll takes no "key" listener on its <div>, ` +
          `since a control inside it takes the subscription instead — ` +
          `write onKeyDown= on the scroll to hear a "key" on its <div> (`,
      );
    });
  });

  // Chromium leaves a scroll that holds something focusable out of the tab order, a click on a
  // scroll focuses nothing, and the runtime calls .focus() only on an input, a textarea, a select,
  // an editable or a confirm dialog's button, so nothing in the app focuses its <div>.
  describe("on a scroll whose content takes focus, says its <div> is out of the tab order", () => {
    const UNFOCUSED = (ev: string) =>
      `the runtime listens for "${ev}" on a scroll's <div>, which is out of the tab order while it ` +
      `holds an element that takes focus, and the "${ev}" fired inside it does not bubble to the <div>`;

    it.each(["focus", "blur"])("says so for ui.%s, beside the check's own reason", (ev) => {
      expect(w0212(ev, "tile D = scroll(check(value=done))")).toBe(
        `Reducer "r" subscribes to ui.${ev}(D) but "${ev}" never reaches a listener in tile "D": ` +
          `the runtime listens for "${ev}" on a check's <label>, and the "${ev}" its <input> fires ` +
          `does not bubble to the <label>; ${UNFOCUSED(ev)} ` +
          `(DOM-allowed: input, textarea, button, select, slider, editable, link, video, scroll, any tile with a tab-stop; ` +
          `observed in body: check, scroll). ` +
          `The handler is silently dropped.`,
      );
    });

    it.each([
      ["a details", 'tile D = scroll(details(summary="Q", text("a")))'],
      [
        "a radio in a tile it renders",
        'tile D = scroll(column(text("a"), Choice))\ntile Choice = radio(group="g", selected=done)',
      ],
      [
        "a check in a tile written as a bare child",
        "tile D = scroll(pick)\ntile pick = check(value=done)",
      ],
      [
        "a check in a tile written as a called child",
        "tile D = scroll(pick())\ntile pick = check(value=done)",
      ],
      [
        "a control on each branch",
        "tile D = scroll(if done then switch(value=done) else check(value=done))",
      ],
    ])("says so of a scroll that holds %s", (_, tiles) => {
      expect(w0212("focus", tiles)).toContain(`; ${UNFOCUSED("focus")} (`);
    });

    // A scroll that may hold nothing taking focus may take focus itself.
    it.each([
      [
        "another scroll holds nothing that does",
        'row(scroll(check(value=done)), scroll(text("a")))',
      ],
      ["an input it holds takes the subscription", "scroll(input(bind=note))"],
      ["one branch holds no control", "scroll(if done then switch(value=done) else text(note))"],
      ["its control may not render", "scroll(when(done, check(value=done)))"],
      ["its control is disabled", "scroll(check(value=done, disabled=true))"],
      [
        "its control shows only while an overlay is open",
        "scroll(popover(check(value=done)) {open: done})",
      ],
      [
        "its control's tile may render a fallback instead",
        "scroll(Safe)\n" +
          'tile Fallback in=PanicInfo = text("oops")\n' +
          "tile Safe error-boundary = Fallback = check(value=done)",
      ],
    ])("says nothing where %s", (_, body) => {
      expect(codesOf(subscribing("focus", `tile D = ${body}`))).toEqual([]);
    });
  });

  describe("on a kind whose renderer does not pass the event on, says what it does instead", () => {
    it("says a link listens for click only to navigate", () => {
      expect(w0212("click", 'tile D = link(to="/", text="home")')).toBe(
        `Reducer "r" subscribes to ui.click(D) but "click" never reaches a reducer in tile "D": ` +
          `a link fires "click", and its renderer listens for it only to navigate, never calling onClick ` +
          `(DOM-allowed: button, check, switch, radio; observed in body: link). ` +
          `The handler is silently dropped.`,
      );
    });

    it("says a slider listens for input only to write its bind", () => {
      expect(w0212("input", "tile D = slider(bind=hits, min=0, max=10)")).toBe(
        `Reducer "r" subscribes to ui.input(D) but "input" never reaches a reducer in tile "D": ` +
          `a slider fires "input", and its renderer listens for it only to write the bind, ` +
          `never calling onInput ` +
          `(DOM-allowed: input, textarea, editable; observed in body: slider). ` +
          `The handler is silently dropped.`,
      );
    });

    it.each([
      ["check", "check(value=done)"],
      ["radio", 'radio(group="g", selected=done)'],
      ["switch", "switch(value=done)"],
      ["select", "select(bind=size, options=sizes())"],
    ])("says a %s listens for change, not input", (kind, tile) => {
      const message = w0212("input", `tile D = ${tile}`);
      expect(message).toContain(
        `"input" never reaches a reducer in tile "D": a ${kind} fires "input", ` +
          `and its renderer listens for "change" instead, never calling onInput (`,
      );
      expect(message).not.toContain("has no descendant");
    });

    it("names together the kinds that share a reason, and gives each reason once", () => {
      const message = w0212(
        "input",
        'tile D = row(select(bind=size, options=sizes()), slider(bind=hits, min=0, max=10), check(value=done), text("x"))',
      );
      expect(message).toContain(
        `"input" never reaches a reducer in tile "D": ` +
          `a check / select fires "input", and its renderer listens for "change" instead, never calling onInput; ` +
          `a slider fires "input", and its renderer listens for it only to write the bind, never calling onInput (`,
      );
    });

    it("gives it through a container and a referenced tile", () => {
      const message = w0212("click", 'tile Inner = link(to="/", text="home")\ntile D = box(Inner)');
      expect(message).toContain(
        `a link fires "click", and its renderer listens for it only to navigate`,
      );
      expect(message).toContain("observed in body: box, link");
    });

    it.each([
      ["change", "tile D = editable(bind=note)", "editable"],
      ["input", 'tile D = text("hi")', "text"],
      ["input", 'tile D = button(text="b")', "button"],
    ])("keeps 'no descendant fires it' for ui.%s on `%s`", (ev, tiles, kind) => {
      const message = w0212(ev, tiles);
      expect(message).toContain(`but tile "D" has no descendant that fires "${ev}" (`);
      expect(message).toContain(`observed in body: ${kind})`);
    });
  });

  describe("under click, says the renderer never calls onClick", () => {
    it.each([
      ["a text", 'tile D = text("hi")', "text"],
      ["a box, naming the kinds in its body together", 'tile D = box(text("hi"))', "box, text"],
    ])("says so for %s", (_, tiles, observed) => {
      const named = observed.replace(", ", " / ");
      expect(w0212("click", tiles)).toBe(
        `Reducer "r" subscribes to ui.click(D) but "click" never reaches a reducer in tile "D": ` +
          `a ${named} fires "click", and its renderer never calls onClick ` +
          `(DOM-allowed: button, check, switch, radio; observed in body: ${observed}). ` +
          `The handler is silently dropped.`,
      );
    });

    it.each([
      ["an image", 'image(src="/a.png", alt="a")'],
      ["a heading", 'heading("Title")'],
      ["an input", "input(bind=note)"],
      ["a select", "select(bind=size, options=sizes())"],
      ["a video", 'video(src="/a.mp4", controls=true)'],
    ])("says so for %s", (named, tile) => {
      const message = w0212("click", `tile D = ${tile}`);
      expect(message).toContain(
        `"click" never reaches a reducer in tile "D": ` +
          `${named} fires "click", and its renderer never calls onClick (`,
      );
      expect(message).not.toContain("has no descendant");
    });

    it("takes its article from the first kind it names", () => {
      expect(w0212("click", 'tile D = row(image(src="/a.png", alt="a"), text("x"))')).toContain(
        `an image / row / text fires "click", and its renderer never calls onClick (`,
      );
    });

    it("gives a link its own reason, and the other kinds the default", () => {
      expect(w0212("click", 'tile D = row(link(to="/", text="home"), text("x"))')).toContain(
        `"click" never reaches a reducer in tile "D": ` +
          `a link fires "click", and its renderer listens for it only to navigate, never calling onClick; ` +
          `a row / text fires "click", and its renderer never calls onClick (`,
      );
    });
  });

  describe("W0213 gives the reason W0212 gives for the kind", () => {
    const w0213 = (tiles: string) =>
      soleMessageOf(
        "W0213",
        `
        type Size = S | M
        fn sizes() -> List({label: Text, value: Size})
           = [{label: "Small", value: S}, {label: "Medium", value: M}]
        slot size : Size = S
        slot done : Bool = false
        slot note : Text = ""
        slot hits : Int = 0
        reducer r on=app.start do= hits := hits + 1
        ${tiles}
        tile App = column(D)
        app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
      `,
      );
    const reasonOf = (ev: string, tiles: string) => {
      const message = w0212(ev, tiles);
      const start = message.indexOf(`tile "D": `) + `tile "D": `.length;
      return message.slice(start, message.indexOf(" (DOM-allowed"));
    };
    const ONTO = "Put it on button / check / radio / switch";

    it("says a link listens for click only to navigate", () => {
      const message = w0213('tile D = link(to="/", text="home", onClick=r)');
      expect(message).toBe(
        `"onClick" on link() is dropped — a link fires "click", and its renderer listens for it ` +
          `only to navigate, never calling onClick. ${ONTO}, or subscribe with a reducer's on=ui.<event>(<Tile>)`,
      );
      expect(message).toContain(`— ${reasonOf("click", 'tile D = link(to="/", text="home")')}. `);
    });

    it("says a container's renderer never calls onClick", () => {
      const message = w0213('tile D = row(text("x"), onClick=r)');
      expect(message).toBe(
        `"onClick" on row() is dropped — a row fires "click", and its renderer never calls onClick. ` +
          `${ONTO}, or subscribe with a reducer's on=ui.<event>(<Tile>)`,
      );
      expect(w0213('tile D = text("x") {onClick: r}')).toContain(
        `— ${reasonOf("click", 'tile D = text("x")')}. `,
      );
    });

    // One builtin of each kind a firesUnheard record names: the event of its row, the handler
    // that row lifts, the builtin as W0212 sees it, and the builtin carrying the handler.
    const RECORDED = [
      [
        "link",
        "click",
        "onClick",
        'link(to="/", text="home")',
        'link(to="/", text="home", onClick=r)',
      ],
      [
        "slider",
        "input",
        "onInput",
        "slider(bind=hits, min=0, max=10)",
        "slider(bind=hits, min=0, max=10, onInput=r)",
      ],
      ["check", "input", "onInput", "check(value=done)", "check(value=done, onInput=r)"],
      [
        "radio",
        "input",
        "onInput",
        'radio(group="g", selected=done)',
        'radio(group="g", selected=done, onInput=r)',
      ],
      ["switch", "input", "onInput", "switch(value=done)", "switch(value=done, onInput=r)"],
      [
        "select",
        "input",
        "onInput",
        "select(bind=size, options=sizes())",
        "select(bind=size, options=sizes(), onInput=r)",
      ],
    ] as const;

    it("has a case for every kind a firesUnheard record names", () => {
      const recorded = UI_LIFTS.flatMap((l) =>
        Object.keys(l.firesUnheard ?? {}).map((kind) => `${l.ev} ${kind}`),
      );
      expect(RECORDED.map(([kind, ev]) => `${ev} ${kind}`).sort()).toEqual(recorded.sort());
    });

    it.each(
      RECORDED,
    )("gives W0212's reason for the handler on a %s", (kind, ev, handler, tile, withHandler) => {
      expect(w0213(`tile D = ${withHandler}`)).toContain(
        `"${handler}" on ${kind}() is dropped — ${reasonOf(ev, `tile D = ${tile}`)}. `,
      );
    });

    it("says it of a user tile's body, and names the body", () => {
      const inner = 'tile Inner = box(text("clickme"))';
      const message = w0213(`${inner}\ntile D = column(Inner(onClick=r))`);
      expect(message).toBe(
        `"onClick" on Inner() is dropped — Inner renders nothing that calls it: ` +
          `a box / text fires "click", and its renderer never calls onClick ` +
          `(observed in body: box, text). ${ONTO}, or subscribe with a reducer's on=ui.<event>(<Tile>)`,
      );
      expect(message).toContain(
        `calls it: ${reasonOf("click", 'tile D = box(text("clickme"))')} (`,
      );
    });

    it("joins a user tile's clauses with '; ', the link's first", () => {
      const inner = 'tile Inner = row(link(to="/", text="h"), text("x"))';
      expect(w0213(`${inner}\ntile D = column(Inner(onClick=r))`)).toBe(
        `"onClick" on Inner() is dropped — Inner renders nothing that calls it: ` +
          `a link fires "click", and its renderer listens for it only to navigate, never calling onClick; ` +
          `a row / text fires "click", and its renderer never calls onClick ` +
          `(observed in body: link, row, text). ${ONTO}, or subscribe with a reducer's on=ui.<event>(<Tile>)`,
      );
    });

    it("gives a clause only for the kinds in an onInput body that fire input", () => {
      const inner = 'tile Inner = box(slider(bind=hits, min=0, max=10), text("x"))';
      expect(w0213(`${inner}\ntile D = column(Inner(onInput=r))`)).toBe(
        `"onInput" on Inner() is dropped — Inner renders nothing that calls it: ` +
          `a slider fires "input", and its renderer listens for it only to write the bind, never calling onInput ` +
          `(observed in body: box, slider, text). ` +
          `Put it on editable / input / textarea, or subscribe with a reducer's on=ui.<event>(<Tile>)`,
      );
    });

    it("keeps 'does not fire it' for a handler no ui event lifts to", () => {
      const onto =
        "Put it on drawer / modal / popover, or subscribe with a reducer's on=ui.<event>(<Tile>)";
      expect(w0213('tile D = row(text("x")) {onClose: r}')).toBe(
        `"onClose" on row() is dropped — row does not fire it. ${onto}`,
      );
      expect(w0213('tile Inner = box(text("x"))\ntile D = column(Inner() {onClose: r})')).toBe(
        `"onClose" on Inner() is dropped — Inner renders nothing that fires it ` +
          `(observed in body: box, text). ${onto}`,
      );
    });

    it("keeps 'does not fire it' where the element does not fire the event", () => {
      expect(w0213('tile D = row(text("x")) {onChange: r}')).toBe(
        `"onChange" on row() is dropped — row does not fire it. ` +
          `Put it on check / input / radio / select / slider / switch / textarea, ` +
          `or subscribe with a reducer's on=ui.<event>(<Tile>)`,
      );
      expect(
        w0213('tile Inner = box(text("x"))\ntile D = column(Inner() {onChange: r})'),
      ).toContain(`— Inner renders nothing that fires it (observed in body: box, text). `);
    });

    describe("on a wrapped control, says focus / blur do not bubble to the wrapper", () => {
      const FOCUS_ONTO =
        "Put it on button / editable / input / link / scroll / select / slider / textarea / video";
      const subscribe = (ev: string) =>
        `or on a tile with a "tab-stop", or subscribe with a reducer's on=ui.${ev}(<Tile>) on a tile that takes focus itself`;

      /** A call of each kind whose wrapper never receives focus, with the arguments it requires. */
      const CALL: Readonly<Record<string, string>> = {
        check: "check(value=done)",
        radio: 'radio(group="g", selected=done)',
        switch: "switch(value=done)",
        details: 'details(summary="Q", text("a"))',
      };
      const callOf = (kind: string): string => {
        const call = CALL[kind];
        if (call === undefined) expect.fail(`no sample call of ${kind}, a kind the table wraps`);
        return call;
      };
      const withHandler = (call: string, handler: string) => call.replace(/\)$/, `, ${handler}=r)`);
      const HANDLER = { focus: "onFocus", blur: "onBlur" } as const;
      const PAIRS = (["focus", "blur"] as const).flatMap((ev) =>
        wrapperNeverReceives(ev, BUILTIN_TILES).flatMap(({ kinds }) =>
          kinds.map((kind) => [HANDLER[ev], kind, ev] as const),
        ),
      );

      it("has a row for each wrapped kind, under focus and under blur", () => {
        expect(PAIRS.map(([handler, kind]) => `${handler} ${kind}`).sort()).toEqual(
          Object.keys(CALL)
            .flatMap((kind) => [`onBlur ${kind}`, `onFocus ${kind}`])
            .sort(),
        );
      });

      it("says so in full of onFocus on a check", () => {
        expect(w0213("tile D = check(value=done, onFocus=r)")).toBe(
          `"onFocus" on check() is dropped — the runtime listens for "focus" on a check's <label>, ` +
            `and the "focus" its <input> fires does not bubble to the <label>. ` +
            `${FOCUS_ONTO}, or on a tile with a "tab-stop", or subscribe with a reducer's on=ui.focus(<Tile>) on a tile that takes focus itself`,
        );
      });

      it("says so in full of onBlur on a details", () => {
        expect(w0213('tile D = details(summary="Q", text("a"), onBlur=r)')).toBe(
          `"onBlur" on details() is dropped — the runtime listens for "blur" on a details's <details>, ` +
            `and the "blur" its <summary> fires does not bubble to the <details>. ` +
            `${FOCUS_ONTO}, or on a tile with a "tab-stop", or subscribe with a reducer's on=ui.blur(<Tile>) on a tile that takes focus itself`,
        );
      });

      it("says so in full of onFocus on a user tile over a check", () => {
        expect(w0213("tile Inner = check(value=done)\ntile D = column(Inner(onFocus=r))")).toBe(
          `"onFocus" on Inner() is dropped — Inner renders nothing at its root where "focus" reaches it: ` +
            `the runtime listens for "focus" on a check's <label>, and the "focus" its <input> fires ` +
            `does not bubble to the <label> (observed at its root: check). ` +
            `${FOCUS_ONTO}, or on a tile with a "tab-stop", or subscribe with a reducer's on=ui.focus(<Tile>) on a tile that takes focus itself`,
        );
      });

      it.each(PAIRS)("gives W0212's reason for %s on a %s", (handler, kind, ev) => {
        expect(w0213(`tile D = ${withHandler(callOf(kind), handler)}`)).toBe(
          `"${handler}" on ${kind}() is dropped — ${reasonOf(ev, `tile D = ${callOf(kind)}`)}. ` +
            `${FOCUS_ONTO}, ${subscribe(ev)}`,
        );
      });

      it.each(PAIRS)("gives it for %s on a user tile over a %s", (handler, kind, ev) => {
        expect(w0213(`tile Inner = ${callOf(kind)}\ntile D = column(Inner(${handler}=r))`)).toBe(
          `"${handler}" on Inner() is dropped — Inner renders nothing at its root where "${ev}" ` +
            `reaches it: ${reasonOf(ev, `tile D = ${callOf(kind)}`)} (observed at its root: ${kind}). ` +
            `${FOCUS_ONTO}, ${subscribe(ev)}`,
        );
      });

      it("names every wrapped kind a user tile may render at its root", () => {
        expect(
          w0213(
            "tile Inner = if done then check(value=done) else switch(value=done)\n" +
              "tile D = column(Inner() {onBlur: r})",
          ),
        ).toContain(
          `— Inner renders nothing at its root where "blur" reaches it: the runtime listens for ` +
            `"blur" on a check / switch's <label>, and the "blur" its <input> fires does not bubble ` +
            `to the <label> (observed at its root: check, switch). `,
        );
      });

      it("leaves out the fallback of a tile at the root, which renders without the handler", () => {
        expect(
          w0213(
            "tile Fallback in=PanicInfo = input(bind=note)\n" +
              "tile Safe error-boundary = Fallback = check(value=done)\n" +
              "tile Inner = Safe()\n" +
              "tile D = column(Inner(onFocus=r))",
          ),
        ).toContain("(observed at its root: check). ");
      });

      it.each([
        ["onFocus on an input", "input(bind=note, onFocus=r)"],
        ["onClick on a check", "check(value=done, onClick=r)"],
        ["onChange on a check", "check(value=done, onChange=r)"],
        ["onKeyDown on a check", "check(value=done, onKeyDown=r)"],
        ["onKeyDown on a details", 'details(summary="Q", text("a"), onKeyDown=r)'],
        ["onMouseEnter on a radio", 'radio(group="g", selected=done, onMouseEnter=r)'],
        ["onKeyDown on a scroll", 'scroll(text("a"), onKeyDown=r)'],
        ["onFocus on a scroll", 'scroll(text("a"), onFocus=r)'],
        ["onBlur on a scroll", 'scroll(text("a")) {onBlur: r}'],
        [
          "onFocus on a user tile that may render an input",
          "Inner(onFocus=r)\ntile Inner = if done then check(value=done) else input(bind=note)",
        ],
        [
          "onFocus on a user tile whose root is a scroll",
          'Inner(onFocus=r)\ntile Inner = scroll(text("a"))',
        ],
      ])("says nothing of %s", (_, tile) => {
        const src = `
          slot done : Bool = false
          slot note : Text = ""
          slot hits : Int = 0
          reducer r on=app.start do= hits := hits + 1
          tile D = ${tile}
          tile App = column(D)
          app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
        `;
        expect(codesOf(src)).toEqual([]);
      });
    });
  });
});

describe("W0212 on a tile that holds a route-outlet says the routed tile is picked at runtime", () => {
  const program = (on: string, shell: string, tiles = "") => `
slot done : Bool = false
slot hits : Int = 0
reducer r on=${on} do= hits := hits + 1
tile Child = column(button(text="press"))
tile Home  = column(text("home"))
${tiles}
tile Shell
    sub-routes = { "/s/child" -> Child, "/s" -> Home }
    = ${shell}
app A caps=[] routes={"/" -> Home, "/s/*" -> Shell, "/404" -> Home} init=[]
`;
  const w0212 = (ev: string, shell: string, tiles = "", tile = "Shell") =>
    soleMessageOf("W0212", program(`ui.${ev}(${tile})`, shell, tiles));
  const SHELL = 'column(text("shell"), route-outlet())';
  const OUTLET = (ev: string, tile = "Shell") =>
    `the tile its route-outlet shows is picked by the route at runtime and compiled as its own ` +
    `route target, so ui.${ev}(${tile}) is not lifted onto it — subscribe to that tile instead`;

  it("says so for ui.click, beside what each kind in the body does with a click", () => {
    expect(w0212("click", SHELL)).toBe(
      `Reducer "r" subscribes to ui.click(Shell) but "click" never reaches a reducer in tile "Shell": ` +
        `${OUTLET("click")}; a column / route-outlet / text fires "click", and its renderer never ` +
        `calls onClick ` +
        `(DOM-allowed: button, check, switch, radio; observed in body: column, route-outlet, text). ` +
        `The handler is silently dropped.`,
    );
  });

  // W0213 gives these clauses too, read from the same record, so the two say the same of a kind.
  it("gives the route-outlet the clause W0213 gives it for a handler on the same tile", () => {
    const clause = `a box / route-outlet fires "click", and its renderer never calls onClick`;
    const body = "tile Body = box(route-outlet())";
    expect(w0212("click", "column(Body)", body, "Body")).toContain(
      `${OUTLET("click", "Body")}; ${clause} (`,
    );
    expect(soleMessageOf("W0213", program("app.start", "column(Body(onClick=r))", body))).toContain(
      `Body renders nothing that calls it: ${clause} (`,
    );
  });

  it("says so for ui.key, where nothing else in the body fires a key", () => {
    expect(w0212("key", SHELL)).toBe(
      `Reducer "r" subscribes to ui.key(Shell) but "key" never reaches a reducer in tile "Shell": ` +
        `${OUTLET("key")} ` +
        `(DOM-allowed: input, textarea, button, select, slider, editable, link, video, check, radio, switch, any tile with a tab-stop; ` +
        `observed in body: column, route-outlet, text). ` +
        `The handler is silently dropped.`,
    );
  });

  it.each([
    "submit",
    "change",
    "input",
    "focus",
    "blur",
  ])("says so for ui.%s, and not that no descendant fires it", (ev) => {
    const message = w0212(ev, SHELL);
    expect(message).toContain(`"${ev}" never reaches a reducer in tile "Shell": ${OUTLET(ev)} (`);
    expect(message).not.toContain("has no descendant");
  });

  it("says so where the outlet is in a tile the body renders", () => {
    const message = w0212("key", 'page(heading("shell"), Body)', "tile Body = box(route-outlet())");
    expect(message).toContain(`"key" never reaches a reducer in tile "Shell": ${OUTLET("key")} (`);
    expect(message).toContain("observed in body: box, heading, page, route-outlet)");
  });

  it("gives the outlet's reason and a label's, one clause each, for a body holding both", () => {
    expect(w0212("focus", "column(check(value=done), route-outlet())")).toContain(
      `"focus" never reaches a listener in tile "Shell": ${OUTLET("focus")}; ` +
        `the runtime listens for "focus" on a check's <label>, and the "focus" its <input> fires ` +
        `does not bubble to the <label> (`,
    );
  });

  it("says so of a tile that a tile declaring sub-routes renders", () => {
    const message = w0212(
      "key",
      'page(heading("shell"), Body)',
      "tile Body = box(route-outlet())",
      "Body",
    );
    expect(message).toContain(
      `"key" never reaches a reducer in tile "Body": ${OUTLET("key", "Body")} (`,
    );
  });

  it("says only that nothing fires it where no tile declares sub-routes", () => {
    const lone = `
slot hits : Int = 0
reducer r on=ui.key(T) do= hits := hits + 1
tile T = column(text("x"), route-outlet())
app A caps=[] routes={"/" -> T, "/404" -> T} init=[]
`;
    expect(soleMessageOf("W0212", lone)).toContain(
      `but tile "T" has no descendant that fires "key" (`,
    );
  });

  // Shell's sub-routes fill its outlet where Shell is the route target, and not where T renders it.
  it("says only that nothing fires it of a tile that renders the one declaring sub-routes", () => {
    expect(w0212("key", SHELL, 'tile T = column(text("x"), Shell)', "T")).toContain(
      `but tile "T" has no descendant that fires "key" (`,
    );
  });
});

describe("selector id mismatch (E0212, strictSelectorId)", () => {
  const checkStrict = (src: string) => checkSource(src, { strictSelectorId: true });

  it("flags a literal id mismatch under strictSelectorId", () => {
    const src = `
      slot x : Int = 0
      reducer add on=ui.submit(NewForm#nw) do= x := x + 1
      tile NewForm = form(text="a") {id: "new"}
      tile App = column(NewForm)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkStrict(src);
    const e = errors.find((d) => d.code === "E0212");
    expect(e).toBeDefined();
    expect(e?.kind).toBe("selector-id-mismatch");
    expect(e?.message).toContain("NewForm#nw");
    expect(e?.message).toContain('"new"');
    expect(e?.message).toContain("can never match");
  });

  // Every element fires click, so the set is named by what reads it: the button's
  // renderer calls onClick, and the row's and the text's never do.
  it.each([
    "toolbar",
    "label",
  ])("lists the ids of the elements that hand click to a reducer, for an id on an element that does not (%s)", (id) => {
    const src = `
      slot log : Text = ""
      reducer hit on=ui.click(Toolbar#${id}) do= log := log + "hit;"
      tile Toolbar = row(button(text="Save", id="save"), text("label", id="label")) {id: "toolbar"}
      tile App = column(Toolbar)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    expect(checkStrict(src).find((d) => d.code === "E0212")?.message).toBe(
      `Reducer "hit" subscribes to ui.click(Toolbar#${id}) but every element of tile "Toolbar" ` +
        `that hands "click" to a reducer has id "save" — this selector can never match`,
    );
  });

  // A video is in the key, focus and blur rows, so its id is one the subscription can match.
  it.each(["key", "focus", "blur"])("counts a video's id for ui.%s", (ev) => {
    const src = (id: string) => `
      slot x : Int = 0
      reducer add on=ui.${ev}(Player#${id}) do= x := x + 1
      tile Player = column(video(src="/a.mp4", controls=true) {id: "clip"}, text("x"))
      tile App = column(Player)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const mismatch = checkStrict(src("nope")).find((d) => d.code === "E0212");
    expect(mismatch?.message).toContain('has id "clip"');
    expect(checkStrict(src("clip")).some((d) => d.code === "E0212")).toBe(false);
  });

  it("does NOT emit E0212 by default (default-off)", () => {
    const src = `
      slot x : Int = 0
      reducer add on=ui.submit(NewForm#nw) do= x := x + 1
      tile NewForm = form(text="a") {id: "new"}
      tile App = column(NewForm)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(errors.some((d) => d.code === "E0212")).toBe(false);
  });

  it("accepts a literal id that matches", () => {
    const src = `
      slot x : Int = 0
      reducer add on=ui.submit(NewForm#new) do= x := x + 1
      tile NewForm = form(text="a") {id: "new"}
      tile App = column(NewForm)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    expect(checkStrict(src).some((d) => d.code === "E0212")).toBe(false);
  });

  it("silently passes when the tile has no {id} prop (runtime filter is authoritative)", () => {
    const src = `
      slot x : Int = 0
      reducer add on=ui.submit(NewForm#any) do= x := x + 1
      tile NewForm = form(text="a")
      tile App = column(NewForm)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    expect(checkStrict(src).some((d) => d.code === "E0212")).toBe(false);
  });

  it("silently passes when the tile's {id} value is a non-Str expression", () => {
    const src = `
      slot x : Int = 0
      slot dynId : Text = "new"
      reducer add on=ui.submit(NewForm#anything) do= x := x + 1
      tile NewForm = form(text="a") {id: dynId}
      tile App = column(NewForm)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    expect(checkStrict(src).some((d) => d.code === "E0212")).toBe(false);
  });

  it("silently passes when the selector has no #id", () => {
    const src = `
      slot x : Int = 0
      reducer add on=ui.click(NewBtn) do= x := x + 1
      tile NewBtn = button(text="a") {id: "new"}
      tile App = column(NewBtn)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    expect(checkStrict(src).some((d) => d.code === "E0212")).toBe(false);
  });

  it("silently passes for the _ wildcard selector", () => {
    const src = `
      slot x : Int = 0
      reducer cb on=ui.click(_) do= x := x + 1
      tile App = column()
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    expect(checkStrict(src).some((d) => d.code === "E0212")).toBe(false);
  });

  it("prefers E0211 over E0212 when the tile itself is undeclared", () => {
    const src = `
      slot x : Int = 0
      reducer add on=ui.submit(Missing#nw) do= x := x + 1
      tile App = column()
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkStrict(src);
    expect(errors.some((d) => d.code === "E0211")).toBe(true);
    expect(errors.some((d) => d.code === "E0212")).toBe(false);
  });

  it("accepts a match with any literal id present in a TileIf branch", () => {
    const src = `
      slot mode : Bool = true
      slot x : Int = 0
      reducer add on=ui.click(NewBtn#alt) do= x := x + 1
      tile NewBtn = if mode then button(text="a") {id: "main"} else button(text="b") {id: "alt"}
      tile App = column(NewBtn)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    expect(checkStrict(src).some((d) => d.code === "E0212")).toBe(false);
  });

  it("flags a TileIf where NEITHER branch's literal id matches", () => {
    const src = `
      slot mode : Bool = true
      slot x : Int = 0
      reducer add on=ui.click(NewBtn#nope) do= x := x + 1
      tile NewBtn = if mode then button(text="a") {id: "main"} else button(text="b") {id: "alt"}
      tile App = column(NewBtn)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkStrict(src);
    const e = errors.find((d) => d.code === "E0212");
    expect(e).toBeDefined();
    expect(e?.message).toContain("main");
    expect(e?.message).toContain("alt");
  });

  it("stays silent when a TileIf branch has a computed {id} (dynamic-anywhere → skip)", () => {
    const src = `
      slot mode : Bool = true
      slot dynId : Text = "x"
      slot x : Int = 0
      reducer add on=ui.click(NewBtn#nope) do= x := x + 1
      tile NewBtn = if mode then button(text="a") {id: "main"} else button(text="b") {id: dynId}
      tile App = column(NewBtn)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    expect(checkStrict(src).some((d) => d.code === "E0212")).toBe(false);
  });

  it("flags a TileMatch where every arm's literal id mismatches", () => {
    const src = `
      type Mode = A | B
      slot m : Mode = A
      slot x : Int = 0
      reducer add on=ui.click(T#nope) do= x := x + 1
      tile T = match m with
                 | A -> button(text="a") {id: "one"}
                 | B -> button(text="b") {id: "two"}
      tile App = column(T)
      app App caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkStrict(src);
    const e = errors.find((d) => d.code === "E0212");
    expect(e).toBeDefined();
    expect(e?.message).toContain("one");
    expect(e?.message).toContain("two");
  });

  it("accepts a TileMatch where any arm's literal id matches", () => {
    const src = `
      type Mode = A | B
      slot m : Mode = A
      slot x : Int = 0
      reducer add on=ui.click(T#two) do= x := x + 1
      tile T = match m with
                 | A -> button(text="a") {id: "one"}
                 | B -> button(text="b") {id: "two"}
      tile App = column(T)
      app App caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    expect(checkStrict(src).some((d) => d.code === "E0212")).toBe(false);
  });

  it("stays silent when any TileMatch arm has no {id} prop", () => {
    const src = `
      type Mode = A | B
      slot m : Mode = A
      slot x : Int = 0
      reducer add on=ui.click(T#nope) do= x := x + 1
      tile T = match m with
                 | A -> button(text="a") {id: "one"}
                 | B -> button(text="b")
      tile App = column(T)
      app App caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    expect(checkStrict(src).some((d) => d.code === "E0212")).toBe(false);
  });

  it("descends into TileFor body — a literal id mismatch under `for` still fires E0212", () => {
    const src = `
      slot xs : List(Int) = [1, 2]
      slot x : Int = 0
      reducer add on=ui.click(T#nope) do= x := x + 1
      tile T = for n in xs
                 button(text=n.show) {id: "row"}
      tile App = column(T)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkStrict(src);
    const e = errors.find((d) => d.code === "E0212");
    expect(e).toBeDefined();
    expect(e?.message).toContain("row");
  });

  it("descends into TileWhen body — a literal id mismatch under `when` still fires E0212", () => {
    const src = `
      slot visible : Bool = true
      slot x : Int = 0
      reducer add on=ui.click(T#nope) do= x := x + 1
      tile T = when(visible, button(text="hi") {id: "gate"})
      tile App = column(T)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkStrict(src);
    const e = errors.find((d) => d.code === "E0212");
    expect(e).toBeDefined();
    expect(e?.message).toContain("gate");
  });

  describe("reads the ids of the elements the subscription is wired onto", () => {
    const flagged = (src: string): string[] =>
      checkStrict(src)
        .filter((d) => d.code === "E0212")
        .map((d) => /Reducer "([^"]+)"/.exec(d.message)?.[1] ?? d.message);

    it("matches a container's selector against its descendants, not its own id", () => {
      const src = withApp(`
slot log : Text = ""
reducer hitB on=ui.click(Bar#save) do= log := log + "save;"
reducer hitA on=ui.click(Bar#bar) do= log := log + "bar;"
tile Bar = row(button(text="Save", id="save"), button(text="Other", id="other")) {id: "bar"}
tile Btn2 = button(text="Two", id="two")
reducer hit2 on=ui.click(Btn2#tow) do= log := log + "two;"
tile App = column(Bar, Btn2, text("log=" + log))`);
      expect(flagged(src)).toEqual(["hitA", "hit2"]);
      const bar = checkStrict(src).find((d) => d.message.includes("Bar#bar"));
      expect(bar?.message).toContain('"other" | "save"');
      expect(bar?.message).toContain("can never match");
    });

    it('reads an id written as id="…" as well as {id: "…"}, the block when both are', () => {
      const src = withApp(`
slot log : Text = ""
tile L2 = button(text="l2", id="l2")
tile B7 = button(text="b7", id="arg7") {id: "block7"}
reducer argOk    on=ui.click(L2#l2)     do= log := log + "x"
reducer argBad   on=ui.click(L2#zz)     do= log := log + "x"
reducer blockOk  on=ui.click(B7#block7) do= log := log + "x"
reducer shadowed on=ui.click(B7#arg7)   do= log := log + "x"
tile App = column(L2, B7)`);
      expect(flagged(src)).toEqual(["argBad", "shadowed"]);
    });

    it("follows a descendant written as a tile reference, at the root or nested", () => {
      const src = withApp(`
slot log : Text = ""
tile Inner  = button(text="i", id="inner")
tile Nested = box(Inner)
tile Alias  = Inner
tile Boxed  = box(Inner) {id: "boxed"}
reducer nestedOk  on=ui.click(Nested#inner) do= log := log + "x"
reducer nestedBad on=ui.click(Nested#zz)    do= log := log + "x"
reducer aliasOk   on=ui.click(Alias#inner)  do= log := log + "x"
reducer aliasBad  on=ui.click(Alias#zz)     do= log := log + "x"
reducer boxedOk   on=ui.click(Boxed#inner)  do= log := log + "x"
reducer boxedBad  on=ui.click(Boxed#boxed)  do= log := log + "x"
tile App = column(Nested, Alias, Boxed)`);
      expect(flagged(src)).toEqual(["nestedBad", "aliasBad", "boxedBad"]);
    });

    it("takes only the elements that fire the selector's event", () => {
      const src = withApp(`
slot log : Text = ""
slot q : Text = ""
tile S = form(input(bind=q, id="q"), button(text="go", type="submit", id="g")) {id: "f"}
reducer submitOk  on=ui.submit(S#f) do= log := log + "x"
reducer submitBad on=ui.submit(S#q) do= log := log + "x"
reducer inputOk   on=ui.input(S#q)  do= log := log + "x"
reducer inputBad  on=ui.input(S#g)  do= log := log + "x"
reducer inputForm on=ui.input(S#f)  do= log := log + "x"
reducer changeOk  on=ui.change(S#q) do= log := log + "x"
reducer clickOk   on=ui.click(S#g)  do= log := log + "x"
reducer clickBad  on=ui.click(S#q)  do= log := log + "x"
reducer keyOk     on=ui.key(S#q)    do= log := log + "x"
reducer focusForm on=ui.focus(S#f)  do= log := log + "x"
reducer hoverForm on=ui.hover(S#f)  do= log := log + "x"
reducer hoverBtn  on=ui.hover(S#g)  do= log := log + "x"
reducer hoverBad  on=ui.hover(S#zz) do= log := log + "x"
tile App = column(S)`);
      expect(flagged(src)).toEqual([
        "submitBad",
        "inputBad",
        "inputForm",
        "clickBad",
        "focusForm",
        "hoverBad",
      ]);
    });

    it("descends through for / if / match / when children of a container", () => {
      const src = withApp(`
slot log : Text = ""
type Mode = Ma | Mb
slot flag : Bool = true
slot m : Mode = Ma
slot xs : List(Text) = ["p"]
tile F = column(for s in xs button(text=s, id="f"))
tile I = row(if flag then button(text="i1", id="i1") else button(text="i2") {id: "i2"})
tile M = row(match m with
               | Ma -> button(text="ma", id="ma")
               | Mb -> button(text="mb", id="mb"))
tile W = row(when(flag, button(text="w", id="w")))
reducer forOk    on=ui.click(F#f)  do= log := log + "x"
reducer forBad   on=ui.click(F#zz) do= log := log + "x"
reducer ifOk     on=ui.click(I#i2) do= log := log + "x"
reducer ifBad    on=ui.click(I#zz) do= log := log + "x"
reducer matchOk  on=ui.click(M#mb) do= log := log + "x"
reducer matchBad on=ui.click(M#zz) do= log := log + "x"
reducer whenOk   on=ui.click(W#w)  do= log := log + "x"
reducer whenBad  on=ui.click(W#zz) do= log := log + "x"
tile App = column(F, I, M, W)`);
      expect(flagged(src)).toEqual(["forBad", "ifBad", "matchBad", "whenBad"]);
    });

    it("stays silent when a wired element's id is computed or missing", () => {
      const src = withApp(`
slot log : Text = ""
slot n : Int = 0
tile Computed = row(button(text="c", id=n.show), button(text="d", id="d"))
tile Missing  = row(button(text="e"), button(text="f", id="f"))
tile Known    = row(button(text="g", id="g"), button(text="h", id="h"))
reducer computed on=ui.click(Computed#zz) do= log := log + "x"
reducer missing  on=ui.click(Missing#zz)  do= log := log + "x"
reducer known    on=ui.click(Known#zz)    do= log := log + "x"
tile App = column(Computed, Missing, Known)`);
      expect(flagged(src)).toEqual(["known"]);
    });

    // A scroll is wired onto for ui.focus and ui.blur, and seldom carries an id, so a typo in the
    // id of a control beside one goes unreported.
    it.each(["focus", "blur"])("stays silent for ui.%s beside a scroll with no id", (ev) => {
      const src = withApp(`
slot log : Text = ""
slot n : Text = ""
tile Scrolled = column(scroll(text("x")), input(bind=n, id="name"))
tile Boxed    = column(box(text("x")), input(bind=n, id="name"))
reducer scrolled on=ui.${ev}(Scrolled#typo) do= log := log + "x"
reducer boxed    on=ui.${ev}(Boxed#typo)    do= log := log + "x"
tile App = column(Scrolled, Boxed)`);
      expect(flagged(src)).toEqual(["boxed"]);
    });

    it("takes the id a call site writes on a user tile as its root's", () => {
      const src = withApp(`
slot log : Text = ""
tile Four  = button(text="four") {id: "four"}
tile Three = button(text="three", id="three")
tile Five  = button(text="five", id="b5")
tile Wrap  = row(Five {id: "w5"})
reducer callSiteId  on=ui.click(Four#five) do= log := log + "x"
reducer ownId       on=ui.click(Four#four) do= log := log + "x"
reducer neither     on=ui.click(Four#six)  do= log := log + "x"
reducer otherProp   on=ui.click(Three#zz)  do= log := log + "x"
reducer wrapCallSite on=ui.click(Wrap#w5)  do= log := log + "x"
reducer wrapOwnId   on=ui.click(Wrap#b5)   do= log := log + "x"
tile App = column(Four(id="five"), Four, Three {variant: "ghost"}, Wrap)`);
      expect(flagged(src)).toEqual(["neither", "otherProp", "wrapOwnId"]);
      const neither = checkStrict(src).find((d) => d.message.includes("Four#six"));
      expect(neither?.message).toContain('"five" | "four"');
    });

    it("takes a nested tile's error-boundary fallback, which renders in its place", () => {
      const src = withApp(`
slot log : Text = ""
tile Fallback in=PanicInfo = button(text="fb", id="fb")
tile Risky error-boundary = Fallback = button(text="r", id="r")
tile Outer = row(Risky)
reducer outerOwn      on=ui.click(Outer#r)  do= log := log + "x"
reducer outerFallback on=ui.click(Outer#fb) do= log := log + "x"
reducer outerBad      on=ui.click(Outer#zz) do= log := log + "x"
reducer riskyFallback on=ui.click(Risky#fb) do= log := log + "x"
tile App = column(Outer)`);
      expect(flagged(src)).toEqual(["outerBad", "riskyFallback"]);
    });

    it("takes the inner elements of a nested tile's fallback", () => {
      const src = withApp(`
slot log : Text = ""
tile Fallback in=PanicInfo = column(button(text="fb", id="fb"))
tile Risky error-boundary = Fallback = button(text="r", id="r")
tile Outer = row(Risky)
reducer outerFallback on=ui.click(Outer#fb) do= log := log + "x"
reducer outerBad      on=ui.click(Outer#zz) do= log := log + "x"
tile App = column(Outer)`);
      expect(flagged(src)).toEqual(["outerBad"]);
      expect(checkStrict(src).find((d) => d.code === "E0212")?.message).toContain('"fb" | "r"');
    });

    it("takes the fallback of a nested tile's fallback, which renders in its place", () => {
      const src = withApp(`
slot n : Option(Int) = None
slot log : Text = ""
tile Last in=PanicInfo = button(text="retry", id="again")
tile FbA in=PanicInfo error-boundary=Last = text("fb " + n.get.show)
tile Widget error-boundary=FbA = text("w " + n.get.show)
tile Card = column(button(text="save", id="save"), Widget)
reducer cardAgain on=ui.click(Card#again) do= log := log + "x"
reducer cardBad   on=ui.click(Card#zz)    do= log := log + "x"
tile App = column(Card)`);
      expect(flagged(src)).toEqual(["cardBad"]);
      expect(checkStrict(src).find((d) => d.code === "E0212")?.message).toContain(
        '"again" | "save"',
      );
    });

    it("takes the fallback of a lower-cased tile written as a bare child", () => {
      const src = withApp(`
slot leaf : Text = "hello"
slot n : Option(Int) = None
slot log : Text = ""
tile Oops in=PanicInfo = button(text="retry", id="again")
tile leaf error-boundary=Oops = text("w " + n.get.show)
tile Card = column(button(text="save", id="save"), leaf)
reducer cardAgain on=ui.click(Card#again) do= log := log + "x"
reducer cardBad   on=ui.click(Card#zz)    do= log := log + "x"
tile App = column(Card)`);
      expect(flagged(src)).toEqual(["cardBad"]);
      expect(checkStrict(src).find((d) => d.code === "E0212")?.message).toContain(
        '"again" | "save"',
      );
    });

    it("takes the fallback of a tile named like a builtin, written as a bare child", () => {
      // The bare name is the program's tile, as the build renders it, not the builtin `spinner`.
      const src = withApp(`
slot spinner : Text = "x"
slot n : Option(Int) = None
slot log : Text = ""
tile Oops in=PanicInfo = button(text="retry", id="again")
tile spinner error-boundary=Oops = row(button(text="in", id="inner"), text("w " + n.get.show))
tile Card = column(button(text="save", id="save"), spinner)
reducer cardAgain on=ui.click(Card#again) do= log := log + "x"
reducer cardInner on=ui.click(Card#inner) do= log := log + "x"
reducer cardBad   on=ui.click(Card#zz)    do= log := log + "x"
tile App = column(Card)`);
      expect(flagged(src)).toEqual(["cardBad"]);
      expect(checkStrict(src).find((d) => d.code === "E0212")?.message).toContain(
        '"again" | "inner" | "save"',
      );
    });

    it("leaves out the fallback of a tile named like a builtin where a call renders the builtin", () => {
      // `spinner()` is the builtin, so `Oops` renders nowhere and keeps its own id.
      const src = withApp(`
slot n : Option(Int) = None
slot log : Text = ""
tile Oops in=PanicInfo = button(text="retry", id="again")
tile spinner error-boundary=Oops = text("w " + n.get.show)
tile Wait = spinner()
reducer oopsOwn on=ui.click(Oops#again) do= log := log + "x"
reducer oopsBad on=ui.click(Oops#zz)    do= log := log + "x"
tile App = column(Wait(id="x"))`);
      expect(flagged(src)).toEqual(["oopsBad"]);
    });

    it("keeps the own id of the fallback of a lower-cased tile written as a bare child", () => {
      // `Last` is also called with another id, so only its place as `leaf`'s fallback keeps its own.
      const src = withApp(`
slot leaf : Text = "hello"
slot n : Option(Int) = None
slot log : Text = ""
tile Last = button(text="retry", id="again")
tile leaf error-boundary=Last = text("w " + n.get.show)
reducer lastOwn    on=ui.click(Last#again) do= log := log + "x"
reducer lastCalled on=ui.click(Last#x)     do= log := log + "x"
reducer lastBad    on=ui.click(Last#zz)    do= log := log + "x"
tile App = column(leaf, Last(id="x"))`);
      expect(flagged(src)).toEqual(["lastBad"]);
    });

    // `Last` is also called with another id, so only its place along a chain keeps its own.
    const LAST = `slot n : Option(Int) = None
slot log : Text = ""
tile Last = button(text="retry", id="again")
tile FbA in=PanicInfo error-boundary=Last = text("fb " + n.get.show)
tile Risky error-boundary=FbA = text("r " + n.get.show)
reducer lastOwn    on=ui.click(Last#again) do= log := log + "x"
reducer lastCalled on=ui.click(Last#x)     do= log := log + "x"
reducer lastBad    on=ui.click(Last#zz)    do= log := log + "x"`;
    it.each([
      {
        where: "a call site",
        rest: `tile App = column(Risky, Last(id="x"))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]`,
      },
      {
        where: "a route target",
        rest: `tile App = column(Last(id="x"))
app A caps=[] routes={"/" -> App, "/r" -> Risky, "/404" -> App} init=[]`,
      },
      {
        where: "a sub-routes target",
        rest: `tile Shell sub-routes={"/s/r" -> Risky} = column(route-outlet())
tile App = column(Last(id="x"))
app A caps=[] routes={"/" -> App, "/s/*" -> Shell, "/404" -> App} init=[]`,
      },
    ])("keeps the own id of the fallback of a fallback at $where", ({ rest }) => {
      expect(flagged(`${LAST}\n${rest}`)).toEqual(["lastBad"]);
    });

    it("leaves a tile with no element that fires the event to W0212", () => {
      const src = withApp(`
slot log : Text = ""
tile T = row(text("x")) {id: "t"}
reducer r on=ui.click(T#u) do= log := log + "x"
tile App = column(T)`);
      const codes = checkStrict(src)
        .filter((d) => d.code === "E0212" || d.code === "W0212")
        .map((d) => d.code);
      expect(codes).toEqual(["W0212"]);
    });

    it.each([
      ["a computed id, which leaves it unknown", "Btn(id=name)", []],
      ["another prop, which leaves it the tile's", 'Btn {variant: "ghost"}', ["r"]],
      ["`key` alone, which leaves it the tile's", "for s in xs Btn {key: s}", ["r"]],
      ["a handler alone, which leaves it the tile's", "Btn(onClick=other)", ["r"]],
    ])("reads a call site that writes %s", (_label, call, expected) => {
      const src = withApp(`
slot log  : Text       = ""
slot name : Text       = "n"
slot xs   : List(Text) = ["a"]
tile Btn = button(text="b", id="own")
tile Go  = button(text="go")
reducer r     on=ui.click(Btn#zz) do= log := log + "x"
reducer other on=ui.click(Go)     do= log := log + "y"
tile App = column(${call}, Go)`);
      expect(flagged(src)).toEqual(expected);
    });

    it("keeps the id a tile is written with only where some use leaves it", () => {
      // `Routed` is also a route target, which renders it with no call site.
      const src = `
slot log : Text = ""
tile Routed = button(text="r", id="own")
tile Called = button(text="c", id="own")
reducer routedOwn on=ui.click(Routed#own) do= log := log + "x"
reducer calledOwn on=ui.click(Called#own) do= log := log + "x"
reducer calledX   on=ui.click(Called#x)   do= log := log + "x"
tile App = column(Routed(id="x"), Called(id="x"))
app A caps=[] routes={"/" -> App, "/r" -> Routed, "/404" -> App} init=[]`;
      expect(flagged(src)).toEqual(["calledOwn"]);
    });

    it("stays silent for a reducer a handler names, wherever the handler is", () => {
      const src = withApp(`
slot log : Text = ""
tile B = button(text="B", id="b")
reducer viaArg   on=ui.click(B#zz) do= log := log + "x"
reducer viaProps on=ui.click(B#yy) do= log := log + "x"
reducer named    on=ui.click(B#xx) do= log := log + "x"
tile App = column(B, row(button(text="o", id="o", onClick=viaArg)), button(text="p") {onClick: viaProps})`);
      expect(flagged(src)).toEqual(["named"]);
    });

    it("reads a route target's tree like any other tile's", () => {
      const src = withApp(`
slot log : Text = ""
tile Bar = row(button(text="Save", id="save"), button(text="Other", id="other")) {id: "bar"}
tile L = button(text="l", id="l")
tile App = column(Bar, L)
reducer routeOk  on=ui.click(App#save) do= log := log + "x"
reducer routeBad on=ui.click(App#zz)   do= log := log + "x"`);
      expect(flagged(src)).toEqual(["routeBad"]);
    });
  });
});
