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
app SampleApp caps=[${caps}] routes={"/" -> SampleHome} init=[]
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

/** What keeps a sample from being what its info string says it is, if anything. */
function problemOf({ info, text }: Sample): string | undefined {
  const [kind = "", ...rest] = info.split(/\s+/);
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
  return [
    ...missing.map((code) => `has no ${code}`),
    ...others.map((d) => `${d.code} at ${d.pos.line}:${d.pos.col}: ${d.message}`),
  ].join("\n  ");
}

/** Every `kumiki` block of the pages that is not what it is marked as. */
export function sampleProblems(
  md: MarkdownRenderer,
  pages: readonly string[],
  read: (page: string) => string,
): string[] {
  return pages.flatMap((page) =>
    samplesOf(md, page, read(page)).flatMap((sample) => {
      const problem = problemOf(sample);
      return problem === undefined ? [] : [`${page}:${sample.line}: ${problem}`];
    }),
  );
}
