import { get as httpGet } from "node:http";
import { get as httpsGet } from "node:https";
import { AwsClient } from "aws4fetch";

/** The private bucket where the pipelines publish the database and every file of the map. The names match the secrets of the workflows. */
const settings = () => {
  const { ATLAS_BUCKET: bucket, ATLAS_BUCKET_ENDPOINT: endpoint, ATLAS_BUCKET_KEY_ID: accessKeyId, ATLAS_BUCKET_SECRET: secretAccessKey } = process.env;
  return bucket && endpoint && accessKeyId && secretAccessKey ? { base: `${endpoint.replace(/\/$/, "")}/${bucket}`, accessKeyId, secretAccessKey } : null;
};
export const hasBucket = () => !!settings();

let client: AwsClient | undefined;
function connection() {
  const values = settings();
  if (!values) return null;
  client ??= new AwsClient({ accessKeyId: values.accessKeyId, secretAccessKey: values.secretAccessKey, service: "s3", region: "auto", retries: 2 });
  return { client, base: values.base };
}

/** Streams a file, or the bytes that `range` asks for. For route handlers. */
export async function readBucket(key: string, range?: string | null, signal?: AbortSignal) {
  const bucket = connection();
  return bucket && bucket.client.fetch(`${bucket.base}/${key}`, { headers: range ? { range } : {}, signal, cache: "no-store" });
}

/**
 * Reads a whole file into memory. Pages use this one instead of `fetch`: Next.js would try to keep each answer in its
 * data cache, which has a 2 MB limit, or make the page dynamic. `edition.ts` keeps the results.
 */
export async function loadBucket(key: string, attempts = 3): Promise<Buffer> {
  const bucket = connection();
  if (!bucket) throw new Error("Falta configurar el almacenamiento de datos");
  try {
    const { url, headers } = await bucket.client.sign(`${bucket.base}/${key}`);
    return await new Promise<Buffer>((resolve, reject) => {
      const request = (url.startsWith("http:") ? httpGet : httpsGet)(url, { headers: Object.fromEntries(headers), timeout: 15_000 }, (answer) => {
        const parts: Buffer[] = [];
        answer.on("data", (part: Buffer) => parts.push(part)).on("error", reject).on("end", () => {
          if (answer.statusCode === 200) resolve(Buffer.concat(parts));
          else reject(new Error(`El almacenamiento respondió ${answer.statusCode} para ${key}`));
        });
      });
      request.on("timeout", () => request.destroy(new Error("El almacenamiento no responde"))).on("error", reject);
    });
  } catch (error) {
    if (attempts <= 1) throw error;
    return loadBucket(key, attempts - 1);
  }
}
