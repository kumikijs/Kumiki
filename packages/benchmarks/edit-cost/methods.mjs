// What each way of making one change costs in tokens, when nothing is read or written but what
// that way needs:
//
//   rewrite   read the files the change touches, print them again whole
//   replace   read the same files, then run a script that swaps the lines that change
//   cli       list the definitions, view the ones that change, apply a patch of whole definitions
//
// The first two are open to React and Kumiki alike, the last to Kumiki alone. Each change is made
// for real: what a replace or a patch leaves must be the changed program.
//
//   tsx edit-cost/methods.mjs

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { encode } from "gpt-tokenizer/encoding/o200k_base";
import { bodyOf } from "../../cli/src/mutate/definition-text.ts";
import { patchApplyFile } from "../../cli/src/mutate.ts";
import { describeLines, listDefs, loadSource, viewDef } from "../../cli/src/store.ts";
import { swaps } from "./swaps.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const benchmarks = join(here, "..");
const tokens = (text) => encode(text).length;

/** Every file under `dir` by its path from there. */
function tree(dir) {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) =>
    e.isFile(),
  );
  return new Map(
    files
      .map((e) => join(e.parentPath, e.name))
      .sort()
      .map((path) => [
        path.slice(dir.length + 1).replaceAll("\\", "/"),
        readFileSync(path, "utf8"),
      ]),
  );
}

const one = (name, path) => new Map([[name, readFileSync(path, "utf8")]]);

const todomvc = join(here, "apps", "todomvc");
const board = join(here, "apps", "project-board");
const v6 = join(benchmarks, "learning-cost", "v6-change-request");
const scenarios = join(benchmarks, "size-comparison", "scenarios");

/** Each change, with the sources before it and the files it leaves different. */
const CHANGES = [
  ...readdirSync(scenarios)
    .sort()
    .map((name) => ({
      name: `TodoMVC: ${name.slice(3).replaceAll("-", " ")}`,
      kumiki: {
        before: one("app.kumiki", join(todomvc, "kumiki", "app.kumiki")),
        after: one("app.kumiki", join(scenarios, name, "kumiki-modified.kumiki")),
      },
      react: {
        before: tree(join(todomvc, "react", "src")),
        after: one("App.tsx", join(scenarios, name, "react-modified.tsx")),
      },
    })),
  {
    name: "Project board: the three requests",
    kumiki: {
      before: one("app.kumiki", join(v6, "base.kumiki")),
      after: one("app.kumiki", join(v6, "reference", "app.kumiki")),
    },
    react: {
      before: tree(join(board, "react", "src")),
      after: tree(join(board, "react", "changed")),
    },
  },
];

const printed = (files) => [...files].map(([name, text]) => `${name}\n${text}`).join("\n");
const cost = (read, written) => ({ read: tokens(read), written: tokens(written) });
const listing = (before) => `${[...before.keys()].join("\n")}\n`;
const touched = ({ before, after }) => new Map([...after].map(([n]) => [n, before.get(n) ?? ""]));

function rewrite(change) {
  const { before, after } = change;
  return cost(listing(before) + printed(touched(change)), printed(after));
}

function replace(change) {
  const { before, after } = change;
  const script = [...after].map(([name, text]) => {
    const old = before.get(name) ?? "";
    const pairs = swaps(old, text);
    const made = pairs.reduce((s, [a, b]) => {
      if (s.split(a).length !== 2) throw new Error(`not once in ${name}: ${a}`);
      return s.replace(a, () => b);
    }, old);
    if (made !== text) throw new Error(`the swaps do not make ${name}`);
    return [
      `p = "${name}"; s = open(p).read()`,
      "for a, b in [",
      ...pairs.map(([a, b]) => `("""${a}""", """${b}"""),`),
      "]:",
      "    assert s.count(a) == 1; s = s.replace(a, b)",
      'open(p, "w").write(s)',
    ].join("\n");
  });
  return cost(
    listing(before) + printed(touched(change)),
    `python3 - <<'E'\n${script.join("\n")}\nE`,
  );
}

