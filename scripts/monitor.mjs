import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import { z } from "zod";
import { mark, publishedScan, update } from "./monitor-state.mjs";

const model = "claude-haiku-5-5";
const url = "https://ckan-data.montevideo.gub.uy/dataset/c34e11ea-c547-46d5-80c6-d0bf283c002f/resource/ccb644b1-79b0-4caa-a353-6cfa816f3f70/download/reclamos.zip";
const dir = ".atlas-action";
const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Montevideo" });
const { values, positionals } = parseArgs({
  options: { archive: { type: "string" }, offline: { type: "boolean" }, mark: { type: "string" },
    published: { type: "boolean" } },
  allowPositionals: true,
});
const statuses = ["revisar", "confirmado", "consultado", "reparado", "descartado"];
const offices = {
  "401": "División de Vialidad · division.vialidad@imm.gub.uy",
  "441": "Operación y Mantenimiento de Saneamiento · 1950 3000 opción 3",
  "821": "Unidad Técnica de Alumbrado Público · https://montevideo.gub.uy/institucional/dependencias/unidad-tecnica-de-alumbrado-publico-utap",
  "1421": "División Limpieza · division.limpieza@imm.gub.uy",
  "1422": "División Limpieza · division.limpieza@imm.gub.uy",
};

function save(name, contents) {
  const file = dir + "/" + name;
  writeFileSync(file + ".tmp", contents, { mode: 0o600 });
  renameSync(file + ".tmp", file);
}

async function scan(state) {
  if (values.published) {
    const response = await fetch("https://atlas-uruguay.vercel.app/data/action.json", {
      signal: AbortSignal.timeout(30000),
    });
    if (response.ok) {
      const { scan, publishedAt, publishedIds } = publishedScan(await response.json(), state);
      const changes = update(state, scan, today);
      Object.assign(state, { publishedAt, publishedIds });
      return changes;
    }
    if (response.status !== 404 || state.publishedAt)
      throw new Error("Acción no disponible · HTTP " + response.status);
    console.warn("Acción aún no se publicó. Se usará el archivo SUR.");
  }
  const path = values.archive || dir + "/sur.zip";
  const download = !values.archive && !values.offline;
  const input = download ? path + ".tmp" : path;
  try {
    if (download) {
      execFileSync("curl", ["-L", "--fail", "--silent", "--show-error", "--max-time", "180",
        "--retry", "1", "--output", input, url], { stdio: "inherit" });
    }
    const snapshot = JSON.parse(execFileSync("python3", ["scripts/monitor_sur.py", input], {
      encoding: "utf8", maxBuffer: 8_000_000,
    }));
    const changes = update(state, snapshot, today);
    if (download) renameSync(input, path);
    return changes;
  } finally {
    if (download) rmSync(input, { force: true });
  }
}

async function draft(scan, previous) {
  // Send counts only. Stop names, locations, manual decisions and URLs stay local.
  const input = Object.entries(scan.totals).map(([code, t]) => ({
    tipo: t.label, total: t.total, abiertos: t.open,
    sitiosRepetidos: scan.signals.filter(s => s.code === code).length,
  }));
  const fingerprint = createHash("sha256").update(JSON.stringify([model, input])).digest("hex");
  if (previous?.fingerprint === fingerprint) return previous;
  if (!values.offline && existsSync(".env.local")) process.loadEnvFile(".env.local");
  if (values.offline || !process.env.ANTHROPIC_API_KEY) return null;
  const workspace = process.env.ANTHROPIC_WORKSPACE_ID;
  const anthropic = createAnthropic({
    baseURL: "https://api.anthropic.com/v1",
    headers: workspace ? { "anthropic-workspace-id": workspace } : {},
  });
  const question = z.string();
  try {
    const result = await generateText({
      model: anthropic(model),
      providerOptions: { anthropic: { effort: "low" } },
      output: Output.object({ schema: z.object({
        baches: question, drenaje: question, rotos: question, paso: question,
        ...(scan.totals["821"] ? { alumbrado: question } : {}),
      }) }),
      system: "Redactá para la Intendencia de Montevideo una pregunta breve y concreta por categoría, en español uruguayo formal. Cada campo debe contener una única pregunta que empiece con ¿ y termine con ?. Se añadirá luego del resumen de los reclamos cercanos a una parada. Pedí verificar las actuaciones o la vigencia del problema. Si casi todos figuran abiertos, consultá cómo se registran intervenciones. No incluyas cifras, enlaces, nombres ni afirmaciones de hechos o incumplimientos. Máximo 220 caracteres por pregunta.",
      prompt: JSON.stringify(input), maxOutputTokens: 900, maxRetries: 0,
      abortSignal: AbortSignal.timeout(30000),
    });
    const { baches, drenaje, rotos, paso, alumbrado } = result.output;
    const questions = { "401": baches, "441": drenaje, "1421": rotos, "1422": paso,
      ...(scan.totals["821"] ? { "821": alumbrado } : {}) };
    if (!Object.values(questions).every(q => /^¿[^\d\r\n<>@?¿\[\]]{8,218}\?$/u.test(q))) {
      throw new Error("Formato de borrador inválido");
    }
    return { fingerprint, model, questions, inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens };
  } catch (error) {
    // Never log provider request bodies, headers or keys.
    console.warn("Se usará la plantilla local. Falló el borrador de Anthropic.", error.statusCode ?? error.name);
    return null;
  }
}

