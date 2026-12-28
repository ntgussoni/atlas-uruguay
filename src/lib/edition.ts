import { loadBucket } from "./bucket";

/** What `python -m atlas_data publish` leaves in the bucket. Files are named after their content, so only the pointer changes. */
export type Edition = {
  edition: string;
  published_at: string;
  release: string;
  database: string;
  database_bytes: number;
  files: Record<string, { key: string; sha256: string; bytes: number }>;
};

/** Marks every cached file in the hosting network. */
export const editionTag = "atlas-edicion";
/** How long a server waits before it asks again which edition is current. */
const fresh = 60_000;
let known: Edition | undefined, checked = 0, pending: Promise<Edition> | undefined;

export function currentEdition(now = false): Promise<Edition> {
  if (!now && known && Date.now() - checked < fresh) return Promise.resolve(known);
  pending ??= loadBucket("site/latest.json")
    .then((body) => { known = JSON.parse(body.toString("utf8")) as Edition; return known; })
    // If the storage does not answer, the last known edition still works.
    .catch((error: unknown) => { if (known) return known; throw error; })
    .finally(() => { checked = Date.now(); pending = undefined; });
  return pending;
}
