// A browser sends each key to the control that has the focus, so a render that leaves it on another
// control sends the rest of what is typed there. A headless DOM types into the element it is told to.

import { runOnPage } from "@kumikijs/e2e";
import { expect, type Page, test } from "@playwright/test";

type Case = {
  readonly what: string;
  readonly program: string;
  /** The label of the control the user goes to, and the keys they press in it. */
  readonly at: string;
  readonly press: readonly string[];
  /** The label of the control that has the focus in the end, or null where none has it. */
  readonly focused: string | null;
  /** What each control named here holds in the end. */
  readonly holds?: Readonly<Record<string, string>>;
};

const SIZES = `type Size = Small | Mid | Large
slot size : Size = Small
tile Sizes = column(
  radio(bind=size, group="size", value=Small, aria-label="small"),
  radio(bind=size, group="size", value=Mid, aria-label="mid"),
  radio(bind=size, group="size", value=Large, aria-label="large"))
`;
const ROWS = `type Item = { id: Text, title: Text }
slot items : List(Item) = [{id: "a", title: "A"}, {id: "b", title: "B"}, {id: "c", title: "C"}]
slot at    : List(Int)  = [0, 1, 2]
`;
const TWO = `slot first : Text = ""
slot last  : Text = ""
reducer typeFirst on=ui.input(First) do= first := $event.value
reducer typeLast  on=ui.input(Last)  do= last  := $event.value
tile First = input(value=first, aria-label="first")
tile Last  = input(value=last, aria-label="last")
`;

const CASES: readonly Case[] = [
  {
    what: "keeps the typing in the second of two fields as a message above the first comes",
    program: `${TWO}tile App = column(when(last != "" & first == "", text("First is missing")), First, Last)`,
    at: "last",
    press: ["h", "i", "!"],
    focused: "last",
    holds: { first: "", last: "hi!" },
  },
  {
    what: "gives none of a password to the field that takes its place",
    program: `${TWO}tile App = column(if first.length < 2 then First else Last)`,
    at: "first",
    press: ["a", "b", "c"],
    focused: null,
    holds: { last: "" },
  },
  {
    what: "gives none of an entry to the field of another entry that takes its place",
    program: `slot form : Map(Text, Text) = {"secret": "", "note": ""}
tile App = column(
  if form["secret"].length < 2
    then input(bind=form["secret"], aria-label="secret")
    else input(bind=form["note"], aria-label="note"))`,
    at: "secret",
    press: ["a", "b", "c"],
    focused: null,
    holds: { note: "" },
  },
  {
    what: "keeps the typing in a row of a list of texts, whose name is what is typed",
    program: `slot names : List(Text) = ["Bo", ""]
reducer rename on=ui.input(Name) do= names := names.map(if $1 == $el.was then $event.value else $1)
tile Name in=Text = input(value=$1, aria-label=if $1.starts-with("B") then "bo" else "new") {was: $1}
tile App = column(for n in names fieldset(Name(n), when(n == "", text("Required"))))`,
    at: "new",
    press: ["A", "n", "n"],
    focused: "new",
    holds: { bo: "Bo", new: "Ann" },
  },
  {
    what: "keeps the typing in a field whose id shows what is typed",
    program: `slot tags : List(Text) = ["red", "sea"]
reducer rename on=ui.input(Tag) do= tags := tags.map(if $1 == $el.was then $event.value else $1)
tile Tag in=Text = input(value=$1, id="tag-" + $1, aria-label=if $1.starts-with("r") then "tag" else "other") {was: $1}
tile App = column(for t in tags Tag(t))`,
    at: "tag",
    press: ["End", "d", "i", "s", "h"],
    focused: "tag",
    holds: { tag: "reddish", other: "sea" },
  },
  {
    what: "goes on through a group of choices that another container comes to hold",
    program: `${SIZES}tile App = column(if size == Small then row(Sizes) else card(Sizes))`,
    at: "small",
    press: ["ArrowDown", "ArrowDown"],
    focused: "large",
  },
  {
    what: "leaves the group as the choice that has it goes",
    program: `${SIZES}slot all : Bool = true
reducer fewer on=ui.key(App) do= if $event.key == "x" then all := false
tile App = column(
  when(all, radio(bind=size, group="size", value=Mid, aria-label="one")),
  radio(bind=size, group="size", value=Large, aria-label="other"))`,
    at: "one",
    press: ["x"],
    focused: null,
  },
  {
    what: "stays in a box with an id that another container comes to hold",
    program: `slot wide : Bool = false
slot times : Int = 0
reducer widen on=ui.change(Wide) do=
    wide  := !wide
    times := times + 1
tile Wide = check(value=wide, aria-label="wide") {id: "wide"}
tile Times = input(value=times.show, aria-label="times")
tile App = column(if wide then row(Wide, text("on")) else column(Wide), Times)`,
    at: "wide",
    press: ["Space", "Space"],
    focused: "wide",
    holds: { times: "2" },
  },
  {
    what: "stays in its row as an earlier one goes, whose number its id takes",
    program: `${ROWS}reducer drop on=ui.key(Title) do= if $event.key == "x" then at := at.filter($1 != 0)
tile Title in=Int = input(value=items[$1].title, aria-label=items[$1].id)
tile App = column(for i in at row(Title(i) {id: "row-" + (at.filter($1 < i).length).show}) {key: items[i].id})`,
    at: "b",
    press: ["x"],
    focused: "b",
  },
];

async function open(page: Page, program: string): Promise<void> {
  const source = `${program}
app FocusStays
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

test.describe("the focus in a render", () => {
  for (const { what, program, at, press, focused, holds = {} } of CASES) {
    test(what, async ({ page }) => {
      await open(page, program);
      await page.getByLabel(at, { exact: true }).focus();
      for (const key of press) await page.keyboard.press(key);
      const active = page.locator(":focus");
      if (focused === null) await expect(active).toHaveCount(0);
      else await expect(active).toHaveAccessibleName(focused);
      for (const [label, value] of Object.entries(holds)) {
        await expect(page.getByLabel(label, { exact: true })).toHaveValue(value);
      }
    });
  }
});
