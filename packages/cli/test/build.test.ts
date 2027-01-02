import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { compile } from "@kumikijs/compiler";
import { nodeRuntimeBundleReader, resolveCapabilities } from "@kumikijs/compiler/node";
import { app, feature, regression } from "@kumikijs/examples";
import { renderToString } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { loadApp } from "../src/load.ts";
import { type ChildEnv, runCli, SPAWN, spawns } from "./helpers/cli.ts";
import { seed, tempDir } from "./helpers/files.ts";
import { UNPARSABLE, UNPARSABLE_REPORT } from "./helpers/sources.ts";

const COUNTER = app("01-counter");

afterEach(() => {
  vi.unstubAllGlobals();
});

/** `kumiki build <input>` into a fresh directory; that directory and what the build printed. */
function build(input: string, ...flags: string[]): { outDir: string; stdout: string } {
  return buildIn({}, input, ...flags);
}

/** `build`, by a CLI whose environment has `env` over this process's own. */
function buildIn(
  env: ChildEnv,
  input: string,
  ...flags: string[]
): { outDir: string; stdout: string } {
  const outDir = tempDir();
  const { stdout, stderr, code } = runCli(["build", input, outDir, ...flags], { env });
  if (code !== 0) throw new Error(`kumiki build exited ${code}:\n${stderr}`);
  return { outDir, stdout };
}

/** Import the built app.js against a fresh `#root` holding `served`; the root it rendered into. */
async function mountBuilt(outDir: string, served = ""): Promise<HTMLElement> {
  const root = document.createElement("div");
  root.id = "root";
  root.innerHTML = served;
  document.body.appendChild(root);
  onTestFinished(() => root.remove());
  await import(pathToFileURL(join(outDir, "app.js")).href);
  return root;
}

const clickPlus = (root: HTMLElement): void => {
  [...root.querySelectorAll("button")].find((b) => b.textContent === "+")?.click();
};

