// Chromium fires `blur` and `change` at once when a render takes the focused control off the page,
// moves it or draws it again. A headless DOM fires neither.

import { runOnPage } from "@kumikijs/e2e";
import { expect, type Page, test } from "@playwright/test";

/** Opens `source`, and answers the errors the page logs from then on. */
async function open(page: Page, source: string): Promise<string[]> {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
  return errors;
}

test.describe("an inline edit that a reducer on its blur commits", () => {
  const SOURCE = `slot title   : Text = "milk"
slot draft   : Text = ""
slot editing : Bool = false
slot commits : Int  = 0
reducer start on=ui.click(View) do=
    editing := true
    draft   := title
reducer commit on=ui.blur(Edit) do=
    title   := draft
    editing := false
    commits := commits + 1
reducer key on=ui.key(Edit) do=
    if $event.key == "Enter" then { title := draft; editing := false }
    else if $event.key == "Escape" then editing := false
tile View  = button(text=title, id="view")
tile Edit  = input(bind=draft, id="edit", aria-label="Title", auto-focus=true)
tile Other = button(text="Other", id="other")
tile App = column(if editing then Edit else View, Other, text("commits " + commits.show) {id: "commits"})
app InlineEdit
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

  async function edit(page: Page): Promise<string[]> {
    const errors = await open(page, SOURCE);
    await page.locator("#view").click();
    await expect(page.locator("#edit")).toBeFocused();
    await page.keyboard.press("End");
    await page.keyboard.type(" and eggs");
    return errors;
  }

  for (const [key, title] of [
    ["Enter", "milk and eggs"],
    ["Escape", "milk"],
  ] as const) {
    test(`${key} leaves "${title}", and the blur reducer does not run`, async ({ page }) => {
      const errors = await edit(page);
      await page.keyboard.press(key);
      await expect(page.locator("#view")).toHaveText(title);
      await expect(page.locator("#commits")).toHaveText("commits 0");
      expect(errors).toEqual([]);
    });
  }

  test("a click elsewhere commits once", async ({ page }) => {
    const errors = await edit(page);
    await page.locator("#other").click();
    await expect(page.locator("#view")).toHaveText("milk and eggs");
    await expect(page.locator("#commits")).toHaveText("commits 1");
    expect(errors).toEqual([]);
  });
});

test.describe("a field the runtime moves or draws again while the user is in it", () => {
  const SOURCE = `slot order : List(Text) = ["a", "b", "c"]
slot look  : Text       = "Day"
slot boxed : Bool       = false
slot log   : Text       = ""
slot texts : Map(Text, Text) = {"a": "a", "b": "b", "c": "c"}
theme Day   = {colors: {primary: "#123456"}}
theme Night = {colors: {primary: "#abcdef"}}
reducer key on=ui.key(Row) do=
    if $event.key == "ArrowDown" then order := order.reverse
    else if $event.key == "F2" then look := "Night"
    else if $event.key == "F3" then boxed := true
reducer came on=ui.focus(Row) do= log := log + "+" + $el.id
reducer left on=ui.blur(Row)  do= log := log + "-" + $el.id
reducer kept on=ui.change(Row) do= log := log + "=" + $event.value
tile Row in=Text = input(bind=texts[$1], id=$1, aria-label=$1)
tile List = column(for o in order Row(o) {key: o})
tile App = column(if boxed then box(List) else List, text("log " + log) {id: "log"})
app Rows
    caps   = []
    theme  = look
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

  for (const [what, key] of [
    ["a keyed reorder", "ArrowDown"],
    ["a theme switch", "F2"],
    ["another container", "F3"],
  ] as const) {
    test(`${what} runs none of its reducers, and leaving it runs each once`, async ({ page }) => {
      const errors = await open(page, SOURCE);
      await page.locator("#a").click();
      await page.keyboard.press("End");
      await page.keyboard.type("x");
      await page.keyboard.press(key);
      if (key === "ArrowDown") await expect(page.locator("input").last()).toHaveId("a");
      await expect(page.locator("#a")).toBeFocused();
      await expect(page.locator("#log")).toHaveText("log +a");
      await page.locator("#b").click();
      await expect(page.locator("#log")).toHaveText("log +a=ax-a+b");
      expect(errors).toEqual([]);
    });
  }
});

