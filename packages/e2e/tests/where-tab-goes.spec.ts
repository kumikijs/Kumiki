// Where the next Tab goes after a move inside the app. A headless DOM has no order of the keyboard.

import { compile } from "@kumikijs/compiler";
import { nodeRuntimeBundleReader } from "@kumikijs/compiler/node";
import { expect, type Page, test } from "@playwright/test";

const ALONE = '<div id="root"></div>';

/** Opens `program` at `path`, on a server that answers every path with a page that has `body`. */
async function open(page: Page, program: string, path = "/", body = ALONE): Promise<void> {
  const compiled = compile(program, {
    runtimeSpecifier: "",
    bundle: true,
    readRuntimeBundle: nodeRuntimeBundleReader,
  });
  if (compiled.kind !== "ok") throw new Error(compiled.errors.map((e) => e.message).join("\n"));
  await page.route("http://kumiki.local/**", (route) =>
    new URL(route.request().url()).pathname === "/app.js"
      ? route.fulfill({ contentType: "text/javascript", body: compiled.js })
      : route.fulfill({
          contentType: "text/html",
          body: `<!doctype html>${body}<script type="module" src="/app.js"></script>`,
        }),
  );
  await page.goto(`http://kumiki.local${path}`);
  await expect(page.locator("[data-kumiki-tile=page]")).toBeVisible();
}

/** What has the focus, by its text or its id. */
const focused = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const el = document.activeElement;
    return el === document.body ? "the page" : ((el?.textContent || el?.id) ?? "nothing");
  });

async function tab(page: Page): Promise<string> {
  await page.keyboard.press("Tab");
  return focused(page);
}