describe("kumiki build ships only the runtime modules an app uses", () => {
  it("counter ships index.html, app.js, and only its runtime modules", SPAWN, () => {
    const { outDir } = build(COUNTER);
    expect(existsSync(join(outDir, "runtime.js"))).toBe(false);
    const expected = [
      "core.js",
      "stdlib.js",
      "tiles-layout.js",
      "tiles-text-heading.js",
      "tiles-input-button.js",
      "tiles-input-shared.js",
    ];
    for (const f of expected) {
      expect(existsSync(join(outDir, "runtime", f)), `runtime/${f} missing`).toBe(true);
    }
    for (const f of [
      "router.js",
      "testkit.js",
      "effects.js",
      "motion.js",
      "page-events.js",
      "tile-events.js",
      "route-events.js",
      "effects-storage.js",
      "effects-http.js",
      "effects-toast.js",
      "effects-confirm.js",
      "tiles-text.js",
      "tiles-text-link.js",
      "tiles-text-icon.js",
      "tiles-input.js",
      "tiles-input-select.js",
      "tiles-input-textarea.js",
      "tiles-input-fieldset.js",
      "tiles-collection.js",
      "tiles-overlay.js",
      "tiles-media.js",
      "tiles-status.js",
    ]) {
      expect(existsSync(join(outDir, "runtime", f)), `runtime/${f} should not ship`).toBe(false);
    }

    const html = readFileSync(join(outDir, "index.html"), "utf8");
    expect(html).toContain('<div id="root"></div>');
    expect(html).toContain('<script type="module" src="/app.js"></script>');

    const appJs = readFileSync(join(outDir, "app.js"), "utf8");
    expect(appJs).toContain('import { mountCore, reportRejectedBatch } from "./runtime/core.js"');
    expect(appJs).toContain('tile: "IncBtn"');
    expect(appJs).toContain('_h("inc")');

    expect(readFileSync(join(outDir, "runtime", "core.js"), "utf8")).not.toContain(": AppShape");
  });

  it(
    "the built counter mounts and patches in place — the heading survives a bump",
    SPAWN,
    async () => {
      const root = await mountBuilt(build(COUNTER).outDir);
      const heading = root.querySelector("h1") as HTMLElement;
      expect(heading.textContent).toContain("Count: 0");
      heading.dataset.probe = "seeded";
      clickPlus(root);
      expect(root.textContent).toContain("Count: 1");
      expect(root.querySelector("h1")).toBe(heading);
      expect(heading.dataset.probe).toBe("seeded");
    },
  );

  it("the built input keeps its element across a bound-value change", SPAWN, async () => {
    const root = await mountBuilt(build(feature("41-input-bind")).outDir);
    const input = root.querySelector("input") as HTMLInputElement;
    input.dataset.probe = "seeded";
    input.value = "ada";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(root.textContent).toContain("Hello, ada");
    expect(root.querySelector("input")).toBe(input);
    expect(input.dataset.probe).toBe("seeded");
  });

  it("a routing app ships router.js and the built artifact navigates", SPAWN, async () => {
    const { outDir } = build(feature("63-routing"));
    expect(existsSync(join(outDir, "runtime", "router.js"))).toBe(true);
    vi.stubGlobal("__kumikiMount", { router: "memory" });
    const root = await mountBuilt(outDir);
    expect(root.textContent).toContain("Home");
    (root.querySelector('[data-kumiki-tile="link"]') as HTMLAnchorElement).click();
    expect(root.textContent).toContain("Item 42");
  });

  it("an app with a reducer on tile.mount ships tile-events.js and fires it", SPAWN, async () => {
    const { outDir } = build(regression("whole-body-tile-mount"));
    expect(existsSync(join(outDir, "runtime", "tile-events.js"))).toBe(true);
    const root = await mountBuilt(outDir);
    [...root.querySelectorAll("button")].find((b) => b.textContent === "open")?.click();
    expect(root.textContent).toContain("log: mount SettingsPage, mount Panel");
  });

  it("an app with a reducer on route.enter ships route-events.js and fires it", SPAWN, async () => {
    const { outDir } = build(regression("route-specificity"));
    expect(existsSync(join(outDir, "runtime", "route-events.js"))).toBe(true);
    vi.stubGlobal("__kumikiMount", { router: "memory", initialPath: "/todos/new" });
    const root = await mountBuilt(outDir);
    expect(root.textContent).toContain("New todo form");
    const built = globalThis as { __kumikiApp?: { live: Record<string, unknown> } };
    expect(built.__kumikiApp?.live["new-entered"]).toBe(1);
  });

  it("a storage app ships effects-storage.js and no http module", SPAWN, () => {
    const { outDir } = build(regression("storage-remove-clear"));
    expect(existsSync(join(outDir, "runtime", "effects-storage.js"))).toBe(true);
    expect(existsSync(join(outDir, "runtime", "effects-http.js"))).toBe(false);
    expect(readFileSync(join(outDir, "app.js"), "utf8")).toContain(
      'from "./runtime/effects-storage.js"',
    );
  });
});

describe("kumiki build of a program that does not parse", () => {
  it("prints the parse error as a diagnostic, exits 1 and writes nothing", SPAWN, () => {
    const outDir = join(tempDir(), "out");
    const { stdout, stderr, code } = runCli(["build", seed(UNPARSABLE), outDir]);
    expect(stderr).toBe(UNPARSABLE_REPORT);
    expect(stdout).toBe("");
    expect(code).toBe(1);
    expect(existsSync(outDir)).toBe(false);
  });
});

