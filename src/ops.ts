import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WINDISPLAY_PS } from "./native.js";

export interface Monitor {
  index: number;
  device: string;
  adapter: string;
  monitor: string;
  monitorId: string;
  width: number;
  height: number;
  bitsPerPixel: number;
  refresh: number;
  orientation: number;
  x: number;
  y: number;
  dpiX: number;
  dpiY: number;
  primary: boolean;
}

export interface Mode {
  width: number;
  height: number;
  refresh: number;
  bitsPerPixel: number;
  orientation: number;
}

export interface AppliedMode {
  width: number;
  height: number;
  refresh: number;
  orientation: number;
}

export interface SetResult {
  dryRun: boolean;
  device: string;
  supported: boolean;
  planned: AppliedMode | null;
  resultCode: number | null;
  ok: boolean;
  applied: AppliedMode | null;
  hints: string[];
}

const TIMEOUT_MS = 20_000;

export const ORIENTATIONS: Record<string, number> = {
  landscape: 0,
  portrait: 1,
  "landscape-flipped": 2,
  "portrait-flipped": 3,
};

export function orientationValue(name: string | number | undefined): number | undefined {
  if (name === undefined) return undefined;
  if (typeof name === "number") {
    if (![0, 1, 2, 3].includes(name)) throw new RangeError(`windisplay: orientation must be 0-3 (got ${name})`);
    return name;
  }
  const value = ORIENTATIONS[name.toLowerCase()];
  if (value === undefined) {
    throw new RangeError(`windisplay: orientation must be one of ${Object.keys(ORIENTATIONS).join(", ")}`);
  }
  return value;
}

export function orientationName(value: number): string {
  return Object.entries(ORIENTATIONS).find(([, flag]) => flag === value)?.[0] ?? `unknown(${value})`;
}

/**
 * Pick the mode to apply. Without `refresh`, the highest refresh for the
 * resolution wins. With `refresh`, it must exist exactly.
 */
export function pickMode(modes: Mode[], width: number, height: number, refresh?: number): Mode {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new RangeError("windisplay: width and height must be positive integers");
  }
  const candidates = modes.filter((mode) => mode.width === width && mode.height === height);
  if (candidates.length === 0) {
    const sample = modes
      .slice(0, 8)
      .map((mode) => `${mode.width}x${mode.height}`)
      .join(", ");
    throw new RangeError(`windisplay: ${width}x${height} is not supported (examples: ${sample || "none"})`);
  }
  if (refresh === undefined) {
    return candidates.reduce((best, mode) => (mode.refresh > best.refresh ? mode : best));
  }
  const exact = candidates.find((mode) => mode.refresh === refresh);
  if (!exact) {
    const available = [...new Set(candidates.map((mode) => mode.refresh))].sort((a, b) => a - b);
    throw new RangeError(
      `windisplay: ${width}x${height}@${refresh} is not supported (available: ${available.join(", ")} Hz)`,
    );
  }
  return exact;
}

export function normalizeMonitors(raw: unknown): Monitor[] {
  const value = (raw ?? {}) as Record<string, unknown>;
  const rows = Array.isArray(value.monitors) ? value.monitors : value.monitors ? [value.monitors] : [];
  return (rows as Array<Record<string, unknown>>).map((row, index) => ({
    index: Number(row.index ?? index),
    device: String(row.device ?? ""),
    adapter: String(row.adapter ?? ""),
    monitor: String(row.monitor ?? ""),
    monitorId: String(row.monitorId ?? ""),
    width: Number(row.width ?? 0),
    height: Number(row.height ?? 0),
    bitsPerPixel: Number(row.bitsPerPixel ?? 0),
    refresh: Number(row.refresh ?? 0),
    orientation: Number(row.orientation ?? 0),
    x: Number(row.x ?? 0),
    y: Number(row.y ?? 0),
    dpiX: Number(row.dpiX ?? 96),
    dpiY: Number(row.dpiY ?? 96),
    primary: Boolean(row.primary),
  }));
}

export function normalizeModes(raw: unknown): Mode[] {
  const value = (raw ?? {}) as Record<string, unknown>;
  const rows = Array.isArray(value.modes) ? value.modes : value.modes ? [value.modes] : [];
  return (rows as Array<Record<string, unknown>>).map((row) => ({
    width: Number(row.width ?? 0),
    height: Number(row.height ?? 0),
    refresh: Number(row.refresh ?? 0),
    bitsPerPixel: Number(row.bitsPerPixel ?? 0),
    orientation: Number(row.orientation ?? 0),
  }));
}

let shimPath: string | null = null;

async function ensureShim(): Promise<string> {
  if (shimPath) return shimPath;
  const dir = await mkdtemp(join(tmpdir(), "windisplay-"));
  const file = join(dir, "windisplay.ps1");
  await writeFile(file, WINDISPLAY_PS, "utf8");
  shimPath = file;
  return file;
}

function killTree(pid: number | undefined): void {
  if (!pid) return;
  try {
    spawn("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } catch {
    /* best effort */
  }
}

function run(args: string[], timeoutMs = TIMEOUT_MS): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", args[0], ...args.slice(1)],
      { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
      child.kill();
    }, timeoutMs);
    child.stdout.on("data", (chunk) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk) => (stderr += chunk.toString()));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) {
        reject(new Error(`windisplay: powershell timed out after ${timeoutMs}ms`));
        return;
      }
      if (code !== 0) {
        reject(new Error(`windisplay: powershell exited with ${code}: ${(stderr || stdout).trim().slice(0, 500)}`));
        return;
      }
      resolvePromise(stdout);
    });
  });
}

