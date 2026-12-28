import { redirect } from "next/navigation";
import Explorer from "@/components/explorer/explorer";
import { fromEarlier, isCityLink, parsePlace } from "@/lib/explorar";
import { single, type SearchParams } from "@/lib/params";

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const params = await single(searchParams);
  // Saved links to bus stops and combined layers keep their own map.
  if (isCityLink(params)) redirect(`/montevideo?${new URLSearchParams(params)}`);
  // The map writes its own address, so the plain map can also arrive as /?mapa=hurtos.
  const first = Object.entries(params).every(([key, value]) => /^(utm_\w+|fbclid|gclid|ref)$/.test(key) || (key === "mapa" && value === parsePlace({}).mapa));
  return <Explorer first={first} initial={fromEarlier("inicio", params)} />;
}
