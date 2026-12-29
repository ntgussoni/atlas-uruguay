import { unstable_cache } from "next/cache";
import type { LiveChargers } from "./chargers";
import type { Traits } from "./chargers-api";

/*
 * Both caches are shared by every instance of the server and outlive them, so UTE gets the same questions with one visitor or with thousands.
 * A failure is never kept.
 */

/**
 * One answer per period. The period is part of the key: an old answer can never pass for a new one,
 * which a plain expiry would allow for the first visitor after a quiet night.
 */
export const sharedStates = (period: number, ask: () => Promise<LiveChargers>) => unstable_cache(ask, ["charger-states-1", String(period)], { revalidate: 60 * 60 })();

export const dailyTraits = (ask: () => Promise<Traits>) => unstable_cache(ask, ["charger-traits-1"], { revalidate: 24 * 60 * 60 })();
