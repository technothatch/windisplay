import { listModes, listMonitors, orientationName, setMode } from "./ops.js";

function usage(): never {
  console.error(
    [
      "usage: windisplay list",
      "       windisplay modes <monitor>",
      "       windisplay set <monitor> [--width N --height N] [--refresh N] [--orientation NAME] [--dry-run]",
      "",
      "<monitor> is an index from `windisplay list` or a device name such as \\\\.\\DISPLAY1.",
      "Orientation: landscape, portrait, landscape-flipped, portrait-flipped.",
      "",
      "JSON is printed by default. set exits 3 when the driver rejects the mode.",
    ].join("\n"),
  );
  process.exit(2);
}

function arg(name: string): string | undefined {
  const args = process.argv.slice(2);
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
}

function num(name: string): number | undefined {
  const value = arg(name);
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    console.error(`windisplay: ${name} must be a number`);
    process.exit(2);
  }
  return parsed;
}

function print(value: unknown): void {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (!cmd) usage();

  if (cmd === "list") {
    const monitors = await listMonitors();
    print({
      count: monitors.length,
      monitors: monitors.map((monitor) => ({
        ...monitor,
        orientationName: orientationName(monitor.orientation),
      })),
    });
    return;
  }

  if (cmd === "modes") {
    const reference = args[1];
    if (!reference) usage();
    const result = await listModes(reference);
    print({
      monitor: result.monitor,
      count: result.modes.length,
      resolutions: [...new Set(result.modes.map((mode) => `${mode.width}x${mode.height}`))],
      modes: result.modes,
    });
    return;
  }

  if (cmd === "set") {
    const reference = args[1];
    if (!reference) usage();
    const result = await setMode(reference, {
      width: num("--width"),
      height: num("--height"),
      refresh: num("--refresh"),
      orientation: arg("--orientation"),
      dryRun: args.includes("--dry-run"),
    });
    print(result);
    if (!result.ok) process.exitCode = 3;
    return;
  }

  usage();
}

main().catch((err) => {
  console.error("windisplay:", err instanceof Error ? err.message : err);
  process.exit(1);
});
