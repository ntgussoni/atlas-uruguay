import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createAtlasMcp } from "@/lib/atlas-mcp";
import { siteUrl } from "@/lib/site";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  // Behind a proxy, such as the one of Coolify, request.url has the inner address of the server.
  if (origin && origin !== new URL(siteUrl).origin && origin !== new URL(request.url).origin) {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Origen no permitido" } }, { status: 403 });
  }

  const server = createAtlasMcp();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: 64 * 1024,
  });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } finally {
    await server.close();
  }
}

export function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}

export const DELETE = GET;
