import type { Metadata } from "next";
import Facts from "@/components/facts";
import { pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Hechos: comparaciones de denuncias y reclamos",
  description: "Comparaciones verificables de denuncias y reclamos en Montevideo, por barrio y para toda la ciudad, con cobertura, correlaciones y datos de entrada descargables.",
  path: "/hechos",
});

export default function HechosPage() {
  return <Facts />;
}
