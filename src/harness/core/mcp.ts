import type { Tool } from "./types";
// Inject an already connected client. The workflow author binds a single tool and
// explicit input projection, never a model-supplied server, tool name or whole state.
export interface McpClient {
  callTool(
    request: { name: string; arguments: Record<string, unknown> },
    options: { signal: AbortSignal },
  ): Promise<unknown>;
}
export function mcpTool<D, A = never>(
  client: McpClient,
  name: string,
  args: (state: Readonly<D>) => Record<string, unknown>,
  parse: (data: unknown) => Partial<D>,
): Tool<D, A> {
  if (!/^[a-zA-Z0-9_.-]{1,128}$/.test(name))
    throw Error("Invalid MCP tool name");
  return async (state, { signal }) => {
    signal.throwIfAborted();
    const reply = await client.callTool(
      { name, arguments: structuredClone(args(state)) },
      { signal },
    );
    signal.throwIfAborted();
    if (
      !reply ||
      typeof reply !== "object" ||
      ("isError" in reply && reply.isError)
    )
      throw Error("MCP tool failed");
    let result: unknown;
    if ("structuredContent" in reply) result = reply.structuredContent;
    else if (
      "content" in reply &&
      Array.isArray(reply.content) &&
      reply.content.length === 1 &&
      reply.content[0]?.type === "text"
    ) {
      const text = reply.content[0].text;
      if (typeof text !== "string" || text.length > 65536)
        throw Error("Invalid MCP text");
      result = JSON.parse(text);
    }
    if (
      !result ||
      typeof result !== "object" ||
      JSON.stringify(result).length > 65536
    )
      throw Error("Invalid MCP output");
    return parse(result);
  };
}