function render(state) {
  const { scan, cases, brief } = state;
  const stale = Date.parse(today) - Date.parse(scan.through) > 60 * 86400000;
  const lines = [
    "# Atlas Acción · Montevideo",
    "", "Revisión privada del " + state.checked + " · " + scan.start + " al " + scan.through,
    "", "**" + scan.signals.length + " señales activas** · " +
      scan.signals.filter(s => cases[s.id].status === "revisar").length + " para revisar.",
    "", "Se agrupan reclamos ingresados o en proceso de al menos dos fechas distintas por tipo y parada STM más cercana, hasta 40 m. Una parada sirve como referencia. Las coincidencias no prueban una falla actual ni un impacto en el transporte.",
    "", "Antes de contactar a la IM, verificá el lugar y consultá si ya hay una gestión. Los textos son borradores y no se envían automáticamente.",
    "", "| Motivo | Ingresos | Abiertos | Abiertos a ≤40 m | Paradas asociadas | Señales |",
    "|---|---:|---:|---:|---:|---:|",
  ];
  if (stale) lines.splice(3, 0, "", "**Corte de más de 60 días. Actualizá la fuente antes de actuar.**");
  for (const [k,t] of Object.entries(scan.totals)) {
    lines.push("| " + [t.label,t.total,t.open,t.nearby,t.stops,
      scan.signals.filter(s => s.code === k).length].join(" | ") + " |");
  }
  lines.push("", "## Verificación en calle", "",
    "Orden por cantidad de fechas distintas y luego por reclamos. Las preguntas se adaptan por categoría. " +
    (brief ? "Redacción con " + brief.model + "." : "Se usó la plantilla local."));
  for (const s of scan.signals) {
    const c = cases[s.id];
    const location = s.name.replace(/[\[\]<>\r\n]/g, " ") + " · parada " + s.stop;
    lines.push("", "### " + s.id + " · " + scan.totals[s.code].label + " · " + c.status,
      "", "[" + location + "](https://atlas-uruguay.vercel.app/?mapa=mvd-omnibus&lugar=MO&parada=" + s.stop + ")",
      "", "Referencia institucional · " + offices[s.code]);
    const evidence = "Entre el " + s.first + " y el " + s.last + " se registraron " + s.count +
      " reclamos de " + scan.totals[s.code].label.toLowerCase() + " en " + s.days +
      " fechas distintas cerca de " + location + ". Figuran ingresados o en proceso en el corte consultado.";
    lines.push("", evidence);
    if (c.publicStatus) lines.push("", "Seguimiento público · " + c.publicStatus);
    if (!stale && ["revisar","confirmado"].includes(c.status) &&
        (!c.publicStatus || ["Detectado", "Verificado"].includes(c.publicStatus)))
      lines.push("", "> " + (brief?.questions[s.code] ??
        "¿Podrían confirmar si se hizo una inspección en este entorno y si hay una gestión a la que podamos aportar información?"));
    if (c.decisions.length) lines.push("", "Registro local · " + c.decisions.map(d => d.date + " " + d.status).join(" → "));
  }
  const inactive = Object.values(cases).filter(c => !c.active);
  if (inactive.length) {
    lines.push("", "## Fuera del filtro actual", "", "La salida del filtro no acredita una reparación.", "");
    for (const c of inactive) lines.push("- " + c.id + " · " + c.history.at(-1).name + " · " + c.status);
  }
  lines.push("", "## Fuentes", "", "- [IM · SUR](" + url + ") · SHA-256 " + scan.surHash,
    "- [Paradas STM](https://atlas-uruguay.vercel.app/data/bus-stops.geojson) · " + scan.stopsDate + " · SHA-256 " + scan.stopsHash,
    "- [Consulta de trámites](https://formularios.montevideo.gub.uy/aplicacion/consulta-tramites)", "");
  return lines.join("\n");
}

async function main() {
  if (values.published && (values.archive || values.offline || values.mark))
    throw new Error("Usá --published sin otras opciones");
  process.umask(0o077);
  mkdirSync(dir, { recursive: true });
  const file = dir + "/state.json";
  const state = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { cases: {} };
  if (values.mark) {
    const c = state.cases[values.mark];
    if (!c?.decisions || positionals.length !== 1 || !statuses.includes(positionals[0]))
      throw new Error("Usá --mark ID seguido de " + statuses.join(", "));
    mark(c, positionals[0], today);
  } else {
    if (positionals.length) throw new Error("Argumentos inesperados");
    const changes = await scan(state);
    state.brief = await draft(state.scan, state.brief);
    console.log(state.scan.signals.length + " señales · " + changes.length + " cambios", changes.join(", "));
  }
  save("state.json", JSON.stringify(state, null, 2) + "\n");
  save("informe.md", render(state));
  console.log(dir + "/informe.md · " + (state.brief?.model ?? "plantilla local"));
}
await main();
