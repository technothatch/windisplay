import { describe, it, expect } from "vitest";
import {
  normalizeMonitors,
  orientationName,
  orientationValue,
  pickMode,
  resolveMonitor,
  type Mode,
} from "../src/ops.js";

const modes: Mode[] = [
  { width: 1920, height: 1080, refresh: 59, bitsPerPixel: 32, orientation: 0 },
  { width: 1920, height: 1080, refresh: 60, bitsPerPixel: 32, orientation: 0 },
  { width: 1920, height: 1080, refresh: 144, bitsPerPixel: 32, orientation: 0 },
  { width: 1280, height: 720, refresh: 60, bitsPerPixel: 32, orientation: 0 },
];

describe("windisplay mode selection", () => {
  it("picks the highest refresh when none is requested", () => {
    expect(pickMode(modes, 1920, 1080).refresh).toBe(144);
  });

  it("honours an exact refresh", () => {
    expect(pickMode(modes, 1920, 1080, 60).refresh).toBe(60);
  });

  it("lists available refreshes when the requested one is missing", () => {
    expect(() => pickMode(modes, 1920, 1080, 75)).toThrow(/available: 59, 60, 144 Hz/);
  });

  it("rejects an unsupported resolution with examples", () => {
    expect(() => pickMode(modes, 2560, 1440)).toThrow(/not supported/);
    expect(() => pickMode(modes, 0, 0)).toThrow(/positive integers/);
  });
});

describe("windisplay orientation", () => {
  it("maps names to Windows orientation values", () => {
    expect(orientationValue("landscape")).toBe(0);
    expect(orientationValue("portrait")).toBe(1);
    expect(orientationValue("landscape-flipped")).toBe(2);
    expect(orientationValue("portrait-flipped")).toBe(3);
    expect(orientationValue(2)).toBe(2);
    expect(orientationValue(undefined)).toBeUndefined();
  });

  it("rejects unknown orientation names", () => {
    expect(() => orientationValue("sideways")).toThrow(/orientation must be one of/);
    expect(() => orientationValue(9)).toThrow(/orientation must be 0-3/);
  });

  it("round-trips names", () => {
    expect(orientationName(0)).toBe("landscape");
    expect(orientationName(3)).toBe("portrait-flipped");
    expect(orientationName(9)).toContain("unknown");
  });
});

describe("windisplay monitor helpers", () => {
  const monitors = normalizeMonitors({
    monitors: [
      { index: 0, device: "\\\\.\\DISPLAY1", monitor: "DELL U2720Q", width: 3840, height: 2160, primary: true },
      { index: 1, device: "\\\\.\\DISPLAY2", monitor: "Laptop Panel", width: 1920, height: 1080 },
    ],
  });

  it("normalizes monitors and defaults DPI to 96", () => {
    expect(monitors).toHaveLength(2);
    expect(monitors[0].primary).toBe(true);
    expect(monitors[1].dpiX).toBe(96);
  });

  it("resolves by index", () => {
    expect(resolveMonitor(monitors, 1).device).toBe("\\\\.\\DISPLAY2");
    expect(resolveMonitor(monitors, "0").monitor).toBe("DELL U2720Q");
  });

  it("resolves by device name and friendly name", () => {
    expect(resolveMonitor(monitors, "\\\\.\\DISPLAY2").index).toBe(1);
    expect(resolveMonitor(monitors, "laptop panel").index).toBe(1);
  });

  it("throws for a missing monitor", () => {
    expect(() => resolveMonitor(monitors, 7)).toThrow(/no monitor at index 7/);
    expect(() => resolveMonitor(monitors, "nope")).toThrow(/no monitor matching/);
  });
});
