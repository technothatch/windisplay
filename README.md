# windisplay

Displays as data for scripts and agents: **which monitor is where, what modes it
supports, and how to change one safely.**

```console
$ windisplay list
{
  "count": 2,
  "monitors": [
    {
      "index": 0,
      "device": "\\\\.\\DISPLAY1",
      "adapter": "NVIDIA GeForce RTX 4070",
      "monitor": "DELL U2720Q",
      "width": 3840,
      "height": 2160,
      "bitsPerPixel": 32,
      "refresh": 60,
      "orientation": 0,
      "orientationName": "landscape",
      "x": 0,
      "y": 0,
      "dpiX": 144,
      "dpiY": 144,
      "primary": true
    }
  ]
}
```

## Why

Agents take screenshots and click coordinates. Both break when the display
layout is not what the agent assumes:

- a second monitor has negative coordinates (left of the primary),
- the panel is rotated,
- DPI scaling differs per monitor (see Windows-MCP's DPI/multi-monitor issues),
- a fullscreen game changed the resolution.

`windisplay` reports the real geometry and DPI. `set --dry-run` tells you whether
a mode is supported before anything flickers.

## Install

```bash
npm install -g @technothatch/windisplay
```

Windows 10/11, Node 20+.

## CLI

```console
windisplay list                              # monitors with geometry and DPI
windisplay modes 0                           # every mode for monitor 0
windisplay set 0 --width 2560 --height 1440  # highest refresh for that resolution
windisplay set 0 --width 2560 --height 1440 --refresh 120
windisplay set 1 --orientation portrait
windisplay set 0 --width 1920 --height 1080 --dry-run
```

`<monitor>` accepts the index from `list`, a device name (`\\.\DISPLAY1`) or the
friendly monitor name.

Exit codes:

| code | meaning |
| ---- | ------- |
| 0 | success |
| 2 | usage error |
| 3 | the driver rejected the mode / the mode is unsupported |

`set` validates the requested resolution and refresh against the driver's mode
list first, and returns the list of available refresh rates when an exact match
does not exist.

## MCP server

```jsonc
{
  "mcpServers": {
    "windisplay": { "command": "npx", "args": ["-y", "@technothatch/windisplay"] }
  }
}
```

Tools: `list_monitors`, `list_modes`, `set_mode`.

`set_mode` is a **dry run unless `confirm: true`**. An agent can ask "can this
display do 1440p at 120 Hz?" without changing anything, then apply it only after
the user agrees.

## Safety

- Invalid modes are rejected before `ChangeDisplaySettingsEx` is called.
- Windows itself reverts a mode that the monitor cannot display after 15 seconds
  unless it is confirmed; this tool is intended for normal, supported modes.
- No registry hacks, no EDID overrides, no driver settings.

## Limits

- Orientation and geometry come from the current `DEVMODE`; DPI comes from
  `GetDpiForMonitor` per monitor.
- Changing which monitor is *primary* is not implemented yet.
- Virtual displays and some docking stations report modes that the physical
  panel cannot show; the driver is the source of truth.

## Development

```bash
npm install
npm run build
npm test          # mode selection, orientation, monitor resolution
npm run test:e2e  # real monitors + modes + dry run
```

## License

MIT
