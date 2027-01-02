// The dialogs over a page, one over the other, and where the focus and the keys go as they come and
// go. A headless DOM has no top layer, and sends no key on.

import { runMultiOnPage, runOnPage } from "@kumikijs/e2e";
import { expect, type Page, test } from "@playwright/test";

const app = (defs: string, body: string, theme = ""): string => `${defs}
tile App = column(${body})
app Dialogs
    caps   = [notification.show]${theme && `\n    theme  = ${theme}`}
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

async function open(page: Page, source: string): Promise<void> {
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

/** The id of what has the focus, in whichever shadow root. */
const focused = (page: Page): Promise<string> =>
  page.evaluate(() => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return active?.id || (active?.tagName ?? "");
  });

/** The ids of the dialogs that are over the page, in the order of the document. */
const overPage = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const roots = [document, document.querySelector("#host")?.shadowRoot];
    return roots.flatMap((root) =>
      [...(root?.querySelectorAll("dialog:modal") ?? [])].map((el) => el.id || "confirm"),
    );
  });

/** Moves the mounted app into a shadow root. */
const intoShadowRoot = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const host = document.createElement("div");
    host.id = "host";
    document.body.prepend(host);
    host.attachShadow({ mode: "open" }).append(...document.querySelectorAll("#root"));
  });

const LOOKS = `slot look : Text = "Light"
theme Light = { colors: { primary: "#112233" } }
theme Dark  = { colors: { primary: "#ddeeff" } }
`;

test.describe("the key press that opens or closes a modal ends there", () => {
  const source = (key: string, first: string): string =>
    app(
      `slot up   : Bool = false
slot dels : Int  = 0
slot word : Text = ""
reducer show on=ui.key(Name) do= up := if $event.key == "${key}" then true else up
reducer hide on=ui.key(Word) do= up := if $event.key == "${key}" then false else up
reducer del  on=ui.click(Del) do= dels := dels + 1
reducer keep on=ui.click(Keep) do= up := false
reducer again on=ui.click(Open) do= up := true
tile Name = input(value="", id="name", aria-label="Name")
tile Open = button(text="open", id="open")
tile Del  = button(text="delete", id="del")
tile Word = input(bind=word, id="word", aria-label="Word")
tile Keep = button(text="keep")
`,
      `Name, Open, modal(${first}, open=up, onClose=keep) {id: "m"}, text("del " + dels.show)`,
    );

  test("where it is the Enter that would press its first button", async ({ page }) => {
    await open(page, source("Enter", "Del"));
    await page.focus("#name");
    await page.keyboard.press("Enter");
    expect(await focused(page)).toBe("del");
    await expect(page.getByText("del 0")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.getByText("del 1")).toBeVisible();
  });

  test("where it is the Escape that would close it", async ({ page }) => {
    await open(page, source("Escape", "Del"));
    await page.focus("#name");
    await page.keyboard.press("Escape");
    expect(await overPage(page)).toEqual(["m"]);
    await page.keyboard.press("Escape");
    expect(await overPage(page)).toEqual([]);
  });

  test("where it is a letter its first field would take", async ({ page }) => {
    await open(page, source("/", "Word"));
    await page.focus("#name");
    await page.keyboard.press("/");
    await page.keyboard.type("a");
    await expect(page.locator("#word")).toHaveValue("a");
  });

  test("where it is the Enter that would press the button it was opened by", async ({ page }) => {
    await open(page, source("Enter", "Word"));
    await page.focus("#open");
    await page.keyboard.press("Enter");
    expect(await focused(page)).toBe("word");
    await page.keyboard.press("Enter");
    expect(await focused(page)).toBe("open");
    expect(await overPage(page)).toEqual([]);
  });
});

test("a modal and a popover written in a modal are over the page with it", async ({ page }) => {
  await open(
    page,
    app(
      `slot up : Bool = false
reducer show on=ui.click(Open) do= up := true
reducer hide on=ui.click(_) do= up := false
tile Open = button(text="open")
tile Menu = column(button(text="more"), popover(text("menu"), open=up, placement="bottom") {id: "pop"})
`,
      `modal(Open, Menu, modal(text("inner"), open=up, onClose=hide) {id: "in"}, open=true) {id: "out"}`,
    ),
  );
  expect(await overPage(page)).toEqual(["out"]);
  await page.getByText("open").click();
  await expect.poll(() => overPage(page)).toEqual(["out", "in"]);
  await page.keyboard.press("Escape");
  await expect.poll(() => overPage(page)).toEqual(["out"]);
  await page.evaluate(() => document.querySelector("#in")?.remove());
  await page.getByText("open").click();
  await expect
    .poll(() => page.evaluate(() => document.querySelector("#pop")?.matches(":popover-open")))
    .toBe(true);
});

test("a modal that a render moves stays over the page, with the user in it", async ({ page }) => {
  await open(
    page,
    app(
      `type Row = {id: Text, name: Text}
