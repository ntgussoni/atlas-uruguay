import { ImageResponse } from "next/og";

export const ogSize = { width: 1200, height: 630 };

const mark = (
  <svg width="96" height="96" viewBox="0 0 40 40">
    <path fill="#174FE4" d="M17.3 4a3 3 0 0 1 5.4 0l16 31.7a1 1 0 0 1-1.3 1.4l-10.6-4.9L20 18.5l-6.8 13.7-10.6 4.9a1 1 0 0 1-1.3-1.4Z" />
    <path fill="#102A64" d="M20 18.5 26.8 12l11.9 23.7a1 1 0 0 1-1.3 1.4l-10.6-4.9Z" />
    <circle fill="#FFB322" cx="20" cy="33" r="5" />
  </svg>
);

/** Branded 1200×630 social card. */
export function ogCard({ eyebrow, title, subtitle }: { eyebrow: string; title: string; subtitle: string }) {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between",
        padding: "72px 80px", background: "#f7f9fe", color: "#10234a", borderBottom: "16px solid #174fe4" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          {mark}
          <span style={{ fontSize: 56, fontWeight: 700, letterSpacing: -1 }}>atlas</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <span style={{ fontSize: 30, fontWeight: 600, color: "#174fe4", textTransform: "uppercase", letterSpacing: 2 }}>{eyebrow}</span>
          <span style={{ fontSize: title.length > 24 ? 72 : 96, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2 }}>{title}</span>
          <span style={{ fontSize: 34, color: "#354968", lineHeight: 1.3, maxWidth: 1000 }}>{subtitle}</span>
        </div>
      </div>
    ),
    ogSize,
  );
}
