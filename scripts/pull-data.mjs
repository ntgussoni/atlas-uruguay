// Copies the files of the published edition to public/data, to work without access to the storage. Usage: npm run data:pull
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const site = process.env.ATLAS_SITE ?? "https://atlas-uruguay.vercel.app";
const root = join(import.meta.dirname, "../public/data");
const digest = (body) => createHash("sha256").update(body).digest("hex");
const get = async (path) => {
  const response = await fetch(`${site}/data/${path}`);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
};

const { edicion, archivos } = JSON.parse((await get("edicion.json")).toString("utf8"));
const pending = Object.entries(archivos);
let updated = 0;
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let next = pending.pop(); next; next = pending.pop()) {
    const [name, { sha256 }] = next, target = join(root, name);
    if (await readFile(target).then((body) => digest(body) === sha256, () => false)) continue;
    const body = await get(name);
    if (digest(body) !== sha256) throw new Error(`${name} cambió durante la descarga. Volvé a ejecutar el comando.`);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, body);
    updated++;
  }
}));
console.log(`Edición ${edicion}: ${Object.keys(archivos).length} archivos, ${updated} actualizados`);
