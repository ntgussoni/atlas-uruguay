# Buses and chargers

[← Atlas Uruguay](../README.md)

The next buses, the live fleet, and the charger finder with its installable app.

## Official STM GTFS and live buses

**Transporte → Próximos ómnibus** on the map answers which buses pass near a place and when. Start from your location, a corner, a place, a line number or a tap on the map. The closest stop lists each line with its destination and next two passes. Choosing a line shows the route from that stop, the following stops with times, the last pass of the day and the nearest stop for the opposite direction. Your location stays in the browser. Share links use `mapa=mvd-omnibus` with `parada`, `recorrido` (the line), `destino` and `vivo=1` (every live bus). Earlier links (`omnibus=1`, `gtfs=1`, `parada`, `linea`, `buses=1`) open the same view.

Times come from the Intendencia's open [timetable by stop](https://ckan.montevideo.gub.uy/dataset/horarios-de-omnibus-urbanos-por-parada-stm), which needs no credentials. `scripts/ingest-stop-times.py` joins its variant codes to the GTFS `shape_id` for the line, destination and geometry, and writes `public/data/stm/index.json` plus one file per line. The source's day type is the calendar day of each pass, and rows marked `*` happen on the Monday after a Sunday. On Mondays before dawn, those rows replace the weekday ones. If a refresh fails, the published edition stays and the panel keeps showing its date. The panel warns on January 1, May 1, July 18, August 25, and December 24, 25 and 31, when service differs.

“Visto por GPS” gives the distance along the route to the closest bus with the same line and destination, up to 3 km before the stop and within 120 m of the route. It does not predict an arrival time. A chosen line shows its live buses, and **Ver todos los ómnibus en vivo** shows the whole fleet. Positions refresh every 30 seconds while the page is visible, are dropped after five minutes and are cleared when the service fails.

Transport sources are discoverable through MCP `listar_fuentes`. Use `extraer_dataset` with `fuente: "stm-live"`, optional `linea`, `offset` and `limite` to retrieve the same recent fleet and timestamps as the map. Use `fuente: "stm-gtfs"` with `tipo_gtfs: "recorridos"`, `"paradas"` or `"lineas"` for the published shapes and inventory. Use `fuente: "stm-horarios"` with `parada`, `dia` and optional `linea` for every scheduled pass at a stop, with only `linea` for its routes, ordered stops and trips, or without filters for the stops. Use `fuente: "stm-line-details"` for variants, stop IDs and 168 hourly departure counts by line and variant, or `fuente: "stm-corridors"` for the corridor cells and their distinct lines. Both new datasets support the `linea` filter and pagination. `consultar_calor` with `mapa: "frecuencia"`, `vista: "paradas"`, `dia` and `hora` returns departures per stop and hour. Responses preserve provenance, feed validity and bulk file links. A live-service failure is returned as an error rather than an empty fleet.