function cli({ before, after }) {
  const [[name, source]] = before;
  const [base, made] = [loadSource(source), loadSource(after.get(name))];
  const madeBody = (qname) => bodyOf(made, made.byQName.get(qname), "patch apply");
  const ops = [];
  const viewed = [];
  for (const [qname, { layer, name }] of base.byQName) {
    if (!made.byQName.has(qname)) ops.push({ op: "remove", layer, name });
    else if (viewDef(base, qname) !== viewDef(made, qname)) {
      viewed.push(qname);
      ops.push({ op: "replace", layer, name, body: madeBody(qname) });
    }
  }
  for (const [qname, { layer, name }] of made.byQName) {
    if (!base.byQName.has(qname)) ops.push({ op: "add", layer, name, body: madeBody(qname) });
  }
  const lines = ops.map((op) => JSON.stringify(op)).join("\n");

  const dir = mkdtempSync(join(tmpdir(), "edit-cost-cli-"));
  const program = join(dir, name);
  writeFileSync(program, source);
  writeFileSync(join(dir, "ops.jsonl"), lines);
  patchApplyFile(program, join(dir, "ops.jsonl"));
  const patched = loadSource(readFileSync(program, "utf8"));
  rmSync(dir, { recursive: true });
  // A patch puts one space where the source lined its definitions up with several.
  const spaced = (store, qname) => viewDef(store, qname)?.replace(/\s+/g, " ");
  const wrong = [...made.byQName.keys()].filter((q) => spaced(patched, q) !== spaced(made, q));
  if (wrong.length > 0 || patched.byQName.size !== made.byQName.size) {
    throw new Error(`the patch does not make the changed program: ${wrong.join(", ")}`);
  }

  const list = listDefs(base)
    .map((e) => `${e.layer.padEnd(8)} ${e.name}  (${describeLines(e)})\n`)
    .join("");
  const views = viewed.map((qname) => `${viewDef(base, qname)}\n`).join("");
  return cost(
    list + views,
    [
      `kumiki list ${name}`,
      `for d in ${viewed.join(" ")}; do kumiki view ${name} $d; done`,
      `kumiki patch apply ${name} /dev/stdin <<'E'\n${lines}\nE`,
    ].join("\n"),
  );
}

const measured = () =>
  CHANGES.map(({ name, react, kumiki }) => ({
    name,
    react: { rewrite: rewrite(react), replace: replace(react) },
    kumiki: { rewrite: rewrite(kumiki), replace: replace(kumiki), cli: cli(kumiki) },
  }));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rows = measured().flatMap(({ name, ...languages }) =>
    Object.entries(languages).flatMap(([language, methods]) =>
      Object.entries(methods).map(([method, tokens]) => ({ name, language, method, ...tokens })),
    ),
  );
  const totals = new Map();
  for (const { name, language, method, read, written } of rows) {
    const key = `${name.split(":")[0]} | ${language} | ${method}`;
    const sum = totals.get(key) ?? { read: 0, written: 0 };
    totals.set(key, { read: sum.read + read, written: sum.written + written });
  }
  const count = (n) => n.toLocaleString("en-US");
  console.log("| Change | Language | Method | Read | Written |\n|---|---|---|---:|---:|");
  for (const { name, language, method, read, written } of rows) {
    console.log(`| ${name} | ${language} | ${method} | ${count(read)} | ${count(written)} |`);
  }
  // What the sum costs where a token written is priced at five read, as all the models here have it.
  console.log("\n| App | Language | Method | Read | Written | Read + 5 × written |");
  console.log("|---|---|---|---:|---:|---:|");
  for (const [key, { read, written }] of totals) {
    console.log(`| ${key} | ${count(read)} | ${count(written)} | ${count(read + 5 * written)} |`);
  }
}
