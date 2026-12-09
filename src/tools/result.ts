import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

/** Runs a tool body and turns its result, or its error, into an MCP tool result. */
export async function toolResult(run: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return { content: [{ type: "text", text: JSON.stringify(await run(), null, 2) }] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { content: [{ type: "text", text: message }], isError: true };
  }
}
