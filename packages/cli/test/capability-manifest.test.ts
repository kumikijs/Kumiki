import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { feature } from "@kumikijs/examples";
import { beforeEach, describe, expect, it } from "vitest";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { tempDir } from "./helpers/files.ts";

const CUSTOM_CAP_SRC = `slot sent : Int = 0
effect track cap=telemetry.track in={name: Text} out=Result(Unit, Text)
reducer fire on=ui.click(B) do= emit track({name: "x"})
reducer untracked on=track.err($e) do= sent := 0
tile B = button(text="b")
tile App = column(B, text(sent.show))
app A caps=[telemetry.track] routes={"/" -> App, "/404" -> App} init=[]
`;

it("kumiki smoke runs a file whose capability is declared in kumiki.caps.json", SPAWN, () => {
  const { stdout, code } = runCli(["smoke", feature("27-custom-capability")]);
  expect(code).toBe(0);
  expect(stdout).toContain("ok");
});

describe("the verbs and the capability manifest", () => {
  /** `<root>/src/app.kumiki`, with `<root>/package.json`. */
  let root: string;
  let source: string;
  beforeEach(() => {
    root = tempDir();
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "p" }));
    source = join(root, "src", "app.kumiki");
    writeFileSync(source, CUSTOM_CAP_SRC);
  });

  const written = (name: string, text: string): string => {
    const file = join(root, name);
    writeFileSync(file, text);
    return file;
  };
  const writeManifest = (capabilities: string[]): string =>
    written("kumiki.caps.json", JSON.stringify({ capabilities }));

  it("reads a manifest at the project root, not only beside the source", SPAWN, () => {
    writeManifest(["telemetry.track"]);
    const { stdout, code } = runCli(["check", source]);
    expect(code).toBe(0);
    expect(stdout).toContain("ok");
  });

  const CLICK = { do: { clickText: "b" }, expect: { noErrors: true } };
  /** The arguments each verb that reads the source for diagnostics is run with. */
  const ARGS: Record<string, () => string[]> = {
    check: () => [source],
    build: () => [source, join(root, "out")],
    smoke: () => [source],
    run: () => [source, written("scenario.json", JSON.stringify({ steps: [CLICK] }))],
    test: () => [source],
    replay: () => [source, "--from-log", written("log.jsonl", "")],
    fix: () => [source],
  };
  const verbs = Object.entries(ARGS);

  it.each(verbs)(
    "%s names the directories it searched when there is no manifest",
    SPAWN,
    (verb, args) => {
      const { out, code } = runCli([verb, ...args()]);
      expect(code).toBe(1);
      expect(out).toContain(`(no kumiki.caps.json found; searched: ${join(root, "src")}, ${root})`);
    },
  );

  it.each(verbs)(
    "%s names the manifest it read when that manifest lacks the capability",
    SPAWN,
    (verb, args) => {
      const manifest = writeManifest(["telemetry.identify"]);
      const { out, code } = runCli([verb, ...args()]);
      expect(code).toBe(1);
      expect(out).toContain(`(registered capabilities come from ${manifest})`);
    },
  );

  it.each(verbs)(
    "%s warns of a manifest above any project, which the file passes against",
    SPAWN,
    (verb, args) => {
      rmSync(join(root, "package.json"));
      const manifest = writeManifest(["telemetry.track"]);
      const { out, code } = runCli([verb, ...args()]);
      expect(code).toBe(0);
      expect(out).toContain("W0225");
      expect(out).toContain(manifest);
    },
  );

  it("says nothing about manifests when the diagnostic is not about capabilities", SPAWN, () => {
    writeFileSync(
      source,
      `tile App = column(text(nope))\napp A caps=[] routes={"/" -> App, "/404" -> App} init=[]\n`,
    );
    const { stderr, code } = runCli(["check", source]);
    expect(code).toBe(1);
    expect(stderr).toContain("E0103");
    expect(stderr).not.toContain("kumiki.caps.json");
  });
});