slot rows   : List(Row) = [{id: "a", name: "b"}, {id: "b", name: "c"}, {id: "c", name: "d"}]
slot edited : Text = "a"
reducer flip on=ui.key(App) do= if $event.key == "F2" then rows := rows.reverse
reducer shut on=ui.click(Shut) do= edited := ""
tile Shut = button(text="shut")
tile Behind = button(text="behind", id="behind")
`,
      `Behind,
  for r in rows box(
    modal(Shut, input(value=r.name, id="in-" + r.id, aria-label=r.id), open=edited == r.id) {id: r.id}) {key: r.id}`,
    ),
  );
  await page.focus("#in-a");
  await page.keyboard.press("End");
  await page.keyboard.type("x");
  await page.keyboard.press("F2");
  await page.keyboard.type("y");
  await expect(page.locator("#in-a")).toHaveValue("bxy");
  await expect.poll(() => overPage(page)).toEqual(["a"]);
  await page.evaluate(() => document.querySelector<HTMLElement>("#behind")?.focus());
  expect(await focused(page)).toBe("in-a");
});

test.describe("a confirm is over any modal", () => {
  const source = app(
    `${LOOKS}slot up   : Bool = false
slot said : Text = ""
reducer ask  on=ui.click(Ask) do=
    up := true
    emit confirm({title: "Sure?", onYes: yes, onNo: no})
reducer yes  on=ui.click(Yes)  do= said := "yes"
reducer no   on=ui.click(No)   do= said := "no"
reducer hide on=ui.click(Hide) do= up := false
reducer dark on=ui.click(Look) do= look := "Dark"
tile Ask  = button(text="ask", id="ask")
tile Yes  = button(text="told")
tile No   = button(text="told")
tile Hide = button(text="hide", id="hide")
tile Look = button(text="look", id="look")
`,
    `Ask, Look, when(false, row(Yes, No)), modal(Hide, open=up, onClose=hide) {id: "m"}, text("said " + said)`,
    "look",
  );

  test("which opens with it, and gives the focus to what had it", async ({ page }) => {
    await open(page, source);
    await page.click("#ask");
    expect(await overPage(page)).toEqual(["m", "confirm"]);
    await page.getByRole("button", { name: "Yes" }).click();
    await expect(page.getByText("said yes")).toBeVisible();
    expect(await focused(page)).toBe("hide");
    await page.keyboard.press("Escape");
    expect(await focused(page)).toBe("ask");
  });

  test("which is drawn again under it", async ({ page }) => {
    await open(page, source);
    await page.click("#ask");
    await page.evaluate(() => document.querySelector<HTMLElement>("#look")?.click());
    await page.getByRole("button", { name: "No" }).click();
    expect(await focused(page)).toBe("hide");
  });
});

test("a confirm leaves a toast within reach", async ({ page }) => {
  await open(
    page,
    app(
      `slot n : Int = 0
reducer ask on=ui.click(Ask) do=
    emit toast({kind: "error", text: "Not saved"})
    emit confirm({title: "Sure?", onYes: told, onNo: told})
reducer told on=ui.click(Told) do= n := n + 1
tile Ask  = button(text="ask", id="ask")
tile Told = button(text="told")
`,
      `Ask, when(false, Told)`,
    ),
  );
  await page.click("#ask");
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText("Not saved")).toHaveCount(0);
  await page.getByRole("button", { name: "Yes" }).click();
  expect(await focused(page)).toBe("ask");
});

test.describe("two modals", () => {
  const TWO = `${LOOKS}slot first  : Bool = false
slot second : Bool = false
slot word   : Text = ""
reducer show1 on=ui.click(Open1) do= first := true
reducer show2 on=ui.click(Open2) do= second := true
reducer hide1 on=ui.click(Hide1) do= first := false
reducer hide2 on=ui.click(Hide2) do= second := false
reducer both  on=ui.click(Both) do=
    first := false
    second := false