test.describe("a list whose change reducer a render would set off", () => {
  const SOURCE = `slot rows    : Map(Text, Text) = {"a": "", "b": ""}
slot missing : Bool = true
slot count   : Int  = 0
slot changes : Int  = 0
reducer typed on=ui.input(Rows)  do= missing := false
reducer left  on=ui.change(Rows) do= changes := changes + 1
reducer plus  on=ui.click(Plus)  do= count := count + 1
tile Row in=Text = fieldset(input(bind=rows[$1], id=$1, aria-label=$1), when(missing, text("Required")), legend="Row")
tile Rows = column(for id in rows.keys Row(id) {key: id})
tile Plus = button(text="+1", id="plus")
tile App = column(Rows, Plus, text("count " + count.show) {id: "count"}, text("changes " + changes.show) {id: "changes"})
app Rebuilt
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

  // The first key takes the message away, and with it draws the field again.
  for (const typed of ["A", "Ann"]) {
    test(`runs it once the user leaves the field they typed "${typed}" in`, async ({ page }) => {
      const errors = await open(page, SOURCE);
      await page.locator("#a").click();
      await page.keyboard.type(typed);
      await expect(page.locator("#a")).toHaveValue(typed);
      await expect(page.locator("#changes")).toHaveText("changes 0");
      await page.locator("#plus").click();
      await page.locator("#plus").click();
      await expect(page.locator("#count")).toHaveText("count 2");
      await expect(page.locator("#changes")).toHaveText("changes 1");
      expect(errors).toEqual([]);
    });
  }
});

test.describe("a field that is drawn again with something typed in it", () => {
  const app = (defs: string, root: string, caps = "") => `${defs}
tile App = ${root}
app Redrawn
    caps   = [${caps}]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;
  const LOG = `slot log   : Text = ""
tile Log   = text("log " + log) {id: "log"}
tile Other = button(text="Other", id="other")`;

  test("keeps what no slot holds, and tells of it when the user leaves", async ({ page }) => {
    const errors = await open(
      page,
      app(
        `${LOG}
slot title : Text = "milk"
slot boxed : Bool = false
reducer key  on=ui.key(Title) do= if $event.key == "F2" then boxed := true
reducer kept on=ui.change(Title) do=
    title := $event.value
    log   := log + "[" + $event.value + "]"
tile Title = input(value=title, id="title", aria-label="Title")`,
        `column(if boxed then box(Title) else Title, Other, text(title) {id: "shown"}, Log)`,
      ),
    );
    await page.locator("#title").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" and eggs");
    await page.keyboard.press("F2");
    await expect(page.locator("#title")).toHaveValue("milk and eggs");
    await expect(page.locator("#title")).toBeFocused();
    await expect(page.locator("#log")).toHaveText("log");
    await page.locator("#other").click();
    await expect(page.locator("#shown")).toHaveText("milk and eggs");
    await expect(page.locator("#log")).toHaveText("log [milk and eggs]");
    expect(errors).toEqual([]);
  });

  test("tells of nothing the program put in it", async ({ page }) => {
    const errors = await open(
      page,
      app(
        `${LOG}
slot draft : Text = ""
slot count : Int  = 0
reducer key  on=ui.key(Draft) do= if $event.key == "F2" then { count := count + 1; draft := "" }
reducer kept on=ui.change(Draft) do= log := log + "[" + $event.value + "]"
tile Draft = input(bind=draft, id="draft", aria-label="Draft")`,
        `column(fieldset(Draft, when(count > 0, text("added")), legend="New"), Other, Log)`,
      ),
    );
    await page.locator("#draft").click();
    await page.keyboard.type("milk");
    await page.keyboard.press("F2");
    await expect(page.locator("#draft")).toHaveValue("");
    await page.locator("#other").click();
    await expect(page.locator("#other")).toBeFocused();
    await expect(page.locator("#log")).toHaveText("log");
    expect(errors).toEqual([]);
  });

  test("runs its reducers when the same render disables it", async ({ page }) => {
    const errors = await open(
      page,
      app(
        `${LOG}
slot name   : Text = ""
slot saving : Bool = false
reducer key  on=ui.key(Name) do= if $event.key == "F2" then saving := true
reducer kept on=ui.change(Name) do= log := log + "[" + $event.value + "]"
reducer left on=ui.blur(Name) do= log := log + "-"
tile Name = input(bind=name, id="name", aria-label="Name", disabled=saving)`,
        `column(fieldset(Name, when(saving, text("Saving")), legend="Name"), Log)`,
      ),
    );
    await page.locator("#name").click();
    await page.keyboard.type("milk");
    await page.keyboard.press("F2");
    await expect(page.locator("#name")).toBeDisabled();
    await expect(page.locator("#log")).toHaveText("log [milk]-");
    expect(errors).toEqual([]);
  });

  test("tells of it once, though what held it is still playing out", async ({ page }) => {
    const errors = await open(
      page,
      app(
        `${LOG}
slot name : Text = ""
reducer kept on=ui.change(Name) do= log := log + "[" + $event.value + "]"
tile Name  = input(bind=name, id="name", aria-label="Name")
tile Short = card(Name) {transition: "fade", transition-duration: "slow"}`,
        `column(if name.length > 2 then box(Name) else Short, Other, Log)`,
      ),
    );
    await page.locator("#name").click();
    await page.keyboard.type("ann");
    await page.locator("#other").click();
    await expect(page.locator("#log")).toHaveText("log [ann]");
    expect(errors).toEqual([]);
  });

  test("tells of it on Enter, before the form is submitted", async ({ page }) => {
    const errors = await open(
      page,
      app(
        `${LOG}
slot name : Text = ""
reducer kept on=ui.change(Name) do=
    name := $event.value.trim
    log  := log + "[" + $event.value + "]"
reducer sent on=ui.submit(Send) do= log := log + "<" + name + ">"
tile Name = input(bind=name, id="name", aria-label="Name")
tile Send = form(fieldset(Name, when(name.length < 3, text("Too short")), legend="Name"))`,
        "column(Send, Log)",
      ),
    );
    await page.locator("#name").click();
    await page.keyboard.type("ann ");
    await page.keyboard.press("Enter");
    await expect(page.locator("#log")).toHaveText("log [ann ]<ann>");
    expect(errors).toEqual([]);
  });
});

