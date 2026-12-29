import type { Metadata } from "next";

const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;

/** Canonical origin. Previews keep pointing at production so they never compete with it. */
export const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL
  ?? (productionHost ? `https://${productionHost}` : "https://atlas-uruguay.vercel.app")).replace(/\/$/, "");

/** Only the production deployment is indexed. Local and self-hosted builds have no VERCEL_ENV. */
export const indexable = !process.env.VERCEL_ENV || process.env.VERCEL_ENV === "production";

export const siteName = "Atlas Uruguay";
export const siteTagline = "Mapa de datos abiertos de Uruguay";
export const siteDescription =
  "Explorá Uruguay en un mapa: seguridad, servicios cerca de casa, población, hogares, padrones y ómnibus de los 19 departamentos, con datos oficiales.";
export const repositoryUrl = "https://github.com/ntgussoni/atlas-uruguay";

/** Site-wide share card from src/app/opengraph-image.tsx. Explicit images override file-based ones, so routes with their own card pass it in. */
const defaultImage = { url: "/opengraph-image?v=2", alt: `${siteName}: ${siteTagline.toLowerCase()}` };

export const absoluteUrl = (path = "/") => new URL(path, `${siteUrl}/`).toString();

type PageMetadata = { title: string; description: string; path: string; keywords?: string[]; image?: { url: string; alt: string };
  /** Address of the preview, when it differs from the canonical one. */
  shareUrl?: string };

/**
 * Page-level metadata with a canonical URL and matching Open Graph and Twitter
 * fields. Child openGraph objects replace the parent's, so the shared fields are repeated here.
 */
export function pageMetadata({ title, description, path, keywords, image = defaultImage, shareUrl = path }: PageMetadata): Metadata {
  const images = [{ ...image, width: 1200, height: 630 }];
  const fullTitle = `${title} · ${siteName}`;
  return {
    title: { absolute: fullTitle },
    description,
    keywords,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      locale: "es_UY",
      siteName,
      url: shareUrl,
      title: fullTitle,
      description,
      images,
    },
    twitter: { card: "summary_large_image", title: fullTitle, description, images },
  };
}

/** Serialize JSON-LD for a script tag without allowing markup to break out of it. */
export const jsonLd = (data: unknown) => ({ __html: JSON.stringify(data).replace(/</g, "\\u003c") });
