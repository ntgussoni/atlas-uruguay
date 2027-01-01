# Data: sources, refresh and storage

[← Atlas Uruguay](../README.md)

How the data is collected, checked, stored and served.

## How data reaches the site

Every Sunday [one workflow](../.github/workflows/data-pipelines.yml) updates the database and the files of the map, checks them and publishes both as one *edition* in the bucket ([details](../pipelines/README.md#editions)).

- `/data/...` serves every file of the current edition. The addresses never change. Browsers revalidate with an ETag, and the hosting network keeps each file until the weekly run announces a new edition at `/api/edicion`, or for a day if that call fails.
- Pages rendered on the server keep parsed files in memory and check every minute whether there is a new edition. Prerendered pages and share images renew within an hour.
- If the storage does not answer, the site keeps using the last edition it read.
- `/data/edicion.json` names the current edition and lists its files with their SHA-256.
- A working copy in `public/data` takes the place of the bucket. `npm run data:pull` brings one from the public site.
- Live STM buses come from the Intendencia's service, never from the bucket.

### SQL on the whole database

The MCP tools `explorar_base` and `consultar_base` query the DuckDB file of the current edition: every national source and, in the `mapa_*` tables, every layer of the map. The engine runs inside the function and reads only the pieces it needs. It accepts one `SELECT`, for up to 20 seconds, 1,000 rows and 400 KB. It cannot read files, open addresses, change its settings or see the address or credentials of the bucket.

`npm run build` saves the `httpfs` extension of DuckDB in `.duckdb/`. If that download fails, the first query downloads it. For development, `ATLAS_DATABASE=/path/to/atlas.duckdb` uses a local file.

## Refresh official data

GitHub Actions refreshes the database, the report aggregates and the context snapshots each Sunday at 03:23 Uruguay time, with cadastral refreshes on the first Sunday of the month. Official sources keep their own publication cadences. The historical census tables are updated when the INE publishes revisions. The site reads the validated files from the published edition, without a deployment.

The scheduled job recalculates Hechos, checks for coverage regressions and runs the tests before it publishes. A source that fails keeps its last good version, and the run ends in error after publishing the rest. A failed validation or test publishes nothing. The Actions summary reports the source dates and changes in correlations. A manual run (**Actions → Actualizar la base de datos y el sitio**) also publishes, and can update only some sources, accept a reviewed drop in rows or refresh the cadastre. `facts.json` contains the hashes of its inputs, and the bucket keeps earlier editions. The files of the map are not in Git.

```sh
python3 -m venv .venv-data
.venv-data/bin/pip install -r scripts/requirements.txt
.venv-data/bin/python scripts/refresh.py
```

If the servers of the Intendencia de Montevideo do not answer, the files of Montevideo stay as they were published, the rest of the country updates, and the run ends in error. Those files feed each other, so they change together or not at all.

Raw downloads are cached in `.data-cache/`, which is ignored by Git. To fetch a new snapshot, remove the relevant cached files and rerun. Use `--offline` to rebuild from cached source files. `npm run data:refresh` is also available when the active Python environment contains the requirements.

The importer:

1. Downloads the official INE/IM neighborhood layer as GeoJSON in EPSG:4326; verifies 62 neighborhoods.
2. Streams the official semicolon-separated crime CSV and aggregates all five supplied offense types and theft/robbery victim subcategories by its `BARRIO_MONTEVIDEO` field and occurrence month, starting January 2013. Six explicit, reviewed abbreviation aliases reconcile source names with boundary names; unclassified locations remain excluded. Attempts are included. Domestic-violence records are aggregated by neighborhood like other published offense categories; no individual records or exact crime locations are exposed.
3. Reads the SUR ZIP, preserves all available areas and original issue types from November 2016 onward, and matches complaint locations to the neighborhood polygons. It supports the **actual current latitude/longitude columns** and the older UTM coordinate schema. Counts use submission month. An optional Open or in progress filter selects current snapshot status codes 39 and 41; it does not reconstruct historical status. Crime is unaffected by that filter. Annulled reports remain part of the unfiltered recorded-report totals.
4. Excludes an incomplete trailing calendar month based on the latest observed date in each source. That inference is not proof of complete underlying reporting.
5. Publishes `atlas.json` and simplified `neighborhoods.geojson`, including diagnostics for unmatched records. No incident identifiers, exact incident locations or raw CSVs are deployed.

Review diagnostics, observed dates, schema changes and any unmatched geography before publishing refreshed snapshots. Annual/monthly date coverage is derived from source observations and documentation; sparse or delayed reporting can still occur. Refreshing old sources may revise historical counts.

### Data pipelines

[`pipelines/`](../pipelines/README.md) downloads every official source, keeps the originals, checks them and builds one DuckDB file. It runs every Sunday, before the files of the map are built from it. `python -m atlas_data compare` checks its crime and complaint totals against `public/data/atlas.json`.

### Satellite images

`scripts/build-satellite.py` reads the dates that NASA GIBS offers, asks for a small picture of each one, measures how much of Uruguay it covers and writes `satelite.json` with the dates to show. It takes about ten minutes the first time. Later runs keep the periods that ended more than 20 days ago and check only the recent ones. NASA publishes some dates with an empty image: in the maps of a single day, a date up to five days away takes its place. If NASA does not answer, or a layer loses periods, the published list stays and the weekly run ends in error.

`--archive` keeps our own copy in the bucket, because NASA can replace or remove an image. The weekly run does it after publishing, for up to 60 minutes, and what is left waits for the next one. Each finished period is a PMTiles file with the dates already joined, up to zoom 12. Radar rounds go first. Photos start one year back. A period that cannot be saved does not stop the others: the run saves the rest, ends in error and tries it again the next time. Radar and photos are saved as lossy pictures, which are good to look at and not to measure. The site does not read the copy: it keeps asking NASA.

```sh
python scripts/build-satellite.py
ATLAS_STORE=/tmp/copy python scripts/build-satellite.py --archive --minutes 5 --only sat-humedad
```

### Soil moisture by department

`scripts/build-moisture.py` reads the daily images of `SMAP_L4_Analyzed_Root_Zone_Soil_Moisture` in NASA GIBS and turns each color back into a value with NASA's own color table. The numeric files need an Earthdata account and the images do not. The price is precision: values come in steps of about 0.003 m³/m³.

`humedad-diaria.json` keeps one mean per department and day, and `humedad.json` the comparison of the last week. The first run reads every day since 2015 and takes about three minutes. Later runs ask only for the last 20 days and the week to compare. `--full` reads everything again. An unknown color, a missing layer or a shorter series keeps the published files and ends the weekly run in error.

What was checked on December 31, 2026:

- **February 2023 drought:** in the week that ended on February 20, 2023, all 19 departments were among the driest, and 12 were the driest of all the years with data.
- **Official declaration of December 2026:** two weeks before it, Cerro Largo and Treinta y Tres were the driest of their record, and Rocha, Maldonado and Lavalleja were among the driest. Those five were declared in full. Other departments, such as Rivera and Canelones, were also among the driest and were declared in part or not at all, so the page is not a substitute for the ministry's criteria.
- **One version:** NASA reprocessed the whole series when it moved to version 8, and GIBS lists only that version for this layer. The images have a gap from October 10 to December 11, 2025. Compared with ERA5, another model, the change across that gap is within the one of other years, so there is no sign of a step.
- **Known disagreement:** SMAP and ERA5 follow each other (correlation 0.87), but in some seasons they differ by 20 to 40 mm. SMAP was drier than ERA5 in 2023 to 2025. A close order between two years can change with the model.

### Agricultural census and forest map

Checked on December 31, 2026 against the final results of the 2024 census, published that month:

- **Census:** 41,918 farms with 16,147,749 hectares. The areas plus their hidden rows, the departments and the country add up to the same in every series.
- **Forests:** 197,866 stands with 1,161,851 hectares, the total that the ministry announced for its 2024 map. The census has 1,075,713 hectares of planted forest inside farms.
- **Known problem of the source:** in the file by area, the hidden rows of a few departments (Artigas, Florida and Lavalleja) belong to another one. That is why the values by department come from the published volumes.
- **Reuse:** the ministry publishes the files for download and states no license, so Atlas records none.

The weekly run opens both official pages, finds the current files by their names and asks the server if they changed. It downloads them again only then. A census comes about every ten years and a forest map about every three, so most weeks nothing changes. A new census has its own page: when it comes out, change the address in `pipelines/sources/agricultural-census.yaml`.

### Context overlays

The map also offers dated context markers, independent of the historical period and weighted index:

- **10,470 container locations and planned schedules**, including source inactivity notes. These are not sensor readings of fullness.
- **9,705 route/position collection records**, using the latest downloaded source snapshot (11 December 2026 08:00). The value is days since a recorded collection; 3+ days is colored orange for exploration, not asserted to violate a collection schedule. It is not a map of individual truck movements.
- **835 dry recycling reception points**, without verified opening hours or public-access guarantees.
- **16 rainfall stations**, latest validated observation per station; values are not summed or interpolated and are not flood warnings.
- **EV charging locations** from the UTE Ruta Eléctrica map embedded on [MIEM’s charging network page](https://www.gub.uy/ministerio-industria-energia-mineria/politicas-y-gestion/precios-red-carga). The [GeoJSON](https://atlas-uruguay.vercel.app/data/ev-chargers.geojson) counts one point per Montevideo site and excludes driving routes. It preserves the published power and connector descriptions, including multi-connector stations. Coverage is partial. The date is the retrieval date, and live availability is unknown. The map export specifies no reuse license. Use MCP `extraer_dataset` with `{"fuente":"ev-chargers","acceso":"publico"}` for public access, `"taxis"` for taxi-only locations, or omit `acceso` for both. The Transporte profiles show neighborhood totals by access.
- **4,923 urban STM bus stops linked to 142 lines** in the initial snapshot. **Transporte → Próximos ómnibus** shows them on the map.

Counts above describe the initial snapshot and will change on refresh. All files are downloadable under `/data/` on the site. Every dataset's source timestamp or fetch date is visible in **Fuentes**. Fetched dates do not establish that each asset was physically rechecked that day. Both metric and overlay imports are reproducible through `scripts/refresh.py`; caches can be redirected with `ATLAS_DATA_CACHE`.

Additional source URLs:

- Containers: https://datos-abiertos.montevideo.gub.uy/Contenedores_domiciliarios.zip
- Collection snapshot: https://ckan-data.montevideo.gub.uy/vistas/levantes-contenedores?format=csv
- Dry recycling: https://datos-abiertos.montevideo.gub.uy/contenedores_reciclables.zip
- Rain stations: https://ckan-data.montevideo.gub.uy/vistas/pluviometros_dia_actual?format=csv
- Bus stops and line membership: [Intendencia's open transit catalogue](https://ckan.montevideo.gub.uy/dataset/transporte-colectivo-paradas-puntos-de-control-y-recorridos-de-omnibus). `scripts/ingest-transit.py` joins the official WFS inventory `imm:v_uptu_ubic_paradas_con_horarios_fid` with `imm:v_uptu_paradas` using `cod_ubic_parada` and deduplicates line labels per stop. The displayed date is the WFS query date. The weekly refresh validates coverage before publishing the point file.

These are municipal open-data sources. The point datasets remain separate from crime and service-report counts; no nearby report is asserted to identify a specific physical container.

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

## Add a layer

For a national source, add a catalog file as described in [the data pipelines](../pipelines/README.md#adding-a-source). For a monthly Montevideo series, add its ingestion mapping and metadata to `scripts/ingest.py` and regenerate the snapshots. Keep source provenance, date coverage and missing-value meaning explicit.

Every public dataset also needs an entry in the source catalog, a way to query it through the MCP, a place in the weekly refresh and a table in `pipelines/atlas_data/tables.py`. [AGENTS.md](../AGENTS.md) has the full rules.
