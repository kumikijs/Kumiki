import { runOnPage } from "@kumikijs/e2e";
import { expect, type Page, test } from "@playwright/test";

type Role = Parameters<Page["getByRole"]>[0];

/** Each kind of control, as its role and as a call that leaves room for one more argument. */
const FIELDS: [kind: string, role: Role, call: string][] = [
  ["input", "textbox", "input(bind=s"],
  ["textarea", "textbox", "textarea(bind=s"],
  ["select", "combobox", "select(bind=s, options=opts()"],
  ["slider", "slider", "slider(bind=n"],
];
const BOXES: typeof FIELDS = [
  ["check", "checkbox", "check(bind=b"],
  ["radio", "radio", 'radio(group="g", value="a"'],
  ["switch", "checkbox", "switch(bind=b"],
];

async function render(page: Page, tiles: string): Promise<void> {
  const source = `slot s : Text = ""
slot n : Float = 0
slot b : Bool = false
fn opts() -> List({label: Text, value: Text}) = [{label: "A", value: "a"}]
tile App = column(${tiles})
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok).toBe(true);
}

// What `--strict-a11y` takes for a control's name (E0706) is a claim about the name a browser
// computes for it, which only a browser can hold it to.
test.describe("the accessible name of a control", () => {
  for (const [kind, role, call] of [...FIELDS, ...BOXES]) {
    test(`is its aria-label: ${kind}`, async ({ page }) => {
      await render(page, `${call}, aria-label="Named")`);
      await expect(page.getByRole(role, { name: "Named", exact: true })).toHaveCount(1);
    });
  }

  for (const [kind, role, call] of FIELDS) {
    test(`is the label that names its id: ${kind}`, async ({ page }) => {
      await render(page, `label(text="Named") {for: "c"}, ${call}, id="c")`);
      await expect(page.getByRole(role, { name: "Named", exact: true })).toHaveCount(1);
    });
  }

  for (const [kind, role, call] of BOXES) {
    test(`is not the label that names its id: ${kind}`, async ({ page }) => {
      await render(page, `label(text="Named") {for: "c"}, ${call}, id="c")`);
      await expect(page.getByRole(role)).toHaveCount(1);
      await expect(page.getByRole(role, { name: "Named" })).toHaveCount(0);
    });
  }

  for (const [kind, role, call] of BOXES.slice(0, 2)) {
    test(`is its own label prop: ${kind}`, async ({ page }) => {
      await render(page, `${call}, label="Named")`);
      await expect(page.getByRole(role, { name: "Named", exact: true })).toHaveCount(1);
    });
  }
});
