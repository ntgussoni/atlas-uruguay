<div align="center">

<img src="src/app/icon.svg" width="72" alt="">

# Atlas Uruguay

**The public data of a whole country, on one map.**

Crime, schools, land values, buses, water, census and more, for the 19 departments of Uruguay.<br>
Free, open source and built on official data. No account needed.

[**Open the map**](https://atlas-uruguay.vercel.app) · [Find a charger](https://atlas-uruguay.vercel.app/cargadores) · [Connect your AI](#ask-it-from-your-ai) · [Data sources](https://atlas-uruguay.vercel.app/fuentes)

[![Checks](https://github.com/ntgussoni/atlas-uruguay/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ntgussoni/atlas-uruguay/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-1650e8)](LICENSE)

<a href="https://atlas-uruguay.vercel.app/?mapa=a-pie-liceos&division=seccional"><img src="docs/img/mapa-liceos.webp" alt="Map of Uruguay by police precinct, colored by the minutes it takes to walk to the nearest public secondary school"></a>

<sub>Minutes on foot to the nearest public secondary school. In the darkest areas, it is two hours or more.</sub>

</div>

Uruguay publishes a lot of open data, spread over dozens of agencies, formats and map servers. Atlas downloads it every week, checks it, and puts it where anyone can use it: a map for people, and a database that an AI assistant can query.

| | |
| ---: | :--- |
| **89** | public sources in the [pipeline catalog](pipelines/sources) |
| **73** | measures and layers on the national map |
| **1.3 million** | land parcels you can look up one by one |
| **1.3 million** | totals by place and period, ready for SQL |
| **Every Sunday** | a new edition, published without a deployment |

<sub>Counted on December 29, 2026.</sub>

## What you can do with it

<table>
<tr>
<td width="50%" valign="top">
<a href="https://atlas-uruguay.vercel.app/?mapa=valor-terreno&lugar=MO"><img src="docs/img/catastro-montevideo.webp" alt="Montevideo in squares of 250 meters, colored by the cadastral value of the land"></a>
<h3>Zoom from the country to a single parcel</h3>
Compare departments, precincts, towns, neighborhoods and census zones, then keep going down to each parcel, with its cadastral value and year of construction.
</td>
<td width="50%" valign="top">
<a href="https://atlas-uruguay.vercel.app/accion"><img src="docs/img/accion-liceos.webp" alt="List of departments by how many people live more than 30 minutes on foot from a public secondary school"></a>
<h3>See where something is missing</h3>
550,101 people live more than 30 minutes on foot from a public secondary school. <a href="https://atlas-uruguay.vercel.app/accion">Acción</a> answers the same question for clinics, pharmacies, supermarkets and more, and finds the towns where water pipes keep breaking.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="https://atlas-uruguay.vercel.app/?mapa=omnibus-semana&lugar=SA&ver=conexiones"><img src="docs/img/omnibus-salto.webp" alt="Lines from Salto to every place with a direct bus"></a>
<h3>Follow the buses</h3>
Direct intercity services between any two places. In Montevideo, the <a href="https://atlas-uruguay.vercel.app/?mapa=mvd-omnibus">next buses</a> at each stop and the whole fleet live.
</td>
<td width="50%" valign="top">
<p align="center"><a href="https://atlas-uruguay.vercel.app/cargadores"><img src="docs/img/cargadores.webp" width="200" alt="The charger finder on a phone, with the free chargers in green"></a></p>
<h3>Find a free charger</h3>
<a href="https://atlas-uruguay.vercel.app/cargadores">Cargadores</a> shows which electric car chargers are free right now, across the country. It installs as an app and opens without signal.
</td>
</tr>
</table>

There is also a page for [every department, town and neighborhood](https://atlas-uruguay.vercel.app/lugares), a [side-by-side comparison](https://atlas-uruguay.vercel.app/comparar) of Montevideo neighborhoods, and [Hechos](https://atlas-uruguay.vercel.app/hechos), which tests common ideas about the city and keeps the results that came out weak.

## Ask it from your AI

Atlas has a public, read-only [MCP](https://modelcontextprotocol.io) server. It needs no key.

```text
https://atlas-uruguay.vercel.app/mcp
```

In Claude Code:

```sh
claude mcp add --transport http atlas-uruguay --scope user https://atlas-uruguay.vercel.app/mcp
```

For Claude, ChatGPT, Codex, Cursor, VS Code and Gemini CLI, open the map and choose **Conectar IA**. Then ask things like:

- *Which towns of Canelones have the most people far from a secondary school?*
- *What direct buses go from Salto to Montevideo on a Friday?*
- *How did thefts change in Pocitos over the last five years?*

It can also run SQL on the whole database:

```sql
SELECT p.name AS department, sum(o.value)::INT AS thefts
FROM observations o JOIN places p USING (place_type, place_id)
WHERE o.indicator = 'theft' AND o.place_type = 'department' AND o.period LIKE '2025%'
GROUP BY 1 ORDER BY 2 DESC LIMIT 3;
-- Montevideo 54095 · Canelones 11442 · Maldonado 6844
```

[All 16 tools →](docs/mcp.md)

## Run it locally

You need Node.js 22. No API keys.

```sh
git clone https://github.com/ntgussoni/atlas-uruguay.git
cd atlas-uruguay
npm ci
npm run data:pull   # about 210 MB, the edition that the site is showing
npm run dev
```

Open http://localhost:3000. Two things need [more setup](docs/deploy.md): the national parcels, which live in the storage bucket, and the live buses of Montevideo, which need free credentials from the Intendencia.

```sh
npm run typecheck
npm test
npm run build
```

## How it works

```mermaid
flowchart LR
  A["Official sources<br/>ministries, intendencias,<br/>INE, OSE, UTE…"] -->|every Sunday| B["Pipelines<br/>Python"]
  B --> C{"Checks"}
  C -->|pass| D[("Edition in R2<br/>map files + DuckDB")]
  C -->|fail| E["Last good version stays"]
  D --> F["Map<br/>Next.js + MapLibre"]
  D --> G["MCP server<br/>16 tools + SQL"]
```

The original files are kept, so any number can be traced back to its source. The database and the map files are published together, so the map and the AI read the same data.

| Folder | What is there |
| --- | --- |
| [`src/`](src) | The site and the MCP server: Next.js, React, Tailwind and MapLibre |
| [`pipelines/`](pipelines) | The national sources, their checks and the DuckDB database |
| [`scripts/`](scripts) | The Montevideo datasets, and the weekly refresh |
| [`docs/`](docs) | The details of everything above |

## Read more

- [Maps and measures](docs/maps.md): what each map shows, its formula and its limits
- [Data](docs/data.md): sources, weekly refresh, storage and reuse terms
- [Pipelines](pipelines/README.md): commands, tables, and how to add a source
- [MCP](docs/mcp.md): tools, identifiers and examples
- [Buses and chargers](docs/transport.md): timetables, live positions and the installable app
- [Atlas Acción](docs/action.md): repeated complaints and how they are followed
- [Deploy](docs/deploy.md): put your own copy online

## Read the numbers with care

- Reports are not the same as events. They depend on who reports, who visits and who lives in each place. Atlas is not a safety score.
- Walking times are estimates along the streets, at 80 meters per minute.
- Cadastral values are fiscal assessments, not market prices.
- Domestic violence is never shown by precinct, and homicides on the national map are only shown by department.

**Not in the weekly refresh:** the live state of the chargers, which comes from an undocumented UTE service that can change or close, and the 2011 and 2023 census tables by Montevideo neighborhood, which are [imported by hand](docs/data.md#population-denominators) when INE revises them.

## Contribute

Found a wrong number, or know a source that should be here? [Open an issue](https://github.com/ntgussoni/atlas-uruguay/issues). To add a dataset yourself, start with [Adding a source](pipelines/README.md#adding-a-source).

## License

The code is [MIT](LICENSE). The data belongs to its publishers and keeps its own terms, listed for each source in [Fuentes](https://atlas-uruguay.vercel.app/fuentes). The base map is [OpenFreeMap](https://openfreemap.org/), with data from [OpenStreetMap](https://www.openstreetmap.org/copyright). Other components are in [THIRD_PARTY.md](THIRD_PARTY.md).