describe("the page kumiki build writes", () => {
  const pageOf = (meta: string): { lang: string; dir: string; head: string[] } => {
    const app = `tile Home = page(text("a"))\napp A caps=[] routes={"/" -> Home} init=[] ${meta}`;
    const html = readFileSync(join(build(seed(`${app}\n`)).outDir, "index.html"), "utf8");
    const page = new DOMParser().parseFromString(html, "text/html");
    const { lang, dir } = page.documentElement;
    const says = "title, meta[content]:not([name=viewport]), link";
    return { lang, dir, head: [...page.head.querySelectorAll(says)].map((el) => el.outerHTML) };
  };

  it("says what app.meta says, for what reads it without running the script", SPAWN, () => {
    expect(
      pageOf(
        `meta={lang: "ar", dir: "rtl", title: "A & B", description: "a < b", og-image: "https://a.example/x.png", favicon: "f.ico"}`,
      ),
    ).toEqual({
      lang: "ar",
      dir: "rtl",
      head: [
        "<title>A &amp; B</title>",
        '<meta name="description" content="a < b">',
        '<meta property="og:title" content="A &amp; B">',
        '<meta property="og:image" content="https://a.example/x.png">',
        '<link rel="icon" href="f.ico">',
      ],
    });
  });

  it("is in English and has a name without app.meta", SPAWN, () => {
    expect(pageOf("")).toEqual({ lang: "en", dir: "", head: ["<title>Kumiki App</title>"] });
  });
});

describe("kumiki build --base", () => {
  const written = (outDir: string): Document =>
    new DOMParser().parseFromString(readFileSync(join(outDir, "index.html"), "utf8"), "text/html");

  it.each([
    ["/my-app/", "/my-app/"],
    ["my-app", "/my-app/"],
    ["/team & co/site", "/team%20&%20co/site/"],
  ])("given %j, writes a page that loads its files from %s", SPAWN, (base, at) => {
    const page = written(build(COUNTER, "--base", base).outDir);
    expect(page.querySelector("script")?.getAttribute("src")).toBe(`${at}app.js`);
    expect(page.querySelector("base")?.getAttribute("href")).toBe(at);
  });

  it("builds for the root of an origin without it", SPAWN, () => {
    const page = written(build(COUNTER).outDir);
    expect(page.querySelector("script")?.getAttribute("src")).toBe("/app.js");
    expect(page.querySelector("base")?.getAttribute("href")).toBe("/");
  });

  it("builds an app whose routes and links are below it", SPAWN, async () => {
    const { outDir } = build(feature("63-routing"), "--base", "/my-app/");
    window.history.replaceState(null, "", "/my-app/");
    onTestFinished(() => window.history.replaceState(null, "", "/"));
    const root = await mountBuilt(outDir);
    expect(root.textContent).toContain("Home");
    root.querySelector<HTMLAnchorElement>('[data-kumiki-tile="link"]')?.click();
    expect(root.textContent).toContain("Item 42");
    expect(location.pathname).toBe("/my-app/items/42");
  });

  it.each([
    ["https://example.com/my-app/"],
    ["C:/Program Files/Git/my-app/"],
    ["./"],
    ["/my-app/?v=1"],
  ])("refuses %j, which is no path of the origin", SPAWN, (base) => {
    const { code, stderr } = runCli(["build", COUNTER, tempDir(), "--base", base]);
    expect(code).toBe(2);
    expect(stderr).toContain(`invalid --base '${base}': expected a path such as /my-app/`);
  });
});

/** `compile({ bundle: true })` of `path` into a fresh directory: the module the docs preview runs. */
function bundle(path: string): string {
  const result = compile(readFileSync(path, "utf8"), {
    runtimeSpecifier: "",
    bundle: true,
    readRuntimeBundle: nodeRuntimeBundleReader,
    capabilities: resolveCapabilities(path),
  });
  if (result.kind !== "ok") throw new Error(result.errors.map((e) => e.message).join("\n"));
  const outDir = tempDir();
  writeFileSync(join(outDir, "app.js"), result.js);
  return outDir;
}

