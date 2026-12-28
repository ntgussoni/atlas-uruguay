import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Explorer from "@/components/explorer/explorer";
import { fromEarlier, isCityLink, parsePlace } from "@/lib/explorar";
import { nationalPath, type National } from "@/lib/pais";
import { single, type SearchParams } from "@/lib/params";
import { readPublicData } from "@/lib/public-data";
import { sharedView } from "@/lib/share";
import { pageMetadata } from "@/lib/site";

/** The map writes its own address, so the plain map can also arrive as /?mapa=hurtos. */
const isPlain = (params: Record<string, string>) =>
  Object.entries(params).every(([key, value]) => /^(utm_\w+|fbclid|gclid|ref)$/.test(key) || (key === "mapa" && value === parsePlace({}).mapa));

/** Someone who shares a map shares its address, so the preview names the place and the value on it. */
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const params = fromEarlier("inicio", await single(searchParams));
  if (isPlain(params) || isCityLink(params)) return {};
  const view = sharedView(await readPublicData<National>(nationalPath), params);
  if (!view) return {};
  const { title, description, query } = view;
  return pageMetadata({ title, description, path: "/", shareUrl: `/?${query}`, image: { url: `/og/mapa?${query}`, alt: `${title}, en Atlas Uruguay` } });
}

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const params = await single(searchParams);
  // Saved links to bus stops and combined layers keep their own map.
  if (isCityLink(params)) redirect(`/montevideo?${new URLSearchParams(params)}`);
  return <Explorer first={isPlain(params)} initial={fromEarlier("inicio", params)} />;
}
