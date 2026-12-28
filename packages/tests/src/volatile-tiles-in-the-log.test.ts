import type { Episode } from "@kumikijs/runtime";
import { createEpisodeLogger } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished } from "vitest";
import { find, mountApp } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";

const HIDDEN = "[volatile]";

/** Each key of `text` pressed and typed into `field`, then Enter, and the change it settles on. */
function type(field: HTMLElement, text: string): void {
  const press = (key: string, code: string): void => {
    field.dispatchEvent(new KeyboardEvent("keydown", { key, code, bubbles: true }));
  };
  let held = "";
  for (const key of text) {
    press(key, `Key${key.toUpperCase()}`);
    held += key;
    if ("value" in field) field.value = held;
    else field.textContent = held;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  press("Enter", "Enter");
  field.dispatchEvent(new Event("change", { bubbles: true }));
}

/** What the log holds once "qzjq" is typed into `#field` of a page of `Box`, which `tiles` declares. */
async function logOf(tiles: string): Promise<Episode[]> {
  const app = await loadSource(`
type Login = {name: Text, pin: Text}

slot pin   : Text volatile = ""
slot login : Login volatile = {name: "", pin: ""}
slot pins  : List(Text) volatile = [""]
slot name  : Text = ""
slot said  : Text = "-"

reducer first on=ui.input(Box) do= said := ""
reducer key   on=ui.key(Box)   do= if $event.key == "Enter" then said := "sent"
${tiles}
tile Home = page(Box, text("said: " + said))

app P
    caps   = []
    routes = {"/" -> Home}
    init   = []
`);
  const logger = createEpisodeLogger();
  const { root, handle } = mountApp(app, { episodeLogger: logger });
  onTestFinished(() => {
    handle.dispose();
    root.remove();
  });
  const field = find(root, "#field");
  type(field, "qzjq");
  expect(field.outerHTML).not.toContain("olatile");
  expect(root.textContent).toContain("said: sent");
  return logger.list();
}

/** What the reducers of each episode of `log` were told was typed. */
const told = (log: readonly Episode[]) =>
  log
    .filter((ep) => ep.trigger.kind.startsWith("ui."))
    .map((ep) => (ep.trigger.payload as { $event: { key?: string; value?: string } }).$event);

const typed = 'input(id="field"';

describe("a control whose text goes to a volatile slot, or comes from one", () => {
  it.each([
    ["shows the slot", `tile Box = ${typed}, value=pin)`],
    ["is bound to it", `tile Box = ${typed}, bind=pin)`],
    ["shows a field of it", `tile Box = ${typed}, value=login.pin)`],
    ["shows a text made from it", `tile Box = ${typed}, value=pin.trim)`],
    ["is a textarea", 'tile Box = textarea(id="field", value=pin)'],
    ["is an editable", 'tile Box = editable(id="field", bind=pin)'],
    [
      "shows it through a tile's parameter",
      `tile Field in=Login = ${typed}, value=$1.pin)\ntile Box = Field(login)`,
    ],
    ["shows it through a loop", `tile Box = column(for p in pins ${typed}, value=p))`],
    [
      "shows it through a match",
      `tile Box = match Some(pin) with | Some(p) -> ${typed}, value=p) | None -> text("none")`,
    ],
    [
      "shows nothing, and one of its reducers keeps the text",
      `tile Box = ${typed})
reducer typed on=ui.input(Box) do=
    let given = Some($event.value)
    match given with
      | Some(v) -> login.pin := v
      | None    -> said := "nothing"`,
    ],
    [
      "tells its keys to a container around it",
      `tile Box = column(${typed}, bind=pin)) {onKeyDown: key}`,
    ],
    [
      "is a password field in a container that hears its keys",
      `tile Box = column(${typed}, type="password")) {onKeyDown: key}`,
    ],
  ])("leaves neither the text nor a key of it in the log where it %s", async (_, tiles) => {
    const log = await logOf(tiles);
    expect(JSON.stringify(log)).not.toMatch(/[qzj]|Key/);
    const events = told(log);
    expect(events).toContainEqual(expect.objectContaining({ key: HIDDEN, code: HIDDEN }));
    expect(events).toContainEqual(expect.objectContaining({ key: "Enter", code: "Enter" }));
  });
});

describe("a control of an ordinary slot, beside volatile ones", () => {
  it.each([
    ["shows the slot", `tile Box = ${typed}, value=name)`],
    ["is only disabled by one", `tile Box = ${typed}, value=name, disabled=pin == "x")`],
    ["shows a name that hides one", `tile Box = column(for pin in [name] ${typed}, value=pin))`],
    [
      "has a reducer that clears one",
      `tile Box = ${typed}, value=name)
reducer typed on=ui.input(Box) do=
    name := $event.value
    pin := ""`,
    ],
    [
      "shares its tile with one that has a reducer of its own",
      `tile Pin = input(id="pin")
tile Box = column(${typed}, value=name), Pin)
reducer typed on=ui.input(Pin) do= pin := $event.value`,
    ],
    [
      "is told from one by its id",
      `tile Box = ${typed})
reducer typed on=ui.input(Box#pin) do= pin := $event.value`,
    ],
  ])("leaves its keys and text in the log where it %s", async (_, tiles) => {
    const events = told(await logOf(tiles));
    expect(events).toContainEqual(expect.objectContaining({ key: "q", code: "KeyQ" }));
    expect(events).toContainEqual(expect.objectContaining({ value: "qzjq" }));
  });
});
