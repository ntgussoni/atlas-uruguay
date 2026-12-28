import { redirect } from "next/navigation";
import Explorer from "@/components/explorer/explorer";
import { fromEarlier, isCityLink } from "@/lib/explorar";
import { single, type SearchParams } from "@/lib/params";

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const params = await single(searchParams);
  // Saved links to bus stops and combined layers keep their own map.
  if (isCityLink(params)) redirect(`/montevideo?${new URLSearchParams(params)}`);
  return <Explorer first={!Object.keys(params).some((key) => !/^(utm_\w+|fbclid|gclid|ref)$/.test(key))} initial={fromEarlier("inicio", params)} />;
}
