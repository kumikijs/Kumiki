import {
  createEpisodeLogger,
  defineKumikiElement,
  hydrate,
  mount,
  renderToString,
} from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished } from "vitest";
import {
  button,
  click,
  find,
  freshRoot,
  mountSource,
  resizeWindow,
  served,
  tick,
} from "./helpers/dom.ts";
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

  it("focuses the control of a tile that stops being hidden", async () => {
    const { root } = await mountSource(
      page(`box(input(auto-focus=true) {id: "it"}) {hidden: not shown}`),
    );
    expect(focusedId()).toBeUndefined();
    press(root, "show");
    expect(focusedId()).toBe("it");
  });

  it("leaves the focus where it is once a wider window has shown the control", async () => {
    resizeWindow(400);
    const { root } = await mountSource(
      page(`box(input(auto-focus=true) {id: "it"}) {hidden: {base: true, md: false}}`),
    );
    resizeWindow(800);
    find(root, "#other").focus();
    click(root, "bump");
    expect(focusedId()).toBe("other");
  });

  it.each([
    ["with another bind", "input(bind=name, ", "input(bind=email, "],
    ...["input", "check", "switch", "radio"].map((kind) => [
      `with another id alone, as a ${kind}`,
      `${kind}(`,
      `${kind}(`,
    ]),
  ])("focuses the control of each step that takes the one before's place %s", async (_, first, then) => {
    const { root } = await mountSource(
      page(`if step == 1
         then ${first}auto-focus=true) {id: "first"}
         else ${then}auto-focus=true) {id: "then"}`),
    );
    expect(focusedId()).toBe("first");
    press(root, "next");
    expect(focusedId()).toBe("then");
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

  /** What a pass changes beside the control and a field the user is typing in, or around both. */
  it.each<[string, string, "keeps" | "rebuilds"]>([
    [
      "a hint comes after it",
      `column(input(bind=name, auto-focus=true) {id: "it"}, input(bind=email) {id: "email"},
         when(email != "", text("hint")))`,
      "keeps",
    ],
    [
      "an error comes before it, which has neither a bind nor an id",
      `column(when(email != "", text("error")), input(value=name, auto-focus=true),
         input(bind=email) {id: "email"})`,
      "keeps",
    ],
    [
      "its container turns into another",
      `if email == ""
       then row(input(bind=name, auto-focus=true) {id: "it"}, input(bind=email) {id: "email"})
       else card(input(bind=name, auto-focus=true) {id: "it"}, input(bind=email) {id: "email"})`,
      "rebuilds",
    ],
    [
      "the container of a list of fields turns into another",
      `if email == "" then row(Rows, input(bind=email) {id: "email"})
       else card(Rows, input(bind=email) {id: "email"})`,
      "rebuilds",
    ],
  ])("leaves the focus in the field typed in when %s", async (_, body, pass) => {
    const { root } = await mountSource(
      page(
        body,
        `slot rows : List(Text) = ["a", "b"]
tile Rows = column(for i in [0, 1] input(bind=rows[i], auto-focus=true))`,
      ),
    );
    const email = find<HTMLInputElement>(root, "#email");
    email.focus();
    email.value = "a";
    email.dispatchEvent(new Event("input", { bubbles: true }));
    expect(find(root, "#email") === email ? "keeps" : "rebuilds").toBe(pass);
    expect(focusedId()).toBe("email");
  });

  it("focuses the field of the row an edit moves to", async () => {
    const { root } = await mountSource(
      page(
        `column(for r in rows row(Edit(r), if editing == r
           then input(bind=draft, auto-focus=true, aria-label=r)
           else text(r)))`,
        `slot rows : List(Text) = ["a", "b"]
slot editing : Text = ""
slot draft : Text = ""
reducer edit on=ui.click(Edit) do= editing := $el.text
tile Edit in=Text = button(text=$1)`,
      ),
    );
    const editing = (): string | null | undefined =>
      document.activeElement?.getAttribute("aria-label");
    press(root, "a");
    expect(editing()).toBe("a");
    press(root, "b");
    expect(editing()).toBe("b");
  });

  it("focuses the control of a page of the same shape the route changes to", async () => {
    const { root } = await mountSource(`slot q : Text = ""
tile Field = input(value=q, auto-focus=true)
tile Home = column(link("Sign up", to="/signup"), Field)
tile Signup = column(link("Sign up", to="/signup"), Field)
app A
    caps   = []
    routes = {"/" -> Home, "/signup" -> Signup, "/404" -> Home}
    init   = []
`);
    const link = find(root, "a");
    link.focus();
    link.click();
    await tick(0);
    expect(document.activeElement?.tagName).toBe("INPUT");
  });

  it("goes to the modal a tile.mount reducer opens over the page's own control", async () => {
    const { root } = await mountSource(
      page(
        `input(auto-focus=true) {id: "page"}, Ask`,
        `slot asking : Bool = false
reducer ask on=tile.mount(Ask) do= asking := true
tile Ask = modal(input(auto-focus=true) {id: "asked"}, open=asking)`,
      ),
    );
    expect(focusedId()).toBe("asked");
    expect(root.contains(document.activeElement)).toBe(true);
  });

  it("stays with a control its own ui.focus reducer has rebuilt", async () => {
    const { root } = await mountSource(
      page(
        `modal(if seen then row(First, text("hint")) else column(First), open=true),
           input(auto-focus=true) {id: "second"}`,
        `slot seen : Bool = false
reducer onFirst on=ui.focus(First) do= seen := true
tile First = input(auto-focus=true) {id: "first"}`,
      ),
    );
    expect(root.textContent).toContain("hint");
    expect(focusedId()).toBe("first");
  });

  it("goes to the control a ui.blur reducer rebuilds as the focus leaves for it", async () => {
    const { root } = await mountSource(
      page(
        `Field, if left then row(text("left"), Late) else column(Late)`,
        `slot left : Bool = false
reducer onLeave on=ui.blur(Field) do= left := true
reducer send on=ui.key(Field) do= shown := true
tile Late = when(shown, input(auto-focus=true) {id: "late"})
tile Field = input() {id: "field"}`,
      ),
    );
    const field = find(root, "#field");
    field.focus();
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(root.textContent).toContain("left");
    expect(focusedId()).toBe("late");
  });

  it("goes to the first in the document of the controls a modal holds as it opens", async () => {
    const { root } = await mountSource(
      page(
        `modal(if shown then input(auto-focus=true) {id: "new"} else text("closed"),
           input(auto-focus=true) {id: "old"}, open=shown)`,
      ),
    );
    press(root, "show");
    expect(focusedId()).toBe("new");
  });

  it("opens an episode for the ui.focus reducer it runs", async () => {
    const app = await loadSource(
      page(
        `when(shown, Late)`,
        `slot seen : Int = 0
reducer onLate on=ui.focus(Late) do= seen := seen + 1
tile Late = input(auto-focus=true) {id: "late"}`,
      ),
    );
    const root = freshRoot();
    const handle = mount(app, root, { episodeLogger: createEpisodeLogger() });
    onTestFinished(() => {
      handle.dispose();
      root.remove();
    });
    press(root, "show");
    const reducers = handle
      .episodes()
      .map(({ trigger, steps }) => [
        trigger.kind,
        ...steps.flatMap((step) => (step.kind === "reducer" ? [step.name] : [])),
      ]);
    expect(reducers).toEqual([
      ["ui.click", "show"],
      ["ui.focus", "onLate"],
    ]);
  });
});

