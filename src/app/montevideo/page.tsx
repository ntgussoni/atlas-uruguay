import { permanentRedirect } from "next/navigation";
import { fromEarlier } from "@/lib/explorar";
import { single, type SearchParams } from "@/lib/params";

/** The first map of Montevideo. Its links open the matching view of the map of the whole country. */
export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  permanentRedirect(`/?${new URLSearchParams(fromEarlier("montevideo", await single(searchParams)))}`);
}
