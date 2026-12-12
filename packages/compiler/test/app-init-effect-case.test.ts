import { describe, expect, it } from "vitest";
import { checkSource } from "./helpers/diagnostics.ts";
import { loadApp } from "./helpers/module.ts";

type Diagnostic = { code: string; kind: string; message: string; line: number; col: number };

/** An app whose effect `name` takes `input`, with `init` written as its entry. */
const appCalling = (
  name: string,
  init: string,
  { input = "Text", caps = "storage.read" } = {},
) => `slot got : Text = ""
effect ${name} cap=storage.read in=${input} out=Result(Text, Text)
reducer stored on=${name}.ok($v, _) do= got := $v
tile App = column(text(got))
app A caps=[${caps}] routes={"/" -> App, "/404" -> App} init=[${init}]
`;

const diagnosticsOf = (src: string): Diagnostic[] =>
  checkSource(src).map(({ code, kind, message, pos }) => ({
    code,
    kind,
    message,
    line: pos.line,
    col: pos.col,
  }));

/** The diagnostics of the app with an `Audit` effect, and of its twin with `audit`. */
function bothCases(entry: string, opts?: { input?: string; caps?: string }) {
  const lower = entry.replace(/^X/, "audit");
  return {
    capitalised: diagnosticsOf(appCalling("Audit", entry.replace(/^X/, "Audit"), opts)),
    lowercase: diagnosticsOf(appCalling("audit", lower, opts)).map((d) => ({
      ...d,
      message: d.message.replaceAll('"audit"', '"Audit"'),
    })),
  };
}

describe("an app.init entry calls a capitalised effect as it calls a lowercase one", () => {
  it.each([
    { entry: 'X("k")', opts: {}, codes: [] },
    { entry: "X()", opts: { input: "Unit" }, codes: [] },
    { entry: "X()", opts: {}, codes: ["E0213"] },
    { entry: 'X("k", "j")', opts: {}, codes: ["E0213"] },
    { entry: 'X("k")', opts: { input: "Unit" }, codes: ["E0213"] },
    { entry: "X(1)", opts: {}, codes: ["E0202"] },
    { entry: "X(route.path)", opts: {}, codes: ["E0120"] },
    { entry: 'X("k")', opts: { caps: "" }, codes: ["E0301"] },
    { entry: "X", opts: {}, codes: ["E0104"] },
  ])("$entry with $opts: $codes", ({ entry, opts, codes }) => {
    const { capitalised, lowercase } = bothCases(entry, opts);
    expect(capitalised.map((d) => d.code)).toEqual(codes);
    expect(capitalised).toEqual(lowercase);
  });

  it("reads a capitalised name written bare as no call, as a lowercase one", () => {
    expect(bothCases("X").capitalised).toEqual([
      {
        code: "E0104",
        kind: "init-not-effect-call",
        message: "app.init entries must be effect calls",
        line: 5,
        col: 68,
      },
    ]);
  });

  it("lowers to a dispatch of the effect it names", async () => {
    const capitalised = await loadApp<{ init: unknown }>(appCalling("Audit", 'Audit("k")'));
    const lowercase = await loadApp<{ init: unknown }>(appCalling("audit", 'audit("k")'));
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
    expect(diagnosticsOf(appCalling("Audit", entry))).toEqual([
      {
        code: "E0104",
        kind: "undef-effect",
        message: `Reference to undefined effect "${name}"`,
        line: 5,
        col: 68,
      },
    ]);
  });

  it.each(["None", "Audit.ok"])("%s is no call", (entry) => {
    expect(diagnosticsOf(appCalling("Audit", entry)).map((d) => [d.code, d.kind])).toEqual([
      ["E0104", "init-not-effect-call"],
    ]);
  });
});
