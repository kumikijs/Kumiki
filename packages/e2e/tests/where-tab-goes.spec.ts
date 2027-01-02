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

/** An app of the tiles and reducers of `defs`, on `routes`. */
const appOn = (routes: string, defs: string): string => `${defs}
app A
    caps   = [nav.push, nav.replace]
    routes = {${routes}}
    init   = []
`;

test.describe("after a move that a control of the page makes", () => {
  test("a button that says something else there keeps the user", async ({ page }) => {
    const source = appOn(
      '"/list/:n" -> List, "/404" -> List',
      `slot n : Int = 1
reducer more on=ui.click(More) do= { n := n + 1; emit navigate({path: "/list/" + (n + 1).show}) }
tile More = button(text="Load page " + (n + 1).show)
tile List = page(heading("List"), link("Top", to="/list/1"), text("page " + n.show), More)`,
    );
    await open(page, source, "/list/1");
    const heard = await listen(page);
    await press(page, "button", "Load page 2");
    await expect.poll(heard).toEqual(["List"]);
    expect(await focused(page)).toBe("Load page 3");
  });

  for (const [what, tea, milk] of [
    ["for another thing", 'Buy("Tea")', 'Buy("Milk")'],
    ["in the row of another thing", "for x in teas Buy(x)", "for x in milks Buy(x)"],
  ] as const) {
    test(`a button ${what} does not keep the user`, async ({ page }) => {
      const source = appOn(
        '"/" -> First, "/second" -> Second, "/404" -> First',
        `slot teas  : List(Text) = ["Tea"]
slot milks : List(Text) = ["Milk"]
reducer bought on=ui.click(Buy) do= emit navigate({path: "/second"})
tile Buy in=Text = button(text=$1)
tile First  = page(${tea}, button(text="Last"))
tile Second = page(${milk}, button(text="Last"))`,
      );
      await open(page, source);
      await press(page, "button", "Tea");
      await expect(page.getByRole("button", { name: "Milk" })).toBeVisible();
      await expect.poll(() => focused(page)).not.toBe("Milk");
      expect(await tab(page)).toBe("Milk");
    });
  }

  test("a field that replaces the page as the user types has it read aloud never", async ({
    page,
  }) => {
    const source = appOn(
      '"/" -> Words, "/words/:word" -> Words, "/done" -> Done, "/404" -> Words',
      `slot word : Text = ""
reducer seek on=ui.input(Word) do= { word := $event.value
    emit navigate-replace({path: "/words/" + $event.value}) }
tile Word  = input(value=word, aria-label="Word", id="word")
tile Words = page(heading("Search"), Word, link("Done", to="/done"))
tile Done  = page(heading("All done"))`,
    );
    await open(page, source);
    const heard = await listen(page);
    await page.locator("#word").focus();
    await page.keyboard.type("abc");
    await expect(page).toHaveURL("http://kumiki.local/words/abc");
    expect(await focused(page)).toBe("word");
    await press(page, "link", "Done");
    await expect.poll(heard).toEqual(["All done"]);
  });
});

test.describe("the heading that is read aloud after a move", () => {
  for (const [what, before] of [
    ["the title of a closed drawer", 'drawer(text("x"), title="Menu", open=false)'],
    ["the title of a closed modal", 'modal(text("x"), title="Edit", open=false)'],
    ["a hidden heading", 'heading("Only on a phone") {hidden: true}'],
    ["one in a closed details", 'details(heading("Inside"), summary="More")'],
  ] as const) {
    test(`is not ${what}`, async ({ page }) => {
      const source = appOn(
        '"/" -> Home, "/orders" -> Orders, "/404" -> Home',
        `tile Home   = page(link("Orders", to="/orders"))
tile Orders = page(${before}, heading("Your orders"))`,
      );
      await open(page, source);
      const heard = await listen(page);
      await press(page, "link", "Orders");
      await expect.poll(heard).toEqual(["Your orders"]);
    });
  }

  test("is the parent's where the move is to another one of it", async ({ page }) => {
    const source = appOn(
      '"/team/:id/*" -> Team, "/404" -> About',
      `tile Team
    sub-routes = {"/team/:id" -> About, "/team/:id/members" -> Members}
    = page(link("Two", to="/team/2/members"), link("Members", to=route.path + "/members"),
           heading("Team " + route.path), route-outlet())
tile About   = box(heading("About"), button(text="Write"))
tile Members = box(heading("Members"), button(text="Invite"))`,
    );
    await open(page, source, "/team/1");
    const heard = await listen(page);
    await press(page, "link", "Members");
    await expect.poll(heard).toEqual(["Members"]);
    expect(await tab(page)).toBe("Invite");
    await press(page, "link", "Two");
    await expect.poll(heard).toEqual(["Members", "Team /team/2/members"]);
    expect(await tab(page)).toBe("Two");
  });
});

test.describe("after a move that opens a modal, and the one that closes it", () => {
  const LIST = `heading("Items"), link("Item 1", to="/items/1"), link("Item 2", to="/items/2"),
       link("Item 3", to="/items/3")`;
  const DEFS = `reducer shut on=ui.click(Shut) do= emit navigate({path: "/items"})
tile Shut   = button(text="Close")
tile Detail = modal(text("Detail of " + route.path), Shut, title="Detail", open=true)`;

  for (const [what, source] of [
    [
      "in the outlet of the page",
      appOn(
        '"/items/*" -> Items, "/404" -> Choose',
        `${DEFS}
tile Items
    sub-routes = {"/items" -> Choose, "/items/:id" -> Detail}
    = page(${LIST}, route-outlet()) {title: "Shop"}
tile Choose = box(text("Choose an item"))`,
      ),
    ],
    [
      "on a route of its own",
      appOn(
        '"/items" -> Items, "/items/:id" -> Items, "/404" -> Items',
        `${DEFS}
tile Items = page(${LIST}, when(route.path != "/items", Detail)) {title: "Shop"}`,
      ),
    ],
  ] as const) {
    test(`the user is in it, and then back at its link: ${what}`, async ({ page }) => {
      await open(page, source, "/items");
      const heard = await listen(page);
      await press(page, "link", "Item 2");
      await expect.poll(() => focused(page)).toBe("Close");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect.poll(() => focused(page)).toBe("Item 2");
      expect(await tab(page)).toBe("Item 3");
      // The modal is read by its title as it takes the focus.
      await expect.poll(heard).toHaveLength(1);
      expect(await heard()).not.toContain("Detail");
    });
  }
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