test.describe("after a jump to a section", () => {
  const SOURCE = `reducer go on=ui.click(Go) do= emit navigate({path: "#main"})
tile Go = button(text="Go")
tile Home = page(
  link("Skip to content", to="#main"),
  link("To the field", to="#field"),
  Go,
  link("Products", to="/"),
  box() {h: 2000},
  box(heading("Content"), button(text="First")) {id: "main"},
  input(aria-label="Name", value="", id="field"),
  button(text="Last"),
  box() {h: 2000})
app A
    caps   = [nav.push]
    routes = {"/" -> Home, "/404" -> Home}
    init   = []
`;
  const scrolled = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

  for (const [how, go] of [
    ["a link", (page: Page) => page.getByRole("link", { name: "Skip to content" }).press("Enter")],
    ["a navigate", (page: Page) => page.getByRole("button", { name: "Go" }).press("Enter")],
  ] as const) {
    test(`by ${how}, the next Tab is in the section`, async ({ page }) => {
      await open(page, SOURCE);
      await go(page);
      expect(await scrolled(page)).toBeGreaterThan(1000);
      const section = page.locator("#main");
      expect(await section.getAttribute("tabindex")).toBeNull();
      expect(await section.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");
      expect(await tab(page)).toBe("First");
      expect(await tab(page)).toBe("field");
    });
  }

  test("by the address it is opened at, the next Tab is in the section", async ({ page }) => {
    await open(page, SOURCE, "/#main");
    await expect.poll(() => scrolled(page)).toBeGreaterThan(1000);
    expect(await tab(page)).toBe("First");
  });

  test("a control that it names has the focus", async ({ page }) => {
    await open(page, SOURCE);
    await page.getByRole("link", { name: "To the field" }).press("Enter");
    expect(await focused(page)).toBe("field");
    expect(await tab(page)).toBe("Last");
  });
});

test.describe("after a move to another page", () => {
  const SOURCE = `slot word : Text = ""
reducer forth on=ui.click(Forth) do= emit navigate({path: "/plain"})
reducer over  on=ui.click(Over)  do= emit navigate-replace({path: "/plain"})
reducer seek  on=ui.input(Word)  do= word := $event.value
    emit navigate({path: "/words/" + $event.value})
reducer pick  on=ui.click(Pick)  do= emit navigate({path: "/titled?sort=name"})
tile Forth = button(text="Forth")
tile Over  = button(text="Over")
tile Pick  = button(text="Pick")
tile Word  = input(value=word, aria-label="Word", id="word")
tile Nav   = row(link("Titled", to="/titled"), link("Plain", to="/plain"), link("Login", to="/login"))
tile Home   = page(Nav, Forth, Over, Word) {title: "Home"}
tile Titled = page(Nav, Pick, heading("Under a title")) {title: "Of its own title"}
tile Plain  = page(Nav, heading("Of its heading"), button(text="Inside")) {title: "Home"}
tile Login  = page(Nav, input(value="", auto-focus=true, id="user", aria-label="User")) {title: "Login"}
tile Words  = page(Nav, Forth, Over, Word) {title: "Words"}
tile Team
    sub-routes = {"/team" -> About, "/team/members" -> Members}
    = page(Nav, link("Members", to="/team/members"), route-outlet()) {title: "Team"}
tile About  = box(heading("About it"), button(text="Write to it"))
tile Members = page(heading("Members of it"), button(text="Invite")) {title: "Members"}
app A
    caps   = [nav.push, nav.replace]
    routes = {"/" -> Home, "/titled" -> Titled, "/plain" -> Plain, "/login" -> Login,
              "/words/:word" -> Words, "/team/*" -> Team, "/404" -> Home}
    init   = []
`;

  /** Hands back what has come into the region that a screen reader reads from, which has it for a moment. */
  async function listen(page: Page): Promise<() => Promise<string[]>> {
    const heard = await page.evaluateHandle(() => {
      const texts: string[] = [];
      const region = document.querySelector("[data-kumiki-toast-stack] [role=status]") as Element;
      new MutationObserver((changes) => {
        for (const { addedNodes } of changes) {
          for (const { textContent } of addedNodes) texts.push(textContent ?? "");
        }
      }).observe(region, { childList: true });
      return texts;
    });
    return () => heard.jsonValue();
  }

  const press = (page: Page, role: "link" | "button", name: string) =>
    page.getByRole(role, { name }).press("Enter");

  test("its title is read aloud, and the next Tab is at the top of it", async ({ page }) => {
    await open(page, SOURCE);
    const heard = await listen(page);
    await press(page, "link", "Plain");
    await expect.poll(heard).toEqual(["Of its heading"]);
    expect(await tab(page)).toBe("Titled");
    await press(page, "link", "Titled");
    await expect.poll(heard).toEqual(["Of its heading", "Of its own title"]);
    expect(await tab(page)).toBe("Titled");
  });

  test("so it is for a navigate, a navigate-replace and Back", async ({ page }) => {
    await open(page, SOURCE);
    const heard = await listen(page);
    await press(page, "button", "Forth");
    await expect.poll(heard).toHaveLength(1);
    expect(await tab(page)).toBe("Titled");
    await tab(page);
    await page.goBack();
    await expect.poll(heard).toHaveLength(2);
    expect(await tab(page)).toBe("Titled");
    await press(page, "button", "Over");
    await expect.poll(heard).toHaveLength(3);
    expect(await tab(page)).toBe("Titled");
  });

  test("a control with auto-focus has the focus", async ({ page }) => {
    await open(page, SOURCE);
    await press(page, "link", "Login");
    await expect.poll(() => focused(page)).toBe("user");
    await page.goBack();
    await page.goForward();
    await expect.poll(() => focused(page)).toBe("user");
  });

  test("the control that the user is in keeps them where it is on both pages", async ({ page }) => {
    await open(page, SOURCE);
    await page.locator("#word").focus();
    await page.keyboard.type("ab");
    await expect(page).toHaveURL("http://kumiki.local/words/ab");
    expect(await page.locator("#word").inputValue()).toBe("ab");
    expect(await focused(page)).toBe("word");
  });

  test("another query of the page is not read aloud, and leaves the user there", async ({
    page,
  }) => {
    await open(page, SOURCE, "/titled");
    const heard = await listen(page);
    await press(page, "button", "Pick");
    await expect(page).toHaveURL("http://kumiki.local/titled?sort=name");
    expect(await focused(page)).toBe("Pick");
    await press(page, "link", "Plain");
    await expect.poll(heard).toEqual(["Home"]);
  });

  test("in a page that stays, the next Tab is at the top of what is new", async ({ page }) => {
    await open(page, SOURCE, "/team");
    const heard = await listen(page);
    await press(page, "link", "Members");
    await expect.poll(heard).toEqual(["Members"]);
    expect(await tab(page)).toBe("Invite");
  });
});

test.describe("in a page of someone else's, where the app moves by itself", () => {
  const BODY = `<a href="/else">Else</a> <input aria-label="Search" id="search"> ${ALONE}`;
  const moving = `reducer onward on=timer(300ms) do= if route.path == "/next" then () else emit navigate({path: "/next"})
tile Home = page(heading("Home"), button(text="Here"))
tile Next = page(heading("Next"), button(text="There"))
app A
    caps   = [nav.push]
    routes = {"/" -> Home, "/next" -> Next, "/404" -> Home}
    init   = []
`;

  test("the user stays where they are in the page", async ({ page }) => {
    await open(page, moving, "/", BODY);
    await page.locator("#search").focus();
    await expect(page.getByRole("button", { name: "There" })).toBeVisible();
    expect(await focused(page)).toBe("search");
  });

  test("one who has done nothing yet begins at the top of the page", async ({ page }) => {
    // What the test itself asks the page counts as something a user has done.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "userActivation", { value: { hasBeenActive: false } });
    });
    await open(page, moving, "/", BODY);
    await expect(page.getByRole("button", { name: "There" })).toBeVisible();
    expect(await tab(page)).toBe("Else");
  });
});
