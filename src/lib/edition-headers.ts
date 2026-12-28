import { editionTag } from "./edition";

/** For answers made from the public files: the hosting network keeps them until the weekly run announces a new edition. */
export const editionHeaders = {
  "Cache-Control": "public, max-age=0, must-revalidate",
  "Vercel-CDN-Cache-Control": "public, max-age=86400, stale-while-revalidate=86400, stale-if-error=604800",
  "Vercel-Cache-Tag": editionTag,
};
