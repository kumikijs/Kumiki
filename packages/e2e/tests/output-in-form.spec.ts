import { runOnPage } from "@kumikijs/e2e";
import { expect, test } from "@playwright/test";

const SOURCE = `slot n : Int = 1
reducer inc on=ui.click(Inc) do= n := n + 1
tile Inc   = button(text="inc", type="button")
tile Clear = button(text="clear", type="reset")
tile App   = form(Inc, Clear, box(text(n.show)) {as: "output"})
app OutputInForm
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

test("a container drawn as an output is no control of the form, whose reset leaves it alone", async ({
  page,
}) => {
  const report = await runOnPage(page, SOURCE, {
    steps: [
      { do: { clickText: "clear" }, expect: { noErrors: true, domIncludes: ["1"] } },
      { do: { clickText: "inc" }, expect: { noErrors: true, domIncludes: ["2"] } },
    ],
  });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);

  const output = page.locator("form output");
  expect(await output.evaluate((el) => (el as HTMLOutputElement).form)).toBe(null);
  expect(
    await page
      .locator("form")
      .evaluate((el) => Array.from((el as HTMLFormElement).elements, String)),
  ).toEqual(["[object HTMLButtonElement]", "[object HTMLButtonElement]"]);
});
