import { spawnSync } from "node:child_process";

// End-to-end on the real display stack: list monitors, ask for their modes,
// then dry-run a change to the current mode. Nothing is actually changed.

const cli = (args) => {
  const result = spawnSync("node", ["dist/cli.js", ...args], { encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};
const cliJson = (args) => {
  const result = cli(args);
  if (result.status !== 0) throw new Error(`E2E FAIL: windisplay ${args.join(" ")} exited ${result.status}: ${result.stderr || result.stdout}`);
  return JSON.parse(result.stdout);
};

const monitors = cliJson(["list"]);
if (!Array.isArray(monitors.monitors) || monitors.monitors.length === 0) {
  throw new Error(`E2E FAIL: no monitors listed: ${JSON.stringify(monitors)}`);
}
const primary = monitors.monitors.find((monitor) => monitor.primary) ?? monitors.monitors[0];
if (!primary.device || primary.width <= 0 || primary.height <= 0) {
  throw new Error(`E2E FAIL: monitor has no usable mode: ${JSON.stringify(primary)}`);
}
if (!primary.orientationName) throw new Error("E2E FAIL: orientationName missing");
if (primary.dpiX <= 0) throw new Error(`E2E FAIL: DPI not reported: ${JSON.stringify(primary)}`);

const modes = cliJson(["modes", String(primary.index)]);
if (!Array.isArray(modes.modes) || modes.modes.length === 0) {
  throw new Error("E2E FAIL: modes list is empty");
}
if (!modes.modes.some((mode) => mode.width === primary.width && mode.height === primary.height)) {
  throw new Error(`E2E FAIL: current resolution ${primary.width}x${primary.height} is missing from modes`);
}

const dry = cliJson([
  "set",
  String(primary.index),
  "--width",
  String(primary.width),
  "--height",
  String(primary.height),
  "--refresh",
  String(primary.refresh),
  "--dry-run",
]);
if (!dry.dryRun || !dry.ok || !dry.supported) {
  throw new Error(`E2E FAIL: dry run of the current mode should be supported: ${JSON.stringify(dry)}`);
}
if (dry.applied !== null) throw new Error("E2E FAIL: dry run must not apply anything");
if (dry.planned.width !== primary.width || dry.planned.height !== primary.height) {
  throw new Error(`E2E FAIL: planned mode is wrong: ${JSON.stringify(dry.planned)}`);
}

const bogus = cli(["set", String(primary.index), "--width", "99999", "--height", "99999", "--dry-run"]);
if (bogus.status !== 3) throw new Error(`E2E FAIL: unsupported dry run should exit 3, got ${bogus.status}`);
const bogusJson = JSON.parse(bogus.stdout);
if (bogusJson.supported || bogusJson.ok) throw new Error(`E2E FAIL: bogus mode accepted: ${bogus.stdout}`);

console.log(`E2E OK: windisplay list/modes/dry-run/validation verified (${primary.device} ${primary.width}x${primary.height}@${primary.refresh} ${primary.dpiX}dpi)`);
