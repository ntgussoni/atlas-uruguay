# Atlas Uruguay

A Next.js application for exploring several public datasets on one Montevideo neighborhood heatmap. Built for deployment on Vercel. No database, paid AI API, account system, or server-side map API key is required.

[Explore the live map](https://atlas-uruguay.vercel.app) · [Public source repository](https://github.com/ntgussoni/atlas-uruguay)

## Run locally

Requires Node.js 22 (see `.nvmrc`).

```sh
npm ci
npm run dev
```

Open http://localhost:3000. The checked-in `public/data/` files are real aggregated snapshots, using sparse zero encoding for official layers. The initial year is 2025. Imported history covers crime from 2013 and municipal reports from November 2016, with layer availability beginning at its first matched recorded month. Available years and months come from the snapshot.

## Features

- An interactive **mapcn** map (shadcn-compatible React components) powered by **MapLibre** and **OpenFreeMap / OpenStreetMap**, with official INE neighborhood polygons, labels, pan/zoom, boundaries and selection.
- **260 selectable report layers across 14 categories**, preserving broad totals and original issue types: full/broken containers, waste outside containers, illegal dumps, potholes, drains, trees, buses, sanitation and more. Crime includes five offense families and the published theft/robbery victim categories. Broad totals are automatically replaced when their detailed issues are selected, preventing parent/child double-counting.
- Neighborhood shading uses a single blue ramp. The legend shows actual values for one layer and the weighted 0–100 index for multiple layers. Grey indicates missing data.
- Adjustable layer weights, shared observation periods, neighborhood search and keyboard-accessible detail selection.
- Source and methodology dialogs, with observation dates distinct from snapshot-generation dates.
- Shareable URLs for built-in layers, weights, dates and selected neighborhood.
- JSON export of the selected view, including source information and all neighborhood values.
- Browser-only CSV import for additional aggregated neighborhood layers. Uploaded data is kept in memory, not persisted or sent to a server. Reloading clears uploads. Links cannot reproduce uploaded data; JSON exports preserve its resulting values.
- Map-first layout with a responsive Layers panel, a compact date picker, and keyboard-accessible neighborhood and padrón search.
- Dataset labels and street-level context markers share the [SVG sprite](public/icons/datasets.svg). Context layers use compact dots at wider zoom levels.
- **Histórico** opens month by month for the current year, with a year picker and annual view. Unpublished months appear as gaps. Annual partial totals appear as hollow points. Crime layers can also show estimated reports per 1,000 residents.
- **Hechos** publishes declared comparisons across neighborhoods and over time. The **Seguridad** filter includes official crime reports alongside municipal reports on lighting, waste, public equipment and buses. Each comparison shows coverage, a descriptive Spearman correlation, an explorable plot, exact CSV inputs and source links. In the neighborhood comparison, when coverage permits, readers can rerun the same view for the preceding 12-month window. Weak and inconsistent results remain visible.
- **208,583 Montevideo cadastral parcel boundaries** from the [Intendencia's official Padrones layer](https://geoweb.montevideo.gub.uy/geonetwork/geonetwork/api/records/6b49748c-6fb7-41e4-9540-29656de8ad74). Search by padrón number or enable it under **Layers → Places & boundaries** and zoom in. Public area and property-regime attributes appear when you select a parcel. Parcel geometry and neighborhood report counts are separate.

## Deploy on Vercel

1. Put the **contents of this directory** in a Git repository, keeping `package-lock.json` and `public/data/`.
2. Import that repository into Vercel. If using a larger repository, set its Root Directory to this project directory.
3. Use the detected Next.js framework, Node.js 22, and the default build settings. The snapshot map needs no environment variables. Optional live STM buses require the server credentials described below.
4. Deploy. The static data snapshot is bundled with the deployment; it does not fetch million-row CSVs during requests or builds.

The public deployment is hosted in the `nicols-torres-projects` Vercel Hobby workspace. The connected `ntgussoni/atlas-uruguay` repository deploys pushes to `main` to production. Live STM buses use the two server-only credentials described below. No paid add-ons are required. With an authenticated Vercel CLI, running `vercel` from this directory can create a preview deployment.

The browser loads OpenFreeMap vector tiles and glyphs based on OpenStreetMap data. No map API key is required. Attribution is displayed by the map style. The basemap URL is in `src/components/geo-map.tsx`. The mapcn component source is copied into `src/components/ui/map.tsx`, following the shadcn model, with a bundled same-origin MapLibre worker. Tailwind 4 and `components.json` are configured. See `THIRD_PARTY.md` for licenses and local component changes. Neighborhood and parcel search remain available without WebGL. Web fonts are loaded by CSS with system fallbacks.

## How aggregation works

For each enabled layer, the app sums records over the **intersection of available months**. For neighborhood `i` and layer `l`:

```text
normalized(i,l) = count(i,l) / max_neighborhood_count(l)
index(i) = 100 × sum(weight(l) × normalized(i,l)) / sum(weight(l))
```

A completely zero layer contributes zero. Missing observations produce **no composite index**, rather than being interpreted as zero. Built-in layers declare `completeCoverage: true` and store only nonzero counts. Missing keys within a declared covered month decode as zero. A layer starts at its first matched recorded month; this does not prove that its coding or collection practices were unchanged through time. Imported CSVs must include zero rows to establish that same coverage. All neighborhoods contribute to normalization even when the sidebar search filters the list.

This is a relative **report-volume index**, not a safety score, risk prediction or population-adjusted rate. Population, visitors, access to reporting, reporting practices and service demand affect counts. Weights express a user's exploration preference, not an empirically validated causal model. Values are not comparable across different layer/period configurations. Totals across sources are not deduplicated and are not counts of unique people or necessarily unique physical problems.

## Source catalog, graph, and MCP

The [source catalog](https://atlas-uruguay.vercel.app/fuentes) lists the original publishers, coverage, reuse terms, and downloadable files. The [graph](https://atlas-uruguay.vercel.app/grafo) lets you follow lines between neighborhoods and inspect the stops that support each link. It also shows neighborhood inventory counts and recent reports. Each inventory keeps its reference date. Points outside or shared by multiple published neighborhood polygons remain unassigned.

Connect a Streamable HTTP MCP client to `https://atlas-uruguay.vercel.app/mcp`. The endpoint is public and read-only. Use `listar_fuentes` and `listar_indicadores` to discover identifiers, `consultar_serie` for monthly counts, `extraer_dataset` for public rows, and `consultar_grafo` for neighborhood and STM line connections. For example, `consultar_serie` accepts `{"indicador":"robbery","barrio":"Centro","desde":"2025-01","hasta":"2025-12"}`. An uncovered month returns `null`. The route serves the same snapshots linked from the catalog.

The scheduled refresh runs `python3 scripts/build-explorer.py` after updating Hechos. It writes `/data/catalog.json` and `/data/graph.json`, including hashes of the public inputs. The same command reproduces both files from any complete checked-in snapshot.

## Neighborhood profiles and comparison

[Barrios](https://atlas-uruguay.vercel.app/barrios) gives each of the 62 statistical neighborhoods a shareable profile. [Comparar](https://atlas-uruguay.vercel.app/comparar) compares up to three neighborhoods with the total of the same 62 neighborhoods. Each series shows its covered months and uses those exact months for the previous-year and city comparisons. Rates use the census population for the selected year. The city rate divides the sum of records by the sum of residents. The [method page](https://atlas-uruguay.vercel.app/barrios/metodo) has the formula, source files and their SHA-256 hashes. The UI offers CSV for series and inventories.

The refresh downloads the official public-space and ASSE location inventories with `scripts/ingest-amenities.py`, projects them to the map, and runs `python3 scripts/build-profiles.py` after the graph. The public-space layer uses representative points for plazas, plazoletas, open spaces and beaches. The ASSE layer uses public facility names, classifications and coordinates. Both sources are available as GeoJSON and through MCP. For the same profile calculations in MCP, call `consultar_fichas` with `{"barrios":["cordon","pocitos"],"anio":2025,"indicador":"robbery"}`. Omit `indicador` to get all profile measures or omit `barrios` to discover the directory.

Profiles group public records by topic. The comparison and MCP accept `tema` (for example `salud` or `seguridad`). Public-space and ASSE type subtotals use the same point-to-neighborhood join as the totals. Inventory CSV includes the original category alongside counts. Crime subtypes are already included in their parent totals.

## Refresh official data

GitHub Actions refreshes the report aggregates and context snapshots each Wednesday at 04:17 Uruguay time, with cadastral refreshes on the first Wednesday of the month. Official sources keep their own publication cadences. The historical census tables are updated when the INE publishes revisions. Building the app on Vercel uses the validated files in Git.

The scheduled job recalculates Hechos, checks for coverage regressions, runs tests and builds the app before it publishes. Failed source or validation steps leave the previous public snapshot in place. The Actions summary reports the source dates and changes in correlations. A manual run can validate without publishing. For exact reproducibility, check out the data revision and run `python3 scripts/build-facts.py`. `facts.json` contains the input hashes and Git keeps previous versions. Raw downloads stay in the local or runner cache.

```sh
python3 -m venv .venv-data
.venv-data/bin/pip install -r scripts/requirements.txt
.venv-data/bin/python scripts/refresh.py
```

Raw downloads are cached in `.data-cache/`, which is ignored by Git. To fetch a new snapshot, remove the relevant cached files and rerun. Use `--offline` to rebuild from cached source files. `npm run data:refresh` is also available when the active Python environment contains the requirements.

The importer:

1. Downloads the official INE/IM neighborhood layer as GeoJSON in EPSG:4326; verifies 62 neighborhoods.
2. Streams the official semicolon-separated crime CSV and aggregates all five supplied offense types and theft/robbery victim subcategories by its `BARRIO_MONTEVIDEO` field and occurrence month, starting January 2013. Six explicit, reviewed abbreviation aliases reconcile source names with boundary names; unclassified locations remain excluded. Attempts are included. Domestic-violence records are aggregated by neighborhood like other published offense categories; no individual records or exact crime locations are exposed.
3. Reads the SUR ZIP, preserves all available areas and original issue types from November 2016 onward, and matches complaint locations to the neighborhood polygons. It supports the **actual current latitude/longitude columns** and the older UTM coordinate schema. Counts use submission month. An optional Open or in progress filter selects current snapshot status codes 39 and 41; it does not reconstruct historical status. Crime is unaffected by that filter. Annulled reports remain part of the unfiltered recorded-report totals.
4. Excludes an incomplete trailing calendar month based on the latest observed date in each source. That inference is not proof of complete underlying reporting.
5. Publishes `atlas.json` and simplified `neighborhoods.geojson`, including diagnostics for unmatched records. No incident identifiers, exact incident locations or raw CSVs are deployed.

Review diagnostics, observed dates, schema changes and any unmatched geography before committing refreshed snapshots. Annual/monthly date coverage is derived from source observations and documentation; sparse or delayed reporting can still occur. Refreshing old sources may revise historical counts.

### Context overlays

The map also offers dated context markers, independent of the historical period and weighted index:

- **10,470 container locations and planned schedules**, including source inactivity notes. These are not sensor readings of fullness.
- **9,705 route/position collection records**, using the latest downloaded source snapshot (11 December 2026 08:00). The value is days since a recorded collection; 3+ days is colored orange for exploration, not asserted to violate a collection schedule. It is not a map of individual truck movements.
- **835 dry recycling reception points**, without verified opening hours or public-access guarantees.
- **16 rainfall stations**, latest validated observation per station; values are not summed or interpolated and are not flood warnings.
- **4,923 urban STM bus stops linked to 142 lines** in the initial snapshot. Enable them under **Capas → Lugares y límites**, filter by line, or search for a stop by street name or code. Each stop lists the lines in the official inventory and links to Cómo Ir for arrivals and schedules.

Counts above describe the initial snapshot and will change on refresh. All files are downloadable under `public/data/`. Every overlay's actual source timestamp or fetch date is visible in the sidebar and source dialog. Fetched dates do not establish that each asset was physically rechecked that day. Both metric and overlay imports are reproducible through `scripts/refresh.py`; caches can be redirected with `ATLAS_DATA_CACHE`.

Additional source URLs:

- Containers: https://datos-abiertos.montevideo.gub.uy/Contenedores_domiciliarios.zip
- Collection snapshot: https://ckan-data.montevideo.gub.uy/vistas/levantes-contenedores?format=csv
- Dry recycling: https://datos-abiertos.montevideo.gub.uy/contenedores_reciclables.zip
- Rain stations: https://ckan-data.montevideo.gub.uy/vistas/pluviometros_dia_actual?format=csv
- Bus stops and line membership: [Intendencia's open transit catalogue](https://ckan.montevideo.gub.uy/dataset/transporte-colectivo-paradas-puntos-de-control-y-recorridos-de-omnibus). `scripts/ingest-transit.py` joins the official WFS inventory `imm:v_uptu_ubic_paradas_con_horarios_fid` with `imm:v_uptu_paradas` using `cod_ubic_parada` and deduplicates line labels per stop. The displayed date is the WFS query date. The weekly refresh validates coverage before publishing the point file.

These are municipal open-data sources. The point datasets remain separate from crime and service-report counts; no nearby report is asserted to identify a specific physical container.

### Official STM GTFS and live buses

Under **Capas → Lugares y límites**, **Ómnibus en vivo** shows GPS positions with their line, destination and observation time in Uruguay. It refreshes every 30 seconds while the page is visible, omits positions older than five minutes and clears positions when the service fails. **Recorridos GTFS** shows planned route shapes after importing the static feed. Both can be filtered by line and are independent of historical report periods. Share links preserve these options with `buses=1`, `gtfs=1` and `linea=…`.

Both sources are discoverable through MCP `listar_fuentes`. Use `extraer_dataset` with `fuente: "stm-live"`, optional `linea`, `offset` and `limite` to retrieve the same recent fleet and timestamps as the map. Use `fuente: "stm-gtfs"` with `tipo_gtfs: "recorridos"`, `"paradas"` or `"lineas"` for the published shapes and inventory. Line filters apply to routes and line records. Responses preserve provenance, feed validity and bulk file links. A live-service failure is returned as an error rather than an empty fleet.

The [official API documentation](https://api.montevideo.gub.uy/apidocs/publictransport) specifies free registration and a **10 requests per minute** limit. Create an application subscribed to public transport in the [Montevideo developer portal](https://api.montevideo.gub.uy/) and set `MONTEVIDEO_CLIENT_ID` and `MONTEVIDEO_CLIENT_SECRET` in `.env.local` and in the deployment environment. See `.env.example`. Credentials and OAuth tokens remain on the server. Without credentials, Atlas explicitly reports that live buses are not enabled.

Authentication uses OAuth 2 client credentials at `https://mvdapi-auth.montevideo.gub.uy/auth/realms/pci/protocol/openid-connect/token`, per the [official connection manual](https://api.montevideo.gub.uy/docs/manualdeconexion.pdf). The server fetches `/api/transportepublico/buses` once for the fleet, shares concurrent requests and caches positions for 30 seconds. Tokens are reused until expiry. Failed requests have a cooldown; HTTP 429 extends it. A CDN caches successful public responses for 30 seconds. These controls are per process/CDN cache; multiple server instances or regions sharing credentials need a shared rate limiter or a single ingestion worker to guarantee the account-wide quota. HTTP 429 remains an unavailable state, never an empty fleet.

The documented static feed is **`/api/transportepublico/buses/gtfs/static/latest/google_transit.zip`**, rather than a bare `/gtfs` endpoint. Import it separately from the weekly public refresh:

```sh
# Export MONTEVIDEO_CLIENT_ID and MONTEVIDEO_CLIENT_SECRET in this shell first.
python3 scripts/ingest-gtfs.py --refresh
python3 scripts/build-explorer.py --catalog-only

# Rebuild from the cached ZIP without network or credentials:
python3 scripts/ingest-gtfs.py --offline

# Or import an official ZIP already downloaded from the portal:
python3 scripts/ingest-gtfs.py --archive /path/to/google_transit.zip
```

The importer validates CSV headers, route/trip/stop references, shape coordinates and sequences before publishing `public/data/gtfs.json` (routes, stops, counts, input hash and compilation time) and `gtfs-routes.geojson` (shapes linked to lines). It preserves the publisher, version and published validity window from `feed_info.txt` when present. The original ZIP, including `stop_times.txt` and service calendars, stays in the ignored `.data-cache/stm-gtfs.zip`; Atlas does not yet calculate departures from those schedules. Compilation time is not an observation date or a claim that a scheduled bus is circulating. `python3 scripts/refresh.py --gtfs` includes authenticated GTFS ingestion in the regular refresh; it remains opt-in so missing credentials do not interrupt existing public sources. Check the API's terms before redistributing its data; the catalog links the official documentation without assuming the WFS open-data license also covers the API.

### Education, CAIF and emergency-service locations

Enable these inventories under **Capas → Lugares y límites**. They also appear in neighborhood profiles, the comparison view, the source catalog and the read-only MCP.

| Inventory | Published locations | Source reference date |
| --- | ---: | --- |
| Public schools and kindergartens (DGEIP) | 356 | 2026-11-20 |
| Public secondary schools (DGES) | 78 | 2026-11-20 |
| UTU sites and annexes (DGETP) | 83 | 2026-11-20 |
| Teacher training (CFE) | 4 | 2026-11-20 |
| CAIF centers | 120 | 2025-07-12 |
| Fire stations | 9 | 2024-10-14 |
| Police stations | 25 | 2020-04-02 |
| Domestic violence and gender units | 4 | 2020-09-30 |

These are official records classified as Montevideo by their publishers. Each UTU annex remains a separate location, including sites sharing a RUEE center identifier. Points without a unique match to a published neighborhood remain in the downloadable inventory and map but are excluded from neighborhood totals; the graph and profile exports report `unmatched`. In this snapshot, one UTU site and the airport fire station are unmatched. Inventory counts do not measure capacity, enrollment or emergency response times.

`scripts/ingest-services.py` verifies the ANEP and Ministerio del Interior catalog entries, pinned resource IDs and Uruguay open-data license before importing CSV/KML location records. CAIF comes from the [public SIG MIDES layer hosted by MVOT](https://sit.mvot.gub.uy/arcgis/rest/services/07_EXTERNO/INFRAESTRUCTURA/MapServer/2); its date is the source's `FECHAACTUA`, parsed as day-month-year. The service does not declare a reuse license, so Atlas records `license: null` and the attribution and unspecified terms explicitly. The source catalog preserves original resource URLs, SHA-256 hashes, reference dates and separate download times. Only institution names, location/type and street addresses are published.

Run `python3 scripts/ingest-services.py`, then `python3 scripts/build-explorer.py` and `python3 scripts/build-profiles.py`; the regular refresh includes these steps. Use `--offline` to reproduce cached downloads. To request a newer release locally, remove the corresponding `services-*` files from the ignored data cache before rerunning. The scheduled job uses a fresh checkout. Through MCP, discover these IDs with `listar_fuentes`, then use e.g. `extraer_dataset` with `fuente: "schools"`, `offset` and `limite`. The response contains the same GeoJSON records as the map, plus source metadata and the bulk file path. `consultar_fichas` with `tema: "educacion"` exposes the education and care topic and the same neighborhood inventories.

### Population denominators

`public/data/population.json` joins the INE’s [2011 census table P 6 MVD BARRIOS](https://www.gub.uy/instituto-nacional-estadistica/datos-y-estadisticas/estadisticas/censo-2011) and [weighted 2023 census table 15](https://www.gub.uy/instituto-nacional-estadistica/politicas-y-gestion/tabulados-hogares-poblacion-censo-2023) to the map’s 62 statistical neighborhoods. The matched totals are 1,318,755 and 1,301,362 respectively. Rows with no assigned neighborhood are outside the map’s scope.

The chart divides the selected monthly or annual total by the same year's resident population and multiplies by 1,000. It uses Atlas's linear interpolation between 2011 and 2023 and holds the 2023 denominator constant for later years. Only census endpoints are published population figures. The INE describes the change in weighting in its [2023 methodology](https://www5.ine.gub.uy/documents/CENSO%202023/Documento_para_uso_de_Microdatos_Censales_13-05-2026.pdf#page=14). The reported location can include offenses involving visitors. The map shows recorded counts.

To regenerate the census match, extract `P_6_MVD_BARRIOS.xls` from the official 2011 Montevideo archive and download `Cuadro_15_CAR_2023.xlsx` from the 2023 tables. Run `.venv-data/bin/python scripts/ingest-population.py P_6_MVD_BARRIOS.xls Cuadro_15_CAR_2023.xlsx`. Review any unexpected totals or neighborhood changes before publishing an updated table.

### Cadastral parcel snapshot

The December 11, 2026 snapshot contains 208,583 geometries and 208,527 distinct padrón numbers. Intendencia de Montevideo Servicio de Catastro y Avalúo publishes the layer for free reuse under resolution 640/10. Its metadata revision was November 16, 2026. The app serves a PMTiles archive of vector tiles from zoom 14 and fetches one search-index file only when someone looks up a padrón. The archive contains geometry, identifiers, area and property-regime fields from the official layer. The map is for reference.

The parcel card also shows the official fiscal values for eligible urban common-property parcels. The November 2026 [DNC release](https://catalogodatos.gub.uy/dataset/direccion-nacional-de-catastro-padrones-urbanos-y-rurales) matched 162,343 mapped parcels. `scripts/ingest-valuations.py` verifies the Montevideo cadastral locality, common-property regime, unique parcel number and matching cadastral area (within 1 m²). The card shows the land, improvements and total in UYU. DNC publishes horizontal-property values for individual units. The monthly cadastral refresh also updates the fiscal-value shards.

Refresh this layer with `.venv-data/bin/python scripts/ingest-padrones.py --refresh`. Pass `--source-revision YYYY-MM-DD` after checking the [official metadata](https://geoweb.montevideo.gub.uy/geonetwork/geonetwork/api/records/6b49748c-6fb7-41e4-9540-29656de8ad74). Review the generated manifest and remove superseded archives before committing. Raw downloads stay in the ignored data cache.

### Primary sources and reuse

Atlas publishes official open data. For new sources, record the public catalog entry and confirm that its license permits reuse. Publish only fields needed for the map and keep personal information out of public snapshots. The cadastral refresh checks that the dataset is public, published by the Dirección Nacional de Catastro, and covered by Uruguay's open-data license before fetching a release.

- [Ministerio del Interior · Delitos denunciados](https://catalogodatos.gub.uy/dataset/ministerio-del-interior-delitos_denunciados_en_el_uruguay) — quarterly publication; Licencia de DAG de Uruguay. [Field dictionary](https://catalogodatos.gub.uy/dataset/999f2edc-5ef5-4d41-bed7-824a5635ea8d/resource/13285391-71b7-4cf3-bec8-26031275aca4/download/metadatos_otrosdelitos.json).
- [Intendencia de Montevideo · SUR](https://catalogodatos.gub.uy/dataset/intendencia-montevideo-reclamos-registrados-en-el-sistema-unico-de-reclamos-de-la-intendencia-d) — monthly overwritten snapshot; Licencia de DAG de Uruguay. Cleanliness includes service requests, rather than only uncollected trash. A finalized complaint does not necessarily mean physical resolution; status is not used in this version.
- [INE 2011 neighborhood boundaries, published by IM](https://geoweb.montevideo.gub.uy/geonetwork/srv/api/records/1277c8cd-3e7a-4afd-8289-aeae893ce0db) — free use under IM resolution 640/10. Display geometries are simplified at 0.00006 degrees. Crime neighborhood assignment follows the published source field; SUR assignment uses the downloaded polygons.

Source-specific coverage dates, attribution and modifications are retained in the data files and UI. Application code is MIT-licensed; that license does not replace the original data or basemap licenses.

## Atlas Acción · public cases

`/accion` shows reports associated with the nearest STM stop and includes a link for each case, e.g. `/accion?caso=441-4327`. The point is the public stop. The daily rows count reports by **filing date**, broken down by their state in the source snapshot. The case status records Atlas follow-up separately. The explanations use reviewed Claude Haiku 5.5 templates filled with deterministic counts.

The Wednesday GitHub Actions refresh (07:17 UTC) builds `public/data/action.json` once after fetching SUR and the STM stop inventory. Each run starts from the latest default branch, compares against the committed case history and lists new, changed, returning and retired case IDs in the job summary. The summary describes proposed changes. Publication requires successful checks and a nonempty data patch. The manual workflow defaults to a dry run. The job needs no Anthropic key and creates no GitHub issues.

The permanent key combines the SUR category and STM stop ID. A new filing, changed administrative status or return to the filter updates the same case. A different category or nearest stop is a distinct case. A change to a source timestamp or ZIP hash alone produces no case alert. Conflicting duplicate complaints, duplicate case IDs, backward coverage and missing history block publication.

To rebuild separately, run these steps in the data environment with the public SUR ZIP:

```sh
python3 scripts/build-action.py --archive /path/to/reclamos.zip
python3 scripts/build-explorer.py --catalog-only
python3 scripts/build-profiles.py
```

Keep the previous public snapshot to retain first detection dates and cases outside the latest window. The generator does not read the operator ledger. To publish a verified action or response, append an event to the array for its case ID in `scripts/action-updates.json`, in date order. Use `date` (YYYY-MM-DD), `status` (Detectado, Verificado, Reportado, En curso, Escalado, Resuelto or Descartado) and `text` (public summary). Only mark Resuelto after verification. A later filing returns a resolved, dismissed or verified case to Detectado. Reportado, En curso and Escalado retain their open follow-up. For reviewed photographs, provide `photo` (a lowercase JPG, PNG or WebP filename under `public/accion/`), `alt` and `credit` including reuse terms. Publish only cleared, de-identified material without embedded location or personal metadata. Rebuild and include the reviewed files with the snapshots.

Discover `accion` via `listar_fuentes`. Both `extraer_dataset` with `fuente: "accion"` and `consultar_accion` return the snapshot and paginated public rows. The latter supports `caso`, `buscar` (neighborhood, street, stop or ID), `motivo` (SUR code string), `estado`, `vigente`, `offset` and `limite`.

## Atlas Acción · private monitoring

Run `npm run monitor -- --published` from the project root on macOS or Linux with Node 22, Python 3.9+ and curl. This reads the deployed snapshot after the public refresh, without rescanning the archive. Until the first successful publication, HTTP 404 falls back to the municipal ZIP. After that, missing or invalid publications fail without replacing the private history. An OS file lock serializes overlapping scans and manual decisions.

For a direct scan, `npm run monitor` downloads the municipal SUR ZIP and uses the project's STM inventory. Keep the stops current via the regular Atlas refresh. The scanner considers three months ending at the last observed month-end, omitting a trailing partial month. It groups open records (39 or 41) for potholes, blocked drains, broken containers and obstructing containers by type and nearest stop within 40 m. Two or more distinct filing dates trigger review. This is a screening rule. Neither proximity nor an administrative status proves a continuing defect or a repair.

Read `.atlas-action/informe.md` locally. The ignored folder holds the cached municipal archive and private case history in `state.json`. Keep it out of public deployments, exports and MCP. Repeat with `npm run monitor -- --offline` or supply a ZIP with `--archive /path/to/reclamos.zip`. Use a separate checkout for historical experiments to avoid mixing case histories.

Use `npm run monitor -- --mark TYPE-STOP consultado` with an ID from the report. Local decisions are `revisar`, `confirmado`, `consultado`, `reparado` or `descartado`. Verify repairs on site. Repeating a decision or returning to the filter preserves the record. A previously unseen filing date later than the decision and all prior filings reopens review, except for an existing consultation. No command sends complaints.

The optional Vercel AI SDK step uses Claude Haiku 5.5 to draft four Spanish questions in one request. Set `ANTHROPIC_API_KEY` and, for organization keys, `ANTHROPIC_WORKSPACE_ID` in the shell or `.env.local`. Only category labels and aggregate counts enter the prompt. Unchanged prompt inputs reuse the stored draft. Offline runs, missing credentials or failed generations can use local wording. Review changes in stdout and check the coverage dates before acting.

## Add a layer

Use **Add your own layer** to read a UTF-8 CSV in your browser:

```csv
barrio,fecha,valor
Centro,2025-01,12
Cordón,2025-01,8
```

These are illustrative values for the file format. `barrio` accepts a boundary ID or normalized neighborhood name, `fecha` uses `YYYY-MM`, and `valor` is nonnegative. The earlier `neighborhood,date,value` headers also work. The UI offers a template containing all 62 neighborhood names and explicit zeroes.

For a permanent published layer, add its ingestion mapping and metadata to `scripts/ingest.py` and regenerate the snapshots. Keep source provenance, date coverage and missing-value meaning explicit.

## Checks

```sh
npm run typecheck
npm test
npm run build
```

Tests cover normalization, layer weighting, missing values versus zeroes, intersected periods and CSV validation. There is deliberately no backend ingestion during a Vercel function request.
