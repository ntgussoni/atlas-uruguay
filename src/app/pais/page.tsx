import type { Metadata } from "next";
import Explorer from "@/components/explorer/explorer";
import { fromEarlier } from "@/lib/explorar";
import { single, type SearchParams } from "@/lib/params";

/** An earlier address of the map, which now lives at the home page. */
export const metadata: Metadata = { alternates: { canonical: "/" } };

export default async function NationalPage({ searchParams }: { searchParams: SearchParams }) {
  return <Explorer initial={fromEarlier("pais", await single(searchParams))} />;
}