describe("a self-mounting app hydrates the page renderToString served", () => {
  const outputs: Array<[string, (path: string) => string]> = [
    ["kumiki build", (path) => build(path).outDir],
    ["compile({ bundle: true })", bundle],
  ];

  it.each(outputs)(
    "%s hydrates it from __kumikiMount, without running app.init again",
    SPAWN,
    async (_, emit) => {
      const path = app("08-ssr-hydration");
      const me = async () => ({ kind: "ok" as const, value: { id: "u-1", name: "Ada" } });
      const rendered = await renderToString(
        await loadApp(readFileSync(path, "utf8"), resolveCapabilities(path)),
        { providers: { "http.get": me } },
      );
      const client = vi.fn(me);
      vi.stubGlobal("__kumikiProviders", { "http.get": client });
      vi.stubGlobal("__kumikiMount", {
        hydrate: true,
        ssrSnapshot: rendered.snapshot.slots,
        bootstrapEpisode: rendered.snapshot.bootstrap,
      });

      const root = await mountBuilt(emit(path), rendered.html);

      expect(client).not.toHaveBeenCalled();
      expect(root.querySelectorAll("button")).toHaveLength(1);
      clickPlus(root);
      expect(root.textContent).toContain("count: 1");
      expect(root.textContent).toContain("Hi Ada");
    },
  );
});

