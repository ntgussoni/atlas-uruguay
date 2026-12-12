"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

export default function McpConnection({ endpoint }: { endpoint: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(endpoint);
      setCopied(true);
    } catch {
      document.getElementById("atlas-mcp-url")?.focus();
    }
  }

  return (
    <div className="mcp-connection">
      <input id="atlas-mcp-url" aria-label="URL del servidor MCP" value={endpoint} readOnly onFocus={(event) => event.target.select()} />
      <button type="button" onClick={copy}>
        {copied ? <Check size={16} /> : <Copy size={16} />}
        {copied ? "Copiada" : "Copiar URL"}
      </button>
    </div>
  );
}
