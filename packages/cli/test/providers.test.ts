import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type BuildOptions, buildFile, providerProblems, smokeFile } from "@kumikijs/cli";
import { parseSource } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import type { ProgramDiagnostic } from "../src/diagnostic.ts";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { tempDir } from "./helpers/files.ts";

const PROGRAM = `slot said : Text = "nothing"
effect pay cap=payments.charge in=Int out=Result(Text, {message: Text})
reducer go on=ui.click(Pay) do= emit pay(500)
reducer ok on=pay.ok($r, _) do= said := $r
reducer no on=pay.err($e, _) do= said := $e.message
tile Pay = button(text="Pay")
tile Home = page(text(said), Pay)
app A caps=[payments.charge] routes={"/" -> Home} init=[]
`;
const REGISTERED = ["payments.charge"];
const CHARGE = `"payments.charge": (yen) => ({ kind: "ok", value: "paid " + yen })`;

/** The program in `src/` of a project, with `files` beside it, each under its path from there. */
function project(files: Record<string, string>, registered = REGISTERED): string {
  const root = tempDir();
  const src = join(root, "src");
  const all = {
    "../package.json": "{}",
    "kumiki.caps.json": JSON.stringify({ capabilities: registered }),
    "app.kumiki": PROGRAM,
    ...files,
  };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(src, path)), { recursive: true });
    writeFileSync(join(src, path), text);
  }
  return join(src, "app.kumiki");
}

const built = async (file: string, options: BuildOptions = {}) => {
  const report = await buildFile(file, join(dirname(file), "out"), options);
  if (report.kind === "fail") throw new Error(report.errors.map((e) => e.message).join("\n"));
  return report;
};

describe("the providers beside a program", () => {
  it("answer its effects in a smoke, with what they import and the .env beside the program", async () => {
    const file = project({
      ".env": "VITE_RATE=3",
      "lib/charge.ts": `export const charge = (yen: number) => "paid " + yen * Number(import.meta.env.VITE_RATE);`,
      "kumiki.providers.ts": `import { charge } from "./lib/charge";
export default { "payments.charge": (yen: number) => ({ kind: "err", value: { message: charge(yen) } }) };`,
      "app.kumiki": PROGRAM.replace("said := $e.message", "said := panic($e.message)"),
    });
    const report = await smokeFile(file, REGISTERED);
    expect(report.waiting).toEqual([]);
    expect(report.issues.map(({ message }) => message)).toEqual([
      expect.stringContaining("paid 1500"),
    ]);
  });

  it("come after the results a smoke is given", async () => {
    const file = project({
      "kumiki.providers.ts": `export default { "payments.charge": () => { throw new Error("asked"); } };`,
      "app.effects.json": '{"pay": [{"outcome": "ok", "value": "paid"}]}',
      "app.kumiki": PROGRAM.replace("said := $e.message", "said := panic($e.message)"),
    });
    expect(await smokeFile(file, REGISTERED)).toMatchObject({ ok: true, waiting: [] });
  });

  it("go into a build as a script of their own, which is named with the files written", async () => {
    const file = project({ "kumiki.providers.ts": `export default { ${CHARGE} };` });
    expect((await built(file)).companions).toContain("providers.js");
    const { stdout } = runCli(["build", file, join(dirname(file), "out")]);
    expect(stdout).toContain("index.html, providers.js, app.js");
  });

  it("stay out of a module, whose page passes its own", async () => {
    const file = project({ "kumiki.providers.ts": "export default {};" });
    const { companions, warnings } = await built(file, { module: true });
    expect(companions).not.toContain("providers.js");
    expect(warnings).toEqual([]);
  });

  it.each([
    ["no default export of", "has no default export", "export const a = 1;"],
    [
      "no place for a stylesheet of",
      "no place for providers.css",
      'import "./a.css"; export default {};',
    ],
  ])("stop a build that has %s it", async (_, problem, source) => {
    const file = project({ "kumiki.providers.ts": source, "a.css": "a { color: red }" });
    await expect(built(file)).rejects.toThrow(problem);
  });

  it("say which file threw as a smoke loaded it", async () => {
    const file = project({
      "kumiki.providers.ts": 'throw new Error("no key"); export default {};',
    });
    await expect(smokeFile(file, REGISTERED)).rejects.toThrow(
      `${join(dirname(file), "kumiki.providers.ts")} threw as it loaded: no key`,
    );
  });
});

