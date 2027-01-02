import { describe, expect, it } from "vitest";
import { locatedOf } from "./helpers/diagnostics.ts";
import { loadApp } from "./helpers/module.ts";
import { initCalling } from "./helpers/programs.ts";

const diagnosticsOf = (src: string) => locatedOf(src, { kind: true });

/** The diagnostics of the app with an `Audit` effect, and of its twin with `audit`. */
function bothCases(entry: string, opts?: { input?: string; caps?: string }) {
  const written = (name: string) => entry.replace(/\bX\b/g, name);
  return {
    capitalised: diagnosticsOf(initCalling(written("Audit"), { name: "Audit", ...opts })),
    lowercase: diagnosticsOf(initCalling(written("audit"), { name: "audit", ...opts })).map(
      (d) => ({ ...d, message: d.message.replaceAll('"audit', '"Audit') }),
    ),
  };
}

describe("an app.init entry calls a capitalised effect as it calls a lowercase one", () => {
  it.each([
    { entry: 'X("k")', opts: {}, codes: [] },
    { entry: '(X("k"))', opts: {}, codes: [] },
    { entry: 'X(Some("k"))', opts: { input: "Option(Text)" }, codes: [] },
    { entry: "X()", opts: { input: "Unit" }, codes: [] },
    { entry: "X()", opts: {}, codes: ["E0213"] },
    { entry: 'X("k", "j")', opts: {}, codes: ["E0213"] },
    { entry: 'X("k")', opts: { input: "Unit" }, codes: ["E0213"] },
    { entry: "X(1)", opts: {}, codes: ["E0202"] },
    { entry: "X(route.path)", opts: {}, codes: ["E0120"] },
    { entry: 'X("k")', opts: { caps: "" }, codes: ["E0301"] },
    { entry: "X", opts: {}, codes: ["E0104"] },
    { entry: "(X)", opts: {}, codes: ["E0104"] },
    { entry: 'X("k").show', opts: {}, codes: ["E0104"] },
    { entry: 'X("k") + "j"', opts: {}, codes: ["E0104"] },
  ])("$entry with $opts: $codes", ({ entry, opts, codes }) => {
    const { capitalised, lowercase } = bothCases(entry, opts);
    expect(capitalised.map((d) => d.code)).toEqual(codes);
    expect(capitalised).toEqual(lowercase);
  });

  it("reads a capitalised name written bare as no call, as a lowercase one", () => {
    const { capitalised, lowercase } = bothCases("X");
    expect(capitalised).toEqual([
      {
        code: "E0104",
        kind: "init-not-effect-call",
        message: 'app.init entries must be effect calls — write "Audit(…)"',
        line: 5,
        col: 68,
      },
    ]);
    expect(capitalised).toEqual(lowercase);
  });

  it("lowers to a dispatch of the effect it names", async () => {
    const capitalised = await loadApp<{ init: unknown }>(
      initCalling('Audit("k")', { name: "Audit" }),
    );
    const lowercase = await loadApp<{ init: unknown }>(
      initCalling('audit("k")', { name: "audit" }),
    );
    expect(capitalised.init).toEqual([{ effect: "Audit", args: ["k"] }]);
    expect(lowercase.init).toEqual([{ effect: "audit", args: ["k"] }]);
  });
});

describe("an app.init entry that names no effect is E0104, whatever its case", () => {
  it.each([
    ["Some(1)", "Some"],
    ["Nope(1)", "Nope"],
    ["nope(1)", "nope"],
  ])("%s is an undefined effect at its name", (entry, name) => {
    expect(diagnosticsOf(initCalling(entry, { name: "Audit" }))).toEqual([
      {
        code: "E0104",
        kind: "undef-effect",
        message: `Reference to undefined effect "${name}"`,
        line: 5,
        col: 68,
      },
    ]);
  });

  it.each([
    "None",
    "Audit.ok",
    "(Audit)",
    'Audit("k").show',
    'Audit("k") + "j"',
  ])("%s is no call", (entry) => {
    expect(
      diagnosticsOf(initCalling(entry, { name: "Audit" })).map((d) => [d.code, d.kind]),
    ).toEqual([["E0104", "init-not-effect-call"]]);
  });
});