describe("auto-focus of an app the page shows in its own way", () => {
  const twoFields = withApp(
    `tile App = column(input(auto-focus=true) {id: "first"}, input(auto-focus=true) {id: "second"})`,
  );
  const dialog = withApp(`slot open : Bool = false
reducer show on=ui.click(Show) do= open := true
tile Show = button(text="show")
tile App = column(Show, modal(input(auto-focus=true), open=open))`);

  /** Mounts `src` in as many places as it is asked for, each torn down with the test. */
  async function mountedIn(src: string, places: number): Promise<HTMLElement[]> {
    const app = await loadSource(src);
    return Array.from({ length: places }, () => {
      const root = freshRoot();
      const handle = mount(app, root);
      onTestFinished(() => {
        handle.dispose();
        root.remove();
      });
      return root;
    });
  }

  it("focuses the first of two controls in a shadow root", async () => {
    defineKumikiElement("auto-focus-shadow", await loadSource(twoFields), { shadow: true });
    const host = freshRoot().appendChild(document.createElement("auto-focus-shadow"));
    onTestFinished(() => host.remove());
    expect(host.shadowRoot?.activeElement?.id).toBe("first");
  });

  it("focuses the control in each place the app is mounted, as it is mounted there", async () => {
    const [first, second] = await mountedIn(withApp("tile App = input(auto-focus=true)"), 2);
    expect(first?.contains(document.activeElement)).toBe(false);
    expect(second?.contains(document.activeElement)).toBe(true);
  });

  it.each([0, 1])("stays in the place the user is in, of two (%i)", async (at) => {
    const root = (await mountedIn(dialog, 2))[at] as HTMLElement;
    button(root, "show").focus();
    click(root, "show");
    expect(document.activeElement?.tagName).toBe("INPUT");
    expect(root.contains(document.activeElement)).toBe(true);
  });

  /** Serves `src`, puts the focus on what `on` finds in the page, and hydrates it. */
  async function hydratedWithFocusOn(src: string, on: (root: HTMLElement) => HTMLElement | null) {
    const rendered = await renderToString(await loadSource(src));
    const root = freshRoot();
    root.innerHTML = rendered.html;
    on(root)?.focus();
    const handle = hydrate(await loadSource(src), root, rendered);
    onTestFinished(() => {
      handle.dispose();
      root.remove();
    });
    return root;
  }

  it("gives way to a field of the served page the user is already in", async () => {
    await hydratedWithFocusOn(twoFields, (root) => find(root, "#second"));
    expect(focusedId()).toBe("second");
  });

  it("gives way to a field beside the served page the user is already in", async () => {
    const beside = document.body.appendChild(document.createElement("input"));
    onTestFinished(() => beside.remove());
    await hydratedWithFocusOn(twoFields, () => beside);
    expect(document.activeElement).toBe(beside);
  });

  it("is taken as a served page hydrates when nothing on it has the focus", async () => {
    (document.activeElement as HTMLElement | null)?.blur();
    await hydratedWithFocusOn(twoFields, () => null);
    expect(focusedId()).toBe("first");
  });
});
