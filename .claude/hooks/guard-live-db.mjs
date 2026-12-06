// PreToolUse hook (Bash and PowerShell): asks the person before a command that writes to the LIVE database.
// The rule of this project: the owner runs live-database commands; Claude runs the mock ones (soullink_mock).
// It never blocks outright: it turns the call into a prompt that names the reason.
let raw = "";
process.stdin.on("data", (chunk) => (raw += chunk)).on("end", () => {
  let command = "";
  try { command = JSON.parse(raw).tool_input?.command ?? ""; } catch { /* not a command: let it through */ }
  // A script that only ever writes to the live site, or a --database that names the live one (soullink, not soullink_mock).
  const live = /\b(publish_map|drop_run_index)\.py\b/.test(command)
    || /--database[ =]["']?soullink(?![\w-])/.test(command);
  if (!live) return;
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "ask",
      permissionDecisionReason: "This writes to the live (soullink) database. The owner runs live-database commands; the mock one is soullink_mock.",
    },
  }));
});
