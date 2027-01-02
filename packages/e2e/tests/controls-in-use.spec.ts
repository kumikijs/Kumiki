// What a control does while a real pointer or caret is in it, which a headless DOM has neither of.

import { runOnPage } from "@kumikijs/e2e";
import { expect, type Page, test } from "@playwright/test";

const app = (defs: string, body: string): string => `${defs}
tile App = column(${body})
app Controls
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

async function open(page: Page, source: string): Promise<void> {
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

test.describe("a slider a timer moves", () => {
  const source = (slider: string): string =>
    app(
      `slot vol : Int = 10
reducer rise on=timer(50ms) do= vol := if vol < 40 then vol + 1 else vol
`,
      `${slider}, text(vol.show) {id: "vol"}`,
    );

  test("follows the slot while it holds the focus", async ({ page }) => {
    await open(page, source(`slider(bind=vol, auto-focus=true, id="s", aria-label="Volume")`));
    await expect(page.locator("#s")).toBeFocused();
    await expect(page.locator("#s")).toHaveValue("40");
  });

  test("stays under the pointer that drags it, and follows the slot once let go", async ({
    page,
  }) => {
    await open(page, source(`slider(value=vol, id="s", aria-label="Volume")`));
    const slider = page.locator("#s");
    const box = await slider.boundingBox();
    if (!box) throw new Error("the slider has no box");
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.7, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.9, y, { steps: 4 });
    await expect(page.locator("#vol")).toHaveText("40");
    expect(Number(await slider.inputValue())).toBeGreaterThan(80);
    // Off the slider: the pointer comes up over another element.
    await page.mouse.move(box.x + box.width * 0.9, y + 200);
    await page.mouse.up();
    await expect(slider).toHaveValue("40");
  });
});

test("a field in an editable region of the page follows its disabled and required", async ({
  page,
}) => {
  await open(
    page,
    app(
      `slot off : Bool = false
reducer turnOff on=ui.click(Off) do= off := true
tile Off = button(text="Off")
`,
      `Off, input(value="", disabled=off, required=off, id="field", aria-label="Field")`,
    ),
  );
  await page.evaluate(() => {
    document.body.contentEditable = "true";
  });
  await page.getByText("Off").click();
  await expect(page.locator("#field")).toHaveJSProperty("disabled", true);
  await expect(page.locator("#field")).toHaveJSProperty("required", true);
});

test.describe("what a browser cannot read yet of a number or a date held as a `Text`", () => {
  const source = (attrs: string): string =>
    app(
      `slot held : Text = ""
reducer take on=ui.input(Field) do= held := $event.value
reducer clear on=ui.click(Clear) do= held := ""
tile Field = input(${attrs}, id="f", aria-label="Field")
tile Clear = button(text="Clear")
`,
      `Field, Clear, text("held " + held)`,
    );

  for (const given of ["bind=held", "value=held"]) {
    test(`is left to be typed on, with ${given}`, async ({ page }) => {
      await open(page, source(`${given}, type="number"`));
      const field = page.locator("#f");
      await field.pressSequentially("12");
      await expect(page.getByText("held 12", { exact: true })).toBeVisible();

      await field.press("ControlOrMeta+a");
      await field.pressSequentially("-3");
      await expect(page.getByText("held -3", { exact: true })).toBeVisible();
      await field.press("ControlOrMeta+a");
      await field.pressSequentially("1e3");
      await expect(page.getByText("held 1e3", { exact: true })).toBeVisible();
      await expect(field).toHaveValue("1e3");

      await page.getByRole("button", { name: "Clear" }).click();
      await expect(field).toHaveValue("");
    });

    test(`keeps the parts of a date beside the one cleared, with ${given}`, async ({ page }) => {
      await open(page, source(`${given}, type="date"`));
      const field = page.locator("#f");
      await field.click({ position: { x: 8, y: 8 } });
      await page.keyboard.type("03042026");
      await expect(page.getByText("held 2026-03-04", { exact: true })).toBeVisible();

      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("Backspace");
      await expect(page.getByText("held", { exact: true })).toBeVisible();
      await page.keyboard.type("05");
      await expect(field).toHaveValue("2026-03-05");
      await expect(page.getByText("held 2026-03-05", { exact: true })).toBeVisible();
    });
  }
});

test.describe("what a reducer does not take up of a one-way value", () => {
  const digits = app(
    `slot code : Text = "1234"
reducer typed on=ui.input(Code) do=
    if Int.parse($event.value).is-some then code := $event.value
tile Code = input(value=code, id="code", aria-label="Code")
`,
    `Code, text("code " + code)`,
  );

  test("leaves the caret in the field where it was", async ({ page }) => {
    await open(page, digits);
    const code = page.locator("#code");
    await code.focus();
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.type("x");
    await expect(code).toHaveValue("1234");
    // Taken up, so what is typed next goes where the refused letter would have.
    await page.keyboard.type("5y6");
    await expect(code).toHaveValue("156234");
    await expect(page.getByText("code 156234")).toBeVisible();
  });

  test("leaves the caret in an editable region where it was", async ({ page }) => {
    await open(
      page,
      app(
        `slot name : Text = "abcd"
reducer typed on=ui.input(Name) do=
    if not $event.value.contains("x") then name := $event.value
