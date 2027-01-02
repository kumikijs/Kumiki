import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { declaredCli } from "@kumikijs/cli";
import { createMarkdownRenderer, defineConfig } from "vitepress";
import { appTableProblems } from "./app-table";
import { escapedBacktickProblems } from "./code-spans";
import { codeTableProblems } from "./code-table";
import { commandLineProblems } from "./command-lines";
import { exampleTableProblems, repeatedNumbers } from "./example-table";
import { runTogetherProblems } from "./line-breaks";
import { registeredTools } from "./registered-tools";
import { sectionParityProblems } from "./section-parity";
import { toolListProblems, toolTableProblems } from "./tool-table";
import { unlinkedPages } from "./unlinked-pages";
import { verbTableProblems } from "./verb-table";

// Node's ESM loader evaluates this config and cannot import the .ts entry of @kumikijs/syntax,
// so the grammar JSON is required directly.
const nodeRequire = createRequire(import.meta.url);
const kumikiGrammar = nodeRequire("@kumikijs/syntax/grammar.json");

/** The guide's sidebar, which the design notes share. */
const guideSidebar = {
  en: [
    {
      text: "Introduction",
      items: [
        { text: "What is Kumiki?", link: "/guide/what-is-kumiki" },
        { text: "Getting Started", link: "/guide/getting-started" },
        { text: "Your First App", link: "/guide/your-first-app" },
        { text: "Thinking in Kumiki", link: "/guide/thinking-in-kumiki" },
      ],
    },
    {
      text: "Building Apps",
      items: [
        { text: "Verifying an App", link: "/guide/verifying" },
        { text: "Embedding an App", link: "/guide/embedding" },
        { text: "Using an AI Agent", link: "/guide/ai-agents" },
      ],
    },
    {
      text: "Resources",
      items: [
        { text: "Showcase", link: "/showcase" },
        { text: "Playground", link: "/guide/playground" },
        { text: "Benchmarks", link: "/guide/benchmarks" },
      ],
    },
    {
      text: "Design Notes",
      collapsed: true,
      items: [
        { text: "Reactivity", link: "/design/reactivity-v2" },
        { text: "The Graph Store", link: "/design/graph-store" },
      ],
    },
  ],
  ja: [
    {
      text: "導入",
      items: [
        { text: "Kumiki とは？", link: "/ja/guide/what-is-kumiki" },
        { text: "はじめに", link: "/ja/guide/getting-started" },
        { text: "最初のアプリ", link: "/ja/guide/your-first-app" },
        { text: "Kumiki の考え方", link: "/ja/guide/thinking-in-kumiki" },
      ],
    },
    {
      text: "開発する",
      items: [
        { text: "検証する", link: "/ja/guide/verifying" },
        { text: "アプリを組み込む", link: "/ja/guide/embedding" },
        { text: "AI エージェントと使う", link: "/ja/guide/ai-agents" },
      ],
    },
    {
      text: "資料",
      items: [
        { text: "ショーケース", link: "/ja/showcase" },
        { text: "Playground", link: "/ja/guide/playground" },
        { text: "ベンチマーク", link: "/ja/guide/benchmarks" },
      ],
    },
    {
      text: "設計ノート",
      collapsed: true,
      items: [
        { text: "リアクティビティ", link: "/ja/design/reactivity-v2" },
        { text: "graph store", link: "/ja/design/graph-store" },
      ],
    },
  ],
};

