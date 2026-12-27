// What an agent's transcript says it ran. run.mjs records it in each run.json, so a reader can
// check what a cell read without the workspace it ran in.

/**
 * Every shell command the agent issued, in order, read from its transcript's JSON lines. The
 * workspace's path, in either separator, reads `<workspace>`, so the record is the same on any
 * machine.
 */
export function commandsRun(vendor, transcript, workspace) {
  const paths = [workspace, workspace.replaceAll("\\", "/")];
  const relative = (command) => paths.reduce((c, p) => c.replaceAll(p, "<workspace>"), command);
  return issued(vendor, transcript).map(relative);
}

function issued(vendor, transcript) {
  const events = transcript.split("\n").flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return [];
    }
  });
  if (vendor === "Claude") {
    return events
      .filter((e) => e.type === "assistant")
      .flatMap((e) => e.message?.content ?? [])
      .filter((c) => c.type === "tool_use" && c.name === "Bash")
      .map((c) => c.input.command);
  }
  if (vendor === "Codex") {
    return events
      .filter((e) => e.type === "item.completed" && e.item?.type === "command_execution")
      .map((e) => e.item.command);
  }
  // agy reports each tool step as it starts and again as it ends.
  return events
    .map((e) => e.step_update)
    .filter((s) => s?.tool_name === "run_command" && s.state !== "ACTIVE")
    .map((s) => s.tool_info.parameters.CommandLine);
}

/** How many times each `kumiki` verb appears among `commands`. */
export function kumikiCalls(commands) {
  const calls = {};
  for (const c of commands) {
    const verb = /\bkumiki\s+([a-z]+)/.exec(c)?.[1];
    if (verb) calls[verb] = (calls[verb] ?? 0) + 1;
  }
  return calls;
}