test.describe("an edit a render hides", () => {
  for (const [tile, shown] of [
    ["modal", 'modal(Edit, open=editing, title="Edit")'],
    ["drawer", 'drawer(Edit, open=editing, title="Edit")'],
    ["popover", "popover(Edit, open=editing)"],
    ["details", 'details(Edit, open=editing, summary="Edit")'],
  ] as const) {
    test(`in a ${tile} is not saved by Escape`, async ({ page }) => {
      const errors = await open(
        page,
        `slot title   : Text = "milk"
slot draft   : Text = "milk"
slot editing : Bool = true
slot commits : Int  = 0
reducer commit on=ui.blur(Edit) do=
    title   := draft
    commits := commits + 1
reducer key on=ui.key(Edit) do= if $event.key == "Escape" then editing := false
tile Edit = input(bind=draft, id="edit", aria-label="Title")
tile App = column(${shown}, text(title) {id: "title"}, text("commits " + commits.show) {id: "commits"})
app Hidden
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`,
      );
      await page.locator("#edit").click();
      await page.keyboard.press("End");
      await page.keyboard.type(" and eggs");
      await page.keyboard.press("Escape");
      await expect(page.locator("#edit")).toBeHidden();
      // Two frames, in which a browser takes the focus off what is not shown any more.
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      );
      await expect(page.locator("#title")).toHaveText("milk");
      await expect(page.locator("#commits")).toHaveText("commits 0");
      expect(errors).toEqual([]);
    });
  }
});

test("what is typed in a field a render hides is told once it is shown and left", async ({
  page,
}) => {
  const errors = await open(
    page,
    `slot title : Text = "milk"
slot shown : Bool = true
slot saves : Int  = 0
reducer save on=ui.change(Edit) do=
    title := $event.value
    saves := saves + 1
reducer hide on=ui.key(Edit) do= if $event.key == "Escape" then shown := false
reducer show on=ui.click(Show) do= shown := true
tile Edit = input(value=title, id="edit", aria-label="Title")
tile Show = button(text="show", id="show")
tile App = column(
  box(Edit) {style: {display: if shown then "block" else "none"}},
  Show,
  text(title + " " + saves.show) {id: "title"})
app Kept
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`,
  );
  await page.locator("#edit").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" and eggs");
  await page.keyboard.press("Escape");
  await page.locator("#show").click();
  await expect(page.locator("#title")).toHaveText("milk 0");
  await expect(page.locator("#edit")).toHaveValue("milk and eggs");
  await page.locator("#edit").click();
  await page.keyboard.press("Tab");
  await expect(page.locator("#title")).toHaveText("milk and eggs 1");
  expect(errors).toEqual([]);
});

test("a toast that is dismissed runs `ui.focus` on the field it gives the focus back to", async ({
  page,
}) => {
  const errors = await open(
    page,
    `slot log : Text = ""
reducer came on=ui.focus(Field) do= log := log + "+"
reducer left on=ui.blur(Field)  do= log := log + "-"
reducer key  on=ui.key(Field) do=
    if $event.key == "F2" then emit toast({kind: "error", text: "Saved", duration: None})
tile Field = input(id="field", aria-label="Field")
tile App = column(Field, text("log " + log) {id: "log"})
app Toasted
    caps   = [notification.show]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`,
  );
  await page.locator("#field").click();
  await page.keyboard.press("F2");
  await page.locator("[data-kumiki-toast-dismiss]").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#field")).toBeFocused();
  await expect(page.locator("#log")).toHaveText("log +-+");
  expect(errors).toEqual([]);
});