function lastJsonLine(stdout: string): unknown {
  const line = stdout
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.startsWith("{") && entry.endsWith("}"))
    .pop();
  if (!line) throw new Error(`windisplay: unexpected output: ${stdout.trim().slice(0, 300)}`);
  return JSON.parse(line);
}

export async function listMonitors(): Promise<Monitor[]> {
  const shim = await ensureShim();
  return normalizeMonitors(lastJsonLine(await run([shim, "-Action", "list"])));
}

export function resolveMonitor(monitors: Monitor[], reference: string | number): Monitor {
  if (typeof reference === "number" || /^\d+$/.test(String(reference))) {
    const index = Number(reference);
    const match = monitors.find((monitor) => monitor.index === index);
    if (!match) throw new RangeError(`windisplay: no monitor at index ${index}`);
    return match;
  }
  const needle = String(reference).toLowerCase();
  const match = monitors.find(
    (monitor) =>
      monitor.device.toLowerCase() === needle ||
      monitor.device.toLowerCase().endsWith(needle) ||
      monitor.monitor.toLowerCase() === needle,
  );
  if (!match) throw new RangeError(`windisplay: no monitor matching ${reference}`);
  return match;
}

export async function listModes(reference: string | number): Promise<{ monitor: Monitor; modes: Mode[] }> {
  const monitors = await listMonitors();
  const monitor = resolveMonitor(monitors, reference);
  const shim = await ensureShim();
  const raw = lastJsonLine(await run([shim, "-Action", "modes", "-Device", monitor.device])) as Record<string, unknown>;
  return { monitor, modes: normalizeModes(raw) };
}

export interface SetOptions {
  width?: number;
  height?: number;
  refresh?: number;
  orientation?: string | number;
  dryRun?: boolean;
}

/** Change the mode, or plan it without touching the display when dryRun is set. */
export async function setMode(reference: string | number, options: SetOptions): Promise<SetResult> {
  const monitors = await listMonitors();
  const monitor = resolveMonitor(monitors, reference);
  const dryRun = options.dryRun ?? false;
  const orientation = orientationValue(options.orientation);
  const hints: string[] = [];

  if (options.width === undefined && options.height === undefined && orientation === undefined) {
    throw new RangeError("windisplay: pass --width/--height and/or --orientation");
  }
  if ((options.width === undefined) !== (options.height === undefined)) {
    throw new RangeError("windisplay: --width and --height must be passed together");
  }

  let planned: AppliedMode | null = null;
  let supported = true;

  if (options.width !== undefined && options.height !== undefined) {
    const shim = await ensureShim();
    const raw = lastJsonLine(await run([shim, "-Action", "modes", "-Device", monitor.device])) as Record<string, unknown>;
    const modes = normalizeModes(raw);
    try {
      const mode = pickMode(modes, options.width, options.height, options.refresh);
      planned = {
        width: mode.width,
        height: mode.height,
        refresh: mode.refresh,
        orientation: orientation ?? monitor.orientation,
      };
    } catch (err) {
      supported = false;
      hints.push(err instanceof Error ? err.message : String(err));
      planned = {
        width: options.width,
        height: options.height,
        refresh: options.refresh ?? 0,
        orientation: orientation ?? monitor.orientation,
      };
    }
  } else if (orientation !== undefined) {
    planned = {
      width: monitor.width,
      height: monitor.height,
      refresh: monitor.refresh,
      orientation,
    };
  }

  if (dryRun) {
    if (supported) hints.push("Dry run: nothing was changed. Re-run without --dry-run to apply.");
    return { dryRun: true, device: monitor.device, supported, planned, resultCode: null, ok: supported, applied: null, hints };
  }

  if (!supported) {
    return { dryRun: false, device: monitor.device, supported: false, planned, resultCode: null, ok: false, applied: null, hints };
  }

  const shim = await ensureShim();
  const args = [shim, "-Action", "set", "-Device", monitor.device];
  if (planned && options.width !== undefined) {
    args.push("-Width", String(planned.width), "-Height", String(planned.height));
    if (planned.refresh > 0) args.push("-Refresh", String(planned.refresh));
  }
  if (orientation !== undefined) args.push("-Orientation", String(orientation));

  const raw = lastJsonLine(await run(args)) as Record<string, unknown>;
  const resultCode = Number(raw.resultCode ?? -1);
  const ok = Boolean(raw.ok);
  const appliedRaw = (raw.applied ?? {}) as Record<string, unknown>;
  const applied: AppliedMode = {
    width: Number(appliedRaw.width ?? 0),
    height: Number(appliedRaw.height ?? 0),
    refresh: Number(appliedRaw.refresh ?? 0),
    orientation: Number(appliedRaw.orientation ?? 0),
  };

  if (resultCode === 0) hints.push("Display mode applied.");
  else if (resultCode === 1) hints.push("The change was applied but needs a restart to persist (DISP_CHANGE_RESTART).");
  else hints.push("The driver rejected the mode. Try a mode reported by `windisplay modes`.");

  return { dryRun: false, device: monitor.device, supported: true, planned, resultCode, ok, applied, hints };
}