tile Name = editable(text=name, id="name", aria-label="Name")
`,
        `Name, text("name " + name)`,
      ),
    );
    await page.locator("#name").focus();
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.type("x1x2");
    await expect(page.locator("#name")).toHaveText("a12bcd");
    await expect(page.getByText("name a12bcd")).toBeVisible();
  });

  test("is left alone in a number or a date until it is typed to its end", async ({ page }) => {
    await open(
      page,
      app(
        `slot price : Float = 1.0
slot day   : Text  = "2026-03-04"
reducer priced on=ui.input(Price) do= match Float.parse($event.value) with
    | Some(f) -> price := f
    | None    -> ()
reducer dated on=ui.change(Day) do=
    if $event.value.starts-with("202") then day := $event.value
tile Price = input(type="number", step="any", value=price.show, id="price", aria-label="Price")
tile Day   = input(type="date", value=day, id="day", aria-label="Day")
`,
        `Price, Day, text("price " + price.show + " on " + day)`,
      ),
    );
    await page.locator("#price").focus();
    await page.keyboard.press("End");
    await page.keyboard.type(".05");
    await expect(page.locator("#price")).toHaveValue("1.05");
    await page.keyboard.press("Tab");
    await page.keyboard.type("05062027");
    await expect(page.getByText("price 1.05 on 2027-05-06")).toBeVisible();
    // Out of the year and into it again, to type another.
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.type("1999");
    await expect(page.locator("#day")).toHaveValue("1999-05-06");
    await page.locator("#price").focus();
    await expect(page.locator("#day")).toHaveValue("2027-05-06");
  });

  test("is gone from a field once an input method has composed it, and not before", async ({
    page,
  }) => {
    await open(page, digits);
    const code = page.locator("#code");
    await code.focus();
    await page.keyboard.press("End");
    const ime = await page.context().newCDPSession(page);
    await ime.send("Input.imeSetComposition", { text: "に", selectionStart: 1, selectionEnd: 1 });
    await expect(code).toHaveValue("1234に");
    await ime.send("Input.insertText", { text: "日" });
    await expect(code).toHaveValue("1234");
  });

  test("does not go out with a render that moves the control it is typed in", async ({ page }) => {
    await open(
      page,
      app(
        `type Row = {id: Text, name: Text}
slot rows : List(Row) = [{id: "a", name: "milk"}, {id: "b", name: "eggs"}]
reducer turned on=ui.key(App) do= if $event.key == "F2" then rows := rows.reverse
tile Rows = column(
        for r in rows row(
            input(value=r.name, id="in-" + r.id, aria-label="In " + r.id),
            textarea(value=r.name, id="area-" + r.id, aria-label="Area " + r.id),
            editable(text=r.name, id="edit-" + r.id, aria-label="Edit " + r.id)) {key: r.id})
`,
        `Rows`,
      ),
    );
    for (const id of ["in-a", "area-a", "edit-a"]) {
      const field = page.locator(`#${id}`);
      await field.focus();
      await page.keyboard.press("End");
      await page.keyboard.type("!");
      // Away from its place and back, so that both of the rows are moved.
      await page.keyboard.press("F2");
      await page.keyboard.press("F2");
      await expect(field).toBeFocused();
      const shown = (): Promise<string> =>
        field.evaluate((el) => (el as HTMLInputElement).value ?? el.textContent);
      expect(await shown(), id).toBe("milk!");
      await field.blur();
      expect(await shown(), id).toBe("milk");
    }
  });

  test("leaves the caret of a `textarea` whose lines end as Windows ends them", async ({
    page,
  }) => {
    await open(
      page,
      app(
        `slot note : Text = "a"
reducer typed on=ui.input(Note) do= note := "one\\r\\ntwo\\r\\nthree"
tile Note = textarea(value=note, id="note", aria-label="Note")
`,
        `Note`,
      ),
    );
    const note = page.locator("#note");
    await note.focus();
    await page.keyboard.press("End");
    await page.keyboard.type("b");
    await expect(note).toHaveValue("one\ntwo\nthree");
    for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
    await page.keyboard.type("x");
    await expect(note).toHaveJSProperty("selectionStart", "one\ntwo\n".length);
  });

  test("leaves selected in an `editable` what the user selected", async ({ page }) => {
    await open(
      page,
      app(
        `slot n : Int = 1
reducer more on=ui.key(Note) do= if $event.key == "F2" then n := n + 1
tile Note = editable(text="tick " + n.show, id="note", aria-label="Note")
`,
        `Note`,
      ),
    );
    const note = page.locator("#note");
    await note.focus();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("F2");
    await expect(note).toHaveText("tick 2");
    await page.keyboard.type("z");
    await expect(note).toHaveText("z");
  });

  test("leaves the caret of an `editable`, also in a shadow tree", async ({ page }) => {
    await open(
      page,
      app(
        `slot code : Text = "1234"
reducer typed on=ui.input(Code) do=
    if Int.parse($event.value).is-some then code := $event.value
tile Code = editable(text=code, id="code", aria-label="Code")
`,
        `Code`,
      ),
    );
    await page.evaluate(() => {
      const host = document.createElement("div");
      document.body.append(host);
      host.attachShadow({ mode: "open" }).append(...document.querySelectorAll("#root"));
    });
    const code = page.locator("#code");
    await code.focus();
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.type("x5y6");
    await expect(code).toHaveText("156234");
  });
});
