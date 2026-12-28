import { AwsClient } from "aws4fetch";

/** The private bucket where the pipelines leave the files that are too large for the repository. The names match the secrets of the workflows. */
const settings = () => {
  const { ATLAS_BUCKET: bucket, ATLAS_BUCKET_ENDPOINT: endpoint, ATLAS_BUCKET_KEY_ID: accessKeyId, ATLAS_BUCKET_SECRET: secretAccessKey } = process.env;
  return bucket && endpoint && accessKeyId && secretAccessKey ? { base: `${endpoint.replace(/\/$/, "")}/${bucket}`, accessKeyId, secretAccessKey } : null;
};
export const hasBucket = () => !!settings();

let client: AwsClient | undefined;
/** Reads a file, or the bytes that `range` asks for. */
export async function readBucket(key: string, range?: string | null, signal?: AbortSignal) {
  const values = settings();
  if (!values) return null;
  client ??= new AwsClient({ accessKeyId: values.accessKeyId, secretAccessKey: values.secretAccessKey, service: "s3", region: "auto", retries: 2 });
  return client.fetch(`${values.base}/${key}`, { headers: range ? { range } : {}, signal, cache: "no-store" });
}
