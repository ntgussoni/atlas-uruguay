import type { FeatureCollection, Point } from "geojson";
import { ImageResponse } from "next/og";
import { loadFonts, ogSize } from "@/lib/og-card";
import { dotsImage, mapSize } from "@/lib/og-map";
import { readPublicData } from "@/lib/public-data";

export const dynamic = "force-static";
/** A new edition of the data shows up within the hour, without a deployment. */
export const revalidate = 3600;

/** The share card of the chargers, with the colors of their app and a dot for each one on the map. */
export async function GET() {
  const { features } = await readPublicData<FeatureCollection<Point>>("/data/pais/cargadores.geojson");
  const [map, fonts] = await Promise.all([dotsImage(features.map(({ geometry }) => geometry.coordinates as [number, number]), "#0b7a54"), loadFonts()]);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 56px 0 72px",
        fontFamily: "Space Grotesk", fontWeight: 700, color: "white", background: "linear-gradient(125deg, #0b8a52, #0a6f55 60%, #0d5c66)" }}>
        <div style={{ display: "flex", flexDirection: "column", width: 570 }}>
          <svg width="92" height="122" viewBox="0 0 88 120">
            <path fill="white" d="M44 0a44 44 0 0 1 44 44c0 28-24 54-38 72a7.6 7.6 0 0 1-12 0C24 98 0 72 0 44A44 44 0 0 1 44 0Z" />
            <path fill="#0b8a52" d="M52 14 21 49h20l-6 27 32-37H46Z" />
          </svg>
          <span style={{ marginTop: 36, fontSize: 82, lineHeight: 1.02, letterSpacing: -3 }}>¿Qué cargador está libre?</span>
          <span style={{ marginTop: 26, fontSize: 34, fontWeight: 500 }}>En vivo, en todo Uruguay</span>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={map} width={mapSize.width} height={mapSize.height} alt="" />
      </div>
    ),
    { ...ogSize, fonts },
  );
}
