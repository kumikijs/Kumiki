import { parseCapabilityManifest, STANDARD_CAPABILITIES } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { type CheckOptions, checkSource, textAt } from "./helpers/diagnostics.ts";

const HOST_ONLY = [
  "clipboard.read",
  "analytics.send",
  "crypto.random",
  "crypto.hash",
  "media.camera",
  "media.microphone",
  "socket.connect",
  "socket.send",
];
const HANDLED = [...STANDARD_CAPABILITIES].filter((cap) => !HOST_ONLY.includes(cap));

const program = (cap: string, more = "") => `effect call cap=${cap} in=Unit out=Unit
tile Page = text("x")
app A
    caps   = [${cap}]
    routes = {"/" -> Page, "/404" -> Page}
    init   = []${more}`;

const warningsOf = (source: string, opts?: CheckOptions) =>
  checkSource(source, opts).filter((d) => d.code === "W0230");

describe("an effect on a standard capability that only a host answers", () => {
  it.each(HOST_ONLY)("is a warning on %s, at the capability", (cap) => {
    const source = program(cap);
    const [warning, ...more] = warningsOf(source);
    expect(more).toEqual([]);
    expect(warning).toMatchObject({ kind: "capability-without-provider", severity: "warning" });
    expect(warning?.message).toContain(`the runtime has no ${cap} of its own`);
    expect(warning && textAt(source, warning.pos).startsWith(`${cap} in=`)).toBe(true);
  });

  it.each(HANDLED)("is none on %s, which the runtime answers", (cap) => {
    expect(warningsOf(program(cap))).toEqual([]);
  });

  it("is none where the manifest lists the capability as one the host has", () => {
    const found = parseCapabilityManifest({ capabilities: ["crypto.hash"] });
    const capabilities = found.ok ? found.manifest.capabilities : [];
    expect(warningsOf(program("crypto.hash"), { capabilities })).toEqual([]);
    expect(warningsOf(program("crypto.random"), { capabilities })).toHaveLength(1);
  });

  it("is none on analytics.send where app.analytics names a provider, and names that way out", () => {
    const configured = program("analytics.send", '\n    analytics = {provider: "noop"}');
    expect(warningsOf(configured)).toEqual([]);
    expect(warningsOf(program("analytics.send"))[0]?.message).toContain("set app.analytics");
    expect(warningsOf(program("crypto.hash"))[0]?.message).not.toContain("app.analytics");
  });

  it("is none on a custom capability, which app.caps takes only from the manifest", () => {
    const capabilities = ["telemetry.track"];
    expect(checkSource(program("telemetry.track"), { capabilities })).toEqual([]);
  });
});

describe("a manifest that names a standard capability", () => {
  it.each(HOST_ONLY)("takes %s, which only a host answers", (cap) => {
    expect(parseCapabilityManifest({ capabilities: [cap] })).toEqual({
      ok: true,
      manifest: { capabilities: [cap] },
    });
  });

  it.each(HANDLED)("refuses %s, which the runtime implements", (cap) => {
    expect(parseCapabilityManifest({ capabilities: [cap] })).toEqual({
      ok: false,
      error: `capability "${cap}" is a standard capability the runtime implements — remove it from the manifest`,
    });
  });
});
