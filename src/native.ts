/**
 * Display shim. Wraps EnumDisplayDevices / EnumDisplaySettings /
 * ChangeDisplaySettingsEx / GetDpiForMonitor.
 *
 * Records are returned as U+001F-joined strings because Windows PowerShell 5.1
 * has no built-in JSON serializer for arbitrary C# objects.
 */
export const WINDISPLAY_PS = String.raw`
param(
  [ValidateSet("list", "modes", "set")]
  [string]$Action = "list",
  [string]$Device = "",
  [int]$Width = 0,
  [int]$Height = 0,
  [int]$Refresh = 0,
  [int]$Orientation = -1
)

$ErrorActionPreference = "Stop"

try {
  if (-not ("WinDisplay.Api" -as [type])) {
    $signature = @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace WinDisplay {
  public static class Api {
    private const int ENUM_CURRENT_SETTINGS = -1;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct DISPLAY_DEVICE {
      public int cb;
      [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
      [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString;
      public int StateFlags;
      [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceID;
      [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct DEVMODE {
      [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
      public short dmSpecVersion;
      public short dmDriverVersion;
      public short dmSize;
      public short dmDriverExtra;
      public int dmFields;
      public int dmPositionX;
      public int dmPositionY;
      public int dmDisplayOrientation;
      public int dmDisplayFixedOutput;
      public short dmColor;
      public short dmDuplex;
      public short dmYResolution;
      public short dmTTOption;
      public short dmCollate;
      [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
      public short dmLogPixels;
      public int dmBitsPerPel;
      public int dmPelsWidth;
      public int dmPelsHeight;
      public int dmDisplayFlags;
      public int dmDisplayFrequency;
      public int dmICMMethod;
      public int dmICMIntent;
      public int dmMediaType;
      public int dmDitherType;
      public int dmReserved1;
      public int dmReserved2;
      public int dmPanningWidth;
      public int dmPanningHeight;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int x; public int y; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct MONITORINFOEX {
      public int cbSize;
      public int left;
      public int top;
      public int right;
      public int bottom;
      public int workLeft;
      public int workTop;
      public int workRight;
      public int workBottom;
      public int dwFlags;
      [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szDevice;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool EnumDisplayDevices(string lpDevice, uint iDevNum, ref DISPLAY_DEVICE lpDisplayDevice, uint dwFlags);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool EnumDisplaySettings(string lpszDeviceName, int iModeNum, ref DEVMODE lpDevMode);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern long ChangeDisplaySettingsEx(string lpszDeviceName, ref DEVMODE lpDevMode, IntPtr hwnd, uint dwflags, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromPoint(POINT pt, uint dwFlags);

    [DllImport("shcore.dll")]
    private static extern int GetDpiForMonitor(IntPtr hmonitor, int dpiType, out uint dpiX, out uint dpiY);

    private static string Join(params object[] values) {
      var parts = new string[values.Length];
      for (int i = 0; i < values.Length; i++) parts[i] = values[i] == null ? "" : values[i].ToString();
      return string.Join("\u001f", parts);
    }

    private static DEVMODE Current(string device) {
      var mode = new DEVMODE();
      mode.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
      if (!EnumDisplaySettings(device, ENUM_CURRENT_SETTINGS, ref mode)) {
        throw new Exception("Cannot read current settings for " + device);
      }
      return mode;
    }

    public static string[] List() {
      var rows = new List<string>();
      int index = 0;

      for (uint i = 0; ; i++) {
        var adapter = new DISPLAY_DEVICE();
        adapter.cb = Marshal.SizeOf(typeof(DISPLAY_DEVICE));
        if (!EnumDisplayDevices(null, i, ref adapter, 0)) break;
        if ((adapter.StateFlags & 0x1) == 0) continue;
        if ((adapter.StateFlags & 0x8) != 0) continue;

        DEVMODE current;
        try { current = Current(adapter.DeviceName); } catch { continue; }

        string monitorName = "";
        string monitorId = "";
        var monitor = new DISPLAY_DEVICE();
        monitor.cb = Marshal.SizeOf(typeof(DISPLAY_DEVICE));
        if (EnumDisplayDevices(adapter.DeviceName, 0, ref monitor, 0)) {
          monitorName = monitor.DeviceString ?? "";
          monitorId = monitor.DeviceID ?? "";
        }

        uint dpiX = 96;
        uint dpiY = 96;
        try {
          var point = new POINT();
          point.x = current.dmPositionX + 1;
          point.y = current.dmPositionY + 1;
          IntPtr handle = MonitorFromPoint(point, 2);
          if (handle != IntPtr.Zero) {
            uint actualX;
            uint actualY;
            if (GetDpiForMonitor(handle, 0, out actualX, out actualY) == 0) {
              dpiX = actualX;
              dpiY = actualY;
            }
          }
        } catch {
          dpiX = 96;
          dpiY = 96;
        }

        rows.Add(Join(
          index,
          adapter.DeviceName,
          adapter.DeviceString,
          monitorName,
          monitorId,
          current.dmPelsWidth,
          current.dmPelsHeight,
          current.dmBitsPerPel,
          current.dmDisplayFrequency,
          current.dmDisplayOrientation,
          current.dmPositionX,
          current.dmPositionY,
          dpiX,
          dpiY));
        index++;
      }

      return rows.ToArray();
    }

    public static string[] Modes(string device) {
      var rows = new List<string>();
      var seen = new HashSet<string>();

      for (int i = 0; ; i++) {
        var mode = new DEVMODE();
        mode.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
        if (!EnumDisplaySettings(device, i, ref mode)) break;
        string key = mode.dmPelsWidth + "x" + mode.dmPelsHeight + "@" + mode.dmDisplayFrequency + "x" + mode.dmBitsPerPel;
        if (!seen.Add(key)) continue;
        rows.Add(Join(mode.dmPelsWidth, mode.dmPelsHeight, mode.dmDisplayFrequency, mode.dmBitsPerPel, mode.dmDisplayOrientation));
      }

      rows.Sort();
      return rows.ToArray();
    }

    public static string Set(string device, int width, int height, int refresh, int orientation) {
      var mode = Current(device);

      if (width > 0 && height > 0) {
        bool supported = false;
        int best = 0;
        for (int i = 0; ; i++) {
          var candidate = new DEVMODE();
          candidate.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
          if (!EnumDisplaySettings(device, i, ref candidate)) break;
          if (candidate.dmPelsWidth != width || candidate.dmPelsHeight != height) continue;
          if (refresh > 0 && candidate.dmDisplayFrequency != refresh) continue;
          supported = true;
          if (candidate.dmDisplayFrequency > best) best = candidate.dmDisplayFrequency;
        }
        if (!supported) throw new Exception(width + "x" + height + (refresh > 0 ? "@" + refresh : "") + " is not a supported mode");
        mode.dmPelsWidth = width;
        mode.dmPelsHeight = height;
        mode.dmFields |= 0x00080000 | 0x00100000;
        if (refresh > 0) {
          mode.dmDisplayFrequency = refresh;
          mode.dmFields |= 0x00400000;
        } else if (best > 0) {
          mode.dmDisplayFrequency = best;
          mode.dmFields |= 0x00400000;
        }
      }

      if (orientation >= 0) {
        mode.dmDisplayOrientation = orientation;
        mode.dmFields |= 0x00000080;
      }

      if (mode.dmFields == 0) throw new Exception("nothing to change: pass a resolution and/or an orientation");

      long result = ChangeDisplaySettingsEx(device, ref mode, IntPtr.Zero, 0x00000001, IntPtr.Zero);
      return Join(result, mode.dmPelsWidth, mode.dmPelsHeight, mode.dmDisplayFrequency, mode.dmDisplayOrientation);
    }
  }
}
"@
    Add-Type -TypeDefinition $signature -Language CSharp | Out-Null
  }

  if ($Action -eq "list") {
    $monitors = New-Object System.Collections.ArrayList
    $index = 0
    foreach ($row in [WinDisplay.Api]::List()) {
      $parts = $row.Split([char]31)
      [void]$monitors.Add([pscustomobject]@{
        index = $index
        device = $parts[1]
        adapter = $parts[2]
        monitor = $parts[3]
        monitorId = $parts[4]
        width = [int]$parts[5]
        height = [int]$parts[6]
        bitsPerPixel = [int]$parts[7]
        refresh = [int]$parts[8]
        orientation = [int]$parts[9]
        x = [int]$parts[10]
        y = [int]$parts[11]
        dpiX = [int]$parts[12]
        dpiY = [int]$parts[13]
        primary = ([int]$parts[10] -eq 0 -and [int]$parts[11] -eq 0)
      })
      $index++
    }

    [pscustomobject]@{ monitors = @($monitors) } | ConvertTo-Json -Depth 6 -Compress
    exit 0
  }

  if ($Action -eq "modes") {
    if (-not $Device) { throw "modes requires -Device" }
    $modes = New-Object System.Collections.ArrayList
    foreach ($row in [WinDisplay.Api]::Modes($Device)) {
      $parts = $row.Split([char]31)
      [void]$modes.Add([pscustomobject]@{
        width = [int]$parts[0]
        height = [int]$parts[1]
        refresh = [int]$parts[2]
        bitsPerPixel = [int]$parts[3]
        orientation = [int]$parts[4]
      })
    }

    [pscustomobject]@{ device = $Device; modes = @($modes) } | ConvertTo-Json -Depth 6 -Compress
    exit 0
  }

  if ($Action -eq "set") {
    if (-not $Device) { throw "set requires -Device" }
    $row = [WinDisplay.Api]::Set($Device, $Width, $Height, $Refresh, $Orientation)
    $parts = $row.Split([char]31)
    [pscustomobject]@{
      device = $Device
      resultCode = [long]$parts[0]
      ok = ([long]$parts[0] -eq 0)
      applied = [pscustomobject]@{
        width = [int]$parts[1]
        height = [int]$parts[2]
        refresh = [int]$parts[3]
        orientation = [int]$parts[4]
      }
    } | ConvertTo-Json -Depth 6 -Compress
    exit 0
  }
} catch {
  [pscustomobject]@{ error = $_.Exception.Message } | ConvertTo-Json -Compress
  exit 1
}
`;