reducer dark  on=ui.key(Word)  do= look := if $event.key == "F2" then "Dark" else look
tile Open1 = button(text="open first", id="open1")
tile Open2 = button(text="open second", id="open2")
tile Hide1 = button(text="hide first", id="hide1")
tile Hide2 = button(text="hide second", id="hide2")
tile Both  = button(text="hide both", id="both")
tile Word  = input(bind=word, id="word", aria-label="Word")
`;
  // The one that opens first is written last.
  const source = app(
    TWO,
    `Open1,
  modal(Hide1, Hide2, Both, Word, open=second, onClose=hide2) {id: "second"},
  modal(Open2, open=first, onClose=hide1) {id: "first"}`,
    "look",
  );

  test.beforeEach(async ({ page }) => {
    await open(page, source);
    await page.click("#open1");
    await page.click("#open2");
  });

  test("give the focus back to what opened them, the lower one closed first", async ({ page }) => {
    await page.click("#hide1");
    expect(await focused(page)).toBe("hide1");
    await page.keyboard.press("Escape");
    expect(await focused(page)).toBe("open1");
  });

  test("give the focus back to what opened them, closed at once", async ({ page }) => {
    await page.click("#both");
    expect(await overPage(page)).toEqual([]);
    expect(await focused(page)).toBe("open1");
  });

  test("stay as they are as both are drawn again, with the user where they are", async ({
    page,
  }) => {
    await page.focus("#word");
    await page.keyboard.type("ab");
    await page.keyboard.press("F2");
    await page.keyboard.type("c");
    await expect(page.locator("#word")).toHaveValue("abc");
    await page.click("#hide2");
    expect(await focused(page)).toBe("open2");
    await page.keyboard.press("Escape");
    expect(await focused(page)).toBe("open1");
  });
});

test("a modal opened as the user leaves a field gives the focus back to it", async ({ page }) => {
  await open(
    page,
    app(
      `slot word : Text = ""
slot up   : Bool = false
reducer left on=ui.blur(Word) do= up := word.is-empty
reducer hide on=ui.click(Hide) do= up := false
tile Word = input(bind=word, id="word", aria-label="Word")
tile Next = button(text="next", id="next")
tile Hide = button(text="hide", id="hide")
`,
      `Word, Next, modal(Hide, open=up, onClose=hide)`,
    ),
  );
  await page.focus("#word");
  await page.keyboard.press("Tab");
  expect(await focused(page)).toBe("hide");
  await page.keyboard.press("Escape");
  expect(await focused(page)).toBe("word");
});

test.describe("a control that asks gets the focus back", () => {
  const source = (body: string): string =>
    app(
      `slot up    : Bool = false
slot asked : Bool = false
reducer show on=ui.click(Show) do= up := true
reducer del  on=ui.click(Del) do=
    up := false
    emit confirm({title: "Delete?", onYes: undo, onNo: undo})
reducer ask  on=ui.click(Ask) do=
    asked := true
    emit confirm({title: "Sure?", onYes: undo, onNo: undo})
reducer undo on=ui.click(Undo) do= asked := false
tile Show = button(text="show", id="show")
tile Del  = button(text="delete", id="del")
tile Ask  = button(text="ask", id="ask")
tile Undo = button(text="undo")
`,
      `when(false, Undo), ${body}`,
    );

  test("where it is drawn again as the confirm closes", async ({ page }) => {
    await open(page, source(`if asked then row(Ask) else column(Ask)`));
    await page.click("#ask");
    await page.getByRole("button", { name: "No" }).click();
    expect(await focused(page)).toBe("ask");
  });

  test("or what opened its modal does, where that closes with the asking", async ({ page }) => {
    await open(page, source(`Show, modal(Del, open=up)`));
    await page.click("#show");
    await page.click("#del");
    await page.getByRole("button", { name: "Yes" }).click();
    expect(await focused(page)).toBe("show");
  });
});

test.describe("a modal in a shadow root", () => {
  const source = app(
    `slot up  : Bool = false
slot alt : Bool = false
reducer show on=ui.click(Show) do= up := true
reducer flip on=ui.click(Flip) do= alt := not alt
reducer hide on=ui.click(Hide) do= up := false
tile Show = button(text="show", id="show")
tile Flip = button(text="flip", id="flip")
tile Hide = button(text="hide", id="hide")
`,
    `if alt then row(Show) else column(Show),
  details(modal(Flip, Hide, open=up, onClose=hide) {id: "m"}, summary="More", open=true) {id: "more"}`,
  );

  test("gives the focus back to a control drawn again since", async ({ page }) => {
    await open(page, source);
    await intoShadowRoot(page);
    await page.click("#show");
    await page.click("#flip");
    await page.keyboard.press("Escape");
    expect(await focused(page)).toBe("show");
  });

  test("gives the focus back to a control of the page around it", async ({ page }) => {
    await open(page, source);
    await intoShadowRoot(page);
    await page.evaluate(() => {
      const button = document.createElement("button");
      button.id = "outside";
      document.body.append(button);
      button.focus();
      document.querySelector("#host")?.shadowRoot?.querySelector<HTMLElement>("#show")?.click();
    });
    expect(await focused(page)).toBe("flip");
    await page.keyboard.press("Escape");
    expect(await focused(page)).toBe("outside");
  });

  test("leaves the page as a <details> around it closes", async ({ page }) => {
    await open(page, source);
    await intoShadowRoot(page);
    await page.click("#show");
    await page.locator("#more").evaluate((el) => el.removeAttribute("open"));
    await expect.poll(() => overPage(page)).toEqual([]);
  });
});

test("what is typed in a modal that a key closes is told once it is open again and left", async ({
  page,
}) => {
  await open(
    page,
    app(
      `slot name : Text = "x"
