import { smokeSource } from "@kumikijs/cli";
import { check, lex, parse, STANDARD_CAPABILITIES } from "@kumikijs/compiler";
import { regression } from "@kumikijs/examples";
import type { CapabilityProvider } from "@kumikijs/runtime";
import { hydrate, renderToString, routing } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { find, freshRoot, mountApp, mountSource, press, textOf, tick } from "./helpers/dom.ts";
import { loadApp, loadSource } from "./helpers/load.ts";

const FAILS = "out=Result(Unit, {message: Text})";

/** An app of two pages whose `Go` button emits `call`, and which shows what came of it. */
const program = (cap: string, effect: string, call: string, init = ""): string => `
slot seen : Text = "-"
effect act cap=${cap} ${effect}
reducer pressed on=ui.click(Go) do= emit ${call}
reducer acted   on=act.ok(_, _)   do= seen := "done"
reducer failed  on=act.err($e, _) do= seen := $e.message
tile Go   = button(text="Go", onClick=pressed)
tile Home = column(heading("Home"), Go, text(seen))
tile Away = column(heading("Away"), Go, text(seen))
app A
    caps   = [${cap}]
    routes = {"/" -> Home, "/away" -> Away, "/404" -> Home}
    init   = [${init}]
`;

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const silenced = (method: "log" | "error") =>
  vi.spyOn(console, method).mockImplementation(() => {});

describe("an effect of the program's own on a capability a standard effect has", () => {
  it.each([
    ["nav.push", `in=Text ${FAILS} map-request={path: $1}`, 'act("/away")', "/", "Away"],
    ["nav.replace", `in={path: Text} ${FAILS}`, 'act({path: "/away"})', "/", "Away"],
  ])("moves the app on %s", async (cap, effect, call, from, to) => {
    const { root } = await mountSource(program(cap, effect, call), from);

    await press(root, "Go");

    expect(find(root, "h2, h1").textContent).toBe(to);
    expect(root.textContent).toContain("done");
  });

  it("moves back on nav.back", async () => {
    const source = program("nav.back", "in=Unit out=Unit", "act()").replace(
      "tile Home = column(",
      'tile Home = column(link("Leave", to="/away"), ',
    );
    const { root } = await mountSource(source);
    await press(root, "Leave");
    expect(find(root, "h1").textContent).toBe("Away");

    await press(root, "Go");

    await vi.waitFor(() => expect(find(root, "h1").textContent).toBe("Home"));
  });

  it("is told why a move is refused, as `navigate` is", async () => {
    const move = program("nav.push", `in={path: Text} ${FAILS}`, 'act({path: "https://a.test/"})');
    const { root } = await mountSource(move);

    await press(root, "Go");

    expect(root.textContent).toContain('"https://a.test" is outside this app');
  });

  it("logs on log.write whatever its request is", async () => {
    const log = silenced("log");
    const { root } = await mountSource(program("log.write", `in=Text ${FAILS}`, 'act("hello")'));

    await press(root, "Go");

    expect(log.mock.calls).toEqual([["[kumiki]", "hello"]]);
    expect(root.textContent).toContain("done");
  });

  it("shows a toast on notification.show", async () => {
    const effect = `in=Text ${FAILS} map-request={kind: "info", text: $1}`;
    const { root } = await mountSource(program("notification.show", effect, 'act("Saved")'));

    await press(root, "Go");

    expect(find(document, "[data-kumiki-toast]").textContent).toBe("Saved");
  });

  it("keeps the policy it declares", async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const log = silenced("log");
    const app = await loadSource(
      program("log.write", `in=Text ${FAILS} policy=debounce(50ms)`, 'act("hello")'),
    );
    const { root, handle } = mountApp(app);
    onTestFinished(() => handle.dispose());

    for (let i = 0; i < 3; i++) find(root, "button").click();
    expect(log).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(50);

    expect(log).toHaveBeenCalledOnce();
  });

  it("is answered by the host where it gives a provider, with the request", async () => {
    const log = silenced("log");
    const asked = vi.fn<CapabilityProvider>(() => ({ kind: "ok", value: null }));
    const app = await loadSource(program("log.write", `in=Text ${FAILS}`, 'act("hello")'));
    const { root, handle } = mountApp(app, { providers: { "log.write": asked } });
    onTestFinished(() => handle.dispose());

    await press(root, "Go");

    expect(asked.mock.calls.map(([input]) => input)).toEqual(["hello"]);
    expect(log).not.toHaveBeenCalled();
  });
});

