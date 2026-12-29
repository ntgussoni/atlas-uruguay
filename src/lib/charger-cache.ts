import { unstable_cache } from "next/cache";
import type { Traits } from "./chargers-api";

/** Kept between server instances, so that a new one does not ask UTE for everything again. */
export const dailyTraits = (ask: () => Promise<Traits>) => unstable_cache(ask, ["charger-traits-1"], { revalidate: 24 * 60 * 60 })();
