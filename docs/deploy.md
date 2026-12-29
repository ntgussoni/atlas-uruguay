# Deploy

[← Atlas Uruguay](../README.md)

How to put your own copy of Atlas online.

## Deploy on Vercel

1. Put the **contents of this directory** in a Git repository, keeping `package-lock.json`.
2. Import that repository into Vercel. If using a larger repository, set its Root Directory to this project directory.
3. Use the detected Next.js framework, Node.js 22, and the default build settings. Set `ATLAS_BUCKET`, `ATLAS_BUCKET_ENDPOINT`, `ATLAS_BUCKET_KEY_ID` and `ATLAS_BUCKET_SECRET`, with read access to the bucket, for both Production and Preview. The build and the site read the published edition with them. Optional live STM buses require the server credentials in [Buses and chargers](transport.md#official-stm-gtfs-and-live-buses).
4. Deploy. New data needs no deployment: see [How data reaches the site](data.md#how-data-reaches-the-site).

The public deployment is hosted in the `nicols-torres-projects` Vercel Hobby workspace. The connected `ntgussoni/atlas-uruguay` repository deploys pushes to `main` to production. Live STM buses use two server-only credentials. No paid add-ons are required. With an authenticated Vercel CLI, running `vercel` from this directory can create a preview deployment.

The browser loads OpenFreeMap vector tiles and glyphs based on OpenStreetMap data. No map API key is required. Attribution is displayed by the map style. The basemap URLs are in `src/components/ui/map.tsx`, `src/lib/use-base-style.ts` and `src/components/sidewalk-plan-map.tsx`. The mapcn component source is copied into `src/components/ui/map.tsx`, following the shadcn model, with a bundled same-origin MapLibre worker. Tailwind 4 and `components.json` are configured. See [THIRD_PARTY.md](../THIRD_PARTY.md) for licenses and local component changes. Neighborhood and parcel search remain available without WebGL. Web fonts are loaded by CSS with system fallbacks.
