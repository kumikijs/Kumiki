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
slot log   : Text       = ""
slot texts : Map(Text, Text) = {"a": "a", "b": "b", "c": "c"}
theme Day   = {colors: {primary: "#123456"}}
theme Night = {colors: {primary: "#abcdef"}}
reducer key on=ui.key(Row) do=
    if $event.key == "ArrowDown" then order := order.reverse
    else if $event.key == "F2" then look := "Night"
reducer came on=ui.focus(Row) do= log := log + "+" + $el.id
reducer left on=ui.blur(Row)  do= log := log + "-" + $el.id
reducer kept on=ui.change(Row) do= log := log + "=" + $event.value
tile Row in=Text = input(bind=texts[$1], id=$1, aria-label=$1)
tile App = column(for o in order Row(o) {key: o}, text("log " + log) {id: "log"})
app Rows
    caps   = []
    theme  = look
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

  for (const [what, key] of [
    ["a keyed reorder", "ArrowDown"],
    ["a theme switch", "F2"],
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
