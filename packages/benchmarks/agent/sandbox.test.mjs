import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openWorkspace } from "./session.mjs";

// Root in a container often may not mount either. Asking sandbox.sh itself would skip the suite
// when it is the script that is broken.
const mayMount =
  spawnSync("unshare", ["--net", "--pid", "--fork", "--mount", "mount", "-t", "tmpfs", "x", "/tmp"])
    .status === 0;
const PYTHON = "/usr/bin/python3";

describe.runIf(mayMount)("a workspace", () => {
  let host;
  let secret;
  let workspace;
  // Not in the body, which also runs where the suite is skipped.
  beforeAll(() => {
    host = mkdtempSync(join(tmpdir(), "sandbox-test-"));
    mkdirSync(join(host, "node_modules"));
    secret = join(host, "secret");
    writeFileSync(secret, "kept from the agent");
    workspace = openWorkspace("sandbox-test", host, 2);
  });
  afterAll(() => {
    for (const dir of [host, workspace.dir, workspace.scratch]) rmSync(dir, { recursive: true });
  });

  it("keeps what a command leaves in /work and /tmp for the next one", () => {
    expect(workspace.execute("echo one > /work/a; echo two > /tmp/b")).toBe("(no output)");
    expect(workspace.execute("cat /work/a /tmp/b")).toBe("one\ntwo\n");
    expect(readFileSync(join(workspace.dir, "a"), "utf8")).toBe("one\n");
  });

  it("reads a file as a command finds it, not as the host would", () => {
    workspace.execute(
      `echo text > /work/file; ln -s /work/file /work/inner; ln -s ${secret} /work/outer`,
    );
    expect(workspace.read("file")).toBe("text\n");
    expect(workspace.read("inner")).toBe("text\n");
    expect(workspace.read("outer")).toBeNull();
    expect(workspace.read("missing")).toBeNull();
    expect(statSync(secret).uid).toBe(0);
  });

  it("stops a command that takes too long, and says so", () => {
    expect(workspace.execute("echo started; sleep 60")).toMatch(
      /^started\n.*\[stopped after 2 seconds\]$/s,
    );
  });

  it.each([
    ["reads a here-document from /dev/stdin", "cat /dev/stdin <<'E'\nline\nE", "line\n"],
    ["compares two commands' output", "diff <(echo a) <(echo a) && echo same", "same\n"],
    [
      "writes to /dev/stdout and /dev/stderr",
      "echo a > /dev/stdout; echo b > /dev/stderr",
      "a\nb\n",
    ],
    ["ends with a server left running", "sleep 60 & echo started", "started\n"],
    ["exits with a code of its own", "exit 97", "\n[exit code 97]"],
  ])("%s", (_, command, output) => {
    expect(workspace.execute(command)).toBe(output);
  });

  it("takes a command longer than one argument may be", () => {
    const text = "x".repeat(200_000);
    expect(workspace.execute(`cat > /work/long <<'E'\n${text}\nE\nwc -c < /work/long`)).toBe(
      "200001\n",
    );
  });

  it("throws when the sandbox cannot be set up, rather than tell the agent", () => {
    expect(() => workspace.run("/no/such/directory", 2, "true")).toThrow("the sandbox failed");
  });

  it.runIf(existsSync(PYTHON))("has no way back to the host's files from a second chroot", () => {
    const out = workspace.execute(`${PYTHON} - <<'PY'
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
