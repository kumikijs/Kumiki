import { type AppShape, createEpisodeLogger, mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installDevPanel } from "../src/dev/panel.ts";
import { buildAndLoad } from "./helpers/build-and-load.ts";
import { reloadHost, setupHost } from "./helpers/dev-host.ts";
import { seed } from "./helpers/files.ts";

const noApp = (): AppShape => ({ slots: {}, caps: [], reducers: [], effects: {}, init: [] });

const install = (panel?: boolean) =>
  installDevPanel({
    logger: createEpisodeLogger(),
    getApp: noApp,
    ...(panel === undefined ? {} : { panel }),
  });

const press = (name: string): void =>
  document.querySelector<HTMLElement>(`#kumiki-dev-panel [aria-label="${name}"]`)?.click();

const open = () => press("Open the Kumiki panel");
const collapse = () => press("Collapse the Kumiki panel");
const hide = () => press("Hide the Kumiki panel in this tab");
const showTab = (tab: string): void =>
  document.querySelector<HTMLElement>(`[data-tab="${tab}"]`)?.click();

/** Which parts of the panel the page shows. */
function shown(): { badge: boolean; panel: boolean } {
  const isShown = (part: string) =>
    document.querySelector<HTMLElement>(`#kumiki-dev-panel ${part}`)?.hidden === false;
  return { badge: isShown(".kdp-badge"), panel: isShown(".kdp-root") };
}

beforeEach(setupHost);

describe("how much of the panel the page shows", () => {
  const BADGE = { badge: true, panel: false };
  const PANEL = { badge: false, panel: true };
  const NOTHING = { badge: false, panel: false };

  it("is its badge in a new tab", () => {
    install();
    expect(shown()).toEqual(BADGE);
  });

  it.each([
    ["opened", [open], PANEL],
    ["collapsed", [open, collapse], BADGE],
    ["hidden", [open, hide], NOTHING],
  ])("is the same after a reload, once it is %s", (_what, presses, expected) => {
    install();
    for (const act of presses) act();
    expect(shown()).toEqual(expected);

    reloadHost();
    install();
    expect(shown()).toEqual(expected);
  });

  it("is the tab it was at, after a reload", () => {
    install();
    open();
    showTab("inspector");
    reloadHost();
    install();
    expect(document.querySelector<HTMLElement>('[data-pane="inspector"]')?.hidden).toBe(false);
  });

  it("is its badge where the page may store nothing", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    try {
      install();
      expect(shown()).toEqual(BADGE);
      open();
      expect(shown()).toEqual(PANEL);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it.each([
    ["hidden", undefined],
    ["left out", false],
  ])("leaves the overlay of errors on the page when it is %s", (_what, panel) => {
    const { showError } = install(panel);
    open();
    hide();
    expect(shown()).toEqual(NOTHING);
    showError("boom", "tile App");
    expect(document.querySelector(".kdp-overlay")?.textContent).toContain("boom");
  });
});

describe("the inspector of a compiled program", () => {
  const PROGRAM = `type Todo = {title: Text}
slot todos : List(Todo) = [{title: "Milk"}]
slot draft : Text = ""
slot said : Text = ""
effect look
    in = Unit
    out = Result(Option(Text), Text)
    cap = storage.read
    map-request = {key: "said"}
reducer ask on=ui.click(Ask) do= emit look()
reducer heard on=look.ok($stored, _) do= said := $stored.get-or("")
tile Ask = button(text="Ask", id="ask")
tile Row in=Todo = card(text($1.title))
tile Home = page(text("All of it"), Ask, for t in todos Row(t), input(id="draft", bind=draft), link(to="/two", id="go", "Two"))
tile Two = page(heading("The second page"))
app Demo
    caps   = [storage.read]
    routes = {"/" -> Home, "/two" -> Two, "/404" -> Home}
    init   = []
`;

  let dispose: () => void = () => {};
  afterEach(() => {
    dispose();
    window.history.replaceState(null, "", "/");
  });

  /** The program on the page, with its panel open at the inspector. */
  async function inspected(): Promise<{ text(): string }> {
    const app = await buildAndLoad(seed(PROGRAM), "app");
    let panel: ReturnType<typeof installDevPanel> | undefined;
    const logger = createEpisodeLogger({ onCommit: (ep) => panel?.push(ep) });
    panel = installDevPanel({ logger, getApp: () => app });
    const root = document.getElementById("app") as HTMLElement;
    ({ dispose } = mount(app, root, { episodeLogger: logger }));
    open();
    showTab("inspector");
    return {
      text: () => document.querySelector('[data-pane="inspector"]')?.textContent ?? "",
    };
  }

  const click = (id: string) => document.getElementById(id)?.click();

  it("has the tiles on the page, by the program's names for them", async () => {
    const inspector = await inspected();
    expect(inspector.text()).toContain(
      [
        "- Home = page",
        '  - text "All of it"',
        '  - Ask = button "Ask"',
        "  - Row = card",
        '    - text "Milk"',
        "  - input",
        '  - link "Two"',
      ].join("\n"),
    );
  });

  it("follows a navigation, which is no episode", async () => {
    const inspector = await inspected();
    click("go");
    await vi.waitFor(() =>
      expect(inspector.text()).toContain('- Two = page\n  - heading "The second page"'),
    );
    expect(inspector.text()).toContain('"path": "/two"');
  });

  it("has what a bound input wrote and what an effect answered", async () => {
    localStorage.setItem("said", JSON.stringify("hello"));
    const inspector = await inspected();
    const draft = document.getElementById("draft") as HTMLInputElement;
    draft.value = "bread";
    draft.dispatchEvent(new Event("input", { bubbles: true }));
    click("ask");
    await vi.waitFor(() => {
      expect(inspector.text()).toContain('"draft": "bread"');
      expect(inspector.text()).toContain('"said": "hello"');
    });
  });
});
