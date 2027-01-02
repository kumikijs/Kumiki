import type { AppShape } from "@kumikijs/runtime";
import { afterEach, describe, expect, it } from "vitest";
import { click, fill, mountApp } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

type Field = { readonly value: string; readonly error: string };

async function mounted(definitions: string): Promise<{
  app: AppShape;
  root: HTMLElement;
  field: (id: string) => Field;
}> {
  const app = await loadSource(withApp(definitions));
  const { root } = mountApp(app);
  const field = (id: string): Field => ({
    value: root.querySelector<HTMLInputElement>(`#${id}`)?.value ?? "",
    error: root.querySelector(`#${id}-error`)?.textContent ?? "",
  });
  return { app, root, field };
}

afterEach(() => {
  document.body.replaceChildren();
});

/** A `Go` button that runs `body` beside a field for each of `slots`' `email` places. */
const withButton = (slots: string, bind: string, body: string): string => `
${slots}
reducer go on=ui.click(Go) do=
    ${body}
tile Go  = button(text="go")
tile App = column(input(bind=${bind}, id="email"), column(error(field=${bind}, when="always")) {id: "email-error"}, Go)`;

const EMAIL = `slot email : Text where email = ""
slot note : Text = ""`;

const DRAFT = `type Member = {name: Text, email: Text where email}
slot draft : Member = {name: "", email: ""}
slot blank : Member = {name: "", email: ""}`;

const ROWS = `type Row = {name: Text, email: Text}
type Rows = List({name: Text, email: Text where email})
slot rows : Rows = [{name: "", email: ""}, {name: "", email: ""}]
slot at   : Int  = 1`;

describe("a write of what the slot already holds, under a field that shows a refused text", () => {
  it.each([
    ["the slot", EMAIL, "email", `email := ""`],
    ["a record that holds the field", DRAFT, "draft.email", `draft := {name: "", email: ""}`],
    ["another slot's record", DRAFT, "draft.email", `draft := blank`],
    ["the field", DRAFT, "draft.email", `draft.email := ""`],
    ["a copy that names the field", DRAFT, "draft.email", `draft := draft.copy(email = "")`],
    [
      "a copy of a copy that names it",
      DRAFT,
      "draft.email",
      `draft := draft.copy(email = "").copy(name = "Ada")`,
    ],
    [
      "a record that takes over another field",
      DRAFT,
      "draft.email",
      `draft := {name: draft.name, email: ""}`,
    ],
    ["a row's field, by its index", ROWS, "rows[1].email", `rows[at].email := ""`],
    [
      "a row's field, by an index the write changes",
      `type Pair = {at: Int, email: Text where email}
       slot pairs : List(Pair) = [{at: 1, email: ""}, {at: 0, email: ""}]`,
      "pairs[1].email",
      `pairs[pairs[0].at] := {at: 9, email: ""}`,
    ],
  ])("moves the field back: %s", async (_name, slots, bind, body) => {
    const { root, field } = await mounted(withButton(slots, bind, body));
    fill(root, "#email", "foo");
    expect(field("email")).toEqual({ value: "foo", error: "Invalid email format" });

    click(root, "go");

    expect(field("email").value).toBe("");
    fill(root, "#email", "bar");
    expect(field("email")).toEqual({ value: "bar", error: "Invalid email format" });
  });

  it.each([
    ["another slot", EMAIL, "email", `note := "x"`],
    ["what it reads of the slot", EMAIL, "email", `email := email.trim`],
    [
      "what it reads of the slot under a name",
      EMAIL,
      "email",
      `let was = email
    let tidy = was.trim
    email := tidy`,
    ],
    ["a copy that names another field", DRAFT, "draft.email", `draft := draft.copy(name = "Ada")`],
    ["another field", DRAFT, "draft.email", `draft.name := "Ada"`],
    [
      "a record that takes the field over",
      DRAFT,
      "draft.email",
      `draft := {name: "Ada", email: draft.email}`,
    ],
    [
      "a copy of another record that takes the field over",
      DRAFT,
      "draft.email",
      `draft := blank.copy(email = draft.email)`,
    ],
    ["another row", ROWS, "rows[1].email", `rows[0].email := ""`],
    [
      "every row, as a map of them",
      ROWS,
      "rows[1].email",
      `rows := rows.map($1.copy(name = "Ada"))`,
    ],
  ])("leaves it to the user: %s", async (_name, slots, bind, body) => {
    const { root, field } = await mounted(withButton(slots, bind, body));
    fill(root, "#email", "foo");

    click(root, "go");

    expect(field("email")).toEqual({ value: "foo", error: "Invalid email format" });
  });
});

describe("a field a reducer moves back", () => {
  it("is an Int's, which shows a number the slot refused", async () => {
    const { app, root } = await mounted(
      withButton("slot n : Int where between(0, 11) = 0", "n", "n := 0").replace(
        `id="email"`,
        `type="number", id="email"`,
      ),
    );
    fill(root, "#email", "77");

    click(root, "go");

    expect(root.querySelector<HTMLInputElement>("#email")?.value).toBe("0");
    expect(root.querySelector("#email-error")?.textContent).toBe("");
    expect(app.live?.n).toBe(0);
  });

  it("no longer holds its form back", async () => {
    const { app, root } = await mounted(`
slot count : Int where between(0, 9) = 0
slot sent  : Int = 0
reducer clear on=ui.click(Clear) do= count := 0
reducer send  on=ui.submit(Order) do= sent := sent + 1
tile Clear = button(text="clear", type="button")
tile Order = form(input(bind=count, type="number", id="count"), Clear, button(text="send", type="submit"))
tile App   = column(Order)`);
    fill(root, "#count", "77");
    click(root, "send");
    expect(app.live?.sent).toBe(0);

    click(root, "clear");
    click(root, "send");

    expect(app.live?.sent).toBe(1);
  });

  it("is moved by a loop over the rows", async () => {
    const { root, field } = await mounted(
      withButton(ROWS, "rows[1].email", `for i in [0, 1] { rows[i].email := "" }`),
    );
    fill(root, "#email", "foo");

    click(root, "go");

    expect(field("email").value).toBe("");
  });

  it("stays when the batch is refused", async () => {
    const { root, field } = await mounted(
      withButton(
        `${DRAFT}\n${EMAIL}`,
        "email",
        `email := ""\n    draft := {name: "", email: note + "@"}`,
      ),
    );
    fill(root, "#email", "foo");

    click(root, "go");

    expect(field("email")).toEqual({ value: "foo", error: "Invalid email format" });
  });
});
