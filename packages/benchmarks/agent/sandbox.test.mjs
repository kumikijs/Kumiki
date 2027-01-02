import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { openWorkspace } from "./session.mjs";

// The sandbox needs namespaces, so only root on Linux can open one.
describe.runIf(process.getuid?.() === 0 && process.platform === "linux")("a workspace", () => {
  const host = mkdtempSync(join(tmpdir(), "sandbox-test-"));
  mkdirSync(join(host, "node_modules"));
  const secret = join(host, "secret");
  writeFileSync(secret, "kept from the agent");
  const workspace = openWorkspace("sandbox-test", host, 2);
  afterAll(() => {
    for (const dir of [host, workspace.dir, workspace.scratch]) rmSync(dir, { recursive: true });
  });

  it("keeps what a command leaves in /work and /tmp for the next one", () => {
    expect(workspace.execute("echo one > /work/a; echo two > /tmp/b")).toBe("(no output)");
    expect(workspace.execute("cat /work/a /tmp/b")).toBe("one\ntwo\n");
    expect(readFileSync(join(workspace.dir, "a"), "utf8")).toBe("one\n");
  });

  it("stops a command that takes too long, and says so", () => {
    expect(workspace.execute("echo started; sleep 60")).toBe(
      "started\n\n[stopped after 2 seconds]",
    );
  });

  it("has no way back to the host's files from a second chroot", () => {
    const out = workspace.execute(`python3 - <<'PY'
import os
os.makedirs("/tmp/inner", exist_ok=True)
try:
    os.chroot("/tmp/inner")
    for _ in range(64):
        os.chdir("..")
    os.chroot(".")
except OSError:
    pass
print(os.path.exists("${secret}"))
PY`);
    expect(out).toBe("False\n");
  });

  it.each([
    ["the kernel's settings", "test -w /proc/sys/kernel/core_pattern"],
    ["the root of the sandbox", "touch /file"],
    ["the system's programs", "touch /usr/bin/file"],
    ["the packages", "touch /tools/file"],
  ])("cannot write to %s", (_, command) => {
    expect(workspace.execute(`${command} 2> /dev/null && echo written || echo refused`)).toBe(
      "refused\n",
    );
  });

  it("gives a command no privilege, nor a way to gain one", () => {
    const none = "0".repeat(16);
    expect(
      workspace.execute("grep -E '^(CapEff|CapBnd|NoNewPrivs)' /proc/self/status | cut -f2"),
    ).toBe(`${none}\n${none}\n1\n`);
  });
});
