// When the page says why a field is refused, and whom it tells: what a browser sends as its user
// moves between fields, and the description it computes for one.

import { runOnPage } from "@kumikijs/e2e";
import { expect, type Page, test } from "@playwright/test";

const SOURCE = `type Plan = Free | Paid

slot mail  : Text where email = ""
slot nick  : Text where nonempty = ""
slot seats : Int where positive = 0
slot sent  : Int = 0

reducer send on=ui.submit(Signup) do= sent := sent + 1

tile Signup = form(
    input(bind=nick, aria-label="Nick"), error(field=nick, id="nick-error"),
    input(bind=mail, aria-label="Mail"), error(field=mail, id="mail-error"),
    select(bind=seats, aria-label="Seats", options=[{label: "None", value: 0}, {label: "One", value: 1}]),
    error(field=seats, id="seats-error"),
    button(text="Send", type="submit"))
tile App = column(Signup, text("sent " + sent.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;

const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const seats = (page: Page) => page.getByRole("combobox", { name: "Seats" });
const reasons = (page: Page) => page.locator("[data-kumiki-tile='error']").allTextContents();
const expectReasons = (page: Page, expected: string[]) =>
  expect.poll(() => reasons(page)).toEqual(expected);

test.beforeEach(async ({ page }) => {
  const report = await runOnPage(page, SOURCE, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok).toBe(true);
});

test("a field says why it is refused once its user has typed in it and left", async ({ page }) => {
  const mail = field(page, "Mail");
  await field(page, "Nick").focus();
  await page.keyboard.press("Tab");
  await expectReasons(page, ["", "", ""]);
  await page.keyboard.type("ada@");
  await expectReasons(page, ["", "", ""]);
  await expect(mail).not.toHaveAttribute("aria-invalid");
  await expect(mail).toHaveAccessibleDescription("");

  await page.keyboard.press("Tab");
  await expectReasons(page, ["", "Invalid email format", ""]);
  await expect(seats(page)).toBeFocused();
  await expect(mail).toHaveAttribute("aria-invalid", "true");
  await expect(mail).toHaveAccessibleDescription("Invalid email format");

  await mail.fill("ada@example.com");
  await expectReasons(page, ["", "", ""]);
  await expect(mail).not.toHaveAttribute("aria-invalid");
  await expect(mail).toHaveAccessibleDescription("");
});

test("a submit that is held says why of every field, and goes to the first", async ({ page }) => {
  const nick = field(page, "Nick");
  await page.getByRole("button", { name: "Send" }).click();
  await expectReasons(page, ["Required", "Invalid email format", "Must be positive"]);
  await expect(nick).toBeFocused();
  await expect(nick).toHaveAccessibleDescription("Required");

  await page.keyboard.type("Ada");
  await page.keyboard.press("Enter");
  await expectReasons(page, ["", "Invalid email format", "Must be positive"]);
  await expect(field(page, "Mail")).toBeFocused();
});

test("the press that leaves a refused field still reaches the button", async ({ page }) => {
  await field(page, "Nick").fill("Ada");
  await field(page, "Mail").pressSequentially("ada@");
  const send = page.getByRole("button", { name: "Send" });
  const at = await send.boundingBox();
  if (!at) throw new Error("the button is not on the page");
  await page.mouse.move(at.x + at.width / 2, at.y + 2);
  await page.mouse.down();
  await expect(field(page, "Mail")).not.toBeFocused();
  // The reason of the field above would move the button from under the pointer.
  expect(await reasons(page)).toEqual(["", "", ""]);
  expect(await send.boundingBox()).toEqual(at);
  await page.mouse.up();
  await expectReasons(page, ["", "Invalid email format", "Must be positive"]);
  await expect(field(page, "Mail")).toBeFocused();
});

test("a field left by the keyboard says why after a press that ended in a list", async ({
  page,
}) => {
  await seats(page).hover();
  await page.mouse.down();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+Tab");
  await expect(field(page, "Mail")).toBeFocused();
  await page.keyboard.type("ada@");
  await page.keyboard.press("Tab");
  await expectReasons(page, ["", "Invalid email format", ""]);
});

test("a choice from a list says why it is refused", async ({ page }) => {
  await seats(page).selectOption("One");
  await expectReasons(page, ["", "", ""]);
  await seats(page).selectOption("None");
  await expectReasons(page, ["", "", "Must be positive"]);
  await expect(seats(page)).toHaveAccessibleDescription("Must be positive");
});

test("a form the browser holds back says why of its fields beside what the browser says", async ({
  page,
}) => {
  const program = SOURCE.replace("bind=nick,", "bind=nick, required=true,");
  await runOnPage(page, program, { steps: [{ expect: { noErrors: true } }] });
  await page.getByRole("button", { name: "Send" }).click();
  await expectReasons(page, ["Required", "Invalid email format", "Must be positive"]);
  await expect(field(page, "Nick")).toBeFocused();
  await expect(page.getByText("sent 0")).toBeVisible();
});

test("a form that is sent says nothing", async ({ page }) => {
  await field(page, "Nick").fill("Ada");
  await field(page, "Mail").fill("ada@example.com");
  await seats(page).selectOption("One");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("sent 1")).toBeVisible();
  await expectReasons(page, ["", "", ""]);
});