describe("an init that emits an effect on what only a page has, served by renderToString", () => {
  const POSITION = "{latitude: Float, longitude: Float, accuracy: Float}";
  const locating = `
slot at : Text = "somewhere"
effect locate cap=geo.read in=Unit out=Result(${POSITION}, {message: Text})
reducer found on=locate.ok($p, _)  do= at := $p.latitude.show
reducer lost  on=locate.err($e, _) do= at := $e.message
tile Home = text(at)
app A
    caps   = [geo.read]
    routes = {"/" -> Home, "/404" -> Home}
    init   = [locate()]
`;

  it("leaves it to the page, which runs it once", async () => {
    const served = await renderToString(await loadSource(locating), { routing });
    expect(textOf(served.html)).toBe("somewhere");
    expect(served.snapshot.bootstrap.deferred).toEqual([{ effect: "locate", args: [] }]);

    const ask = vi.fn<Geolocation["getCurrentPosition"]>((found) =>
      found({
        coords: { latitude: 35.68, longitude: 139.77, accuracy: 20 },
      } as GeolocationPosition),
    );
    vi.spyOn(navigator, "geolocation", "get").mockReturnValue({
      getCurrentPosition: ask,
    } as unknown as Geolocation);
    const root = freshRoot();
    root.innerHTML = served.html;
    const page = hydrate(await loadSource(locating), root, JSON.parse(JSON.stringify(served)));
    onTestFinished(() => page.dispose());
    await tick(0);

    expect(root.textContent).toBe("35.68");
    expect(ask).toHaveBeenCalledOnce();
  });

  describe("that a reducer of the chain keeps the id of", () => {
    const search = (policy: string, more: string): string => `
slot at  : Text     = "somewhere"
slot req : EffectId = EffectId.none
effect load   cap=storage.read in=Unit out=Result(Option(Text), Text) map-request={key: "k"}
effect locate cap=geo.read in=Unit out=Result(${POSITION}, {message: Text}) ${policy}
effect stop   cap=http.cancel in=EffectId out=Unit
reducer loaded on=load.ok(_, _) do= let id = emit locate(); req := id${more}
reducer found  on=locate.ok($p, _)  do= at := $p.latitude.show
reducer lost   on=locate.err($e, _) do= at := $e.message
reducer quit   on=ui.click(Quit) do= emit stop(req)
tile Quit = button(text="Quit")
tile Home = column(text(at), Quit)
app A
    caps   = [storage.read, geo.read, http.cancel]
    routes = {"/" -> Home, "/404" -> Home}
    init   = [load()]
`;
    const stored = { "storage.read": () => ({ kind: "ok" as const, value: null }) };
    const silent = { getCurrentPosition: vi.fn() } as unknown as Geolocation;

    const rendered = async (source: string) =>
      renderToString(await loadSource(source), { routing, providers: stored });

    /** The page that a server's render of `source` becomes, over what a browser never locates. */
    async function hydrated(source: string): Promise<HTMLElement> {
      const served = await rendered(source);
      vi.spyOn(navigator, "geolocation", "get").mockReturnValue(silent);
      const root = freshRoot();
      root.innerHTML = served.html;
      const page = hydrate(await loadSource(source), root, JSON.parse(JSON.stringify(served)));
      onTestFinished(() => page.dispose());
      await tick(0);
      return root;
    }

    it.each([
      "",
      "policy=latest",
      "policy=queue",
      "policy=throttle(1s)",
      "policy=once",
    ])("is cancelled by that id in the page, %s", async (policy) => {
      const root = await hydrated(search(policy, ""));
      expect(root.textContent).toContain("somewhere");

      await press(root, "Quit");

      expect(root.textContent).toContain("aborted");
    });

    it("is served with that id, unless its policy says what it is", async () => {
      const { snapshot } = await rendered(search("", ""));
      const { req } = snapshot.slots;
      expect(req).toMatch(/^locate#/);
      expect(snapshot.bootstrap.deferred).toEqual([{ effect: "locate", args: [], id: req }]);

      const latest = await rendered(search("policy=latest", ""));
      expect(latest.snapshot.bootstrap.deferred).toEqual([{ effect: "locate", args: [] }]);
    });

    it.each([
      "",
      "policy=latest",
    ])("and then cancels is cancelled in the page, %s", async (policy) => {
      const root = await hydrated(search(policy, "; emit stop(id)"));

      expect(root.textContent).toContain("aborted");
    });
  });

  it("runs it on the server where the server has a provider for it", async () => {
    const value = { latitude: 1.5, longitude: 2.5, accuracy: 3 };
    const served = await renderToString(await loadSource(locating), {
      routing,
      providers: { "geo.read": () => ({ kind: "ok", value }) },
    });

    expect(textOf(served.html)).toBe("1.5");
    expect(served.snapshot.bootstrap.deferred).toBeUndefined();
  });
});

describe("the input a server render sends the page", () => {
  const ACCOUNT = { name: "Ann", token: "s3cret" };
  const account = { "http.get": () => ({ kind: "ok" as const, value: ACCOUNT }) };

  it("holds what `greet` is emitted with, and not the account the server read", async () => {
    const example = regression("only-what-the-page-reads");
    const served = await renderToString(await loadApp(example), { routing, providers: account });
    const sent = JSON.stringify(served);
    expect(sent).toContain("Signed in as Ann");
    expect(sent).not.toContain(ACCOUNT.token);

    const root = freshRoot();
    root.innerHTML = served.html;
    const page = hydrate(await loadApp(example), root, JSON.parse(sent));
    onTestFinished(() => page.dispose());

    await vi.waitFor(() =>
      expect(find(document, "[data-kumiki-toast]").textContent).toBe("Welcome back, Ann"),
    );
  });

  const HTTP = ["Result(Unit, HttpError)", '{url: "/a", body: Json({name: $1.name})}'] as const;
  const STORED = "Result(Unit, Text)";
  const REFUSED = "Result(Unit, {message: Text})";
  const ANSWERS: Readonly<Record<string, readonly [out: string, request: string]>> = {
    "http.get": ["Result(Unit, HttpError)", '{url: "/a", query: {"q": $1.name}}'],
    "http.post": HTTP,
    "http.put": HTTP,
    "http.patch": HTTP,
    "http.delete": HTTP,
    "storage.read": ["Result(Option(Text), Text)", "{key: $1.name}"],
    "storage.watch": ["Stream(Option(Text), Text)", "{key: $1.name}"],
    "session.read": ["Result(Option(Text), Text)", "{key: $1.name}"],
    "indexed.read": ["Result(Option(Text), Text)", '{store: "s", key: $1.name}'],
    "storage.write": [STORED, '{key: "k", value: $1.name}'],
    "session.write": [STORED, '{key: "k", value: $1.name}'],
    "indexed.write": [STORED, '{store: "s", key: "k", value: $1.name}'],
    "indexed.delete": [STORED, '{store: "s", key: $1.name}'],
    "nav.push": [REFUSED, "{path: $1.name}"],
    "nav.replace": [REFUSED, "{path: $1.name}"],
    "notification.show": ["Unit", '{kind: "info", text: $1.name}'],
    "clipboard.write": [REFUSED, "$1.name"],
    "file.save": ["Unit", '{name: "a.txt", text: $1.name}'],
    "socket.connect": ["Stream(Text, SocketError)", '{url: "/a", query: {"q": $1.name}}'],
    "socket.send": ["Result(Unit, SocketError)", '{url: "/a", body: Text($1.name)}'],
    "geo.read": [
      "Result({latitude: Float, longitude: Float, accuracy: Float}, {message: Text})",
      '{high-accuracy: $1.name == ""}',
    ],
  };

  // An `http.cancel` takes an EffectId, which has no part to leave unread.
  const TAKING_A_RECORD = [...STANDARD_CAPABILITIES].filter((cap) => cap !== "http.cancel");

  it.each(
    TAKING_A_RECORD,
  )("holds what `check` warns that nothing reads, and only there, on %s", async (cap) => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));
    onTestFinished(() => void vi.unstubAllGlobals());
    silenced("error");
    const [out, request] = ANSWERS[cap] ?? ["Unit", "{who: $1.name}"];
    const source = `
effect act cap=${cap} in={name: Text, token: Text} out=${out} map-request=${request}
tile Home = text("x")
app A
    caps   = [${cap}]
    routes = {"/" -> Home, "/404" -> Home}
    ${cap.startsWith("indexed.") ? 'indexed-db = {name: "db", version: 1, stores: [{name: "s", key: "name"}]}' : ""}
    init   = [act({name: "Ann", token: "s3cret"})]
`;
    const warned = check(parse(lex(source))).some((d) => d.code === "W0231");

    const served = await renderToString(await loadSource(source), { routing });

    expect(JSON.stringify(served).includes(ACCOUNT.token)).toBe(warned);
  });
});

describe("a call on a capability nobody answers", () => {
  const hashing = program("crypto.hash", `in=Text ${FAILS}`, 'act("hello")');
  const reported =
    'effect "act" fails on every call: the runtime has no crypto.hash of its own, and mount() was given no provider for it';

  it("fails smoke, though an .err reducer takes it", async () => {
    const report = await smokeSource(hashing);

    expect(report.ok).toBe(false);
    expect(new Set(report.issues.map((i) => i.message))).toEqual(new Set([reported]));
    expect(report.issues[0]?.trigger).toContain("Go");
  });

  it("is the host's to answer where the manifest lists the capability", async () => {
    const report = await smokeSource(hashing, ["crypto.hash"]);

    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it("is made once, whatever `retry` asks for", async () => {
    const retrying = hashing.replace("cap=crypto.hash", "cap=crypto.hash retry=linear(3, 1ms)");
    const { root } = await mountSource(retrying);

    await press(root, "Go");

    expect(root.textContent).toContain("Capability crypto.hash has no provider");
  });
});
