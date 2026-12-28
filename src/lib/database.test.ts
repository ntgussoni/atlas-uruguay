import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DuckDBInstance } from "@duckdb/node-api";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeAll, expect, it } from "vitest";
import { createAtlasMcp } from "./atlas-mcp";
import { limits, queryDatabase } from "./database";

let client: Client;
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const answer = await client.callTool({ name, arguments: args });
  return { error: answer.isError ? (answer.content as { text: string }[])[0].text : undefined, data: answer.structuredContent as Record<string, never> };
};

beforeAll(async () => {
  const file = join(mkdtempSync(join(tmpdir(), "atlas-")), "atlas.duckdb");
  const instance = await DuckDBInstance.create(file);
  const connection = await instance.connect();
  for (const sql of [
    "CREATE TABLE sources (id VARCHAR, title VARCHAR, publisher VARCHAR, coverage VARCHAR, limits VARCHAR, license VARCHAR, url VARCHAR, checked_at VARCHAR, latest_period VARCHAR)",
    "CREATE TABLE source_tables (source VARCHAR, name VARCHAR, relation VARCHAR, description VARCHAR, rows BIGINT)",
    "CREATE TABLE observations AS SELECT 'homicides' AS source, 'MO' AS place_id, i::BIGINT AS value FROM range(5000) t(i)",
    "INSERT INTO sources VALUES ('homicides', 'Homicidios', 'Ministerio del Interior', 'País', 'Solo totales.', 'Abierta', 'https://example.org', '2026-12-28', '2026-09')",
    "INSERT INTO source_tables VALUES ('homicides', 'observations', 'observations', 'Totales por mes', 5000)",
  ]) await connection.run(sql);
  connection.closeSync(); instance.closeSync();
  process.env.ATLAS_DATABASE = file;
  const [here, there] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "database-check", version: "1.0.0" });
  await createAtlasMcp().connect(there);
  await client.connect(here);
});

it("lists the tables, describes one and answers a query with its columns", async () => {
  const { data: list } = await call("explorar_base", { buscar: "homicidios" });
  expect(list).toMatchObject({ total: 1, filas: [{ tabla: "observations", filas: 5000, descripcion: "Totales por mes", fuentes: ["Homicidios"] }] });
  const { data: table } = await call("explorar_base", { tabla: "observations" });
  expect(table.ejemplo).toHaveLength(3);
  expect(table.fuentes).toMatchObject([{ id: "homicides", limits: "Solo totales." }]);
  const { data } = await call("consultar_base", { sql: "WITH t AS (SELECT * FROM observations) SELECT place_id, count(*) AS n, sum(value) AS total FROM t GROUP BY 1;" });
  expect(data).toMatchObject({ filas: [{ place_id: "MO", n: 5000, total: 12497500 }], truncado: false });
  expect((await call("explorar_base", { tabla: "nada" })).error).toMatch(/Tabla desconocida/);
});

it("cuts long answers and says so", async () => {
  const { data } = await call("consultar_base", { sql: "SELECT value FROM observations ORDER BY value", limite: 5 });
  expect(data).toMatchObject({ truncado: true, filas: [0, 1, 2, 3, 4].map((value) => ({ value })) });
  const wide = await queryDatabase("SELECT repeat('x', 1000) AS x FROM observations");
  expect(wide.truncado).toBe(true);
  expect(JSON.stringify(wide.filas).length).toBeLessThanOrEqual(limits.bytes + 1000);
});

it.each([
  "INSERT INTO observations VALUES ('a', 'b', 1)", "CREATE TABLE memory.main.x AS SELECT 1", "DROP TABLE observations", "SELECT 1; SELECT 2",
  "COPY (SELECT 1) TO '/tmp/atlas-x.csv'", "ATTACH '/tmp/x.db' AS x", "INSTALL spatial", "LOAD httpfs", "DETACH atlas",
  "SET threads = 8", "SET enable_external_access = true", "EXPLAIN ANALYZE SELECT 1", "CALL duckdb_tables()",
  "SELECT * FROM read_text('/etc/hostname')", "SELECT * FROM read_csv('/etc/passwd')", "SELECT * FROM glob('/tmp/*')", "SELECT * FROM '/etc/passwd'",
  "SELECT * FROM read_text('https://example.org')", "SELECT * FROM read_blob('/proc/self/environ')", "SELECT getenv('HOME')",
])("refuses %s", async (sql) => { expect((await call("consultar_base", { sql })).error).toBeTruthy(); });

it("stops a query that takes too long and keeps working", async () => {
  await expect(queryDatabase("SELECT count(*) FROM range(100000000) a, range(100000000) b WHERE (a.range + b.range) % 7 = 3", { seconds: 0.3 })).rejects.toThrow(/segundos/);
  expect((await queryDatabase("SELECT 1 AS uno")).filas).toEqual([{ uno: 1 }]);
}, 15_000);
