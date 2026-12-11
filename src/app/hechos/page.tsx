import type { Metadata } from "next";
import Facts from "@/components/facts";

export const metadata: Metadata = {
  title: "Hechos · Atlas Uruguay",
  description:
    "Comparaciones verificables de denuncias y reclamos en Montevideo, por barrio y para toda la ciudad.",
};

export default function HechosPage() {
  return <Facts />;
}