slot up   : Bool = false
reducer show on=ui.click(Show) do= up := true
reducer hide on=ui.key(Name) do= if $event.key == "F2" then up := false
reducer save on=ui.change(Name) do= name := $event.value
tile Show = button(text="show", id="show")
tile Name = input(value=name, id="name", aria-label="Name")
tile Next = button(text="next", id="next")
`,
      `Show, modal(Name, Next, open=up), text("saved " + name)`,
    ),
  );
  await page.click("#show");
  await page.keyboard.press("End");
  await page.keyboard.type("abc");
  await page.keyboard.press("F2");
  expect(await focused(page)).toBe("show");
  await expect(page.getByText("saved x", { exact: true })).toBeVisible();
  await page.click("#show");
  await expect(page.locator("#name")).toHaveValue("xabc");
  await page.keyboard.press("Tab");
  await expect(page.getByText("saved xabc")).toBeVisible();
});

test("a modal is hidden with what it stands in", async ({ page }) => {
  await open(
    page,
    app(
      `slot off : Bool = false
slot n   : Int  = 0
reducer hide on=ui.click(Hide) do= off := true
reducer back on=ui.click(Back) do= off := false
tile Hide = button(text="hide", id="hide")
tile Back = button(text="back", id="back")
`,
      `Back, box(modal(Hide) {id: "m"}) {style: {visibility: if off then "hidden" else "visible"}}`,
    ),
  );
  expect(await overPage(page)).toEqual(["m"]);
  await page.click("#hide");
  await expect.poll(() => overPage(page)).toEqual([]);
  await page.click("#back");
  await expect.poll(() => overPage(page)).toEqual(["m"]);
  expect(await focused(page)).toBe("hide");
});

test("a modal takes the box a class gives it over its own", async ({ page }) => {
  await open(
    page,
    app(
      `slot wide : Bool = true
reducer flip on=ui.click(Flip) do= wide := not wide
tile Flip = button(text="flip", id="flip")
`,
      `modal(Flip) {id: "m", class: "sheet", w: if wide then "300px" else "", pad: if wide then "md" else ""}`,
    ),
  );
  const modal = page.locator("#m");
  await expect(modal).toHaveCSS("width", "300px");
  await page.click("#flip");
  await expect(modal).toHaveCSS("width", "512px");
  await expect(modal).toHaveCSS("padding-left", "24px");
  await page.addStyleTag({ content: ".sheet { padding: 30px; border: 2px solid red }" });
  await expect(modal).toHaveCSS("padding-left", "30px");
  await expect(modal).toHaveCSS("border-top-width", "2px");
});

test("two apps with a runtime each have a modal and a toast on one page", async ({ page }) => {
  const source = app(
    `slot up : Bool = false
reducer show on=ui.click(Show) do= up := true
reducer fail on=ui.click(Fail) do= emit toast({kind: "error", text: "Not saved"})
reducer hide on=ui.click(Hide) do= up := false
tile Show = button(text="show")
tile Fail = button(text="fail")
tile Hide = button(text="hide")
`,
    `Show, modal(Fail, Hide, open=up, onClose=hide)`,
  );
  await runMultiOnPage(page, [source, source], {
    steps: [{ expect: { noErrors: true } }],
  });
  const at = (i: number, name: string) =>
    page.locator(`#kumiki-root-${i}`).getByRole("button", { name, includeHidden: true });
  await at(0, "show").click();
  await at(0, "fail").click();
  await at(1, "show").evaluate((el: HTMLElement) => el.click());
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText("Not saved")).toHaveCount(0);
  await at(1, "hide").click();
  await at(0, "hide").click();
  await expect.poll(() => page.locator("dialog:modal").count()).toBe(0);
});
