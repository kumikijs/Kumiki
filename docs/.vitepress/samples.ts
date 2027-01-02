import { posix } from "node:path";
import {
  compile,
  type KumikiError,
  lex,
  onlyHostAnswers,
  parse,
  parseFailure,
  STANDARD_CAPABILITIES,
} from "@kumikijs/compiler";
import type { MarkdownRenderer } from "vitepress";

/**
 * What the info string of a `kumiki` block says of its text:
 *
 * - nothing: a whole program
 * - `fragment`: definitions of a program, which an `app` is added to where there is none
 * - `part`: definitions of the one program that the `part` blocks of its page make together, where
 *   a later block may write a definition again; `part ./other.md` goes on with that page's program
 * - `invalid E0201 W0222`: a program or a fragment that has exactly these diagnostics
 * - `uncompiled <reason>`: no definitions, so not compiled
 */
type Sample = { info: string; text: string; page: string; line: number };

/** The checks that only an option of the compiler turns on, by the code each reports. */
const OPTED_IN: Readonly<Record<string, object>> = {
  E0212: { strictSelectorId: true },
  E0701: { strictA11y: true },
  E0702: { strictA11y: true },
  E0703: { strictA11y: true },
  E0704: { strictIcons: true, iconNames: new Set<string>() },
  E0705: { strictA11y: true },
  E0706: { strictA11y: true },
};

/** The fenced `kumiki` blocks of a page. */
function samplesOf(md: MarkdownRenderer, page: string, source: string): Sample[] {
  return md.parse(source, {}).flatMap((token) => {
    const [lang, info = ""] = token.info.trim().split(/\s+(.*)/s);
    if (token.type !== "fence" || lang !== "kumiki") return [];
    // A `[title]` names the tab of a code group.
    return [
      {
        info: info.replace(/\[[^\]]*\]$/, "").trim(),
        text: token.content,
        page,
        line: (token.map?.[0] ?? 0) + 1,
      },
    ];
  });
}

/** `text` with an `app` that has the capabilities of its effects, unless it has one. */
function withApp(text: string): string {
  let defs: ReturnType<typeof parse>["defs"];
  try {
    ({ defs } = parse(lex(text)));
  } catch {
    return text;
  }
  if (defs.some((d) => d.kind === "AppDef")) return text;
  const own = defs.flatMap((d) => (d.kind === "EffectDef" ? [d.cap] : []));
  const handled = [...STANDARD_CAPABILITIES].filter((cap) => !onlyHostAnswers(cap));
  const caps = [...new Set([...handled, ...own])].join(", ");
  return `${text}
tile SampleHome = page()
app SampleApp caps=[${caps}] routes={"/" -> SampleHome, "/*" -> SampleHome} init=[]
`;
}

function diagnose(text: string, options: object): KumikiError[] {
  // A capability that an effect of the sample names is one that its host is taken to register.
  const capabilities = [...text.matchAll(/\bcap\s*=\s*([\w.-]+)/g)]
    .map(([, cap = ""]) => cap)
    .filter((cap) => !STANDARD_CAPABILITIES.has(cap));
  try {
    const result = compile(text, {
      runtimeSpecifier: "@kumikijs/runtime",
      capabilities,
      readEpisodeLog: () => "",
      ...options,
    });
    return result.kind === "ok" ? result.warnings : [...result.errors, ...result.warnings];
  } catch (e) {
    return [parseFailure(e)];
  }
}

function parseProblem(text: string): KumikiError | undefined {
  try {
    parse(lex(text));
    return undefined;
  } catch (e) {
    return parseFailure(e);
  }
}

type Definition = { id: string; text: string };

/** The definitions written in `text`, or none where it does not parse. */
function definitionsOf(text: string): Definition[] {
  let defs: ReturnType<typeof parse>["defs"];
  try {
    ({ defs } = parse(lex(text)));
  } catch {
    return [];
  }
  const lines = text.split("\n");
  return defs.map((def, i) => ({
    id: `${def.kind} ${def.name}`,
    text: lines.slice(def.pos.line - 1, (defs[i + 1]?.pos.line ?? Infinity) - 1).join("\n"),
  }));
}

/** The diagnostics of `part` in the program it makes with the definitions `before` and `after` it. */
function diagnosePart(part: string, before: Definition[], after: Definition[]): KumikiError[] {
  // What a part leaves open is reported at the token after it, which in the program is another's.
  const unfinished = parseProblem(part);
  if (unfinished) return [unfinished];
  const program = new Map<string, string>();
  for (const { id, text } of before) program.set(id, text);
  for (const { id, text } of after) {
    // The `app` is the finished one, since a page may give it what a definition needs afterwards.
    if (!program.has(id) || id.startsWith("AppDef ")) program.set(id, text);
  }
  for (const { id } of definitionsOf(part)) program.delete(id);
  const length = part.split("\n").length;
  return diagnose(withApp([part, ...program.values()].join("\n")), {}).filter(
    (d) => d.pos.line <= length,
  );
}

const shown = (found: readonly KumikiError[]) =>
  found.map((d) => `${d.code} at ${d.pos.line}:${d.pos.col}: ${d.message}`);

const isPart = ({ info }: Sample) => info.split(/\s+/)[0] === "part";

/** What keeps a sample from being what its info string says it is, if anything. */
function problemOf(sample: Sample, partsOf: (page: string) => Sample[]): string | undefined {
  const { info, text, page, line } = sample;
  const [kind = "", ...rest] = info.split(/\s+/);
  if (kind === "part") {
    const earlier = rest.flatMap((other) => partsOf(posix.join(posix.dirname(page), other)));
    const own = partsOf(page);
    const before = [...earlier, ...own.filter((part) => part.line < line)];
    const after = own.filter((part) => part.line > line);
    const found = diagnosePart(
      text,
      before.flatMap((part) => definitionsOf(part.text)),
      after.flatMap((part) => definitionsOf(part.text)),
    );
    return found.length > 0 ? shown(found).join("\n  ") : undefined;
  }
  if (kind === "uncompiled") {
    return rest.length > 0 ? undefined : "says no reason why it is not compiled";
  }
  const expected = kind === "invalid" ? rest : [];
  if (!["", "fragment", "invalid"].includes(kind))
    return `is marked "${info}", which means nothing`;
  if (kind === "invalid" && expected.length === 0) return "names no code that it is invalid for";
  const options = Object.assign({}, ...expected.map((code) => OPTED_IN[code] ?? {}));
  const completed = kind === "" || expected.includes("E0003") ? text : withApp(text);
  const found = diagnose(completed, options);
  const codes = new Set(found.map((d) => d.code));
  const missing = expected.filter((code) => !codes.has(code));
  const others = found.filter((d) => !expected.includes(d.code));
  if (missing.length === 0 && others.length === 0) return undefined;
  return [...missing.map((code) => `has no ${code}`), ...shown(others)].join("\n  ");
}

/** Every `kumiki` block of the pages that is not what it is marked as. */
export function sampleProblems(
  md: MarkdownRenderer,
  pages: readonly string[],
  read: (page: string) => string,
): string[] {
  const partsOf = (page: string) => samplesOf(md, page, read(page)).filter(isPart);
  return pages.flatMap((page) =>
    samplesOf(md, page, read(page)).flatMap((sample) => {
      const problem = problemOf(sample, partsOf);
      return problem === undefined ? [] : [`${page}:${sample.line}: ${problem}`];
    }),
  );
}
