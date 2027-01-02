import type { AppShape } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { click, fill, leave, mountApp } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

const SOURCE = withApp(`
type Member = {name: Text where nonempty, email: Text where email}
slot draft   : Member           = {name: "", email: ""}
slot title   : Text where nonempty = ""
slot members : List(Member)     = []
slot items   : List(Text)       = []
slot blanks  : List(Member)     = [{name: "", email: ""}]

reducer add on=ui.submit(TitleForm) do=
    items := items.push(title)
    title := ""

reducer join on=ui.submit(MemberForm) do=
    members := members.push(draft)
    draft := {name: "", email: ""}

reducer rename on=ui.click(RenameBtn) do= draft.name := "Ada"
reducer blank  on=ui.click(BlankBtn)  do= blanks := blanks.push(draft)

tile RenameBtn  = button(text="rename")
tile BlankBtn   = button(text="blank")
tile TitleForm  = form(input(bind=title, id="title"), error(field=title), button(text="Add", type="submit"))
tile MemberForm = form(input(bind=draft.name, id="name"), input(bind=draft.email, id="email"),
                       error(field=draft.email), button(text="Join", type="submit"))
tile App = column(TitleForm, MemberForm, RenameBtn, BlankBtn)`);

let errors: string[];

beforeEach(() => {
  errors = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function mounted(): Promise<{ app: AppShape; root: HTMLElement }> {
  const app = await loadSource(SOURCE);
  return { app, root: mountApp(app).root };
}

describe("a slot whose declared default its own type refuses", () => {
  it("is added from and cleared by one submit", async () => {
    const { app, root } = await mounted();

    fill(root, "#title", "milk");
    click(root, "Add");

    expect(app.live?.items).toEqual(["milk"]);
    expect(app.live?.title).toBe("");
    expect(root.querySelector<HTMLInputElement>("#title")?.value).toBe("");
    expect(errors).toEqual([]);
  });

  it("still fails its refinement once cleared: the submit is held, and the message says why", async () => {
    const { app, root } = await mounted();
    fill(root, "#title", "milk");
    click(root, "Add");

    expect(root.textContent).not.toContain("Required");
    click(root, "Add");

    expect(app.live?.items).toEqual(["milk"]);
    expect(root.textContent).toContain("Required");
  });

  it("follows a field emptied by hand", async () => {
    const { app, root } = await mounted();

    fill(root, "#title", "milk");
    fill(root, "#title", "");
    leave(root, "#title");

    expect(app.live?.title).toBe("");
    expect(root.textContent).toContain("Required");
  });
});

describe("a record whose default fails its fields' rules", () => {
  it("is cleared by one submit, every field at once", async () => {
    const { app, root } = await mounted();

    fill(root, "#name", "Ada");
    fill(root, "#email", "ada@example.com");
    click(root, "Join");

    expect(app.live?.members).toEqual([{ name: "Ada", email: "ada@example.com" }]);
    expect(app.live?.draft).toEqual({ name: "", email: "" });
    expect(errors).toEqual([]);
  });

  it("takes a reducer's write of one field while another is still at its default", async () => {
    const { app, root } = await mounted();

    click(root, "rename");

    expect(app.live?.draft).toEqual({ name: "Ada", email: "" });
    expect(errors).toEqual([]);
  });

  it("is named by the field that is not at its default when a write is refused", async () => {
    const { app, root } = await mounted();
    fill(root, "#name", "Ada");

    click(root, "blank");

    expect(app.live?.blanks).toEqual([{ name: "", email: "" }]);
    expect(errors.join()).toContain("(email at [1].email)");
  });
});
