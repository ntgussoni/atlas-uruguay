"use client";

import { useState, type ReactNode } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import { absoluteUrl } from "@/lib/site";
import styles from "./mcp-guide.module.css";

export const mcpEndpoint = absoluteUrl("/mcp");
const name = "atlas-uruguay";
const json = (value: object) => JSON.stringify(value, null, 2);
const cursorLink = `cursor://anysphere.cursor-deeplink/mcp/install?name=${name}&config=${encodeURIComponent(btoa(JSON.stringify({ url: mcpEndpoint })))}`;
const codeLink = `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name, type: "http", url: mcpEndpoint }))}`;

/** Text to paste somewhere else, with its copy button. */
function Code({ children }: { children: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(children); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { window.prompt("Copiá el texto", children); }
  };
  return <div className={styles.code}><pre><code>{children}</code></pre>
    <button type="button" onClick={copy} data-copied={copied || undefined}>{copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}<span aria-live="polite">{copied ? "Copiado" : "Copiar"}</span></button></div>;
}
const Open = ({ href, children }: { href: string; children: ReactNode }) =>
  <a className={styles.open} href={href} {...(href.startsWith("https") && { target: "_blank", rel: "noreferrer" })}>{children}{href.startsWith("https") && <ArrowUpRight size={16} aria-hidden="true" />}</a>;
const Menu = ({ children }: { children: ReactNode }) => <b>{children}</b>;

type Client = { id: string; label: string; steps: ReactNode[]; note?: ReactNode };
/** Menus keep the name that each app gives them. Checked against the documentation of each one. */
const groups: { label: string; clients: Client[] }[] = [
  { label: "Para conversar", clients: [
    { id: "claude", label: "Claude", steps: [
      <>Abrí tus conectores y elegí <Menu>Add custom connector</Menu>.<Open href="https://claude.ai/customize/connectors">Abrir Claude</Open></>,
      <>Poné Atlas Uruguay como nombre y pegá esta dirección.<Code>{mcpEndpoint}</Code></>,
      <>Tocá <Menu>Add</Menu>. Si te pregunta cómo iniciar sesión, elegí <Menu>No sign-in</Menu>.</>,
      <>En un chat, activalo desde <Menu>+</Menu> y <Menu>Connectors</Menu>.</>,
    ], note: "El plan gratis permite un solo conector propio. En Team y Enterprise lo agrega quien administra la organización." },
    { id: "chatgpt", label: "ChatGPT", steps: [
      <>Abrí tus plugins, tocá <Menu>+</Menu> y elegí <Menu>Add custom MCP server</Menu>.<Open href="https://chatgpt.com/plugins">Abrir ChatGPT</Open></>,
      <>Poné Atlas Uruguay como nombre y pegá esta dirección en <Menu>Server URL</Menu>.<Code>{mcpEndpoint}</Code></>,
      <>Elegí <Menu>No authentication</Menu>, aceptá el aviso y tocá <Menu>Create as a plugin</Menu>.</>,
      <>Instalalo. En un chat, escribí <Menu>@</Menu> y elegí Atlas Uruguay.</>,
    ], note: "Se hace desde la web. Puede no aparecer según tu plan o los permisos de tu organización." },
  ] },
  { label: "Para programar", clients: [
    { id: "claude-code", label: "Claude Code", steps: [
      <>Ejecutá este comando en la terminal.<Code>{`claude mcp add --transport http ${name} --scope user ${mcpEndpoint}`}</Code></>,
      <>Abrí Claude Code y escribí <Menu>/mcp</Menu> para ver si está conectado.</>,
    ] },
    { id: "codex", label: "Codex", steps: [
      <>Ejecutá este comando en la terminal.<Code>{`codex mcp add ${name} --url ${mcpEndpoint}`}</Code></>,
      <>Abrí Codex y hacé tu pregunta.</>,
    ], note: <>Sin terminal, andá a <Menu>MCP servers</Menu>, <Menu>Add server</Menu>, y elegí <Menu>Streamable HTTP</Menu>.</> },
    { id: "cursor", label: "Cursor", steps: [
      <>Agregalo con un clic y confirmá la instalación.<Open href={cursorLink}>Agregar a Cursor</Open></>,
      <>Si no se abre, pegá esto en <code>~/.cursor/mcp.json</code>.<Code>{json({ mcpServers: { [name]: { url: mcpEndpoint } } })}</Code></>,
    ], note: "Cursor ahora se llama Grok Build. Los pasos son los mismos." },
    { id: "vscode", label: "VS Code", steps: [
      <>Agregalo con un clic y confirmá la instalación.<Open href={codeLink}>Agregar a VS Code</Open></>,
      <>Si no se abre, ejecutá <Menu>MCP: Add Server</Menu>, elegí <Menu>HTTP</Menu> y pegá esta dirección.<Code>{mcpEndpoint}</Code></>,
      <>En el chat, activalo en el selector de herramientas.</>,
    ] },
    { id: "gemini", label: "Gemini CLI", steps: [
      <>Ejecutá este comando en la terminal.<Code>{`gemini mcp add --transport http --scope user ${name} ${mcpEndpoint}`}</Code></>,
      <>Comprobá la conexión con <code>gemini mcp list</code>.</>,
    ] },
  ] },
  { label: "Otros", clients: [
    { id: "otro", label: "Otra app", steps: [
      <>Buscá la opción para agregar un servidor MCP remoto y pegá esta dirección. No lleva clave.<Code>{mcpEndpoint}</Code></>,
      <>Si te pide el tipo de conexión, elegí <Menu>Streamable HTTP</Menu>.</>,
    ] },
  ] },
];
const clients = groups.flatMap((group) => group.clients);

/** How to connect each assistant to the public data of the Atlas. */
export default function McpGuide() {
  const [active, setActive] = useState(clients[0].id);
  const client = clients.find(({ id }) => id === active)!;
  return <div className={styles.guide}>
    <nav className={styles.clients} aria-label="Elegí tu asistente">{groups.map((group) => <div key={group.label}><h3>{group.label}</h3>
      {group.clients.map(({ id, label }) => <button key={id} type="button" aria-pressed={id === active} onClick={() => setActive(id)}>{label}</button>)}</div>)}</nav>
    <label className={styles.select}>Tu asistente<select value={active} onChange={(event) => setActive(event.target.value)}>{groups.map((group) =>
      <optgroup key={group.label} label={group.label}>{group.clients.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</optgroup>)}</select></label>
    <section className={styles.steps} key={active} aria-label={`Pasos para ${client.label}`}>
      <ol>{client.steps.map((step, i) => <li key={i}><div>{step}</div></li>)}</ol>
      {client.note && <p>{client.note}</p>}
    </section>
  </div>;
}
