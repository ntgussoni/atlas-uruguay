import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { mapImage, mapSize, type CardMap } from "./og-map";

export const ogSize = { width: 1200, height: 630 };

const mark = (
  <svg width="68" height="68" viewBox="0 0 40 40">
    <path fill="#174FE4" d="M17.3 4a3 3 0 0 1 5.4 0l16 31.7a1 1 0 0 1-1.3 1.4l-10.6-4.9L20 18.5l-6.8 13.7-10.6 4.9a1 1 0 0 1-1.3-1.4Z" />
    <path fill="#102A64" d="M20 18.5 26.8 12l11.9 23.7a1 1 0 0 1-1.3 1.4l-10.6-4.9Z" />
    <circle fill="#FFB322" cx="20" cy="33" r="5" />
  </svg>
);

/** The font of the site. The image generator cannot read the WOFF2 files that the pages use. */
let fonts: Promise<{ name: string; data: Buffer; weight: 500 | 700; style: "normal" }[]> | undefined;
const loadFonts = () => fonts ??= Promise.all(([500, 700] as const).map(async (weight) =>
  ({ name: "Space Grotesk", weight, style: "normal" as const, data: await readFile(join(process.cwd(), "src/assets/og", `space-grotesk-${weight}.ttf`)) })));

type Card = { eyebrow: string; title: string; subtitle?: string; stats?: { value: string; label: string }[]; map: CardMap; caption?: string };

/** Branded 1200×630 social card, with the text on the left and a map on the right. */
export async function ogCard({ eyebrow, title, subtitle, stats = [], map, caption }: Card) {
  const [image, loaded] = await Promise.all([mapImage(map), loadFonts()]);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", justifyContent: "space-between", padding: "52px 48px 44px 64px",
        fontFamily: "Space Grotesk", fontWeight: 500, background: "#f7f9fe", color: "#10234a", borderBottom: "14px solid #174fe4" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 580 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            {mark}
            <span style={{ fontSize: 42, fontWeight: 700, letterSpacing: -1 }}>atlas uruguay</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <span style={{ fontSize: 26, fontWeight: 600, color: "#174fe4" }}>{eyebrow}</span>
            <span style={{ fontSize: title.length > 34 ? 50 : title.length > 18 ? 60 : 78, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2 }}>{title}</span>
            {subtitle && <span style={{ fontSize: 29, color: "#354968", lineHeight: 1.35 }}>{subtitle}</span>}
          </div>
          <div style={{ display: "flex", gap: 32, minHeight: 20 }}>
            {stats.map(({ value, label }) => <div key={label} style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
              <span style={{ fontSize: 40, fontWeight: 700, letterSpacing: -1 }}>{value}</span>
              <span style={{ fontSize: 22, color: "#354968", lineHeight: 1.25 }}>{label}</span>
            </div>)}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", width: mapSize.width }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image} width={caption ? mapSize.width * 0.94 : mapSize.width} height={caption ? mapSize.height * 0.94 : mapSize.height} alt="" />
          {caption && <span style={{ fontSize: 20, color: "#354968", textAlign: "center" }}>{caption}</span>}
        </div>
      </div>
    ),
    { ...ogSize, fonts: loaded },
  );
}
