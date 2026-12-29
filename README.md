# Atlas Uruguay

A Next.js application for exploring several public datasets on one Montevideo neighborhood heatmap. Built for deployment on Vercel. The data lives in a DuckDB database and a set of files in private object storage. No paid AI API, account system, or map API key is required.

[Explore the live map](https://atlas-uruguay.vercel.app) · [Public source repository](https://github.com/ntgussoni/atlas-uruguay)

## Run locally

Requires Node.js 22 (see `.nvmrc`).

```sh
npm ci
npm run data:pull   # copies the published files to public/data
npm run dev
```

Open http://localhost:3000. The files in `public/data/`, which Git ignores, are real aggregated snapshots, using sparse zero encoding for official layers. The initial year is 2025. Imported history covers crime from 2013 and municipal reports from November 2016, with layer availability beginning at its first matched recorded month. Available years and months come from the snapshot.

## Features

- An interactive **mapcn** map (shadcn-compatible React components) powered by **MapLibre** and **OpenFreeMap / OpenStreetMap**, with official INE neighborhood polygons, labels, pan/zoom, boundaries and selection.
- **260 monthly report series across 14 categories** in `atlas.json`, preserving broad totals and original issue types. The maps and neighborhood profiles show 20 of them, and the MCP returns every one with `consultar_serie`.
- **Hechos** shows each comparison's hypothesis, practical use, limitations, coverage, descriptive Spearman correlation, plot, CSV inputs and sources. The hypothesis changes with the unit of analysis. Readers can compare neighborhoods or monthly changes and revisit the preceding 12-month window where available. The [review record](docs/hechos-review.md) explains how the Luna panel screened the comparisons. The generator checks the [plan](scripts/hechos.json) before calculating results and retains weak or contrary findings.
- **Servicios urbanos** covers trees, waste and street maintenance. **Seguridad** covers reported crimes. At `/hechos?tema=noche`, the neighborhood view pairs all lighting reports in the same 12 months with snatch thefts, pedestrian robberies or robberies of motorcyclists occurring from 22:00 through 04:59. The security snapshot covers one window. In version 4 of `facts.json` these comparisons omit `monthly` and `cross.previous`. The `allHours` reference includes the night counts. Reports do not establish lighting conditions at the time of an incident.
- **Tránsito** compares traffic fines and injury crashes by area and explores severe crashes by hour. Its data is published separately in `traffic.json` and available through `extraer_dataset` with `fuente` set to `hechos-transito`. The weekly refresh checks the official catalogs with `python3 scripts/build-traffic.py --refresh`.
- **Veredas** (`/hechos?tema=veredas`) looks up a padrón in the Intendencia's [Plan Veredas](https://montevideo.gub.uy/plan-veredas) list and maps it, then summarizes the sidewalk survey and the complaints about roots and sidewalks. `scripts/build-sidewalk-plan.py --refresh` checks the plan page every week, reads every parcel list it links (PDFs with numbers only) and adds outlines from the cadastre. It rebuilds only when the page's lists change, and keeps the published file and ends the workflow in error if the format changes. `scripts/build-sidewalk-facts.py` counts from published files only. Both are available through `extraer_dataset` with `fuente` set to `plan-veredas` (optional `padron`) or `hechos-veredas`. The list has no stated reuse license.
- **208,583 Montevideo cadastral parcel boundaries** from the [Intendencia's official Padrones layer](https://geoweb.montevideo.gub.uy/geonetwork/geonetwork/api/records/6b49748c-6fb7-41e4-9540-29656de8ad74). They stay published as files. The map shows the national cadastre.

## Deploy on Vercel

1. Put the **contents of this directory** in a Git repository, keeping `package-lock.json`.
2. Import that repository into Vercel. If using a larger repository, set its Root Directory to this project directory.
3. Use the detected Next.js framework, Node.js 22, and the default build settings. Set `ATLAS_BUCKET`, `ATLAS_BUCKET_ENDPOINT`, `ATLAS_BUCKET_KEY_ID` and `ATLAS_BUCKET_SECRET`, with read access to the bucket, for both Production and Preview. The build and the site read the published edition with them. Optional live STM buses require the server credentials described below.
4. Deploy. New data needs no deployment: see [How data reaches the site](#how-data-reaches-the-site).

The public deployment is hosted in the `nicols-torres-projects` Vercel Hobby workspace. The connected `ntgussoni/atlas-uruguay` repository deploys pushes to `main` to production. Live STM buses use the two server-only credentials described below. No paid add-ons are required. With an authenticated Vercel CLI, running `vercel` from this directory can create a preview deployment.

The browser loads OpenFreeMap vector tiles and glyphs based on OpenStreetMap data. No map API key is required. Attribution is displayed by the map style. The basemap URL is in `src/components/explorer/explorer.tsx`. The mapcn component source is copied into `src/components/ui/map.tsx`, following the shadcn model, with a bundled same-origin MapLibre worker. Tailwind 4 and `components.json` are configured. See `THIRD_PARTY.md` for licenses and local component changes. Neighborhood and parcel search remain available without WebGL. Web fonts are loaded by CSS with system fallbacks.

## How data reaches the site

Every Sunday [one workflow](.github/workflows/data-pipelines.yml) updates the database and the files of the map, checks them and publishes both as one *edition* in the bucket ([details](pipelines/README.md#editions)).

- `/data/...` serves every file of the current edition. The addresses never change. Browsers revalidate with an ETag, and the hosting network keeps each file until the weekly run announces a new edition at `/api/edicion`, or for a day if that call fails.
- Pages rendered on the server keep parsed files in memory and check every minute whether there is a new edition. Prerendered pages and share images renew within an hour.
- If the storage does not answer, the site keeps using the last edition it read.
- `/data/edicion.json` names the current edition and lists its files with their SHA-256.
- A working copy in `public/data` takes the place of the bucket. `npm run data:pull` brings one from the public site.
- Live STM buses come from the Intendencia's service, never from the bucket.

### SQL on the whole database

The MCP tools `explorar_base` and `consultar_base` query the DuckDB file of the current edition: every national source and, in the `mapa_*` tables, every layer of the map. The engine runs inside the function and reads only the pieces it needs. It accepts one `SELECT`, for up to 20 seconds, 1,000 rows and 400 KB. It cannot read files, open addresses, change its settings or see the address or credentials of the bucket.

`npm run build` saves the `httpfs` extension of DuckDB in `.duckdb/`. If that download fails, the first query downloads it. For development, `ATLAS_DATABASE=/path/to/atlas.duckdb` uses a local file.

## Report counts

Layers in `atlas.json` declare `completeCoverage: true` and store only nonzero counts. Missing keys within a declared covered month decode as zero. A layer starts at its first matched recorded month; this does not prove that its coding or collection practices were unchanged through time. Counts are not a safety score or a risk prediction. Population, visitors, access to reporting and reporting practices affect them.

The Reclamos and Denuncias maps of Montevideo open with the usual types from `profiles.json`. **Every other type** is in the same list, by subject or by name: `/api/denuncias?fuente=sur` (or `crime`) lists them and `/api/denuncias/<id>` returns the monthly counts of one, both made from `atlas.json` of the current edition. Use MCP `consultar_calor` with any identifier from `listar_indicadores`.

## Source catalog, graph, and MCP

The [source catalog](https://atlas-uruguay.vercel.app/fuentes) lists the original publishers, coverage, reuse terms, and downloadable files. The [graph](https://atlas-uruguay.vercel.app/grafo) lets you follow lines between neighborhoods and inspect the stops that support each link. It also shows neighborhood inventory counts and recent reports. Each inventory keeps its reference date. Points outside or shared by multiple published neighborhood polygons remain unassigned.

Connect a Streamable HTTP MCP client to `https://atlas-uruguay.vercel.app/mcp`. The endpoint is public and read-only. Use `listar_fuentes` and `listar_indicadores` to discover identifiers, `consultar_serie` for monthly counts, `extraer_dataset` for public rows, and `consultar_grafo` for neighborhood and STM line connections. For example, `consultar_serie` accepts `{"indicador":"robbery","barrio":"Centro","desde":"2025-01","hasta":"2025-12"}`. An uncovered month returns `null`. The route serves the same snapshots linked from the catalog.

The scheduled refresh runs `python3 scripts/build-explorer.py` after updating Hechos. It writes `/data/catalog.json` and `/data/graph.json`, including hashes of the public inputs. The same command reproduces both files from any complete checked-in snapshot.

Run `scripts/build-facts.py` after `scripts/build-security.py` when refreshing source data. Hechos checks the input hashes, period, neighborhood IDs and all-hours crime totals before using the night counts. In MCP, discover `hechos` through `listar_fuentes` and use `extraer_dataset` with `{"fuente":"hechos"}` for the raw comparisons. For chart values use `consultar_hechos` with `{"tema":"noche"}`, `{"tema":"servicios","barrio":"Centro"}` or `{"comparacion":"arrebatos-rapinas","barrio":"comparar","anterior":true}`. Each page holds up to three comparisons with the selected hypothesis, purpose and limitations. Use `siguiente` as the next `offset`. The two layers give the x and y axes in order. Each observation includes the plotted values and the raw counts described by `columnasRaw`.

## Mapas de calor

Open [Mapas de calor](/src/app/calor/page.tsx) at `/calor`. The current map and filters stay in the URL. Click a feature for details, or search the list and choose a record to center the map. Colors represent bands with fixed lower bounds for each metric across playback.

| Map | Measurement | Filters for `consultar_calor` |
| --- | --- | --- |
| `tendencias` | Difference in SUR reports for the same months a year apart, city total and months with increases | `indicador`, ending `mes`, `meses` (3, 6, 12) |
| `transporte` | Maximum hourly departures at any one stop within 400 m, compared with Monday 08:00 | `dia`, `hora` |
| `brechas` | Number of selected access gaps, each weighted equally | `dia`, `hora`, `factores` (array of frecuencia, salud, educacion, caif, espacios, reciclaje) |
| `caminata` | Number of categories within 15 minutes by street network, at the average pace of an age group | `veredas` (`true` adds time for surveyed sidewalks in poor condition), `edad` of `ninos` (5–10, 71 m/min), `adultos` (20–59, 80 m/min, default), `mayores` (60–79, 75 m/min) or `80` (80 and over, 57 m/min) |
| `inversion` | Rank first or additional sites by geographic coverage, shorter trips, or capped savings | `servicio` (paradas, salud, educacion, caif, espacios, reciclaje, policia, bomberos, genero, escuelas, liceos, utu, docentes, cargadores, contenedores), `modelo`, `minutos`, `orden`, `ahorro` |
| `frecuencia` | Scheduled departures per stop and local clock hour | `dia` from `lunes` to `domingo`, `hora` from 0 to 23, `vista` of `paradas` (default) or `zonas` |
| `suelo` | Median of fiscal land value in UYU divided by cadastral area in m² for verified common parcels | Single snapshot |
| `servicios` | Number of service categories within a straight-line radius of a cell center | `radio` of 400, 800 or 1200 meters |
| `microzonas` | Neighborhood × precinct intersections with smaller areas grouped within the neighborhood | `indicador` of `todos` (default), `arrebatos`, `rapinas-peatones` or `rapinas-motociclistas`, `franja` of `todo` or `noche`, `zona` from the row ID |
| `alumbrado-100m` | Streetlight reports or distinct months with reports in occupied 100 m squares | `indicador` of `reclamos` (default) or `meses`, `zona` from the row ID |
| `arrebatos`, `rapinas-peatones`, `rapinas-motociclistas` | Reported pedestrian snatch thefts, robberies of pedestrians and robberies of motorcycle riders, including attempts | Neighborhood `zona`, `franja` of `todo` (default) or `noche` (22:00–04:59 local) |
| `homicidios` | Victims of completed intentional homicides by police precinct | Precinct `zona` (string 1–25) |
| `alumbrado` | Streetlight reports and number of months with reports in SUR area 121, all statuses | Neighborhood `zona` |
| `delitos` | Reported offenses by neighborhood and month of occurrence | `indicador` from the crime profiles and `mes` in YYYY-MM |
| `veredas` | Condition of each sidewalk surveyed by the Intendencia, from 0 (no sidewalk) to 4 (acceptable) | `indicador` of `todas` (default), `sin-vereda`, `incompleta`, `inadecuada`, `regular` or `aceptable`, `zona` from the row ID |
| `recoleccion` | Days since recorded collection at the snapshot time, by route and position | Single snapshot |
| `poblacion` | Census residents divided by total neighborhood area in km² | `anio` of 2011 or 2023 |
| `cambio` | Population change from 2011 to 2023 as a percentage of 2011 residents | Both censuses |
| `reclamos` | Municipal reports by neighborhood and month of submission | `indicador` from the SUR profiles and `mes` in YYYY-MM |
| `nocturno` | Number of hourly intervals with at least one scheduled departure in a 400 m square from 22:00 to 04:59 the next day | `dia` when the night begins |
| `lineas` | Distinct STM lines at any stop within a straight-line radius of a 250 m cell center | `radio` of 400, 800 or 1200 meters |
| `paradas`, `salud`, `educacion`, `caif`, `espacios`, `reciclaje` | Straight-line distance in meters to the closest point of the selected inventory, including its identifier, name and coordinates | Single snapshot per inventory |

Tránsito has three maps built from `traffic.json`. `siniestros` counts crashes with injured or killed people in 500 m cells for the latest published year (2022) and accepts `indicador` `todos` or `graves`. `multas` counts every published year of fines (2013–2018) in the same cells and accepts `inspectores` (speeding and red lights), `estacionar` or `camaras`. `fallecidos` adds every published year of deaths (2013–2019) by neighborhood. Cells use a fixed EPSG:32721 grid and only those with records are returned. The weekly refresh runs `scripts/build-traffic.py --refresh`, which reads the official catalogs and rebuilds the snapshot only when a file was added or replaced. `checkedAt` records the last check. If the check fails or coverage drops, the published snapshot stays and the workflow ends in error.

`veredas` reads the Intendencia's sidewalk layer (`mapstore-tematicas:acc_veredas_accesibles`), which has the same records as the [open dataset](https://ckan.montevideo.gub.uy/dataset/datos-de-accesibilidad-de-veredas) plus the line of each sidewalk. `EXIST_VER` gives `sin-vereda` and `incompleta`; `TRANSITAB` gives the other three states. `riesgo` is the form's general hazard question, which some forms answer yes without marking a listed hazard in `problemas`. Forms with no surface value or contradictory answers have `estado: null` and stay out of the map. The layer has no survey date, so the period comes from the time in the photo names. Atlas adds the street that runs along most of the sidewalk and the neighborhood of its midpoint. The weekly refresh runs `scripts/build-sidewalks.py --refresh`, which rebuilds only when the records change and warns when the Intendencia publishes another layer about sidewalks.

Seguridad covers crime. Alumbrado has its own neighborhood and 100 m maps and downloads. Each section uses the latest 12 complete months for its source. Open `/calor?mapa=arrebatos&franja=noche` or call `consultar_calor` with `{"mapa":"arrebatos","franja":"noche"}`. The refresh runs `scripts/build-security.py` after ingest and reconciles each crime category against every neighborhood and month in `atlas.json`. Streetlight reports can refer to the same fault. Homicides use the recorded jurisdiction and the Ministry’s 2024 boundaries, which can change. Fetch polygons with `extraer_dataset` and `{"fuente":"seccionales"}`, joining on `properties.id`. Counts from 1 to 4 return `valor: null` and `rango: [1,4]` in the public file and MCP. Zero remains numeric.

Use `extraer_dataset` with `{"fuente":"microzonas"}` and join `properties.id` to `consultar_calor` rows. The ID combines barrio and principal precinct. Atlas builds a single set of shared edges from the original IM barrio polygons and Ministry precinct KML. Each report joins by its published barrio and jurisdiction. Prefectura has no precinct polygon, so these reports remain in barrio totals and are counted separately in microzone coverage. Within each barrio, overlaps smaller than 5 hectares join a larger overlap by longest common edge, then shortest distance and largest area. Each row lists the included precincts. Coverage fields `conPoligono` and `sinPoligono` count reports with and without a matching overlap for the selected category and hours. These approximate reporting areas cannot locate an individual incident. The map shows counts, which depend on area and activity. The build rejects overlapping zones, mismatched shared edges, coverage gaps within the intersection and unrecognized jurisdiction pairs.

For `alumbrado-100m`, Atlas assigns SUR reports to a fixed EPSG:32721 grid using the southwest corner in meters as the ID. Each cell has a closed ring of longitude/latitude pairs in `esquinas`. Names list the barrios of the contributing reports. The build checks each neighborhood-month against the original series before publishing. Only cells with reports are returned. The months view counts distinct months with at least one complaint, regardless of status, and includes the total in `reclamos`.

For the monthly municipal complaints map, zero has its own color. The six other bands start at 1 and at the 20th, 40th, 65th, 85th and 97th percentiles of positive neighborhood-month counts for the selected indicator. Tied lower bounds advance to the next integer. Each indicator keeps a fixed scale across its timeline.

The bus overview groups stops into fixed squares approximately 400 m across, using degree lengths at Montevideo’s latitude. A square shows the largest departure count at any one stop, so a bus passing several stops is never summed across the square. Select a square to inspect all its stops. The map hides zero-service squares. The list and MCP keep zero counts.

Discover the `calor-*` entries with `listar_fuentes`; each entry’s `mcp` field names the call that returns it. Call `consultar_calor` with e.g. `{"mapa":"frecuencia","dia":"domingo","hora":22,"limite":10}`. Each response includes the underlying file, coverage, units, thresholds and paginated records. Use `siguiente` as the next `offset`. The same function computes the values on the map and in MCP.

Run `python3 scripts/build-heatmaps.py` before building the catalog and profiles when parcel, service or boundary files change. The regular refresh does this automatically. The land and access grids use 250 m squares in EPSG:32721. The cell ID encodes its southwest corner in meters. Neighborhood labels follow the cell center. Land values use parcel bounding-box midpoints and omit cells without verified observations. They represent fiscal assessments, excluding improvements. Access uses the nearest published point for transit, ASSE, schools/liceos/UTU, CAIF, public spaces and recycling. Distances are rounded to 0.1 m and ignore walking routes, capacity and hours. Only centers inside the published neighborhoods are sampled for access. In `access.json`, the `nearest` indexes refer to `places` in the same category order as `metres`. Each `lineBands` array adds the lines first reached at the corresponding radius in `lineRadii`. The reach calculation uses the STM stop inventory independently of the schedule.

### Brechas urbanas

Open `/calor?mapa=brechas`. The optional string `zona` in the URL or MCP selects a census zone by CODCOMP, or a neighborhood ID for `tendencias`. For example, `{"mapa":"inversion","servicio":"salud","zona":"0118111005"}` retrieves one proposed ASSE site with its coordinates, population gain and newly reached zones. Trend colors show absolute changes. Percentage change is null when the reference count is zero. Reporting patterns and repeat reports affect these counts.

In **Dónde sumar un servicio**, hover to preview added coverage, click or tap to pin it, and press Escape or close the card to resume exploring. Only pinned selections update the share URL. Under Ajustes, enable navy icons for existing connected sites. The initial view shows the service and goal, with the current time and travel mode in the settings summary. Zoom in to separate nearby icons. Use `consultar_calor` with `{"mapa":"inversion","servicio":"bomberos","vista":"puntos"}` to page through those sites. The scenario response includes source IDs, connected counts and reference dates under `cobertura.inventario`. Police and fire scenarios default to a simplified vehicle network. The walking version remains available. Emergency response, staffing, demand and jurisdiction are outside the model. EV locations exclude taxi-only stations, and container locations exclude entries flagged as inactive. In `urban.json`, `sources` lists the inventories in the order of the `metres` array. The first six entries match the categories used in the separate door-to-door walking distances in `doorMetres`. `inventory` groups connected records by source as [id, name, longitude, latitude].

Run `python3 scripts/urban.py` after building the heatmaps and before rebuilding the catalog and profiles. Use `--offline` to read cached WFS responses, or `--reuse-public` to regenerate the model from the published inputs. The script publishes [INE census zones](https://geoweb.montevideo.gub.uy/geonetwork/geonetwork/api/records/4066deb1-cd58-4b37-a898-e66f310ea806) (credit INE) and [IM street axes](https://geoweb.montevideo.gub.uy/geonetwork/geonetwork/api/records/14264354-5ed5-4ecf-86e8-7d2188af59bc) (IM resolution 640/10) in WGS84. Use `extraer_dataset` with `urban-census` or `urban-streets` to page through those inputs. The catalog records download timestamps, WFS URLs and upstream hashes. `urban.json` includes the hashes of the normalized inputs, inventory dates and GTFS provenance.

Each zone uses a single interior point and the published POB_TOT_23 count. The zone totals differ from the neighborhood census series and are kept separate. Service counts use a regular GTFS week and straight-line distances in EPSG:32721. The transport summary flags fewer than three departures and shows how many of those residents had six or more on Monday at 08:00. The combined view flags fewer than six departures and one gap for each chosen service over 15 minutes away. This measures proximity across all ages, without testing personal eligibility, trip direction or service capacity.

Walking estimates use shortest paths on bidirectional street centerlines joined at common endpoints (0.1 m precision). The model excludes national highways, planned roads, exclusive lanes and non-city axes. Origin and destination connectors to the closest street are straight and capped at 200 m. Only the main connected component is used. `matched` gives connected and total destinations by category. Blank areas can represent zones with zero recorded population or missing connections. Times round up at 80 m/min. In `caminata`, `edad` changes that pace. The paces are averages measured on healthy people on flat ground: [Bohannon and Andrews (2011)](https://www.physicaltherapy.utoronto.ca/sites/default/files/assets/files/11walking-speed-age-and-sex-specific-normative-values-final.pdf) for 20 and over, as the plain mean of the men's and women's decades, and [Voss et al. (2020)](https://pmc.ncbi.nlm.nih.gov/articles/PMC7388584) for children, from 71 participants. Adults keep the 80 m/min of the other walking maps, at the low end of the measured 79–86. Ages 11–19 are not offered because they walk at about the adult pace. With `veredas=true` the same shortest routes take longer where the Intendencia's survey found bad sidewalks. `sidewalkMetres` holds, per category, the street metres of the route: total, surveyed, regular and poor (missing, incomplete or impassable). Both sides of a street are averaged. Regular sidewalks add 3% up to age 59 and 8% from 60, the slowdown [measured on uneven ground](https://pmc.ncbi.nlm.nih.gov/articles/PMC11195422) at ages 25–35 and over 70. Poor ones add 50%, an assumption borrowed from [GPS walks in Toronto](https://uttri.utoronto.ca/research/student-theses/estimating-a-toronto-pedestrian-route/), where streets with sidewalks on both sides felt 33% shorter. That is a preference, not a measured time. Unsurveyed metres add nothing, and a zone is left out when less than half of its routes within 15 minutes was surveyed. The route itself does not change to avoid bad sidewalks. The census layer has no ages, so `alcance` counts residents of every age. Crossings, accessibility, sidewalks and opening hours remain unverified. For each candidate site on the street nearest the zone point, `nearby` lists indexes into `zones` reached within 1,200 m. For each `nearby` index, `walkMetres` stores the corresponding distance from the residential zone to the simulated street point, rounded up to whole meters like the existing service distances. The vehicle variant in `urban-drive.json` uses `roadMetres` within 2,000 m, excludes pedestrian-only axes and paths, and snaps sites separately. It assumes 24 km/h on bidirectional streets, without one-way rules, congestion, incident demand or dispatch delays. These are exploratory travel estimates. All thresholds and speeds are Atlas assumptions.

#### Investment scenarios

Both the share URL and `consultar_calor` accept `minutos` (1–15 walking or 1–5 driving), `ahorro` (minimum improvement of 1–5 minutes, initially 1), `modelo` and `orden`. The first visit to a service uses the defaults below. Use `modelo=general&minutos=15` to recreate the original walking radius.

| Service | Initial limit | Reference inventory |
| --- | --- | --- |
| Containers | 3 min | Locations with no declared inactivity |
| Recycling | 5 min | Dry recycling inventory |
| Bus stops | 5 min | `lunes8` or `domingo22` requires six scheduled departures in the selected hour across all lines at a stop. The proposed stop is assumed to qualify. `general` includes all connected stops. |
| CAIF, primary schools, combined education, public spaces | 10 min | All residents, without age or eligibility filters |
| ASSE | 15 min | `general` uses all listed ASSE sites by default, including specialized services. Select `primaria` to restrict the comparison to first-level sites and exclude names containing PPL. |
| Secondary schools, UTU, teacher training, gender and domestic violence units | 15 min | Connected inventory |
| Police, fire, public chargers | 5 min | `vehiculo` by default, `general` for walking |

In investment scenarios, existing and proposed destinations both start on their projected street, keeping only the residential connector. National routes are included for vehicles. A proposed point represents a search area with an approximate street name, without checking land availability. The model uses the listed inventories within the study area, so missing providers or border effects can inflate gaps. Use `vista=excluidos` for omitted records, distance to the street in meters and reason. Each network has a revision derived from its inputs and the routing and scoring source files. Rebuild both networks after changing either file.

Use `base` with a connected zone ID to fix a first site. The second site's baseline is the shorter of the existing and first-site journeys. `solapamiento` counts newly covered residents common to the two standalone proposals. `totalCombinado` counts their union. The ordering is conditional on the chosen first site. It does not optimize the pair globally. Each row's `sensibilidad` shows value and rank one minute either side where available. Ties share rank and use zone code for display order. Health rows also report `nuevaCoberturaAlternativa` for the other ASSE reference, keeping the proposed site and cutoff fixed.

The walking file's `variants` field identifies the extra distance columns and connected IDs for filtered reference inventories. For both networks, the selected cutoff defines the proposed catchment. `alcance` equals `nuevoAcceso` plus `conAccesoPrevio`. The ranking and green highlights follow the selected measure.

- `orden=acceso` counts residents crossing from above the limit to at or below it.
- `orden=mejora` counts already covered residents saving at least `ahorro` minutes.
- `orden=tiempo` sums positive distance reductions (prior journey capped at 1,200 m walking or 2,000 m driving) times residents divided by meters per minute, including newly reached residents. This assumes one one-way journey each. It is not a forecast of trips per day.

MCP returns `valor` for the chosen measure and all three separate values, sorted descending before paging. Without a base, each candidate is independent. Counts from different candidate sites can overlap. Census populations include all ages even for services such as CAIF. Small differences may fall within the positional uncertainty of representative zone points.

## National map

The home page is one map of the whole country. You choose what to look at (reports, minutes on foot to a service, land value, population, homes or places) and where: the country, a department, a precinct, locality, neighborhood or census zone, and down to each parcel. The card of a place has two views: its data, and the buses that connect it with other places. It reads `public/data/pais`, which [the data pipelines](pipelines/README.md#the-national-map) write from their latest release.

- `/pais`, `/calor`, `/hechos` and `/grafo` open the same map at the right view, so earlier links keep working. The view stays in the URL.
- Maps that use data only Montevideo publishes say so in the list. `/montevideo`, the first map, is gone. Its links open the matching topic: buses, places, or the first of its colored layers.
- Walking times go along the streets of the country, at 80 meters per minute, from the official addresses. Two hours is the maximum.
- `/lugares` lists every department, town and neighborhood, with a page for each one that compares it with others. `/accion` shows where people live more than 30 minutes on foot from a service and which towns have broken water pipes every month, plus the repeated complaints of Montevideo.
- Connections come from the timetables of the Ministry of Transport (intercity and suburban buses) and from the STM lines in Montevideo.
- The parcel files (about 130 MB) are not in Git. `python -m atlas_data parcels` writes them to `public/data/catastro` and, when `ATLAS_BUCKET` is set, to the private R2 bucket under `catastro/<edition>`. The site reads them from the bucket at `/data/catastro` with `ATLAS_BUCKET`, `ATLAS_BUCKET_ENDPOINT`, `ATLAS_BUCKET_KEY_ID` and `ATLAS_BUCKET_SECRET`. A key that can only read is enough for the site. Without them the map works, but parcels do not appear. `NEXT_PUBLIC_CATASTRO_URL` serves them from another host instead.
- The monthly refresh updates the parcels. An edition never changes, so nothing is uploaded when the cadastre is the same.
- Rates divide by the residents of the 2023 census in every year. Areas with fewer than 500 residents have no rate.
- Reports that the source does not place in a precinct count only for their department.
- The cadastral land value and the year of construction also come in squares of 250 m, in EPSG:32721 like the Montevideo grid. `pais/cuadros.json` has the medians of each square with at least three parcels that have a land value, and `pais/cuadros-<department>.geojson` the outlines. The map shows them by itself from zoom 10, between the census zones and the parcels. Units of shared buildings and rural parcels are left out, so most of the countryside has no squares. The pipeline builds them with the rest of the national map, and `consultar_pais` returns them with `division: cuadro`. They replace the land value map of Montevideo in the list of topics. Its links open the squares, and `consultar_calor` still answers `suelo`.
- The MCP serves the same values with `consultar_pais`, buses with `consultar_omnibus`, `/accion` with `consultar_accion_pais`, any parcel with `consultar_padron`, and the places with `extraer_dataset` and `fuente: pais-<layer>`.

## Neighborhood profiles and comparison

[Barrios](https://atlas-uruguay.vercel.app/barrios) gives each of the 62 statistical neighborhoods a shareable profile. [Comparar](https://atlas-uruguay.vercel.app/comparar) compares up to three neighborhoods with the total of the same 62 neighborhoods. Each series shows its covered months and uses those exact months for the previous-year and city comparisons. Rates use the census population for the selected year. The city rate divides the sum of records by the sum of residents. The [method page](https://atlas-uruguay.vercel.app/barrios/metodo) has the formula, source files and their SHA-256 hashes. The UI offers CSV for series and inventories.

The refresh downloads the official public-space and ASSE location inventories with `scripts/ingest-amenities.py`, projects them to the map, and runs `python3 scripts/build-profiles.py` after the graph. The public-space layer uses representative points for plazas, plazoletas, open spaces and beaches. The ASSE layer uses public facility names, classifications and coordinates. Both sources are available as GeoJSON and through MCP. For the same profile calculations in MCP, call `consultar_fichas` with `{"barrios":["cordon","pocitos"],"anio":2025,"indicador":"robbery"}`. Omit `indicador` to get all profile measures or omit `barrios` to discover the directory.

Profiles group public records by topic. The comparison and MCP accept `tema` (for example `salud` or `seguridad`). Public-space and ASSE type subtotals use the same point-to-neighborhood join as the totals. Inventory CSV includes the original category alongside counts. Crime subtypes are already included in their parent totals.

## Refresh official data

GitHub Actions refreshes the database, the report aggregates and the context snapshots each Sunday at 03:23 Uruguay time, with cadastral refreshes on the first Sunday of the month. Official sources keep their own publication cadences. The historical census tables are updated when the INE publishes revisions. The site reads the validated files from the published edition, without a deployment.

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

Review diagnostics, observed dates, schema changes and any unmatched geography before publishing refreshed snapshots. Annual/monthly date coverage is derived from source observations and documentation; sparse or delayed reporting can still occur. Refreshing old sources may revise historical counts.

### Data pipelines

[`pipelines/`](pipelines/README.md) downloads every official source, keeps the originals, checks them and builds one DuckDB file. It runs every Sunday, before the files of the map are built from it. `python -m atlas_data compare` checks its crime and complaint totals against `public/data/atlas.json`.

### Context overlays

The map also offers dated context markers, independent of the historical period and weighted index:

- **10,470 container locations and planned schedules**, including source inactivity notes. These are not sensor readings of fullness.
- **9,705 route/position collection records**, using the latest downloaded source snapshot (11 December 2026 08:00). The value is days since a recorded collection; 3+ days is colored orange for exploration, not asserted to violate a collection schedule. It is not a map of individual truck movements.
- **835 dry recycling reception points**, without verified opening hours or public-access guarantees.
- **16 rainfall stations**, latest validated observation per station; values are not summed or interpolated and are not flood warnings.
- **EV charging locations** from the UTE Ruta Eléctrica map embedded on [MIEM’s charging network page](https://www.gub.uy/ministerio-industria-energia-mineria/politicas-y-gestion/precios-red-carga). The [GeoJSON](https://atlas-uruguay.vercel.app/data/ev-chargers.geojson) counts one point per Montevideo site and excludes driving routes. It preserves the published power and connector descriptions, including multi-connector stations. Coverage is partial. The date is the retrieval date, and live availability is unknown. The map export specifies no reuse license. Use MCP `extraer_dataset` with `{"fuente":"ev-chargers","acceso":"publico"}` for public access, `"taxis"` for taxi-only locations, or omit `acceso` for both. The Transporte profiles show neighborhood totals by access.
- **4,923 urban STM bus stops linked to 142 lines** in the initial snapshot. **Transporte → Próximos ómnibus** shows them on the map.

Counts above describe the initial snapshot and will change on refresh. All files are downloadable under `public/data/`. Every dataset's source timestamp or fetch date is visible in **Fuentes**. Fetched dates do not establish that each asset was physically rechecked that day. Both metric and overlay imports are reproducible through `scripts/refresh.py`; caches can be redirected with `ATLAS_DATA_CACHE`.

Additional source URLs:

- Containers: https://datos-abiertos.montevideo.gub.uy/Contenedores_domiciliarios.zip
- Collection snapshot: https://ckan-data.montevideo.gub.uy/vistas/levantes-contenedores?format=csv
- Dry recycling: https://datos-abiertos.montevideo.gub.uy/contenedores_reciclables.zip
- Rain stations: https://ckan-data.montevideo.gub.uy/vistas/pluviometros_dia_actual?format=csv
- Bus stops and line membership: [Intendencia's open transit catalogue](https://ckan.montevideo.gub.uy/dataset/transporte-colectivo-paradas-puntos-de-control-y-recorridos-de-omnibus). `scripts/ingest-transit.py` joins the official WFS inventory `imm:v_uptu_ubic_paradas_con_horarios_fid` with `imm:v_uptu_paradas` using `cod_ubic_parada` and deduplicates line labels per stop. The displayed date is the WFS query date. The weekly refresh validates coverage before publishing the point file.

These are municipal open-data sources. The point datasets remain separate from crime and service-report counts; no nearby report is asserted to identify a specific physical container.

### Charger availability

`/cargadores` shows which chargers of the whole country are free, busy, unavailable or failing, sorts them by distance and opens the way in Google Maps, Waze, Apple Maps or another Android map app. The position of the visitor stays in the browser. A link with `?cargador=<id>` opens one station.

`src/lib/chargers-api.ts` asks the service behind the [UTE Mueve](https://apps.apple.com/uy/app/ute-mueve/id1463591379) app, with the anonymous access that the app uses. Only the token and station status routes are used, never the ones about users, cards or charges. **This is not a documented API or an open dataset. UTE can change or close it, and has published no reuse terms for it.** The [terms of UTE's website](https://portal.ute.com.uy/condiciones-de-uso-del-sitio-de-ute) rule out commercial use, require UTE's authorization to republish and ask to cite UTE. [UTE's public information channel](https://www.ute.com.uy/institucional/ute/transparencia) accepts requests for a documented feed.

**Refresh.** Atlas asks UTE at most once a minute for everyone together, and only while someone is looking. The answer goes in the shared data cache of the deployment, under the minute it belongs to, so every server instance finds it and a visitor after a quiet night never gets an old one. The CDN repeats it until that minute ends, and an open page asks again when the next one starts. The page shows how long ago Atlas got the answer and the exact time in Uruguay. A failure is not cached: the server waits 30 seconds, and repeats the last answer it has, with its own time, for up to 10 minutes. The minute (`refreshMs` in `src/lib/chargers.ts`) comes from polling all 271 stations once a minute: over nine minutes around 03:30, 11 states changed, about one a minute. A state shown for a minute is therefore outdated in well under 1% of the stations. Daytime use can be higher and has not been measured. UTE needs over 3 seconds to answer, so asking more often would cost it work and gain almost nothing.

The state covers the whole station, not each connector. UTE only tells the connectors and the power through its filters, so one question a day per connector type and per power step (22, 50, 100 and 150 kW) finds them. A station shows the highest step it reaches, not its exact power. Station numbers repeat between UTE and other operators, so an id joins the origin and the number, as in `ute-8`. Addresses come from the published inventory of the Ruta Eléctrica when a site is within 120 m. Each deployment region has its own cache, and several first visitors at the same instant can each reach UTE. The live state has no weekly refresh and is not stored in the database. The MCP returns the same answer through `extraer_dataset` with `fuente: "ute-live"` and the optional filters `estado`, `conector`, `red` and `potencia_minima`. The source enters the catalog with the first edition built after a deployment.

### The charger app

`/cargadores` can be added to the home screen as an app of its own, called "Cargadores" (`public/cargadores.webmanifest`, icons in `public/icons` and `src/app/cargadores/apple-icon.png`). Its scope is that page, so links to the rest of Atlas open outside the app. No other page has a manifest. The page invites to add it: a button where the browser allows it, and the steps on iPhone and iPad. The invitation does not come back once closed.

`public/sw.js` opens `/` and `/cargadores` without signal, with the last pages, map files and streets seen on that device. Any other page shows `public/sin-conexion.html`. The network always goes first, except for files whose address changes with their content. It only runs in the built site: test it with `npm run build && npm start`. Change `version` in that file to drop every saved copy.

The charger states are saved apart, with the time Atlas got them. Without signal, or when an answer takes over four seconds, the page shows them without color and in the past tense ("Estaba libre"), with their age. It never recommends the closest free charger from a saved state.

### Official STM GTFS and live buses

**Transporte → Próximos ómnibus** on the map answers which buses pass near a place and when. Start from your location, a corner, a place, a line number or a tap on the map. The closest stop lists each line with its destination and next two passes. Choosing a line shows the route from that stop, the following stops with times, the last pass of the day and the nearest stop for the opposite direction. Your location stays in the browser. Share links use `mapa=mvd-omnibus` with `parada`, `recorrido` (the line), `destino` and `vivo=1` (every live bus). Earlier links (`omnibus=1`, `gtfs=1`, `parada`, `linea`, `buses=1`) open the same view.

Times come from the Intendencia's open [timetable by stop](https://ckan.montevideo.gub.uy/dataset/horarios-de-omnibus-urbanos-por-parada-stm), which needs no credentials. `scripts/ingest-stop-times.py` joins its variant codes to the GTFS `shape_id` for the line, destination and geometry, and writes `public/data/stm/index.json` plus one file per line. The source's day type is the calendar day of each pass, and rows marked `*` happen on the Monday after a Sunday. On Mondays before dawn, those rows replace the weekday ones. If a refresh fails, the published edition stays and the panel keeps showing its date. The panel warns on January 1, May 1, July 18, August 25, and December 24, 25 and 31, when service differs.

“Visto por GPS” gives the distance along the route to the closest bus with the same line and destination, up to 3 km before the stop and within 120 m of the route. It does not predict an arrival time. A chosen line shows its live buses, and **Ver todos los ómnibus en vivo** shows the whole fleet. Positions refresh every 30 seconds while the page is visible, are dropped after five minutes and are cleared when the service fails.

Transport sources are discoverable through MCP `listar_fuentes`. Use `extraer_dataset` with `fuente: "stm-live"`, optional `linea`, `offset` and `limite` to retrieve the same recent fleet and timestamps as the map. Use `fuente: "stm-gtfs"` with `tipo_gtfs: "recorridos"`, `"paradas"` or `"lineas"` for the published shapes and inventory. Use `fuente: "stm-horarios"` with `parada`, `dia` and optional `linea` for every scheduled pass at a stop, with only `linea` for its routes, ordered stops and trips, or without filters for the stops. Use `fuente: "stm-line-details"` for variants, stop IDs and 168 hourly departure counts by line and variant, or `fuente: "stm-corridors"` for the corridor cells and their distinct lines. Both new datasets support the `linea` filter and pagination. `consultar_calor` with `mapa: "frecuencia"`, `vista: "paradas"`, `dia` and `hora` returns departures per stop and hour. Responses preserve provenance, feed validity and bulk file links. A live-service failure is returned as an error rather than an empty fleet.

The [official API documentation](https://api.montevideo.gub.uy/apidocs/publictransport) specifies free registration and a **10 requests per minute** limit. Create an application subscribed to public transport in the [Montevideo developer portal](https://api.montevideo.gub.uy/) and set `MONTEVIDEO_CLIENT_ID` and `MONTEVIDEO_CLIENT_SECRET` in `.env.local` and in the deployment environment. See `.env.example`. Credentials and OAuth tokens remain on the server. Without credentials, Atlas explicitly reports that live buses are not enabled.

Authentication uses OAuth 2 client credentials at `https://mvdapi-auth.montevideo.gub.uy/auth/realms/pci/protocol/openid-connect/token`, per the [official connection manual](https://api.montevideo.gub.uy/docs/manualdeconexion.pdf). The server fetches `/api/transportepublico/buses` once for the fleet, shares concurrent requests and caches positions for 30 seconds. Tokens are reused until expiry. Failed requests have a cooldown; HTTP 429 extends it. A CDN caches successful public responses for 30 seconds. These controls are per process/CDN cache; multiple server instances or regions sharing credentials need a shared rate limiter or a single ingestion worker to guarantee the account-wide quota. HTTP 429 remains an unavailable state, never an empty fleet.

The documented static feed is **`/api/transportepublico/buses/gtfs/static/latest/google_transit.zip`**, rather than a bare `/gtfs` endpoint. The weekly GitHub Actions refresh imports it with the repository secrets `MONTEVIDEO_CLIENT_ID` and `MONTEVIDEO_CLIENT_SECRET` (**Settings → Secrets and variables → Actions**), separate from the deployment environment variables.

With `--refresh`, the importer keeps the published files if the archive is unchanged, and rejects a download that is expired, ends earlier than the published one, has no departures on some weekday, or whose counts fall below 65% or exceed 150% of the published ones. If the import fails, the other sources still publish, the previous schedule stays in place and the run ends in error in the `horarios` job. That job also fails when the schedule expires before the next weekly run or the timetable by stop could not be updated. The timetable by stop needs no credentials, but takes its routes, destinations and stops from the published GTFS.

To import it by hand:

```sh
# Export MONTEVIDEO_CLIENT_ID and MONTEVIDEO_CLIENT_SECRET in this shell first.
python3 scripts/ingest-gtfs.py --refresh
python3 scripts/build-explorer.py --catalog-only

# Rebuild from the cached ZIP without network or credentials:
python3 scripts/ingest-gtfs.py --offline

# Or import an official ZIP already downloaded from the portal:
python3 scripts/ingest-gtfs.py --archive /path/to/google_transit.zip
```

The importer validates CSV headers, route/trip/stop references, shape coordinates and sequences before publishing `public/data/gtfs.json` (routes, stops, counts, input hash and compilation time) and `gtfs-routes.geojson` (shapes linked to lines). It preserves the publisher, version and published validity window from `feed_info.txt` when present. The original ZIP, including `stop_times.txt` and service calendars, stays in the ignored `.data-cache/stm-gtfs.zip`. The importer writes `frequency.json` with 168 hourly departure counts per stop starting Monday at midnight, the service calendar, feed validity and archive hash. The regular week uses the weekday flags in `calendar.txt`, rolls times after midnight into the following weekday, and excludes final stops and stops where pickup is forbidden. Holiday exceptions and live delays are outside this model. Compilation time is not an observation date or a claim that a scheduled bus is circulating. `python3 scripts/refresh.py --gtfs` includes authenticated GTFS ingestion in a local refresh; it remains opt-in so missing credentials do not interrupt the public sources. Check the API's terms before redistributing its data; the catalog links the official documentation without assuming the WFS open-data license also covers the API.

The importer also writes `stm-line-details.json` and `stm-corridors.geojson` using the same GTFS snapshot and provenance. Line details group trips by official route ID, direction and destination. Each trip contributes one departure from its first scheduled stop to the weekly hourly counts. Corridor cells count a line once across all its route variants and may contain several nearby streets. To build just the explorer datasets for a previously published matching snapshot, run `python3 scripts/ingest-gtfs.py --offline --explorer-only` followed by `python3 scripts/build-explorer.py --catalog-only`.

### Education, CAIF and emergency-service locations

These inventories appear in neighborhood profiles, the comparison view, the source catalog and the read-only MCP.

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

Run `python3 scripts/ingest-services.py`, then `python3 scripts/build-heatmaps.py`, `python3 scripts/urban.py --reuse-public`, `python3 scripts/build-explorer.py` and `python3 scripts/build-profiles.py`; the regular refresh includes these steps. Use `--offline` to reproduce cached downloads. To request a newer release locally, remove the corresponding `services-*` files from the ignored data cache before rerunning. The scheduled job uses a fresh checkout. Through MCP, discover these IDs with `listar_fuentes`, then use e.g. `extraer_dataset` with `fuente: "schools"`, `offset` and `limite`. The response contains the same GeoJSON records as the map, plus source metadata and the bulk file path. `consultar_fichas` with `tema: "educacion"` exposes the education and care topic and the same neighborhood inventories.

### Population denominators

`public/data/population.json` joins the INE’s [2011 census table P 6 MVD BARRIOS](https://www.gub.uy/instituto-nacional-estadistica/datos-y-estadisticas/estadisticas/censo-2011) and [weighted 2023 census table 15](https://www.gub.uy/instituto-nacional-estadistica/politicas-y-gestion/tabulados-hogares-poblacion-censo-2023) to the map’s 62 statistical neighborhoods. The matched totals are 1,318,755 and 1,301,362 respectively. Rows with no assigned neighborhood are outside the map’s scope.

The chart divides the selected monthly or annual total by the same year's resident population and multiplies by 1,000. It uses Atlas's linear interpolation between 2011 and 2023 and holds the 2023 denominator constant for later years. Only census endpoints are published population figures. The INE describes the change in weighting in its [2023 methodology](https://www5.ine.gub.uy/documents/CENSO%202023/Documento_para_uso_de_Microdatos_Censales_13-05-2026.pdf#page=14). The reported location can include offenses involving visitors. The map shows recorded counts.

To regenerate the census match, extract `P_6_MVD_BARRIOS.xls` from the official 2011 Montevideo archive and download `Cuadro_15_CAR_2023.xlsx` from the 2023 tables. Run `.venv-data/bin/python scripts/ingest-population.py P_6_MVD_BARRIOS.xls Cuadro_15_CAR_2023.xlsx`. Review any unexpected totals or neighborhood changes before publishing an updated table.

### Cadastral parcel snapshot

The December 11, 2026 snapshot contains 208,583 geometries and 208,527 distinct padrón numbers. Intendencia de Montevideo Servicio de Catastro y Avalúo publishes the layer for free reuse under resolution 640/10. Its metadata revision was November 16, 2026. The files are a PMTiles archive of vector tiles and a search index. The archive contains geometry, identifiers, area and property-regime fields from the official layer. The map is for reference.

The files also include the official fiscal values for eligible urban common-property parcels. The November 2026 [DNC release](https://catalogodatos.gub.uy/dataset/direccion-nacional-de-catastro-padrones-urbanos-y-rurales) matched 162,343 mapped parcels. `scripts/ingest-valuations.py` verifies the Montevideo cadastral locality, common-property regime, unique parcel number and matching cadastral area (within 1 m²). They give the land, improvements and total in UYU. DNC publishes horizontal-property values for individual units. The monthly cadastral refresh also updates the fiscal-value shards.

Refresh this layer with `.venv-data/bin/python scripts/ingest-padrones.py --refresh`. Pass `--source-revision YYYY-MM-DD` after checking the [official metadata](https://geoweb.montevideo.gub.uy/geonetwork/geonetwork/api/records/6b49748c-6fb7-41e4-9540-29656de8ad74). Review the generated manifest and remove superseded archives before publishing. Raw downloads stay in the ignored data cache.

### Primary sources and reuse

Atlas publishes official open data. For new sources, record the public catalog entry and confirm that its license permits reuse. Publish only fields needed for the map and keep personal information out of public snapshots. The cadastral refresh checks that the dataset is public, published by the Dirección Nacional de Catastro, and covered by Uruguay's open-data license before fetching a release.

- [Ministerio del Interior · Delitos denunciados](https://catalogodatos.gub.uy/dataset/ministerio-del-interior-delitos_denunciados_en_el_uruguay) — quarterly publication; Licencia de DAG de Uruguay. [Field dictionary](https://catalogodatos.gub.uy/dataset/999f2edc-5ef5-4d41-bed7-824a5635ea8d/resource/13285391-71b7-4cf3-bec8-26031275aca4/download/metadatos_otrosdelitos.json).
- [Intendencia de Montevideo · SUR](https://catalogodatos.gub.uy/dataset/intendencia-montevideo-reclamos-registrados-en-el-sistema-unico-de-reclamos-de-la-intendencia-d) — monthly overwritten snapshot; Licencia de DAG de Uruguay. Cleanliness includes service requests, rather than only uncollected trash. A finalized complaint does not necessarily mean physical resolution; status is not used in this version.
- [INE 2011 neighborhood boundaries, published by IM](https://geoweb.montevideo.gub.uy/geonetwork/srv/api/records/1277c8cd-3e7a-4afd-8289-aeae893ce0db) — free use under IM resolution 640/10. Display geometries are simplified at 0.00006 degrees. Crime neighborhood assignment follows the published source field; SUR assignment uses the downloaded polygons.

Source-specific coverage dates, attribution and modifications are retained in the data files and UI. Application code is MIT-licensed; that license does not replace the original data or basemap licenses.

## Atlas Acción · public cases

`/accion` shows reports associated with the nearest STM stop and includes a link for each case, e.g. `/accion?caso=441-4327`. The point is the public stop. The daily rows count reports by **filing date**, broken down by their state in the source snapshot. The case status records Atlas follow-up separately. The original four categories use reviewed Claude Haiku 5.5 templates filled with deterministic counts. Street lighting uses a local template. Use `consultar_accion` with `{"motivo":"821","vigente":true}` to retrieve current lighting cases.

The Sunday GitHub Actions run (06:23 UTC) builds `public/data/action.json` once after fetching SUR and the STM stop inventory. Each run starts from the latest default branch, compares against the published case history and lists new, changed, returning and retired case IDs in the job summary. The summary describes proposed changes. Publication requires successful checks and a nonempty data patch. The manual workflow defaults to a dry run. The job needs no Anthropic key and creates no GitHub issues.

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

For a direct scan, `npm run monitor` downloads the municipal SUR ZIP and uses the project's STM inventory. Keep the stops current via the regular Atlas refresh. The scanner considers three months ending at the last observed month-end, omitting a trailing partial month. It groups open records (39 or 41) for potholes, blocked drains, street lighting, broken containers and obstructing containers by type and nearest stop within 40 m. Two or more distinct filing dates trigger review. This is a screening rule. Neither proximity nor an administrative status proves a continuing defect or a repair.

Read `.atlas-action/informe.md` locally. The ignored folder holds the cached municipal archive and private case history in `state.json`. Keep it out of public deployments, exports and MCP. Repeat with `npm run monitor -- --offline` or supply a ZIP with `--archive /path/to/reclamos.zip`. Use a separate checkout for historical experiments to avoid mixing case histories.

Use `npm run monitor -- --mark TYPE-STOP consultado` with an ID from the report. Local decisions are `revisar`, `confirmado`, `consultado`, `reparado` or `descartado`. Verify repairs on site. Repeating a decision or returning to the filter preserves the record. A previously unseen filing date later than the decision and all prior filings reopens review, except for an existing consultation. No command sends complaints.

The optional Vercel AI SDK step uses Claude Haiku 5.5 to draft one Spanish question per category in one request. Set `ANTHROPIC_API_KEY` and, for organization keys, `ANTHROPIC_WORKSPACE_ID` in the shell or `.env.local`. Only category labels and aggregate counts enter the prompt. Unchanged prompt inputs reuse the stored draft. Offline runs, missing credentials or failed generations can use local wording. Review changes in stdout and check the coverage dates before acting.

## Add a layer

Add its ingestion mapping and metadata to `scripts/ingest.py` and regenerate the snapshots. Keep source provenance, date coverage and missing-value meaning explicit.

## Checks

```sh
npm run typecheck
npm test
npm run build
```

There is deliberately no backend ingestion during a Vercel function request.
