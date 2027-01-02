import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { feature } from "@kumikijs/examples";
import { beforeEach, describe, expect, it } from "vitest";
import { CHILD_TIMEOUT_MS, runCli, SPAWN, spawnCli, waitFor } from "./helpers/cli.ts";
import { tempDir } from "./helpers/files.ts";
import { CUSTOM_CAP_SRC } from "./helpers/sources.ts";

const CUSTOM_CAP_TEST = `${CUSTOM_CAP_SRC}test starts =
    tile-test App
        given  = {slots: {sent: 0}}
        expect = column(B, text("0"))
`;

it("kumiki smoke runs a file whose capability is declared in kumiki.caps.json", SPAWN, () => {
  const { stdout, code } = runCli(["smoke", feature("91-custom-capability")]);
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
  /** The arguments each verb that edits the source is run with, for an edit it can make. */
  const EDIT_ARGS: Record<string, () => string[]> = {
    add: () => [source, "slot", "more", "Int = 0"],
    replace: () => [source, "slot.sent", "Int = 1"],
    edit: () => [source, "slot.sent", JSON.stringify({ "body:1": "replace '0' -> '2'" })],
    rename: () => [source, "slot.sent", "count"],
    remove: () => [source, "reducer.untracked"],
  };
  const edits = Object.entries(EDIT_ARGS);

  it.each(verbs)(
    "%s names the directories it searched when there is no manifest",
    SPAWN,
    (verb, args) => {
      const { out, code } = runCli([verb, ...args()]);
      expect(code).toBe(1);
      expect(out).toContain(`(no kumiki.caps.json found; searched: ${join(root, "src")}, ${root})`);
    },
  );

  it.each(edits)(
    "%s is written beside an unknown capability, and names it",
    SPAWN,
    (verb, args) => {
      const { out, code } = runCli([verb, ...args()]);
      expect(code).toBe(0);
      expect(out).toMatch(/^ {2}already there: E0302 at \d+:\d+ in app\.A: /m);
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

  it.each(edits)("%s takes a capability the manifest registers", SPAWN, (verb, args) => {
    writeManifest(["telemetry.track"]);
    const { out, code } = runCli([verb, ...args()]);
    expect(out).not.toContain("rejected");
    expect(code).toBe(0);
  });

  it("rejects an edit under a manifest it cannot read, naming it", SPAWN, () => {
    const manifest = written("kumiki.caps.json", "{");
    const { out, code } = runCli(["rename", source, "slot.sent", "count"]);
    expect(code).toBe(1);
    expect(out).toContain(`rename rejected: capability manifest error: ${manifest}: invalid JSON`);
    expect(readFileSync(source, "utf8")).toBe(CUSTOM_CAP_SRC);
  });

  it.each(verbs)("%s stops at a manifest it cannot read, naming it", SPAWN, (verb, args) => {
    const manifest = written("kumiki.caps.json", "{");
    const { stdout, stderr, code } = runCli([verb, ...args()]);
    expect(stderr).toContain(`capability manifest error: ${manifest}: invalid JSON`);
    expect(stdout).toBe("");
    expect(code).toBe(1);
  });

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

  // Three waits of up to CHILD_TIMEOUT_MS each, and SPAWN's margin over one for the stop.
  it("test --watch reads the manifest again for each run", {
    timeout: 2 * CHILD_TIMEOUT_MS + SPAWN.timeout,
  }, async () => {
    writeFileSync(source, CUSTOM_CAP_TEST);
    writeManifest([]);
    const cli = spawnCli(["test", source, "--watch"]);
    const output = (): string => cli.stdout + cli.stderr;
    try {
      await waitFor(cli, () => cli.stdout.includes("watching for changes"), "the first run");
      expect(output()).toContain("E0302");

      written("kumiki.caps.json", "{");
      writeFileSync(source, `${CUSTOM_CAP_TEST}\n`);
      await waitFor(cli, () => output().includes("invalid JSON"), "the unreadable manifest");

      writeManifest(["telemetry.track"]);
      writeFileSync(source, CUSTOM_CAP_TEST);
      await waitFor(cli, () => output().includes("1/1 passed"), "the run under the manifest");
    } finally {
      await cli.stop();
    }
  });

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
