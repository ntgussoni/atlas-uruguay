import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "@fontsource-variable/public-sans";
import "@fontsource-variable/space-grotesk";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import OfflineWorker from "@/components/offline-worker";
import { installScript } from "@/lib/install-script";
import { absoluteUrl, indexable, jsonLd, repositoryUrl, siteDescription, siteName, siteTagline, siteUrl } from "@/lib/site";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: `${siteName} · ${siteTagline}`, template: `%s · ${siteName}` },
  description: siteDescription,
  applicationName: siteName,
  keywords: [
    "Uruguay", "mapa de Uruguay", "datos abiertos", "departamentos de Uruguay", "localidades", "barrios de Montevideo", "mapa de delitos",
    "denuncias", "seguridad", "censo", "padrones", "catastro", "ómnibus", "centros de salud", "escuelas",
  ],
  appleWebApp: { capable: true, title: "Atlas", statusBarStyle: "default" },
  category: "datos abiertos",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "es_UY",
    siteName,
    url: "/",
    title: `${siteName} · ${siteTagline}`,
    description: siteDescription,
  },
  twitter: { card: "summary_large_image", title: `${siteName} · ${siteTagline}`, description: siteDescription },
  robots: indexable
    ? { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 } }
    : { index: false, follow: false },
  formatDetection: { telephone: false, address: false, email: false },
};

export const viewport: Viewport = { themeColor: "#174FE4", viewportFit: "cover" };

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": absoluteUrl("/#website"),
      url: absoluteUrl("/"),
      name: siteName,
      description: siteDescription,
      inLanguage: "es-UY",
      about: { "@type": "Country", name: "Uruguay" },
      publisher: { "@id": absoluteUrl("/#organization") },
    },
    {
      "@type": "Organization",
      "@id": absoluteUrl("/#organization"),
      name: siteName,
      url: absoluteUrl("/"),
      logo: absoluteUrl("/icon.svg"),
      sameAs: [repositoryUrl],
    },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-UY">
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(structuredData)} />
        <script dangerouslySetInnerHTML={{ __html: installScript }} />
        {children}
        <OfflineWorker />
        <Script id="google-tag-manager-gtag" strategy="afterInteractive">
          {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
dataLayer.push({'gtm.start': new Date().getTime(), event: 'gtm.js'});`}
        </Script>
        <Script
          src="https://www.googletagmanager.com/gtm.js?id=GTM-5LKDKR63"
          strategy="afterInteractive"
        />
      </body>
    </html>
  );
}
