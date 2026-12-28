import type { Metadata } from "next";
import Atlas from "@/components/atlas";
import { pageMetadata } from "@/lib/site";
import { pageCard } from "@/lib/og-pages";

export const metadata: Metadata = pageMetadata({
  title: "Montevideo: ómnibus en vivo y capas combinadas",
  description: "Buscá los próximos ómnibus de una parada, seguí una línea en el mapa y combiná reclamos, denuncias y tus propios datos por barrio de Montevideo.",
  path: "/montevideo",
  image: pageCard("montevideo"),
});

export default function Page() { return <Atlas />; }