The [official API documentation](https://api.montevideo.gub.uy/apidocs/publictransport) specifies free registration and a **10 requests per minute** limit. Create an application subscribed to public transport in the [Montevideo developer portal](https://api.montevideo.gub.uy/) and set `MONTEVIDEO_CLIENT_ID` and `MONTEVIDEO_CLIENT_SECRET` in `.env.local` and in the deployment environment. See `.env.example`. Credentials and OAuth tokens remain on the server. Without credentials, Atlas explicitly reports that live buses are not enabled.

Authentication uses OAuth 2 client credentials at `https://mvdapi-auth.montevideo.gub.uy/auth/realms/pci/protocol/openid-connect/token`, per the [official connection manual](https://api.montevideo.gub.uy/docs/manualdeconexion.pdf). The server fetches `/api/transportepublico/buses` once for the fleet, shares concurrent requests and caches positions for 30 seconds. Tokens are reused until expiry. Failed requests have a cooldown; HTTP 429 extends it. A CDN caches successful public responses for 30 seconds. These controls are per process/CDN cache; multiple server instances or regions sharing credentials need a shared rate limiter or a single ingestion worker to guarantee the account-wide quota. HTTP 429 remains an unavailable state, never an empty fleet.

The documented static feed is **`/api/transportepublico/buses/gtfs/static/latest/google_transit.zip`**, rather than a bare `/gtfs` endpoint. The weekly GitHub Actions refresh imports it with the repository secrets `MONTEVIDEO_CLIENT_ID` and `MONTEVIDEO_CLIENT_SECRET` (**Settings → Secrets and variables → Actions**), separate from the deployment environment variables.

With `--refresh`, the importer keeps the published files if the archive is unchanged, and rejects a download that is expired, ends earlier than the published one, has no departures on some weekday, or whose counts fall below 65% or exceed 150% of the published ones. If the import fails, the other sources still publish, the previous schedule stays in place and the run ends in error. It also ends in error when the schedule expires before the next weekly run or the timetable by stop could not be updated. The timetable by stop needs no credentials, but takes its routes, destinations and stops from the published GTFS.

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

## Charger availability

`/cargadores` shows which chargers of the whole country are free, busy, unavailable or failing, sorts them by distance and opens the way in Google Maps, Waze, Apple Maps or another Android map app. The position of the visitor stays in the browser. A link with `?cargador=<id>` opens one station.

`src/lib/chargers-api.ts` asks the service behind the [UTE Mueve](https://apps.apple.com/uy/app/ute-mueve/id1463591379) app, with the anonymous access that the app uses. Only the token and station status routes are used, never the ones about users, cards or charges. **This is not a documented API or an open dataset. UTE can change or close it, and has published no reuse terms for it.** The [terms of UTE's website](https://portal.ute.com.uy/condiciones-de-uso-del-sitio-de-ute) rule out commercial use, require UTE's authorization to republish and ask to cite UTE. [UTE's public information channel](https://www.ute.com.uy/institucional/ute/transparencia) accepts requests for a documented feed.

**Refresh.** Atlas asks UTE at most once a minute for everyone together, and only while someone is looking. The answer goes in the shared data cache of the deployment, under the minute it belongs to, so every server instance finds it and a visitor after a quiet night never gets an old one. The CDN repeats it until that minute ends, and an open page asks again when the next one starts. The page shows how long ago Atlas got the answer and the exact time in Uruguay. A failure is not cached: the server waits 30 seconds, and repeats the last answer it has, with its own time, for up to 10 minutes. The minute (`refreshMs` in `src/lib/chargers.ts`) comes from polling all 271 stations once a minute: over nine minutes around 03:30, 11 states changed, about one a minute. A state shown for a minute is therefore outdated in well under 1% of the stations. Daytime use can be higher and has not been measured. UTE needs over 3 seconds to answer, so asking more often would cost it work and gain almost nothing.

UTE's answer only has the state of the whole station. The rest comes from its filters:

- **State per connector type.** Every minute, together with the states, Atlas asks which stations have a free connector of each type and which have one in use. With three types in the country that makes seven questions a minute. If they contradict the state of the station, because they arrive moments apart, only the station's state is shown. Within a type, UTE does not say how many connectors are free.
- **Connectors, power and cable.** They are asked once a day: one question per connector type, per usual power (`powerSteps` in `src/lib/chargers.ts`) and per kind of cable, eight at a time. A station shows the highest usual power it reaches, so an unusual one is rounded down. The cable is known for the station, not for each connector.

The older inventory of the Ruta Eléctrica also has the cable and the power, but on 2026-12-29 it contradicted UTE's service about the cable in 23 of the 55 sites that match, so it is not used for that.

Station numbers repeat between UTE and other operators, so an id joins the origin and the number, as in `ute-8`. Addresses come from the published inventory of the Ruta Eléctrica when a site is within 120 m. Each deployment region has its own cache, and several first visitors at the same instant can each reach UTE. The live state has no weekly refresh and is not stored in the database. The MCP returns the same answer through `extraer_dataset` with `fuente: "ute-live"` and the optional filters `estado`, `conector`, `red`, `potencia_minima` and `cable`. The source enters the catalog with the first edition built after a deployment.

## The charger app

`/cargadores` can be added to the home screen as an app of its own, called "Cargadores" (`public/cargadores.webmanifest`, icons in `public/icons` and `src/app/cargadores/apple-icon.png`). Its scope is that page, so links to the rest of Atlas open outside the app. No other page has a manifest. The page invites to install it: a button on Android, the steps on iPhone and iPad, and on a computer a QR code that opens the page on the phone (`public/icons/cargadores-qr.svg`, to be made again if the address of the site changes). The invitation does not come back once closed.

`public/sw.js` opens `/` and `/cargadores` without signal, with the last pages, map files and streets seen on that device. Any other page shows `public/sin-conexion.html`. The network always goes first, except for files whose address changes with their content. It only runs in the built site: test it with `npm run build && npm start`. Change `version` in that file to drop every saved copy.

The charger states are saved apart, with the time Atlas got them. Without signal, or when an answer takes over four seconds, the page shows them without color and in the past tense ("Estaba libre"), with their age. It never recommends the closest free charger from a saved state.

The filters about the car (connector, "Rápidos", "Con cable" and taxis) are also kept in the device and come back on the next visit. "Libres ahora" does not. The panel always lists the active filters, each with a button to remove it.
