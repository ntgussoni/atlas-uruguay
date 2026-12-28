"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import styles from "./mcp-guide.module.css";

export const mcpEndpoint = "https://atlas-uruguay.vercel.app/mcp";
const name = "atlas-uruguay";
const json = (value: object) => JSON.stringify(value, null, 2);
const cursorLink = `cursor://anysphere.cursor-deeplink/mcp/install?name=${name}&config=${encodeURIComponent(btoa(JSON.stringify({ url: mcpEndpoint })))}`;
const codeLink = `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name, type: "http", url: mcpEndpoint }))}`;

function CopyButton({ text, label = "Copiar" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { window.prompt("Copiá el texto", text); }
  };
  return <button type="button" className={styles.copy} onClick={copy}>{copied ? <Check size={15} /> : <Copy size={15} />}<span aria-live="polite">{copied ? "Copiado" : label}</span></button>;
}
const Code = ({ children }: { children: string }) => <div className={styles.code}><pre><code>{children}</code></pre><CopyButton text={children} /></div>;
const Open = ({ href, children }: { href: string; children: ReactNode }) =>
  <a className={styles.open} href={href} {...(href.startsWith("https") && { target: "_blank", rel: "noreferrer" })}>{children} <ArrowUpRight size={15} /></a>;
const Menu = ({ children }: { children: ReactNode }) => <b>{children}</b>;

/** Menus keep the name that each app gives them. Checked against the documentation of each one. */
const clients: { id: string; label: string; intro?: ReactNode; steps: ReactNode[]; note?: ReactNode }[] = [
  { id: "claude", label: "Claude", intro: "Sirve para la web, la app de escritorio y el celular.", steps: [
    <>Abrí la página de conectores. <Open href="https://claude.ai/customize/connectors">Conectores de Claude</Open></>,
    <>Elegí <Menu>Add custom connector</Menu>, escribí Atlas Uruguay como nombre y pegá la dirección de arriba.</>,
    <>Si te pregunta cómo se inicia sesión, elegí <Menu>No sign-in</Menu>. Después tocá <Menu>Add</Menu>.</>,
    <>En un chat, abrí el botón <Menu>+</Menu>, entrá a <Menu>Connectors</Menu> y activá Atlas Uruguay.</>,
  ], note: "El plan gratis admite un conector propio. En los planes Team y Enterprise lo agrega quien administra la organización." },
  { id: "chatgpt", label: "ChatGPT", intro: "Se agrega desde la web.", steps: [
    <>Abrí la página de plugins. <Open href="https://chatgpt.com/plugins">Plugins de ChatGPT</Open></>,
    <>Tocá <Menu>+</Menu> y elegí <Menu>Add custom MCP server</Menu>.</>,
    <>Escribí Atlas Uruguay como nombre, pegá la dirección en <Menu>Server URL</Menu> y elegí <Menu>No authentication</Menu>.</>,
    <>Aceptá el aviso, tocá <Menu>Create as a plugin</Menu> e instalalo.</>,
    <>En un chat, escribí <Menu>@</Menu> y elegí Atlas Uruguay.</>,
  ], note: "La opción puede no aparecer según tu plan o los permisos de tu organización." },
  { id: "claude-code", label: "Claude Code", steps: [
    <>Ejecutá este comando en la terminal.<Code>{`claude mcp add --transport http ${name} --scope user ${mcpEndpoint}`}</Code></>,
    <>Dentro de Claude Code, escribí <Menu>/mcp</Menu> para comprobar que está conectado.</>,
  ] },
  { id: "codex", label: "Codex", steps: [
    <>Ejecutá este comando en la terminal.<Code>{`codex mcp add ${name} --url ${mcpEndpoint}`}</Code></>,
    <>En la app o en la extensión, también podés ir a <Menu>MCP servers</Menu>, <Menu>Add server</Menu>, elegir <Menu>Streamable HTTP</Menu> y pegar la dirección.</>,
  ] },
  { id: "cursor", label: "Cursor", intro: "Cursor ahora se llama Grok Build. Los pasos sirven para los dos.", steps: [
    <>Tocá el botón y confirmá la instalación. <Open href={cursorLink}>Agregar a Cursor o Grok Build</Open></>,
    <>Si no se abre, pegá esto en el archivo <code>~/.cursor/mcp.json</code>.<Code>{json({ mcpServers: { [name]: { url: mcpEndpoint } } })}</Code></>,
  ] },
  { id: "vscode", label: "VS Code", steps: [
    <>Tocá el botón y confirmá la instalación. <Open href={codeLink}>Agregar a VS Code</Open></>,
    <>Si no se abre, ejecutá <Menu>MCP: Add Server</Menu> en la paleta de comandos, elegí <Menu>HTTP</Menu> y pegá la dirección.</>,
    <>En el chat, activá Atlas Uruguay en el selector de herramientas.</>,
  ] },
  { id: "gemini", label: "Gemini CLI", steps: [
    <>Ejecutá este comando en la terminal.<Code>{`gemini mcp add --transport http --scope user ${name} ${mcpEndpoint}`}</Code></>,
    <>Comprobá la conexión con <code>gemini mcp list</code>.</>,
  ] },
  { id: "otro", label: "Otro", steps: [
    <>Buscá en tu asistente la opción para agregar un servidor MCP remoto. El tipo de conexión es <Menu>Streamable HTTP</Menu> y no lleva clave.</>,
    <>Si se configura con un archivo, este formato es el más común.<Code>{json({ mcpServers: { [name]: { type: "http", url: mcpEndpoint } } })}</Code></>,
  ] },
];

const examples = ["¿Qué localidades de Canelones tienen más gente lejos de un liceo?", "¿A qué hora salen los ómnibus de Salto a Montevideo un domingo?", "Compará los hurtos de Pocitos y Cordón en los últimos años."];

/** How to connect each assistant to the public data of the Atlas. */
export default function McpGuide() {
  const [active, setActive] = useState(clients[0].id);
  const client = clients.find(({ id }) => id === active)!;
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = clients[(clients.indexOf(client) + step + clients.length) % clients.length];
    setActive(next.id);
    document.getElementById(`mcp-tab-${next.id}`)?.focus();
  };
  return <div className={styles.guide}>
    <p>Tu asistente de inteligencia artificial puede consultar los datos del Atlas y responder con sus fuentes. Es gratis, no necesita cuenta y solo lee datos.</p>
    <div className={styles.address}><code>{mcpEndpoint}</code><CopyButton text={mcpEndpoint} label="Copiar dirección" /></div>
    <div className={styles.tabs} role="tablist" aria-label="Asistente" onKeyDown={onKey}>{clients.map(({ id, label }) =>
      <button key={id} id={`mcp-tab-${id}`} type="button" role="tab" aria-selected={id === active} aria-controls="mcp-steps" tabIndex={id === active ? 0 : -1} onClick={() => setActive(id)}>{label}</button>)}</div>
    <div id="mcp-steps" role="tabpanel" aria-labelledby={`mcp-tab-${active}`} className={styles.steps}>
      {client.intro && <p>{client.intro}</p>}
      <ol key={active}>{client.steps.map((step, i) => <li key={i}><div>{step}</div></li>)}</ol>
      {client.note && <p className={styles.note}>{client.note}</p>}
    </div>
    <h3>Para probar</h3>
    <ul className={styles.examples}>{examples.map((text) => <li key={text}><span>{text}</span><CopyButton text={text} /></li>)}</ul>
  </div>;
}
