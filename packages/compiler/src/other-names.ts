import { levenshtein, nearestNames } from "@kumikijs/runtime/text-distance";
import { listing } from "./listing.ts";

/** How a name of another language is said here: by another name, or by an expression of this one. */
type Said = readonly string[] | { readonly reads: string; readonly write: string };

/** The names, each a word of `written`, that other languages have for one thing, and its name here. */
type Row = readonly [written: string, said: Said];

/**
 * What each kind of thing another language names is called here. An expression is said where no
 * member does the same, and holds for a receiver that has the member it `reads`.
 */
const ROWS = {
  member: [
    ["toLowerCase toLower lowercase downcase", ["lower"]],
    ["toUpperCase toUpper uppercase upcase", ["upper"]],
    ["hasPrefix", ["starts-with"]],
    ["hasSuffix", ["ends-with"]],
    ["strip", ["trim"]],
    ["substring substr", ["slice"]],
    ["toString toText str", ["show"]],
    ["toNumber", ["parse-int", "parse-float"]],
    ["toInt", ["to-int", "parse-int"]],
    ["toFloat", ["to-float", "parse-float"]],
    ["encodeURIComponent", ["url-encode"]],
    ["append pushBack", ["push"]],
    ["unshift pushFront", ["prepend"]],
    ["extend concatenate", ["concat"]],
    ["reduce foldl foldLeft inject", ["fold"]],
    ["includes include contains has member", ["contains", "has"]],
    ["first", ["head"]],
    ["rest", ["tail"]],
    ["distinct uniq dedupe", ["unique"]],
    ["count len length size", ["length", "size"]],
    ["toArray collect", ["to-list"]],
    ["andThen chain bind", ["flat-map"]],
    ["set put", ["insert"]],
    ["delete del", ["remove"]],
    ["intersection", ["intersect"]],
    ["difference", ["diff"]],
    ["unwrap unwrapOr getOrElse orElse valueOr withDefault", ["get-or"]],
    ["unwrapErr", ["get-err"]],
    ["isPresent isJust", ["is-some"]],
    ["isAbsent isNothing", ["is-none"]],
    ["any some exists", { reads: "find", write: ".find(…).is-some" }],
    ["every all", { reads: "find", write: ".find(!(…)).is-none" }],
    ["take", { reads: "slice", write: ".slice(0, n)" }],
    ["drop skip", { reads: "slice", write: ".slice(n)" }],
  ],
  type: [
    ["String Str", ["Text"]],
    ["Boolean", ["Bool"]],
    ["Integer Long", ["Int"]],
    ["Double Decimal", ["Float"]],
    ["Number", ["Int", "Float"]],
    ["Void", ["Unit"]],
    ["Array Vec Vector Seq", ["List"]],
    ["Dict Dictionary HashMap", ["Map"]],
    ["HashSet", ["Set"]],
    ["Maybe Optional", ["Option"]],
    ["Either", ["Result"]],
    ["Date DateTime Timestamp Instant", ["Time"]],
  ],
  tile: [
    ["checkbox", ["check"]],
    ["div container view wrapper", ["box"]],
    ["col vstack", ["column"]],
    ["hstack", ["row"]],
    ["section header footer main nav aside sidebar article", ["region"]],
    ["hr separator", ["divider"]],
    ["p span paragraph", ["text"]],
    ["h1 h2 h3 h4 h5 h6 title", ["heading"]],
    ["a anchor", ["link"]],
    ["img picture", ["image"]],
    ["btn", ["button"]],
    ["textfield textinput textbox", ["input"]],
    ["dropdown combobox", ["select"]],
    ["toggle", ["switch"]],
    ["range", ["slider"]],
    ["ul ol", ["list"]],
    ["li", ["list-item"]],
    ["thead", ["table-head"]],
    ["tbody", ["table-body"]],
    ["tr", ["table-row"]],
    ["td th", ["table-cell"]],
    ["dialog", ["modal"]],
    ["sheet", ["drawer"]],
    ["snackbar", ["toast"]],
    ["accordion disclosure", ["details"]],
    ["loader loading", ["spinner"]],
    ["outlet routerOutlet", ["route-outlet"]],
  ],
  value: [["none nothing nil undefined", ["None"]]],
  predicate: [
    ["minLength minLen lenMin lenGe", { reads: "len-gt", write: "len-gt(N - 1)" }],
    ["maxLength maxLen lenMax lenLe", { reads: "len-lt", write: "len-lt(N + 1)" }],
    ["length len", ["len-eq"]],
    ["notEmpty required", ["nonempty"]],
    ["min max range", ["between"]],
    ["pattern matches match regexp", ["regex"]],
    ["enum in", ["one-of"]],
  ],
  capability: [
    ["http.fetch http.request", ["http.get"]],
    ["http.update", ["http.put", "http.patch"]],
    ["storage.get localStorage.get localStorage.read", ["storage.read"]],
    ["storage.set storage.save localStorage.set localStorage.write", ["storage.write"]],
    ["sessionStorage.get sessionStorage.read", ["session.read"]],
    ["sessionStorage.set sessionStorage.write", ["session.write"]],
    ["indexedDb.read idb.read", ["indexed.read"]],
    ["indexedDb.write idb.write", ["indexed.write"]],
    ["indexedDb.delete idb.delete", ["indexed.delete"]],
    ["nav.navigate nav.go router.push", ["nav.push"]],
    ["clipboard.copy", ["clipboard.write"]],
    ["file.download file.write fs.write download.file", ["file.save"]],
    ["toast.show notification.send notification.push", ["notification.show"]],
    ["console.log log.info", ["log.write"]],
    ["geolocation.read geo.get", ["geo.read"]],
  ],
} as const satisfies Record<string, readonly Row[]>;

