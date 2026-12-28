import { createHash, timingSafeEqual } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { loadBucket } from "../../../lib/bucket";
import { currentEdition, editionTag } from "../../../lib/edition";

/**
 * The weekly run announces the new edition here with a new code each time. It leaves the hash of the code in the private bucket,
 * where only the pipelines can write, so the site needs no key other than its own. Cached files and pages are renewed on their next visit.
 */
export async function POST(request: Request) {
  const refused = () => new Response("Código inválido", { status: 403 });
  const code = await request.text();
  if (!/^[0-9a-f]{64}$/.test(code)) return refused();
  let notice: { edition: string; sha256: string };
  try { notice = JSON.parse((await loadBucket("site/notice.json", 1)).toString("utf8")); } catch { return refused(); }
  const given = createHash("sha256").update(code).digest(), expected = Buffer.from(notice.sha256, "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return refused();
  const { edition } = await currentEdition(true);
  if (edition !== notice.edition) return Response.json({ edicion: edition }, { status: 409 });
  revalidateTag(editionTag, "max");
  revalidatePath("/", "layout");
  return Response.json({ edicion: edition });
}
