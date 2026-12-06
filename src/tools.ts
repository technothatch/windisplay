import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { listModes, listMonitors, setMode } from "./ops.js";

function json(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
}

export function registerWindisplayTools(server: McpServer): void {
  server.tool(
    "list_monitors",
    "List active monitors with device name, resolution, refresh rate, orientation, position and DPI. Mark which one is primary.",
    {},
    async () => json(await listMonitors()),
  );

  server.tool(
    "list_modes",
    "List every display mode the driver reports for a monitor, plus the distinct resolutions. Use an index from list_monitors or a device name.",
    { monitor: z.union([z.number().int().min(0), z.string().min(1)]) },
    async ({ monitor }) => json(await listModes(monitor)),
  );

  server.tool(
    "set_mode",
    "Change resolution, refresh rate or orientation. Dry run by default: pass confirm true to actually change the display. Invalid modes are rejected with the available list.",
    {
      monitor: z.union([z.number().int().min(0), z.string().min(1)]),
      width: z.number().int().positive().optional(),
      height: z.number().int().positive().optional(),
      refresh: z.number().int().positive().optional(),
      orientation: z.enum(["landscape", "portrait", "landscape-flipped", "portrait-flipped"]).optional(),
      confirm: z.boolean().optional().describe("Actually apply the change. Without it the call only plans."),
    },
    async ({ monitor, width, height, refresh, orientation, confirm }) =>
      json(await setMode(monitor, { width, height, refresh, orientation, dryRun: !confirm })),
  );
}
