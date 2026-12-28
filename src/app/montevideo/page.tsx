import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Atlas from "@/components/atlas";
import { fromEarlier, isCityLink } from "@/lib/explorar";
import { single, type SearchParams } from "@/lib/params";
import { pageMetadata } from "@/lib/site";
import { pageCard } from "@/lib/og-pages";

export const metadata: Metadata = pageMetadata({
  title: "Montevideo: capas combinadas",
  description: "Combiná reclamos, denuncias y tus propios datos por barrio de Montevideo.",
  path: "/montevideo",
  image: pageCard("montevideo"),
});

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const params = await single(searchParams);
  // Buses and place layers are part of the map of the whole country.
  const moved = fromEarlier("inicio", params);
  if (moved.mapa && !isCityLink(params)) redirect(`/?${new URLSearchParams(moved)}`);
  return <Atlas />;
}
