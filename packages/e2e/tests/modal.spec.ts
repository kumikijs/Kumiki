import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

async function open(page: Page, source: string): Promise<void> {
  const report = await runOnPage(page, source, {
    steps: [{ label: "mounted", expect: { noErrors: true } }],
  });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

const live = (page: Page, slot: string): Promise<unknown> =>
  page.evaluate(
    (name) =>
      (window as unknown as { __kumikiApp: { live: Record<string, unknown> } }).__kumikiApp.live[
        name
      ],
    slot,
  );

const focused = (page: Page): Promise<string> =>
  page.evaluate(() => document.activeElement?.id || (document.activeElement?.tagName ?? ""));

/** The role and the name of what a screen reader is told of. */
async function told(page: Page): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send("Accessibility.getFullAXTree");
  return nodes
    .filter((node) => !node.ignored && ["button", "dialog"].includes(node.role?.value))
    .map((node) => `${node.role?.value} ${node.name?.value}`);
}

const app = (defs: string, theme = ""): string => `${defs}
app A
    caps   = [notification.show]${theme}
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

test.describe("a modal", () => {
  test.beforeEach(({ page }) =>
    open(page, readFileSync(feature("146-modal-holds-the-focus"), "utf8")),
  );

  test("keeps Tab and Shift+Tab inside", async ({ page }) => {
    await page.focus("#open-account");
    await page.keyboard.press("Enter");
    for (const key of ["Tab", "Shift+Tab"]) {
      const reached = new Set<string>();
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press(key);
        reached.add(await focused(page));
      }
      expect([...reached].filter((id) => !["BODY", "HTML", "account"].includes(id)).sort()).toEqual(
        ["hide-account", "open-sure"],
      );
    }
  });

  test("keeps the keyboard, the pointer and a screen reader from what is behind", async ({
    page,
  }) => {
    await page.click("#open-account");
    await page.evaluate(() => document.querySelector<HTMLElement>("#behind")?.focus());
    expect(await focused(page)).toBe("open-sure");
    const { x, y, width, height } = (await page.locator("#behind").boundingBox()) ?? {
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    };
    expect(width).toBeGreaterThan(0);
    // The press lands on the backdrop, which asks the modal to close.
    await page.mouse.click(x + width / 2, y + height / 2);
    expect(await live(page, "behind")).toBe(0);
    expect(await told(page)).toContain("button behind");
    await page.click("#open-account");
    expect(await told(page)).toEqual(["dialog Account", "button delete it", "button done"]);
  });

  test("stays open until the program closes it, however often Escape is pressed", async ({
    page,
  }) => {
    await page.click("#open-locked");
    for (let i = 1; i <= 4; i++) {
      await page.keyboard.press("Escape");
      expect(await live(page, "asks")).toBe(i);
      expect(await focused(page)).toBe("unlock");
    }
    await page.evaluate(() => document.querySelector<HTMLDialogElement>("#locked")?.close());
    await expect(page.locator("#locked")).toHaveJSProperty("open", true);
    await page.click("#unlock");
    expect(await focused(page)).toBe("open-locked");
  });
});

test("a modal without a control in it takes the focus itself", async ({ page }) => {
  await open(
    page,
    app(`slot up : Bool = false
reducer show on=ui.click(Show) do= up := true
reducer hide on=ui.click(Hide) do= up := false
tile Show = button(text="show", id="show")
tile Hide = button(text="hide", id="hide", disabled=true)
tile App  = column(Show, modal(text("wait"), Hide, open=up, onClose=hide) {id: "dlg"})`),
  );
  await page.click("#show");
  expect(await focused(page)).toBe("dlg");
  await page.keyboard.press("Escape");
  expect(await focused(page)).toBe("show");
});

test("a toast and a confirm shown over a modal can be answered", async ({ page }) => {
  await open(
    page,
    app(`slot up   : Bool = true