describe("kumiki build --minify / --bundle", () => {
  /** A build whose files keep their names. */
  const named = (input: string, ...flags: string[]) => build(input, ...flags, "--no-hash");

  const files = (d: string): string[] =>
    readdirSync(d, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name).slice(d.length + 1))
      .sort();

  it("is off by default — app.js keeps the spelling the harnesses patch", SPAWN, () => {
    const js = readFileSync(join(build(COUNTER).outDir, "app.js"), "utf8");
    expect(js).toContain("const App = createApp();");
    expect(js).toContain("globalThis.__kumikiApp = App;");
    expect(js.split("\n").length).toBeGreaterThan(100);
  });

  const read = (dir: string, file: string): string => readFileSync(join(dir, file), "utf8");
  const runtimeFiles = (dir: string): string[] =>
    files(dir).filter((f) => dirname(f) === "runtime");

  /** The counter with `edit` made to its source, in a directory of its own. */
  function counterWith(edit: (source: string) => string): string {
    const input = join(tempDir(), "app.kumiki");
    writeFileSync(input, edit(readFileSync(COUNTER, "utf8")));
    return input;
  }

  it("--minify writes the default build's files, with a smaller app.js and runtime/", SPAWN, () => {
    const plain = build(COUNTER).outDir;
    const min = named(COUNTER, "--minify");
    expect(min.stdout).toContain("(minified)");
    expect(files(min.outDir)).toEqual(files(plain));
    expect(read(min.outDir, "index.html")).toBe(read(plain, "index.html"));

    const size = (dir: string, file: string): number => statSync(join(dir, file)).size;
    expect(size(min.outDir, "app.js")).toBeLessThan(size(plain, "app.js") * 0.75);
    const modules = runtimeFiles(plain);
    for (const f of modules) expect(size(min.outDir, f), f).toBeLessThanOrEqual(size(plain, f));
    const whole = (dir: string): number => modules.reduce((n, f) => n + size(dir, f), 0);
    expect(whole(min.outDir)).toBeLessThan(whole(plain) * 0.7);
  });

  it("--minify gives two apps that use the same of the runtime the same runtime/", SPAWN, () => {
    const counter = named(COUNTER, "--minify").outDir;
    const relabelled = named(
      counterWith((source) => source.replace('"Count: "', '"So far: "')),
      "--minify",
    ).outDir;
    expect(read(relabelled, "app.js")).not.toBe(read(counter, "app.js"));
    expect(runtimeFiles(relabelled)).toEqual(runtimeFiles(counter));
    for (const f of runtimeFiles(counter)) expect(read(relabelled, f), f).toBe(read(counter, f));
  });

  it(
    "--minify changes the runtime/ file an app's new use reaches into, not the others",
    SPAWN,
    async () => {
      const counter = named(COUNTER, "--minify").outDir;
      const searching = named(
        counterWith((source) =>
          source.replace("+ count)", '+ count + " " + [count, 1].contains(1))'),
        ),
        "--minify",
      ).outDir;
      const stdlib = async (dir: string): Promise<string[]> =>
        Object.keys(await import(pathToFileURL(join(dir, "runtime", "stdlib.js")).href));
      expect(await stdlib(searching)).toContain("contains");
      expect(await stdlib(counter)).not.toContain("contains");
      const tiles = runtimeFiles(counter).filter((f) => f.includes("tiles-"));
      expect(tiles.length).toBeGreaterThan(0);
      for (const f of tiles) expect(read(searching, f), f).toBe(read(counter, f));
    },
  );

  it("--bundle writes one app.js, smaller raw and compressed than the modular build", SPAWN, () => {
    const modular = build(COUNTER).outDir;
    const bundled = named(COUNTER, "--bundle");
    expect(bundled.stdout).toContain("bundled");
    expect(files(bundled.outDir)).toEqual(["app.js", "index.html"]);
    const bundledJs = join(bundled.outDir, "app.js");
    expect(readFileSync(bundledJs, "utf8")).not.toContain("./runtime/");

    const modularFiles = [
      join(modular, "app.js"),
      ...readdirSync(join(modular, "runtime")).map((f) => join(modular, "runtime", f)),
    ];
    const raw = (fs: string[]): number => fs.reduce((n, f) => n + statSync(f).size, 0);
    const gz = (fs: string[]): number =>
      fs.reduce((n, f) => n + gzipSync(readFileSync(f), { level: 9 }).length, 0);
    expect(raw([bundledJs])).toBeLessThan(raw(modularFiles) * 0.95);
    expect(gz([bundledJs])).toBeLessThan(gz(modularFiles) * 0.9);
  });

  it("--minify --bundle is --bundle — the flags do not fight", SPAWN, () => {
    const bundled = named(COUNTER, "--bundle").outDir;
    const both = named(COUNTER, "--minify", "--bundle").outDir;
    expect(existsSync(join(both, "runtime"))).toBe(false);
    expect(readFileSync(join(both, "app.js"), "utf8")).toBe(
      readFileSync(join(bundled, "app.js"), "utf8"),
    );
  });

  it.each([["--bundle"], ["--minify"]])(
    "%s writes the same files where the temp directory's path holds a `#`",
    spawns(2),
    (flag) => {
      const temp = join(tempDir(), "ha#sh");
      mkdirSync(temp);
      // Which of them names the temp directory depends on the platform.
      const there = buildIn(
        { TEMP: temp, TMP: temp, TMPDIR: temp },
        COUNTER,
        flag,
        "--no-hash",
      ).outDir;
      const usual = named(COUNTER, flag).outDir;
      expect(files(there)).toEqual(files(usual));
      for (const f of files(usual)) expect(read(there, f), f).toBe(read(usual, f));
    },
  );

  it.each([["--bundle"], ["--minify"]])(
    "the %s counter still mounts and survives a click",
    SPAWN,
    async (flag) => {
      const root = await mountBuilt(named(COUNTER, flag).outDir);
      expect(root.textContent).toContain("Count: 0");
      clickPlus(root);
      expect(root.textContent).toContain("Count: 1");
      expect((globalThis as { __kumikiApp?: unknown }).__kumikiApp).toBeDefined();
    },
  );

  it.each([["--bundle"], ["--minify"]])(
    "%s keeps an app's text that spells a placeholder of Vite's",
    SPAWN,
    async (flag) => {
      const texts = [
        "__VITE_PRELOAD__",
        "__VITE_IS_MODERN__",
        "__VITE_PUBLIC_ASSET__abcdefgh__",
        "__VITE_CSS_URL__abc__",
      ];
      const input = join(tempDir(), "app.kumiki");
      writeFileSync(
        input,
        `tile App = column(${texts.map((text) => `text("${text}")`).join(", ")})
app Placeholders
  caps   = []
  routes = {"/" -> App, "/404" -> App}
  init   = []
`,
      );
      const root = await mountBuilt(named(input, flag).outDir);
      expect([...root.querySelectorAll("span")].map((el) => el.textContent)).toEqual(texts);
    },
  );
});

