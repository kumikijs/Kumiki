import { globSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { declaredCli } from "@kumikijs/cli";
import { STANDARD_CAPABILITIES, WORD_PROPS } from "@kumikijs/compiler";
import { createMarkdownRenderer, defineConfig } from "vitepress";
import { anchorProblems } from "./anchors";
import { appTableProblems } from "./app-table";
import { capabilityTableProblems } from "./capability-table";
import { escapedBacktickProblems } from "./code-spans";
import { codeTableProblems } from "./code-table";
import { commandLineProblems } from "./command-lines";
import { runTogetherProblems } from "./line-breaks";
import { llmsFiles } from "./llms";
import { registeredTools } from "./registered-tools";
import { sampleProblems } from "./samples";
import { sectionParityProblems } from "./section-parity";
import { specSidebar } from "./spec-sidebar";
import { toolListProblems, toolTableProblems } from "./tool-table";
import { unlinkedPages } from "./unlinked-pages";
import { verbTableProblems } from "./verb-table";
import { wordTableProblems } from "./word-table";

// Node's ESM loader evaluates this config and cannot import the .ts entry of @kumikijs/syntax,
// so the grammar JSON is required directly.
const nodeRequire = createRequire(import.meta.url);
const kumikiGrammar = nodeRequire("@kumikijs/syntax/grammar.json");

const SITE = "https://kumikijs.dev";

const docs = join(import.meta.dirname, "..");
const repository = join(docs, "..");

/** The Markdown outside the site whose samples a reader copies, by path from the repository. */
const offSite = [
  "README.md",
  "README.ja.md",
  ...["packages/*/README*.md", "packages/cli/src/skills/*.md", "skills/**/*.md"].flatMap((of) =>
    globSync(of, { cwd: repository }),
  ),
];

export default defineConfig({
  title: "Kumiki",
  head: [["link", { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" }]],
  cleanUrls: true,
  sitemap: { hostname: SITE },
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
    const problems = codeTableProblems(md, site.site.locales, site.pages, read);
    if (problems.length > 0) {
      throw new Error(`The spec's errors chapter is not as it should be:\n${problems.join("\n")}`);
    }
    const capabilities = capabilityTableProblems(
      md,
      site.site.locales,
      read,
      STANDARD_CAPABILITIES,
    );
    if (capabilities.length > 0) {
      throw new Error(
        `The spec's table of capabilities disagrees with the compiler:\n${capabilities.join("\n")}`,
      );
    }
    const wordProblems = wordTableProblems(md, site.site.locales, read, WORD_PROPS);
    if (wordProblems.length > 0) {
      throw new Error(
        `The spec's table of the words a prop takes disagrees with the checker:\n${wordProblems.join("\n")}`,
      );
    }
    const readOffSite = (page: string) => readFileSync(join(repository, page), "utf8");
    const samples = [
      ...sampleProblems(md, site.pages, read),
      ...sampleProblems(md, offSite, readOffSite),
    ];
    if (samples.length > 0) {
      throw new Error(
        "A `kumiki` block is a whole program, or is marked `fragment`, `invalid <codes>` or " +
          `\`uncompiled <reason>\`; these are not what they are marked as:\n${samples.join("\n")}`,
      );
    }
    const anchors = anchorProblems(md, site.pages, read);
    if (anchors.length > 0) {
      throw new Error(`These links lead to no section of their page:\n${anchors.join("\n")}`);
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
    const commandProblems = commandLineProblems(md, site.pages, read, cli);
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
    for (const { path, text } of llmsFiles("Kumiki", SITE, site.site.locales, site.pages, read)) {
      const file = join(site.outDir, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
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
            activeMatch: "^/guide(?!/playground)/",
          },
          { text: "Spec", link: "/spec/language/program", activeMatch: "^/spec/" },
          { text: "Showcase", link: "/showcase" },
          { text: "Playground", link: "/guide/playground" },
        ],
        sidebar: {
          "/guide/": [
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
          ],
          "/spec/": specSidebar(join(docs, "spec"), "/spec/", {
            language: "Language",
            stdlib: "Standard Library",
            routing: "Routing",
            style: "Style",
            forms: "Forms",
            http: "HTTP and Storage",
            lifecycle: "Lifecycle",
            testing: "Testing",
            tools: "Commands and Editing",
            runtime: "Building and Running",
            errors: "Errors",
          }),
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
            activeMatch: "^/ja/guide(?!/playground)/",
          },
          { text: "仕様", link: "/ja/spec/language/program", activeMatch: "^/ja/spec/" },
          { text: "ショーケース", link: "/ja/showcase" },
          { text: "Playground", link: "/ja/guide/playground" },
        ],
        sidebar: {
          "/ja/guide/": [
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
          ],
          "/ja/spec/": specSidebar(join(docs, "ja/spec"), "/ja/spec/", {
            language: "言語",
            stdlib: "標準ライブラリ",
            routing: "ルーティング",
            style: "スタイル",
            forms: "フォーム",
            http: "HTTP と保存",
            lifecycle: "ライフサイクル",
            testing: "テスト",
            tools: "コマンドと編集",
            runtime: "ビルドと実行",
            errors: "エラー",
          }),
        },
      },
    },
  },
});