slot gone : Int = 0
reducer hide on=ui.click(Hide) do= up := false
reducer fail on=ui.click(Fail) do= emit toast({kind: "error", text: "Not saved"})
reducer ask  on=ui.click(Ask)  do= emit confirm({title: "Sure?", onYes: drop, onNo: keep})
reducer drop on=ui.click(Drop) do= gone := gone + 1
reducer keep on=ui.click(Keep) do= gone := gone - 1
tile Hide = button(text="hide", id="hide")
tile Fail = button(text="fail", id="fail")
tile Ask  = button(text="ask", id="ask")
tile Drop = button(text="drop")
tile Keep = button(text="keep")
tile App  = column(modal(Fail, Ask, Hide, open=up, onClose=hide), when(false, Drop), when(false, Keep))`),
  );
  await page.click("#fail");
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText("Not saved")).toHaveCount(0);

  await page.click("#ask");
  await page.keyboard.press("Escape");
  expect(await live(page, "gone")).toBe(-1);
  expect(await focused(page)).toBe("ask");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Yes" }).click();
  expect(await live(page, "gone")).toBe(0);
  expect(await live(page, "up")).toBe(true);

  // One shown while the modal is open stays as it closes.
  await page.click("#fail");
  await page.click("#hide");
  await expect(page.locator("body > [data-kumiki-toast-stack]")).toHaveText("Not saved");
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText("Not saved")).toHaveCount(0);
});

test("a modal drawn again keeps the user in the control they are in", async ({ page }) => {
  await open(
    page,
    app(
      `slot look  : Text = "Light"
slot name  : Text = ""
slot heard : List(Text) = []
theme Light = { colors: { primary: "#112233" } }
theme Dark  = { colors: { primary: "#ddeeff" } }
reducer flip  on=ui.key(Name) do= look := if $event.key == "F2" then "Dark" else look
reducer left  on=ui.blur(Name)      do= heard := heard.push("left")
reducer hide  on=ui.click(Hide)     do= name := ""
tile Hide = button(text="hide", id="hide")
tile Name = input(bind=name, id="name", aria={label: "name"})
tile App  = column(modal(Hide, Name, open=true, onClose=hide))`,
      "\n    theme  = look",
    ),
  );
  await page.focus("#name");
  await page.keyboard.type("ab");
  await page.keyboard.press("F2");
  await page.keyboard.type("c");
  expect(await live(page, "name")).toBe("abc");
  expect(await live(page, "heard")).toEqual([]);
});

test("a modal keeps nobody from the page while what it stands in hides it", async ({ page }) => {
  await open(
    page,
    app(`slot n : Int = 0
reducer add  on=ui.click(Add) do= n := n + 1
reducer hide on=ui.click(In)  do= n := 0
tile Add = button(text="add", id="add")
tile In  = button(text="in", id="in")
tile App = column(Add,
  details(modal(In, onClose=hide), summary="More") {id: "more"},
  box(modal(In, onClose=hide)) {class: "wide"})`),
  );
  await page.setViewportSize({ width: 400, height: 600 });
  await page.addStyleTag({ content: "@media (max-width: 500px) { .wide { display: none } }" });
  await page.click("#add");
  expect(await live(page, "n")).toBe(1);

  await page.evaluate(() => document.querySelector("#more")?.setAttribute("open", ""));
  await expect.poll(() => focused(page)).toBe("in");
  await page.evaluate(() => document.querySelector("#more")?.removeAttribute("open"));
  await page.click("#add");
  expect(await live(page, "n")).toBe(2);

  await page.setViewportSize({ width: 600, height: 600 });
  await expect.poll(() => focused(page)).toBe("in");
  await page.keyboard.press("Escape");
  expect(await live(page, "n")).toBe(0);
  await page.setViewportSize({ width: 400, height: 600 });
  await page.click("#add");
  expect(await live(page, "n")).toBe(1);
});