describe("kumiki build --hash", () => {
  const scripts = (dir: string): string[] =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith(".js"))
      .map((e) =>
        join(e.parentPath, e.name)
          .slice(dir.length + 1)
          .replaceAll("\\", "/"),
      )
      .sort();
  const contents = (dir: string): Map<string, string> =>
    new Map(scripts(dir).map((file) => [file, readFileSync(join(dir, file), "utf8")]));
  const pageOf = (dir: string, name = "index.html"): string =>
    readFileSync(join(dir, name), "utf8");

  const relabelled = (): string => {
    const input = join(tempDir(), "app.kumiki");
    writeFileSync(input, readFileSync(COUNTER, "utf8").replace('"Count: "', '"So far: "'));
    return input;
  };

  it.each([["--hash"], ["--minify"], ["--bundle"]])(
    "%s gives no two contents one name, and the page names the script there is",
    spawns(2),
    async (flag) => {
      const outDirs = [COUNTER, relabelled()].map((input) => build(input, flag).outDir);
      const [before, after] = outDirs.map(contents) as [Map<string, string>, Map<string, string>];
      for (const [file, content] of after) {
        expect(file).toMatch(/^assets[/](?:app|runtime[/][\w-]+)-[\w-]{8}[.]js$/);
        if (before.has(file)) expect(before.get(file), file).toBe(content);
      }
      const app = (files: Map<string, string>) =>
        [...files.keys()].find((file) => file.startsWith("assets/app-"));
      expect(app(after)).not.toBe(app(before));
      expect(outDirs.map((dir) => pageOf(dir).match(/src="[/]([^"]+)"/)?.[1])).toEqual([
        app(before),
        app(after),
      ]);
    },
  );

  it("--minify leaves the runtime's names to an app that uses the same of it", spawns(2), () => {
    const [before, after] = [COUNTER, relabelled()].map((input) =>
      scripts(build(input, "--minify").outDir).filter((file) => file.includes("/runtime/")),
    );
    expect(after).toEqual(before);
  });

  it("mounts under the base it was built for", SPAWN, async () => {
    const { outDir } = build(COUNTER, "--hash", "--base", "/my-app/");
    const [app = ""] = scripts(outDir);
    expect(pageOf(outDir)).toContain(`src="/my-app/${app}"`);
    const root = document.createElement("div");
    root.id = "root";
    document.body.replaceChildren(root);
    await import(pathToFileURL(join(outDir, app)).href);
    expect(root.textContent).toContain("Count: 0");
  });

  it("keeps app.js for a module, which the page imports by its name", SPAWN, () => {
    expect(scripts(build(COUNTER, "--module", "--bundle").outDir)).toEqual(["app.js"]);
  });
});

describe("kumiki build --fallback", () => {
  it("writes the page under a second name", SPAWN, () => {
    const { outDir, stdout } = build(COUNTER, "--bundle", "--fallback", "404.html");
    expect(stdout).toContain("index.html, 404.html");
    const [page, fallback] = ["index.html", "404.html"].map((name) =>
      readFileSync(join(outDir, name), "utf8"),
    );
    expect(fallback).toBe(page);
  });

  it.each([
    ["the name of the page itself", ["--fallback", "index.html"], "a page beside index.html"],
    ["a path", ["--fallback", "../404.html"], "a page beside index.html"],
    ["no page", ["--fallback", "404"], "a page beside index.html"],
    ["a module", ["--fallback", "404.html", "--module"], "a module has no page"],
    ["a module, which a hash would rename", ["--hash", "--module"], "imported by its name"],
  ])("is refused for %s", SPAWN, (_, flags, why) => {
    const outDir = join(tempDir(), "out");
    const { code, stderr } = runCli(["build", COUNTER, outDir, ...flags]);
    expect({ code, stderr }).toEqual({ code: 2, stderr: expect.stringContaining(why) });
    expect(existsSync(outDir)).toBe(false);
  });
});
