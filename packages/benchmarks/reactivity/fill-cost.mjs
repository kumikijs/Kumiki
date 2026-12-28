// Cost of filling a collection in one run.
//
// Indexing a list by id, or collecting ids into a Set, writes one entry at a
// time, and a Map, a Set and a List are values: nothing that holds one may see
// it change. Copying the collection at each write keeps that promise at a cost
// that grows with the square of its size. A run writes into the one copy it
// made instead (docs/spec/runtime.md), so twice the entries should take about
// twice the time.
//
// `x2` is that growth: a row's median over the median of the row at half its
// size. About 2 is a linear cost, about 4 a quadratic one.
//
// Run:
//   pnpm --filter @kumikijs/benchmarks measure:fills

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { compile } from "@kumikijs/compiler";
import { summarize } from "./stats.mjs";

const SIZES = [1_250, 2_500, 5_000, 10_000, 20_000];
const WARMUP = 3;
const ITERATIONS = 15;
/** What 10,000 entries may take: past it, a page drops frames it need not. */
const BUDGET = { size: 10_000, ms: 100 };

const SOURCE = `
type ItemId = nominal Text where nonempty
type Item = {id: ItemId, kind: Text}
slot xs     : List(Item)            = []
slot byId   : Map(ItemId, Item)     = {}
slot ids    : Set(ItemId)           = []
slot groups : Map(Text, List(Item)) = {}
slot rows   : List(Item)            = []
fn indexed(xs: List(Item)) -> Map(ItemId, Item) = xs.fold({}, $1.insert($2.id, $2))
reducer for-map  on=ui.click(Go) do= for x in xs { byId[x.id] := x }
reducer fold     on=ui.click(Go) do= byId := indexed(xs)
reducer to-map   on=ui.click(Go) do= byId := xs.to-map($1.id)
reducer for-set  on=ui.click(Go) do= for x in xs { ids := ids.add(x.id) }
reducer for-list on=ui.click(Go) do= for x in xs { rows := rows.push(x) }
reducer for-group on=ui.click(Go) do=
    for x in xs { groups[x.kind] := groups.get-or(x.kind, []).push(x) }
tile Go = button(text="fill")
app FillBench
    caps   = []
    routes = {"/" -> Go}
    init   = []
`;

const FORMS = [
  { reducer: "for-map", form: "for, m[k] := x" },
  { reducer: "fold", form: "fold, insert" },
  { reducer: "to-map", form: "to-map" },
  { reducer: "for-set", form: "for, s.add(x)" },
  { reducer: "for-list", form: "for, xs.push(x)" },
  { reducer: "for-group", form: "for, m[k] := ….push(x)" },
];

async function loadApp(source) {
  const result = compile(source, {
    runtimeSpecifier: import.meta.resolve("@kumikijs/runtime"),
    exportApp: true,
  });
  if (result.kind !== "ok") {
    const detail = result.errors.map((e) => `${e.code} ${e.message}`).join("\n");
    throw new Error(`compile failed:\n${detail}`);
  }
  const file = join(mkdtempSync(join(tmpdir(), "kumiki-fill-")), "app.mjs");
  writeFileSync(file, result.js);
  return (await import(pathToFileURL(file).href)).default;
}

const app = await loadApp(SOURCE);

/** Items whose ids are as long as the ones `fresh` makes, in 20 kinds. */
const items = (size) =>
  Array.from({ length: size }, (_, i) => ({
    id: `00000000-0000-7000-8000-${String(i).padStart(12, "0")}`,
    kind: `kind-${i % 20}`,
  }));

function measure({ reducer, form }, size) {
  const { apply } = app.reducers.find((r) => r.name === reducer);
  app.live.xs = items(size);
  const run = () => {
    const t0 = performance.now();
    const { rejected } = apply(app.live, {});
    const took = performance.now() - t0;
    if (rejected.length > 0) throw new Error(`"${reducer}" was refused at ${size}`);
    return took;
  };
  for (let i = 0; i < WARMUP; i++) run();
  const { median, p90 } = summarize(Array.from({ length: ITERATIONS }, run));
  return { form, size, medianMs: median, p90Ms: p90 };
}

const rows = FORMS.flatMap((form) => {
  let half;
  return SIZES.map((size) => {
    const row = measure(form, size);
    const growth = half === undefined ? undefined : row.medianMs / half;
    half = row.medianMs;
    return { ...row, growth };
  });
});

// ----- report -----

const headers = ["form", "entries", "median ms", "p90 ms", "x2"];
const cells = rows.map((r) => [
  r.form,
  String(r.size),
  r.medianMs.toFixed(2),
  r.p90Ms.toFixed(2),
  r.growth === undefined ? "" : r.growth.toFixed(1),
]);
const widths = headers.map((h, i) => Math.max(h.length, ...cells.map((c) => c[i].length)));
const line = (c) =>
  c.map((v, i) => (i === 0 ? v.padEnd(widths[i]) : v.padStart(widths[i]))).join("  ");
console.log("\nFill cost — what one run takes to fill a collection\n");
console.log(line(headers));
console.log(widths.map((w) => "-".repeat(w)).join("  "));
for (const c of cells) console.log(line(c));
console.log(
  "\n`x2` = the median over the one at half the entries: about 2 is linear, 4 quadratic.\n",
);

const over = rows.filter((r) => r.size === BUDGET.size && r.medianMs > BUDGET.ms);
if (over.length > 0) {
  const detail = over.map((r) => `${r.form} (${r.medianMs.toFixed(0)} ms)`).join(", ");
  console.warn(`⚠ over ${BUDGET.ms} ms at ${BUDGET.size} entries: ${detail}`);
}

console.log(
  JSON.stringify({ benchmark: "fill-cost", warmup: WARMUP, iterations: ITERATIONS, rows }, null, 2),
);
