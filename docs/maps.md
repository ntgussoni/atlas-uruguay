# Maps and measures

[← Atlas Uruguay](../README.md)

What each map shows, how it is calculated and where its limits are.

## National map

The home page is one map of the whole country. You choose what to look at (reports, minutes on foot to a service, land value, population, homes or places) and where: the country, a department, a precinct, locality, neighborhood or census zone, and down to each parcel. The card of a place has two views: its data, and the buses that connect it with other places. It reads `public/data/pais`, which [the data pipelines](../pipelines/README.md#the-national-map) write from their latest release.

- `/pais`, `/calor`, `/hechos` and `/grafo` open the same map at the right view, so earlier links keep working. The view stays in the URL.
- The subjects are in groups by what a person wants to know, each with sections: `topicGroups` in `src/lib/explorar.ts` is the only list. An indicator that is missing there can still be found with the search. The search box at the top finds subjects too.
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

### The countryside

**Campo** has two kinds of maps, and each one says which it is:

- **What the farms declared.** The General Agricultural Census of the ministry (DIEA), by department and by the 615 areas of its enumeration: land use, livestock and size of the farms. A farm counts whole where its main buildings are, also the land that it has somewhere else. So an area says what its farms are like, and not what each hectare on the map is. The ministry hides the value of an area with three farms or fewer, and those areas have no value here.
- **What the satellite saw.** `montes-plantados` draws the outline of each planted stand of the National Forest Map (DGF), which the ministry makes with Sentinel-2 images. Up close each stand has its species, age and hectares. From far away the stands that touch are joined.

The two totals of planted forest differ, because they measure different things on different dates. The forest map also has shelter belts, harvested land, and forests of owners that are not in the census.

- Both open over the latest Sentinel-2 photo of the whole country, the same one as `sat-foto`. The strength of the color can be changed, and `fondo=mapa` in the address shows the streets instead. The photo is newer than both sources, so a harvested forest can still be on the map.
- Departments use the volumes of the final results. Areas use the file by enumeration area. The build stops if they do not add up to the same.
- *Campos muy grandes* exists only by department, because the ministry does not publish the farm sizes by area.
- MCP: `consultar_pais` with `division: agro`, and `extraer_dataset` with `fuente: pais-montes`. Each stand is in the table `planted_forests_stands` of the database.

## Satellite images

**Satélite**, in the list of subjects, shows eight maps with a date slider. **Comparar antes y después** puts two dates side by side with a curtain, and both dates stay in the URL (`fecha` and `antes`).

| Map | Source | One date is | Since | Pixel |
| --- | --- | --- | --- | --- |
| `sat-radar` | NISAR radar (NASA, ISRO) | A 12-day round of the satellite | June 2026 | 16 m |
| `sat-foto` | Sentinel-2 photos (NASA HLS) | A month, with the clearest days on top | 2019 | 30 m |
| `sat-agua` | Water on the surface (OPERA, Sentinel-1) | 12 days | August 2024 | 30 m |
| `sat-humedad` | Soil moisture (SMAP and a model) | Days 1, 11 and 21 | April 2015 | 9 km |
| `sat-vegetacion` | NDVI (VIIRS) | A month | 2018 | 1 km |
| `sat-temperatura` | Surface temperature by day (VIIRS) | A month | 2018 | 1 km |
| `sat-cambios` | Confirmed loss of vegetation (OPERA) | A year | 2023 | 30 m |
| `sat-luces` | Night lights (Black Marble) | The first day of a month | February 2018 | 500 m |

- The browser asks NASA's public [GIBS](https://nasa-gibs.github.io/gibs-api-docs/) service for the images. They do not go through our server, and need no key.
- One satellite pass covers a part of the country. `satelite.json` lists, for each period, the dates that together cover it and the area of each one, and the map joins them in the browser. Periods with less than 60% of the country are left out, and a period with gaps says how much it covers.
- The radar sees through clouds and at night. It shows texture and moisture, not colors. Its images before June 2026 were tests and cover only pieces of Uruguay.
- Water, soil moisture and vegetation loss are estimates of NASA. Water is not a flood warning: a short flood can fall between two passes. Vegetation loss does not say the cause, and includes harvests and planned logging. Two dark grays of that layer are not in NASA's legend, so the map leaves them out.
- NISAR also has soil moisture in pixels of 200 m. It is not in GIBS: its files are downloaded one by one and need a NASA Earthdata account, so the map uses SMAP.
- MCP `consultar_satelite` lists the maps, the dates and the address of each image.

## Soil moisture by department

`/humedad` compares the water in the first meter of soil of each department with the same dates of the other years. A new week comes out with each weekly run.

- **Source:** NASA SMAP L4 root zone moisture, daily since March 31, 2015, in cells of 9 km. It is a model that uses satellite data, not a measurement in the field.
- **Week:** the mean of the seven days that end on the last image. It needs at least four days.
- **Usual value:** the median of the same dates in every other year with data. It needs at least eight years.
- **Ties:** two years closer than 0.003 m³/m³ (3 mm of water in the first meter), one step of NASA's color table, count as similar.
- **Classes:** *Más seco que lo habitual* means that at least 60% of the other years were clearly wetter, and *Entre los más secos* at least 80%. The wet side uses the same limits. *El más seco* needs all of them.
- **Order:** by class, then by name. There is no first place inside a class.
- **Change in four weeks:** how much the difference from the usual value moved, so the normal change of the season does not count. Less than 10 mm is *casi igual*.
- **Not a drought declaration.** The ministry decides that. The record is too short for probabilities. The page says both.
- MCP `consultar_humedad` returns the same comparison and the daily values, and the database has `mapa_humedad_diaria` and `mapa_humedad_semana`.

## Neighborhood profiles and comparison

[Barrios](https://atlas-uruguay.vercel.app/barrios) gives each of the 62 statistical neighborhoods a shareable profile. [Comparar](https://atlas-uruguay.vercel.app/comparar) compares up to three neighborhoods with the total of the same 62 neighborhoods. Each series shows its covered months and uses those exact months for the previous-year and city comparisons. Rates use the census population for the selected year. The city rate divides the sum of records by the sum of residents. The [method page](https://atlas-uruguay.vercel.app/barrios/metodo) has the formula, source files and their SHA-256 hashes. The UI offers CSV for series and inventories.

The refresh downloads the official public-space and ASSE location inventories with `scripts/ingest-amenities.py`, projects them to the map, and runs `python3 scripts/build-profiles.py` after the graph. The public-space layer uses representative points for plazas, plazoletas, open spaces and beaches. The ASSE layer uses public facility names, classifications and coordinates. Both sources are available as GeoJSON and through MCP. For the same profile calculations in MCP, call `consultar_fichas` with `{"barrios":["cordon","pocitos"],"anio":2025,"indicador":"robbery"}`. Omit `indicador` to get all profile measures or omit `barrios` to discover the directory.

Profiles group public records by topic. The comparison and MCP accept `tema` (for example `salud` or `seguridad`). Public-space and ASSE type subtotals use the same point-to-neighborhood join as the totals. Inventory CSV includes the original category alongside counts. Crime subtypes are already included in their parent totals.

## Hechos, sidewalks and traffic

- An interactive **mapcn** map (shadcn-compatible React components) powered by **MapLibre** and **OpenFreeMap / OpenStreetMap**, with official INE neighborhood polygons, labels, pan/zoom, boundaries and selection.
- **260 monthly report series across 14 categories** in `atlas.json`, preserving broad totals and original issue types. The neighborhood profiles show the 20 usual ones. The Reclamos and Denuncias maps list every one, and the MCP returns them with `consultar_serie`.
- **Hechos** shows each comparison's hypothesis, practical use, limitations, coverage, descriptive Spearman correlation, plot, CSV inputs and sources. The hypothesis changes with the unit of analysis. Readers can compare neighborhoods or monthly changes and revisit the preceding 12-month window where available. The [review record](hechos-review.md) explains how the Luna panel screened the comparisons. The generator checks the [plan](../scripts/hechos.json) before calculating results and retains weak or contrary findings.
- **Servicios urbanos** covers trees, waste and street maintenance. **Seguridad** covers reported crimes. At `/hechos?tema=noche`, the neighborhood view pairs all lighting reports in the same 12 months with snatch thefts, pedestrian robberies or robberies of motorcyclists occurring from 22:00 through 04:59. The security snapshot covers one window. In version 4 of `facts.json` these comparisons omit `monthly` and `cross.previous`. The `allHours` reference includes the night counts. Reports do not establish lighting conditions at the time of an incident.
- **Tránsito** compares traffic fines and injury crashes by area and explores severe crashes by hour. Its data is published separately in `traffic.json` and available through `extraer_dataset` with `fuente` set to `hechos-transito`. The weekly refresh checks the official catalogs with `python3 scripts/build-traffic.py --refresh`.
- **Plan Veredas** (`/?mapa=mvd-plan-veredas&lugar=MO`) is a subject of the map, under Calles y reclamos. `numero` opens one padrón.
- **Veredas** (`/hechos?tema=veredas`) looks up a padrón in the Intendencia's [Plan Veredas](https://montevideo.gub.uy/plan-veredas) list and maps it, then summarizes the sidewalk survey and the complaints about roots and sidewalks. `scripts/build-sidewalk-plan.py --refresh` checks the plan page every week, reads the parcel list linked from each announced street (PDFs with numbers and, since December 2026, the square metres to repair) and adds outlines from the cadastre. It rebuilds only when the page's lists change, and keeps the published file and ends the workflow in error if the format changes. `scripts/build-sidewalk-facts.py` counts from published files only. Both are available through `extraer_dataset` with `fuente` set to `plan-veredas` (optional `padron`) or `hechos-veredas`. The list has no stated reuse license.
- **208,583 Montevideo cadastral parcel boundaries** from the [Intendencia's official Padrones layer](https://geoweb.montevideo.gub.uy/geonetwork/geonetwork/api/records/6b49748c-6fb7-41e4-9540-29656de8ad74). They stay published as files. The map shows the national cadastre.

## Report counts

Layers in `atlas.json` declare `completeCoverage: true` and store only nonzero counts. Missing keys within a declared covered month decode as zero. A layer starts at its first matched recorded month; this does not prove that its coding or collection practices were unchanged through time. Counts are not a safety score or a risk prediction. Population, visitors, access to reporting and reporting practices affect them.

The Reclamos and Denuncias maps of Montevideo open with the usual types from `profiles.json`. **Every other type** is in the same list, by subject or by name: `/api/denuncias?fuente=sur` (or `crime`) lists them and `/api/denuncias/<id>` returns the monthly counts of one, both made from `atlas.json` of the current edition. Use MCP `consultar_calor` with any identifier from `listar_indicadores`.

## Heatmaps of Montevideo

Open [Mapas de calor](https://atlas-uruguay.vercel.app/calor). The current map and filters stay in the URL. Click a feature for details, or search the list and choose a record to center the map. Colors represent bands with fixed lower bounds for each metric across playback.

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
