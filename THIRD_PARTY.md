# Third-party components and data

`src/components/ui/map.tsx` is copied from the official [mapcn registry](https://www.mapcn.dev/r/map.json), by [Anmoldeep Singh](https://github.com/AnmolSaini16/mapcn), under the MIT license. Downloaded 11 December 2026. Its license is included in `licenses/mapcn-LICENSE`. Local modifications configure a bundled MapLibre worker and OpenFreeMap basemap defaults. Mapcn follows the shadcn copy-in component model; it is not an official core shadcn/ui map component.

Map rendering uses MapLibre GL JS (BSD-3-Clause). Basemap styles and tiles use [OpenFreeMap](https://openfreemap.org/), based on OpenMapTiles and OpenStreetMap. Attribution is provided by the map style. Original geographic data licenses apply separately from the application's MIT license; see [docs/data.md](docs/data.md#primary-sources-and-reuse) and the [source catalog](https://atlas-uruguay.vercel.app/fuentes).

All other package licenses remain in their corresponding npm packages. Atlas serves Public Sans and Space Grotesk locally through Fontsource. Both fonts are distributed under the SIL Open Font License 1.1. The share images use two weights of Space Grotesk, converted from the Fontsource files to TTF in `src/assets/og`, because the image generator cannot read WOFF2. Their license is in `licenses/space-grotesk-OFL.txt`.