export default defineConfig({
  title: "Kumiki",
  head: [["link", { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" }]],
  cleanUrls: true,
  ignoreDeadLinks: false,
  // How to work on the site is for its repository, not for its readers.
  srcExclude: ["README.md", "README.ja.md"],
  // A dead link fails the build, and so does each check below.
  async buildEnd(site) {
    const md = await createMarkdownRenderer(
      site.srcDir,
      site.markdown,
      site.site.base,
      site.logger,
    );
    const read = (page: string) => readFileSync(join(site.srcDir, page), "utf8");
    const problems = codeTableProblems(md, site.site.locales, read);
    if (problems.length > 0) {
      throw new Error(
        `The spec index's code table disagrees with Error Codes:\n${problems.join("\n")}`,
      );
    }
    const examples = readdirSync(join(site.root, "../packages/examples/features")).filter((f) =>
      f.endsWith(".kumiki"),
    );
    const repeated = repeatedNumbers(examples);
    if (repeated.length > 0) {
      throw new Error(
        `Each example in packages/examples/features takes a number of its own:\n${repeated.join("\n")}`,
      );
    }
    const exampleProblems = exampleTableProblems(md, site.site.locales, read, examples);
    if (exampleProblems.length > 0) {
      throw new Error(
        `The spec index's examples table disagrees with packages/examples/features:\n${exampleProblems.join("\n")}`,
      );
    }
    const examplesRoot = join(site.root, "../packages/examples");
    const apps = readdirSync(join(examplesRoot, "apps"), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
    const appProblems = ["README.md", "README.ja.md"].flatMap((page) =>
      appTableProblems(md, page, readFileSync(join(examplesRoot, page), "utf8"), apps),
    );
    if (appProblems.length > 0) {
      throw new Error(
        `The apps table in packages/examples disagrees with its apps:\n${appProblems.join("\n")}`,
      );
    }
    const tools = await registeredTools();
    const readmes = ["README.md", "README.ja.md"].flatMap((name) => {
      const source = readFileSync(join(site.root, "../packages/mcp", name), "utf8");
      return toolListProblems(md, source, tools).map((p) => `packages/mcp/${name}: ${p}`);
    });
    const toolProblems = [...toolTableProblems(md, site.site.locales, read, tools), ...readmes];
    if (toolProblems.length > 0) {
      throw new Error(
        `The tables of MCP tools disagree with what @kumikijs/mcp registers:\n${toolProblems.join("\n")}`,
      );
    }
    const cli = await declaredCli();
    const verbProblems = verbTableProblems(md, site.site.locales, read, cli.verbs);
    if (verbProblems.length > 0) {
      throw new Error(
        `The spec's table of CLI verbs disagrees with what @kumikijs/cli declares:\n${verbProblems.join("\n")}`,
      );
    }
    // A design note may show a command the CLI does not have.
    const documenting = site.pages.filter((page) => !/(^|\/)design\//.test(page));
    const commandProblems = commandLineProblems(md, documenting, read, cli);
    if (commandProblems.length > 0) {
      throw new Error(
        "A command line shown in a page runs as it is written; the CLI would refuse these:\n" +
          commandProblems.join("\n"),
      );
    }
    const unlinked = unlinkedPages(site.site.locales, site.pages);
    if (unlinked.length > 0) {
      throw new Error(
        `A reader finds these pages by search alone; link each from the nav or a sidebar:\n${unlinked.join("\n")}`,
      );
    }
    const parity = sectionParityProblems(md, site.site.locales, site.pages, read);
    if (parity.length > 0) {
      throw new Error(`The spec's locales differ in their sections:\n${parity.join("\n")}`);
    }
    const spans = escapedBacktickProblems(md, site.pages, read);
    if (spans.length > 0) {
      throw new Error(
        "A backslash escapes nothing inside a code span. To show a backtick, drop the " +
          "backslashes and delimit the span with a longer run of backticks than any inside it, " +
          "with a space inside each delimiter when the content starts or ends with a backtick:\n" +
          spans.join("\n"),
      );
    }
    const runTogether = runTogetherProblems(md, site.pages, read);
    if (runTogether.length > 0) {
      throw new Error(
        "A soft line break between two inline elements renders as nothing, so they run together; " +
          'put them on one line, end the first with "\\", or put a blank line (">" in a quote) or ' +
          `text between them:\n${runTogether.join("\n")}`,
      );
    }
  },
  markdown: {
    // Real Shiki grammar for Kumiki, shipped by @kumikijs/syntax.
    languages: [kumikiGrammar],
  },
  vite: {
    plugins: [
      {
        // vitepress 1 pushes a data loader onto `modules` and returns nothing, and vite 6 takes only
        // what a hook returns. After a restart it pushes `undefined` for a loader not yet loaded.
        name: "kumiki:data-loader-update",
        enforce: "post",
        handleHotUpdate: ({ modules }) => modules.filter(Boolean),
      },
    ],
  },
  themeConfig: {
    logo: { light: "/kumiki-mark.svg", dark: "/kumiki-mark-dark.svg" },
    socialLinks: [{ icon: "github", link: "https://github.com/kumikijs/Kumiki" }],
    search: { provider: "local" },
  },
  locales: {
    root: {
      label: "English",
      lang: "en",
      description:
        "A declarative web framework designed first and foremost for AI to write, edit, and touch in parallel",
      themeConfig: {
        nav: [
          {
            text: "Guide",
            link: "/guide/what-is-kumiki",
            activeMatch: "^/(guide(?!/playground)|design)/",
          },
          { text: "Spec", link: "/spec/language", activeMatch: "^/spec/" },
          { text: "Showcase", link: "/showcase" },
          { text: "Playground", link: "/guide/playground" },
        ],
        sidebar: {
          "/guide/": guideSidebar.en,
          "/design/": guideSidebar.en,
          "/spec/": [
            {
              text: "Spec",
              items: [
                { text: "Overview", link: "/spec/" },
                { text: "Language Core", link: "/spec/language" },
                { text: "Standard Library", link: "/spec/stdlib" },
                { text: "Routing", link: "/spec/routing" },
                { text: "Style", link: "/spec/style" },
                { text: "Forms", link: "/spec/forms" },
                { text: "HTTP / Storage", link: "/spec/http" },
                { text: "Lifecycle", link: "/spec/lifecycle" },
                { text: "Runtime", link: "/spec/runtime" },
                { text: "AI Editing", link: "/spec/ai-edit" },
                { text: "Testing", link: "/spec/testing" },
                { text: "Error Codes", link: "/spec/errors" },
              ],
            },
          ],
        },
      },
    },
    ja: {
      label: "日本語",
      lang: "ja",
      description: "AI が書き・直し・並列に触ることを最優先に設計した宣言的 Web フレームワーク",
      themeConfig: {
        nav: [
          {
            text: "ガイド",
            link: "/ja/guide/what-is-kumiki",
            activeMatch: "^/ja/(guide(?!/playground)|design)/",
          },
          { text: "仕様", link: "/ja/spec/language", activeMatch: "^/ja/spec/" },
          { text: "ショーケース", link: "/ja/showcase" },
          { text: "Playground", link: "/ja/guide/playground" },
        ],
        sidebar: {
          "/ja/guide/": guideSidebar.ja,
          "/ja/design/": guideSidebar.ja,
          "/ja/spec/": [
            {
              text: "仕様",
              items: [
                { text: "概要", link: "/ja/spec/" },
                { text: "言語コア", link: "/ja/spec/language" },
                { text: "標準ライブラリ", link: "/ja/spec/stdlib" },
                { text: "ルーティング", link: "/ja/spec/routing" },
                { text: "スタイル", link: "/ja/spec/style" },
                { text: "フォーム", link: "/ja/spec/forms" },
                { text: "HTTP / Storage", link: "/ja/spec/http" },
                { text: "ライフサイクル", link: "/ja/spec/lifecycle" },
                { text: "ランタイム", link: "/ja/spec/runtime" },
                { text: "AI 編集", link: "/ja/spec/ai-edit" },
                { text: "テスト", link: "/ja/spec/testing" },
                { text: "エラーコード", link: "/ja/spec/errors" },
              ],
            },
          ],
        },
      },
    },
  },
});