type NameKind = keyof typeof ROWS;

/** `name` without the case and the separators by which languages spell one name differently. */
const plain = (name: string): string => name.replace(/[-_]/g, "").toLowerCase();

const table = (rows: readonly Row[]): ReadonlyMap<string, Said> =>
  new Map(rows.flatMap(([written, said]) => written.split(" ").map((w) => [plain(w), said])));

const SAID: Record<NameKind, ReadonlyMap<string, Said>> = {
  member: table(ROWS.member),
  type: table(ROWS.type),
  tile: table(ROWS.tile),
  value: table(ROWS.value),
  predicate: table(ROWS.predicate),
  capability: table(ROWS.capability),
};

/** Names of other languages that mean one thing, and what is written for it here. */
export type OtherNames = { readonly written: readonly string[]; readonly here: readonly string[] };

/** Every name of another language the checker answers, a member with its `.`. */
export const OTHER_NAMES: readonly OtherNames[] = Object.entries(ROWS).flatMap(([kind, rows]) => {
  const shown = (name: string) => (kind === "member" ? `.${name}` : name);
  return rows.map(([written, said]: Row) => ({
    written: written.split(" ").map(shown),
    here: "write" in said ? [said.write] : said.map(shown),
  }));
});

/** What was likely meant by a name nothing has. */
export type Meant = {
  /** The names it may be, each one of the candidates. */
  readonly names: readonly string[];
  /** What to write instead, where no one name says it. */
  readonly write?: string;
};

const kebabCase = (name: string): string =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replaceAll("_", "-")
    .toLowerCase();

const NOTHING: Meant = { names: [] };

/** Whether `meant` says anything. */
export const isMeant = ({ names, write }: Meant): boolean =>
  names.length > 0 || write !== undefined;

/**
 * The one of `candidates` that `written`, a name of `kind` none of them is, is another spelling of:
 * in another case or with other separators, or in another language.
 */
export function respelled(written: string, kind: NameKind, candidates: Iterable<string>): Meant {
  const pool = new Set(candidates);
  const key = plain(written);
  const recased = [...pool].filter((name) => name !== written && plain(name) === key);
  if (recased.length > 0) return { names: recased.sort() };
  const said = SAID[kind].get(key);
  if (said === undefined) return NOTHING;
  if ("write" in said) return pool.has(said.reads) ? { names: [], write: said.write } : NOTHING;
  return { names: said.filter((name) => name !== written && pool.has(name)) };
}

/**
 * What was likely meant by `written`, a name of `kind` that none of `candidates` is: what it is
 * another spelling of, or else the nearest. At one distance a `preferred` candidate outranks the
 * rest.
 */
export function meantBy(
  written: string,
  kind: NameKind,
  candidates: Iterable<string>,
  preferred: Iterable<string> = [],
): Meant {
  const pool = new Set(candidates);
  const same = respelled(written, kind, pool);
  if (isMeant(same)) return same;
  const near = nearestNames(written, pool, preferred);
  const names = near.length > 0 ? near : nearestNames(kebabCase(written), pool, preferred);
  // Two letters swapped are two edits, and a likelier slip than two others.
  const swapped = names.filter((name) => letters(name) === letters(written));
  return {
    names: swapped.length > 0 ? swapped : names.filter((name) => isNear(written, name)),
  };
}

const letters = (name: string): string => [...name].sort().join("");

/**
 * Whether `written` is `name` with a slip or two: one edit for every three letters, as two make a
 * short name another one, or two letters swapped.
 */
function isNear(written: string, name: string): boolean {
  const edits = Math.min(levenshtein(written, name), levenshtein(kebabCase(written), name));
  const most = Math.floor(Math.max(written.length, name.length) / 3);
  return edits <= most;
}

/** A message's end that names `meant`, each name as `show` writes it, or `""` where nothing is. */
export function didYouMean(
  { names, write }: Meant,
  show: (name: string) => string = (name) => name,
  join = " — ",
): string {
  if (write !== undefined) return `${join}write "${write}"`;
  if (names.length === 0 || names.length > 3) return "";
  const quoted = names.map((name) => `"${show(name)}"`);
  return `${join}did you mean ${listing(quoted, "or")}?`;
}
