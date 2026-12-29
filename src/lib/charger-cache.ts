import { unstable_cache } from "next/cache";
import { after } from "next/server";
import type { LiveChargers } from "./chargers";
import type { Counts, Traits } from "./chargers-api";

/*
 * Both caches are shared by every instance of the server and outlive them, so UTE gets the same questions with one visitor or with thousands.
 * A failure is never kept.
 */

/**
 * One answer per period. The period is part of the key: an old answer can never pass for a new one,
 * which a plain expiry would allow for the first visitor after a quiet night.
 */
export const sharedStates = (period: number, ask: () => Promise<LiveChargers>) => unstable_cache(ask, ["charger-states-2", String(period)], { revalidate: 60 * 60 })();

export const dailyTraits = (ask: () => Promise<Traits>) => unstable_cache(ask, ["charger-traits-2"], { revalidate: 24 * 60 * 60 })();

export const dailyCounts = (ask: () => Promise<Counts>) => unstable_cache(ask, ["charger-counts-1"], { revalidate: 24 * 60 * 60 })();

/** Lets work go on after the answer was sent. Without it, the server may stop as soon as it answers. */
export const finishLater = (work: Promise<unknown>) => after(() => work);
