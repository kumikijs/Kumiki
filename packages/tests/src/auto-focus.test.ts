import { describe, expect, it } from "vitest";
import { button, click, find, mountSource, served } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

const focusedId = (): string | undefined =>
  document.activeElement?.closest("[id]")?.id || undefined;

const CONTROLS = [
  `button(text="Go")`,
  "input()",
  "textarea()",
  "check()",
  `radio(group="g", value="a")`,
  "select(options=[])",
  "slider()",
  "switch()",
  `editable("note")`,
];

describe("auto-focus on mount", () => {
  it.each(CONTROLS)("focuses %s", async (control) => {
    const { root } = await mountSource(
      withApp(`tile App = column(input(), ${control} {id: "it", auto-focus: true})`),
    );
    expect(focusedId()).toBe("it");
    expect(root.contains(document.activeElement)).toBe(true);
  });

  it("is read off a user tile's call site, as disabled is", async () => {
    await mountSource(
      withApp(`tile Field = input() {id: "it"}\ntile App = column(Field(auto-focus=true))`),
    );
    expect(focusedId()).toBe("it");
  });

  it("goes to the first control that can take it", async () => {
    await mountSource(
      withApp(`tile App = column(
    input(auto-focus=false) {id: "off"},
    input(auto-focus=true, disabled=true) {id: "disabled"},
    modal(input(auto-focus=true) {id: "closed"}, open=false),
    input(auto-focus=true) {id: "first"},
    input(auto-focus=true) {id: "second"})`),
    );
    expect(focusedId()).toBe("first");
  });

  it("is no part of a served page", async () => {
    const src = withApp(`tile App = column(input(auto-focus=true))`);
    const page = await served(await loadSource(src));
    expect(find(page, "input").hasAttribute("autofocus")).toBe(false);
  });
});

describe("auto-focus after mount", () => {
  const page = (body: string, more = ""): string =>
    withApp(`slot shown : Bool = false
slot n : Int = 0
slot step : Int = 1
slot name : Text = ""
slot email : Text = ""
${more}
reducer show on=ui.click(Show) do= shown := !shown
reducer next on=ui.click(Next) do= step := step + 1
reducer bump on=ui.click(Bump) do= n := n + 1
tile Show = button(text="show")
tile Next = button(text="next")
tile Bump = button(text="bump")
tile App = column(Show, Next, Bump, input() {id: "other"}, text(n.show), ${body})`);

  /** Click `text` with the focus on it, as a real click leaves it. */
  const press = (root: HTMLElement, text: string): void => {
    button(root, text).focus();
    click(root, text);
  };

  it("focuses a control a later render shows, and runs its ui.focus reducers", async () => {
    const { app, root } = await mountSource(
      page(
        `when(shown, Late)`,
        `slot seen : Int = 0
reducer onLate on=ui.focus(Late) do= seen := seen + 1
tile Late = input(auto-focus=true) {id: "late"}`,
      ),
    );
    expect(focusedId()).toBeUndefined();
    press(root, "show");
    expect(focusedId()).toBe("late");
    expect(app.live?.seen).toBe(1);
  });

  it("leaves the focus where it went since, while the control stays", async () => {
    const { root } = await mountSource(page(`input(auto-focus=true) {id: "it"}`));
    expect(focusedId()).toBe("it");
    find(root, "#other").focus();
    click(root, "bump");
    expect(focusedId()).toBe("other");
  });

  it("focuses the control once the prop comes to hold", async () => {
    const { root } = await mountSource(page(`input(auto-focus=shown) {id: "it"}`));
    expect(focusedId()).toBeUndefined();
    press(root, "show");
    expect(focusedId()).toBe("it");
  });

  it("focuses the control of each step that takes the one before's place", async () => {
    const { root } = await mountSource(
      page(`if step == 1
         then input(bind=name, auto-focus=true) {id: "name"}
         else input(bind=email, auto-focus=true) {id: "email"}`),
    );
    expect(focusedId()).toBe("name");
    press(root, "next");
    expect(focusedId()).toBe("email");
  });

  it("leaves the focus where it is as the rows of a list move", async () => {
    const { root } = await mountSource(
      page(
        `Drop, column(for i in at
           input(bind=rows[i].label, auto-focus=true) {key: rows[i].id, id: rows[i].id})`,
        `slot rows : List({id: Text, label: Text}) = [{id: "a", label: ""}, {id: "b", label: ""}]
slot at : List(Int) = [0, 1]
reducer drop on=ui.click(Drop) do=
    rows := rows.slice(1, 2)
    at := [0]
tile Drop = button(text="drop")`,
      ),
    );
    expect(focusedId()).toBe("a");
    find(root, "#other").focus();
    const kept = find(root, "#b");
    click(root, "drop");
    expect(find(root, "#b")).toBe(kept);
    expect(focusedId()).toBe("other");
  });

  it.each([
    "modal",
    "drawer",
    "popover",
  ])("focuses the control in a %s each time it opens", async (surface) => {
    const { root } = await mountSource(
      page(`${surface}(input(auto-focus=true) {id: "in"}, open=shown)`),
    );
    expect(focusedId()).toBeUndefined();
    press(root, "show");
    expect(focusedId()).toBe("in");
    press(root, "show");
    expect(focusedId()).toBeUndefined();
    press(root, "show");
    expect(focusedId()).toBe("in");
  });
});
