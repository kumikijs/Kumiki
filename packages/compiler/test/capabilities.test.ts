import {
  type CapabilityLookup,
  check,
  lex,
  parse,
  parseCapabilityManifest,
  type RegisteredCapabilities,
} from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { checkSource, codesOf, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { withButtonApp } from "./helpers/programs.ts";

const checkSrc = (src: string, capabilities?: RegisteredCapabilities) =>
  checkSource(src, capabilities ? { capabilities } : {});

const appWith = (caps: string): string => `
  slot x : Int = 0
  reducer r on=ui.click(B) do= x := x + 1
  tile B = button(text="b")
  tile App = column(B, text(x.show))
  app A caps=${caps} routes={"/" -> App, "/404" -> App} init=[]
`;

describe("capability manifest parsing", () => {
  it("accepts a list of string capability names", () => {
    const r = parseCapabilityManifest({ capabilities: ["telemetry.track", "telemetry.identify"] });
    expect(r).toEqual({
      ok: true,
      manifest: { capabilities: ["telemetry.track", "telemetry.identify"] },
    });
  });

  it("accepts object entries with a name", () => {
    const r = parseCapabilityManifest({
      capabilities: [{ name: "telemetry.track", description: "x" }],
    });
    expect(r.ok && r.manifest.capabilities).toEqual(["telemetry.track"]);
  });

  it("rejects a non-object manifest", () => {
    expect(parseCapabilityManifest([]).ok).toBe(false);
    expect(parseCapabilityManifest(null).ok).toBe(false);
  });

  it("rejects a missing or non-array capabilities field", () => {
    expect(parseCapabilityManifest({}).ok).toBe(false);
    expect(parseCapabilityManifest({ capabilities: "x" }).ok).toBe(false);
  });

  it("rejects a malformed capability name", () => {
    const r = parseCapabilityManifest({ capabilities: ["NotValid"] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("group.action");
  });

  it("rejects re-declaring a standard capability", () => {
    expect(parseCapabilityManifest({ capabilities: ["storage.write"] }).ok).toBe(false);
  });
});

const BUILTIN: [effect: string, cap: string | null, emit: string][] = [
  ["navigate", "nav.push", `emit navigate({path: "/x", params: {}})`],
  ["navigate-replace", "nav.replace", `emit navigate-replace({path: "/x", params: {}})`],
  ["navigate-back", "nav.back", `emit navigate-back()`],
  ["toast", "notification.show", `emit toast({kind: "info", text: "hi"})`],
  ["confirm", "notification.show", `emit confirm({title: "t", onYes: r, onNo: r})`],
  ["log", "log.write", `emit log({level: "info", message: "m", data: {}})`],
  ["scroll-to", null, `emit scroll-to({x: 0, y: 0})`],
];

const emitting = (caps: string, body: string): string => `
  slot x : Int = 0
  reducer r on=ui.click(B) do= ${body}
  tile B = button(text="b", onClick=r)
  tile App = column(B, text(x.show))
  app A caps=${caps} routes={"/" -> App, "/404" -> App} init=[]
`;

describe("built-in effect capabilities (E0301)", () => {
  for (const [effect, cap, emit] of BUILTIN) {
    if (cap === null) {
      it(`asks for no capability for ${effect}`, () => {
        expect(checkSrc(emitting("[]", emit))).toEqual([]);
      });
      continue;
    }
    it(`requires ${cap} for ${effect}`, () => {
      const err = checkSrc(emitting("[]", emit)).find((e) => e.code === "E0301");
      expect(err, `no E0301 for ${effect}`).toBeDefined();
      expect(err?.message).toContain(cap);
      expect(err?.message).toContain(effect);
    });

    it(`accepts ${effect} once ${cap} is declared`, () => {
      expect(checkSrc(emitting(`[${cap}]`, emit)).map((e) => e.code)).not.toContain("E0301");
    });
  }

  it("checks an effect emitted for its handle", () => {
    const src = emitting("[]", `let h = emit navigate({path: "/x", params: {}})\n x := 1`);
    expect(checkSrc(src).map((e) => e.code)).toContain("E0301");
  });

  it("checks an effect run from app.init", () => {
    const src = `
      tile App = column(text("hi"))
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[toast({kind: "info", text: "hi"})]
    `;
    expect(checkSrc(src).map((e) => e.code)).toContain("E0301");
  });

  it("holds a declared effect with an empty cap to the known capabilities", () => {
    const program = parse(
      lex(`
        slot x : Int = 0
        effect ping cap=log.write in=Unit out=Unit
        reducer r on=ui.click(B) do= emit ping()
        tile B = button(text="b", onClick=r)
        tile App = column(B, text(x.show))
        app A caps=[log.write] routes={"/" -> App, "/404" -> App} init=[]
      `),
    );
    const effect = program.defs.find((d) => d.kind === "EffectDef");
    if (effect?.kind !== "EffectDef") throw new Error("no effect in fixture");
    effect.cap = "";
    expect(check(program).map((e) => e.code)).toEqual(["E0302"]);
  });

  it("still reports an unknown effect as undefined rather than uncapable", () => {
    const codes = checkSrc(emitting("[]", 'emit navigat({path: "/x", params: {}})')).map(
      (e) => e.code,
    );
    expect(codes).toContain("E0104");
    expect(codes).not.toContain("E0301");
  });
});

describe("capability checking (E0302)", () => {
  it("accepts standard capabilities", () => {
    expect(checkSrc(appWith("[storage.write, nav.push]")).some((e) => e.code === "E0302")).toBe(
      false,
    );
  });

  it("rejects an unknown capability", () => {
    const errs = checkSrc(appWith("[bogus.thing]"));
    expect(errs.some((e) => e.code === "E0302" && e.message.includes("bogus.thing"))).toBe(true);
  });

  it("accepts a registered (manifest) capability passed via opts", () => {
    expect(
      checkSrc(appWith("[telemetry.track]"), ["telemetry.track"]).some((e) => e.code === "E0302"),
    ).toBe(false);
  });

  it("still rejects a capability that is neither standard nor registered", () => {
    expect(
      checkSrc(appWith("[telemetry.track]"), ["telemetry.identify"]).some(
        (e) => e.code === "E0302",
      ),
    ).toBe(true);
  });

  it.each<{ given: string; lookup: RegisteredCapabilities; says: string }>([
    {
      given: "no manifest was found",
      lookup: { searched: ["/p/src", "/p"], manifestPath: null, capabilities: [] },
      says: " (no kumiki.caps.json found; searched: /p/src, /p)",
    },
    {
      given: "the manifest read does not register it",
      lookup: {
        searched: ["/p"],
        manifestPath: "/p/kumiki.caps.json",
        capabilities: ["telemetry.identify"],
        outsideProject: false,
      },
      says: " (registered capabilities come from /p/kumiki.caps.json)",
    },
    { given: "the caller passed a list", lookup: ["telemetry.identify"], says: "" },
  ])("says where it looked when $given", ({ lookup, says }) => {
    expect(checkSrc(appWith("[telemetry.track]"), lookup).map((e) => e.message)).toEqual([
      `Unknown capability "telemetry.track" in app.caps — use a standard capability or register it in kumiki.caps.json${says}`,
    ]);
  });
});

describe("the capability of an effect (E0302)", () => {
  const REGISTER = "A capability of your own is registered in kumiki.caps.json";
  const effectOn = (cap: string, { caps = "storage.write", emits = "" } = {}): string =>
    withButtonApp(
      `slot t : Text = ""
effect save cap=${cap} in=Text out=Result(Unit, Text) map-request={key: "t", value: $1}${emits}`,
      { caps },
    );

  it.each([
    ["is emitted nowhere", ""],
    ["is emitted twice", "\nreducer go on=ui.click(B) do= emit save(t); emit save(t)"],
  ])("is reported once, where the effect is defined, when the effect %s", (_, emits) => {
    expect(pointedDiagnosticsOf(effectOn("storage.wite", { emits }))).toEqual([
      {
        code: "E0302",
        message: `Unknown capability "storage.wite" in effect "save" — did you mean "storage.write"? ${REGISTER}`,
        text: 'storage.wite in=Text out=Result(Unit, Text) map-request={key: "t", value: $1}',
      },
    ]);
  });

  it("is followed by the E0301 that its right name has where it is emitted", () => {
    const emitting = (cap: string) =>
      effectOn(cap, { caps: "", emits: "\nreducer go on=ui.click(B) do= emit save(t)" });
    const lacks =
      'Effect "save" requires capability "storage.write" which is not declared in app.caps';
    const messages = (cap: string) =>
      checkSource(emitting(cap), { followOns: true })
        .filter((e) => e.code === "E0301")
        .map((e) => [e.message, e.followsFrom]);
    expect(messages("storage.write")).toEqual([[lacks, undefined]]);
    expect(messages("storage.wite")).toEqual([[lacks, "E0302"]]);
    expect(messages("custom.thing")).toEqual([]);
    expect(codesOf(emitting("storage.wite"))).toEqual(["E0302"]);
  });

  it("is reported beside the same name in `app.caps`, each at the name", () => {
    const src = effectOn("storage.wite", { caps: "log.write, storage.wite" });
    expect(pointedDiagnosticsOf(src).map((d) => [d.code, d.text.slice(0, 13)])).toEqual([
      ["E0302", "storage.wite "],
      ["E0302", "storage.wite]"],
    ]);
  });

  it("is one the manifest registers, or the nearest of those", () => {
    const declared = (cap: string) => `effect track cap=${cap} in=Text out=Unit`;
    const checked = (cap: string) =>
      checkSrc(withButtonApp(declared(cap)), ["telemetry.track"]).map((e) => e.didYouMean);
    expect(checked("telemetry.track")).toEqual([]);
    expect(checked("telemetry.trak")).toEqual([["telemetry.track"]]);
  });

  it.each([
    ["localStorage.set", "storage.write"],
    ["http.fetch", "http.get"],
    ["http.pots", "http.post"],
    ["toast.show", "notification.show"],
  ])("answers %s with %s", (written, meant) => {
    const [error, ...rest] = checkSrc(effectOn(written));
    expect(error?.didYouMean).toEqual([meant]);
    expect(rest).toEqual([]);
  });
});

describe("a manifest outside any project (W0225)", () => {
  const read = (
    outsideProject: boolean,
    capabilities = ["telemetry.track", "payments.charge"],
  ): CapabilityLookup => ({
    searched: ["/home/u/notes", "/home/u"],
    manifestPath: "/home/u/kumiki.caps.json",
    capabilities,
    outsideProject,
  });

  it("names the capabilities the app takes from it, once", () => {
    const [warning, ...rest] = checkSrc(
      appWith("[telemetry.track, log.write, payments.charge]"),
      read(true),
    );
    expect(rest).toEqual([]);
    expect(warning).toMatchObject({
      code: "W0225",
      kind: "manifest-outside-project",
      severity: "warning",
    });
    expect(warning?.message).toContain(
      'app.caps takes "telemetry.track", "payments.charge" from /home/u/kumiki.caps.json',
    );
  });

  it("names a standard capability that the manifest says the host has", () => {
    const listing = read(true, ["crypto.hash", "telemetry.track"]);
    const warnings = checkSrc(appWith("[crypto.hash]"), listing);
    expect(warnings.map((e) => e.code)).toEqual(["W0225"]);
    expect(warnings[0]?.message).toContain('app.caps takes "crypto.hash" from');
  });

  it.each([
    { given: "a manifest of the project", caps: "[telemetry.track]", outside: false },
    { given: "an app that takes nothing from it", caps: "[log.write]", outside: true },
  ])("says nothing about $given", ({ caps, outside }) => {
    expect(checkSrc(appWith(caps), read(outside))).toEqual([]);
  });

  it("reports it beside a capability the manifest does not register", () => {
    expect(
      checkSrc(appWith("[telemetry.track, bogus.thing]"), read(true)).map((e) => e.code),
    ).toEqual(["E0302", "W0225"]);
  });
});
