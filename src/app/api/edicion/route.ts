import { createHmac, timingSafeEqual } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { currentEdition, editionTag } from "@/lib/edition";

/** The weekly run announces the new edition here, signed with the key of the bucket that both sides have. The cached files and pages are renewed on their next visit. */
export async function POST(request: Request) {
  const secret = process.env.ATLAS_BUCKET_SECRET, body = await request.text();
  const given = Buffer.from(request.headers.get("x-atlas-signature") ?? "", "hex");
  const expected = secret ? createHmac("sha256", secret).update(`edicion:${body}`).digest() : null;
  if (!expected || body.length > 100 || given.length !== expected.length || !timingSafeEqual(given, expected)) return new Response("Firma inválida", { status: 403 });
  const { edition } = await currentEdition(true);
  if (edition !== body) return Response.json({ edicion: edition }, { status: 409 });
  revalidateTag(editionTag, "max");
  revalidatePath("/", "layout");
  return Response.json({ edicion: edition });
}
