import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { DuckDBConnection, DuckDBInstance } from "@duckdb/node-api";
import { hasBucket, readBucket } from "./bucket";
import { currentEdition } from "./edition";

/** Answers that a person or an assistant can read, and that a public server can afford. */
export const limits = { rows: 1000, bytes: 400_000, seconds: 20, characters: 8000 };
const together = 3, waiting = 12;

/** Something in the query that whoever wrote it can fix. */
export class QueryError extends Error {}

type Engine = { edition: string; published: string | null; instance: DuckDBInstance; running: number; retired: boolean; close: () => void };
export type Answer = { edicion: string; publicada: string | null; columnas: { nombre: string; tipo: string }[]; filas: Record<string, unknown>[]; truncado: boolean };

/** `ATLAS_DATABASE` is the path of a local copy, for development and tests. */
const copy = () => process.env.ATLAS_DATABASE;
export const hasDatabase = () => !!copy() || hasBucket();

/**
 * Serves the database of one edition to the engine of this process, which reads only the pieces it needs. The engine
 * never sees the address or the credentials of the bucket, so no query can show them.
 */
async function door(key: string, size: number) {
  const server = createServer(async (request, response) => {
    try {
      const range = request.headers.range ?? null;
      const headers = { "Accept-Ranges": "bytes", ETag: `"${key}"` };
      if (request.method === "HEAD") return void response.writeHead(200, { ...headers, "Content-Length": size }).end();
      const answer = await readBucket(key, range);
      if (!answer?.ok || !answer.body) return void response.writeHead(502).end();
      for (const name of ["content-length", "content-range"]) if (answer.headers.has(name)) Object.assign(headers, { [name]: answer.headers.get(name)! });
      response.writeHead(answer.status, headers);
      await pipeline(Readable.fromWeb(answer.body as Parameters<typeof Readable.fromWeb>[0]), response);
    } catch { response.destroy(); }
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  server.unref();
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No se pudo abrir la base");
  return { url: `http://127.0.0.1:${address.port}/atlas.duckdb`, close: () => { server.close(); server.closeAllConnections(); } };
}

async function open(edition: string, published: string | null, database: { file: string } | { key: string; size: number }): Promise<Engine> {
  const { DuckDBInstance } = await import("@duckdb/node-api");
  // scripts/duckdb-extension.mjs leaves the extension here during the build. Without it, the first query downloads it.
  const bundled = join(/*turbopackIgnore: true*/ process.cwd(), ".duckdb");
  const ready = existsSync(/*turbopackIgnore: true*/ bundled);
  const instance = await DuckDBInstance.create(":memory:", {
    threads: "2", memory_limit: "1GB", temp_directory: "", autoinstall_known_extensions: "false", autoload_known_extensions: "false", allow_community_extensions: "false",
    extension_directory: ready ? bundled : join(tmpdir(), "duckdb"),
  });
  let close = () => {};
  try {
    const connection = await instance.connect();
    let source: string;
    if ("file" in database) source = database.file;
    else {
      const entrance = await door(database.key, database.size);
      close = entrance.close;
      source = entrance.url;
      if (!ready) await connection.run("INSTALL httpfs");
      await connection.run("LOAD httpfs");
    }
    await connection.run(`ATTACH '${source.replaceAll("'", "''")}' AS atlas (READ_ONLY)`);
    // From here on nobody can read files, open addresses, load extensions or undo this.
    await connection.run("SET enable_external_access = false");
    await connection.run("SET lock_configuration = true");
    connection.closeSync();
  } catch (error) { close(); instance.closeSync(); throw error; }
  return { edition, published, instance, running: 0, retired: false, close: () => { instance.closeSync(); close(); } };
}

let engine: { edition: string; opened: Promise<Engine> } | undefined;
/** The engine of the current edition. The previous one closes when its last query ends. */
async function currentEngine() {
  const file = copy();
  const edition = file ? null : await currentEdition();
  const name = edition?.edition ?? "local";
  if (engine?.edition !== name) {
    const previous = engine?.opened;
    const opened = open(name, edition?.published_at ?? null, edition ? { key: edition.database, size: edition.database_bytes } : { file: file! });
    const mine = engine = { edition: name, opened };
    opened.catch(() => { if (engine === mine) engine = undefined; });
    void previous?.then((old) => { old.retired = true; if (!old.running) old.close(); }, () => {});
  }
  return engine!.opened;
}

let active = 0;
const queue: (() => void)[] = [];
async function turn() {
  if (active < together) { active++; return; }
  if (queue.length >= waiting) throw new QueryError("Hay muchas consultas al mismo tiempo. Probá de nuevo en unos segundos.");
  await new Promise<void>((resolve) => queue.push(resolve));
}
function done() { const next = queue.shift(); if (next) next(); else active--; }

/** Large numbers arrive as text. The ones that JavaScript can hold exactly go back to being numbers. */
const numeric = /^(?:U?(?:BIGINT|HUGEINT)|DECIMAL)/;
const readable = (value: unknown, type: string) => {
  if (typeof value !== "string" || !numeric.test(type)) return value;
  const number = Number(value);
  return Number.isFinite(number) && Math.abs(number) <= Number.MAX_SAFE_INTEGER ? number : value;
};

async function read(connection: DuckDBConnection, sql: string, rows: number, values?: Record<string, string>) {
  const { StatementType } = await import("@duckdb/node-api");
  const statements = await connection.extractStatements(sql);
  if (statements.count !== 1) throw new QueryError("Mandá una sola consulta por vez.");
  const prepared = await statements.prepare(0);
  if (prepared.statementType !== StatementType.SELECT) throw new QueryError("La base es de solo lectura. Usá una consulta SELECT.");
  if (values) prepared.bind(values);
  const result = await prepared.stream();
  const names = result.deduplicatedColumnNames(), types = result.columnTypes().map(String);
  const filas: Record<string, unknown>[] = [];
  let bytes = 0, truncado = false;
  reading: for await (const chunk of result.yieldRowsJson()) for (const row of chunk) {
    const fila = Object.fromEntries(row.map((value, index) => [names[index], readable(value, types[index])]));
    bytes += JSON.stringify(fila).length;
    if (filas.length >= rows || bytes > limits.bytes) { truncado = true; break reading; }
    filas.push(fila);
  }
  result.closeSync();
  return { columnas: names.map((nombre, index) => ({ nombre, tipo: types[index] })), filas, truncado };
}

/** Runs one SELECT on the published database. */
export async function queryDatabase(sql: string, { rows = limits.rows, seconds = limits.seconds, values }: { rows?: number; seconds?: number; values?: Record<string, string> } = {}): Promise<Answer> {
  await turn();
  try {
    const current = await currentEngine();
    current.running++;
    let late = false, timer: NodeJS.Timeout | undefined, connection: DuckDBConnection | undefined;
    try {
      connection = await current.instance.connect();
      await connection.run("USE atlas");
      const running = connection;
      timer = setTimeout(() => { late = true; running.interrupt(); }, seconds * 1000);
      return { edicion: current.edition, publicada: current.published, ...await read(connection, sql, rows, values) };
    } catch (error) {
      if (late) throw new QueryError(`La consulta pasó los ${seconds} segundos. Filtrá más filas o agrupá antes de unir tablas.`);
      throw error instanceof QueryError ? error : new QueryError((error as Error).message);
    } finally {
      clearTimeout(timer);
      connection?.closeSync();
      current.running--;
      if (current.retired && !current.running) current.close();
    }
  } finally { done(); }
}