describe("what is said of the providers", () => {
  const problemsOf = async (file: string, isPage = false, registered = REGISTERED) =>
    (await providerProblems(parseSource(PROGRAM).program, file, registered, { isPage })).map(
      ({ code, message, pos }) => {
        const at = pos.file ? `${pos.file.path}:${pos.file.line}:${pos.col}` : `:${pos.line}`;
        return `${code} ${at} ${message}`;
      },
    );
  const warningsOf = (source: string, registered = REGISTERED) =>
    problemsOf(project({ "kumiki.providers.ts": source }), false, registered);

  const NO_PROVIDER =
    'W0230 :2 effect "pay" fails on every call: kumiki.providers.ts has no provider for "payments.charge"';

  it.each([
    ["the object itself", `export default { ${CHARGE} };`],
    ["a constant", `const all = { ${CHARGE} };\nexport default all;`],
    [
      "one with its type",
      `const all: P = { ${CHARGE} } as const;\nexport default all satisfies P;`,
    ],
    ["a standard one", `export default { ${CHARGE}, "clipboard.read": read };`],
  ])("is nothing where %s gives each", async (_, source) => {
    expect(await warningsOf(source)).toEqual([]);
  });

  it("is that a registered capability has none", async () => {
    expect(await warningsOf("export default {};")).toEqual([NO_PROVIDER]);
  });

  it("is that one has a name which is not registered, where it is", async () => {
    const source = `const all = {\n  "payments.chrage": charge,\n  'mail.send'() {},\n};\nexport default all;`;
    expect(await warningsOf(source)).toEqual([
      'W0245 kumiki.providers.ts:2:3 no effect can use the provider of "payments.chrage", which no kumiki.caps.json registers — did you mean "payments.charge"?',
      'W0245 kumiki.providers.ts:3:3 no effect can use the provider of "mail.send", which no kumiki.caps.json registers',
      NO_PROVIDER,
    ]);
  });

  it.each([
    ["more is put into it", 'const all = {};\nall["payments.charge"] = f;\nexport default all;'],
    ["a function is given it", "const all = {};\nObject.assign(all, more);\nexport default all;"],
    ["others are spread into it", "export default { ...others };"],
    ["a name is worked out", "export default { [name]: charge };"],
    ["a function makes it", "export default make();"],
    ["it is changed later", `let all = {};\nall = more;\nexport default all;`],
    ["it comes from another file", 'export { all as default } from "./all";'],
  ])("is not that one is missing where %s", async (_, source) => {
    expect(await warningsOf(source)).toEqual([]);
  });

  it("is that the page has none where there is no file, and nothing of what another page has", async () => {
    const file = project({});
    expect(await problemsOf(file, true)).toEqual([
      'W0230 :2 effect "pay" fails on every call: no kumiki.providers.ts gives the page a provider for "payments.charge"',
    ]);
    expect(await problemsOf(file)).toEqual([]);
    expect((await built(file)).warnings.map(({ code }) => code)).toEqual(["W0230"]);
  });

  it("is printed by check, in the file it is about", SPAWN, () => {
    const file = project({ "kumiki.providers.ts": `export default {\n  "a.b": f, ${CHARGE} };` });
    const { stdout, code } = runCli(["check", file, "--json"]);
    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toEqual([
      expect.objectContaining<Partial<ProgramDiagnostic>>({
        code: "W0245",
        file: "kumiki.providers.ts",
        line: 2,
        col: 3,
      }),
    ]);
  });
});
