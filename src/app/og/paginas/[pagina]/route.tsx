import { summaryCard } from "@/lib/summary-card";
import { ogPages, type OgPage } from "@/lib/og-pages";

export const dynamic = "force-static";
export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(ogPages).map((pagina) => ({ pagina }));

export async function GET(_: Request, { params }: { params: Promise<{ pagina: string }> }) {
  return summaryCard(ogPages[(await params).pagina as OgPage]);
}
