// Leaves the DuckDB extension that reads the remote database next to the build, so the MCP does not download it on its first query.
import { mkdirSync, rmSync } from "node:fs";
import { DuckDBInstance } from "@duckdb/node-api";

const directory = new URL("../.duckdb", import.meta.url).pathname;
mkdirSync(directory, { recursive: true });
try {
  const instance = await DuckDBInstance.create(":memory:", { extension_directory: directory });
  const connection = await instance.connect();
  await connection.run("INSTALL httpfs");
  await connection.run("LOAD httpfs");
  console.log("DuckDB: extensión lista");
} catch (error) {
  // The first query downloads it instead.
  rmSync(directory, { recursive: true, force: true });
  console.warn(`DuckDB: no se pudo guardar la extensión. ${error.message.split("\n")[0]}`);
}
