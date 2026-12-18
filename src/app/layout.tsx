import type { Metadata } from "next";
import Script from "next/script";
import "@fontsource-variable/public-sans";
import "@fontsource-variable/space-grotesk";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Atlas Uruguay · Datos abiertos de Montevideo",
  description:
    "Explorá delitos denunciados, reclamos y datos catastrales por barrio de Montevideo.",
  robots: { index: false, follow: false },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-UY">
      <body>
        {children}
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
