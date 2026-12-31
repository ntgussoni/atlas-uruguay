# Source catalog, graph and MCP

[← Atlas Uruguay](../README.md)

How to query the public data from an assistant or a script.

## Connect

The address is `https://atlas-uruguay.vercel.app/mcp`. It is public, read-only and needs no key. **Conectar IA**, on the map, has the steps for each assistant.

## Tools

| Tool | What it answers |
| --- | --- |
| `listar_fuentes` | The whole catalog: publisher, period, license and files |
| `explorar_base` | The tables of the DuckDB database, with their source and row count |
| `consultar_base` | One read-only SQL query on that database ([limits](data.md#sql-on-the-whole-database)) |
| `consultar_pais` | Any measure of the national map, by department, precinct, locality, neighborhood, census zone, square or area of the agricultural census |
| `consultar_accion_pais` | People who live far from a service, and towns where water pipes keep breaking |
| `consultar_omnibus` | Direct buses from a department, town or neighborhood |
| `consultar_padron` | A parcel anywhere in the country |
| `listar_indicadores` | The monthly series of Montevideo and their identifiers |
| `consultar_serie` | The monthly counts of one of those series |
| `consultar_fichas` | Neighborhood profiles and comparisons |
| `consultar_calor` | The [heatmaps of Montevideo](maps.md#heatmaps-of-montevideo) |
| `consultar_satelite` | The [satellite images](maps.md#satellite-images): dates, coverage and the address of each picture |
| `consultar_humedad` | The [soil moisture of each department](maps.md#soil-moisture-by-department) against other years, and its daily values |
| `consultar_hechos` | Comparisons with their hypothesis, limits and plotted values |
| `consultar_accion` | The [cases of Atlas Acción](action.md) |
| `consultar_grafo` | Links between neighborhoods, stops and lines |
| `extraer_dataset` | The rows of any public dataset, in pages, including live buses and chargers |

## Catalog, graph and queries

The [source catalog](https://atlas-uruguay.vercel.app/fuentes) lists the original publishers, coverage, reuse terms, and downloadable files. The [graph](https://atlas-uruguay.vercel.app/grafo) lets you follow lines between neighborhoods and inspect the stops that support each link. It also shows neighborhood inventory counts and recent reports. Each inventory keeps its reference date. Points outside or shared by multiple published neighborhood polygons remain unassigned.

Connect a Streamable HTTP MCP client to `https://atlas-uruguay.vercel.app/mcp`. The endpoint is public and read-only. Use `listar_fuentes` and `listar_indicadores` to discover identifiers, `consultar_serie` for monthly counts, `extraer_dataset` for public rows, and `consultar_grafo` for neighborhood and STM line connections. For example, `consultar_serie` accepts `{"indicador":"robbery","barrio":"Centro","desde":"2025-01","hasta":"2025-12"}`. An uncovered month returns `null`. The route serves the same snapshots linked from the catalog.

The scheduled refresh runs `python3 scripts/build-explorer.py` after updating Hechos. It writes `/data/catalog.json` and `/data/graph.json`, including hashes of the public inputs. The same command reproduces both files from a complete copy of an edition in `public/data`.

Run `scripts/build-facts.py` after `scripts/build-security.py` when refreshing source data. Hechos checks the input hashes, period, neighborhood IDs and all-hours crime totals before using the night counts. In MCP, discover `hechos` through `listar_fuentes` and use `extraer_dataset` with `{"fuente":"hechos"}` for the raw comparisons. For chart values use `consultar_hechos` with `{"tema":"noche"}`, `{"tema":"servicios","barrio":"Centro"}` or `{"comparacion":"arrebatos-rapinas","barrio":"comparar","anterior":true}`. Each page holds up to three comparisons with the selected hypothesis, purpose and limitations. Use `siguiente` as the next `offset`. The two layers give the x and y axes in order. Each observation includes the plotted values and the raw counts described by `columnasRaw`.
