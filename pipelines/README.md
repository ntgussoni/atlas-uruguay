# Data pipelines

Each public source has one catalog file in `sources/`. A run looks for new files, saves every original, turns it into checked Parquet tables and joins them in one DuckDB file. Git holds the code and the catalog, never the data.

Every Sunday [one workflow](../.github/workflows/data-pipelines.yml) updates the database, builds the files of the map from it and from the Montevideo builders in `scripts/`, checks them, and publishes both together as an *edition*.

## Commands

From this folder, with Python 3.12 or newer:

```sh
pip install -r requirements.txt
python -m atlas_data validate               # check the catalog
python -m atlas_data run                    # every source
python -m atlas_data run crime-reports      # one source and the ones it needs
python -m atlas_data run --offline --force  # rebuild from the saved originals
python -m atlas_data site                   # files of the national map, from the latest release
python -m atlas_data parcels                # map tiles and search files of every parcel
python -m atlas_data pull                   # bring the published site files to public/data
python -m atlas_data publish                # publish public/data and the database as the current edition
python -m atlas_data announce               # tell the site that there is a new edition
python -m atlas_data status                 # state of every source
python -m atlas_data compare                # crime and complaints against the live site
python -m unittest discover -s tests
```

RAR files need `bsdtar` (package `libarchive-tools` on Debian and Ubuntu).

On a Mac, some government servers can fail with a certificate error. Use the certificate list that comes with Python's `certifi` package. Certificates are still checked:

```sh
export SSL_CERT_FILE="$(python -m certifi)"
```

## Where the data goes

By default everything goes to `.data-store/` in the repository, which Git ignores. To use Cloudflare R2 or another S3-compatible service, set `ATLAS_BUCKET`, `ATLAS_BUCKET_ENDPOINT`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`.

| Folder | Content |
| --- | --- |
| `raw/<source>/` | Originals, named after their content |
| `tables/<source>/<table>/` | One Parquet file for each version |
| `versions/<source>/` | The originals and tables of each version |
| `state/<source>.json` | The last good version, the last check and the last error |
| `releases/<date>-<version>/` | The DuckDB file of each release |
| `latest.json` | The current release |
| `raw/site/` | Originals of the Montevideo builders in `scripts/`, saved when they are downloaded |
| `site/files/` | Files of the map, named after their content |
| `site/databases/<edition>.duckdb` | The release plus the `mapa_*` tables |
| `site/editions/<edition>.json` | The files and the database of each edition |
| `site/latest.json` | The current edition |
| `satelite/<map>/<from>_<to>.pmtiles` | Our copy of the [satellite images](../docs/data.md#satellite-images) |
| `satelite/indice.json` | The size, hash and date of each copy |

## What is in the database

| Table | Content |
| --- | --- |
| `sources`, `source_files`, `source_tables` | The catalog: publisher, limits, state, date and hash of every file, and columns of every table |
| `places` | Departments, precincts, neighborhoods, localities, weather stations and other areas |
| `features` | Points, lines and polygons, each with its department, precinct, neighborhood, municipality and census segment |
| `indicators`, `observations` | Totals by place and period |
| `<source>_<table>` | Detailed tables that belong to one source |

Department codes are `MO`, `CA`, `MA` and so on. Precincts are `MO-04`. Geometries are WKB in longitude and latitude. In `observations`, a missing row in a table of reports means zero reports.

## The national map

`python -m atlas_data site` reads the latest release and writes `public/data/pais`: outlines, totals by department, precinct, neighborhood, locality and census zone, and one file for each kind of place. `scripts/refresh.py` runs it every week, so the map follows the last release that passed its checks. Choose what appears in the lists at the top of `atlas_data/site.py`.

- Precinct residents are the sum of the census segments that have most of their area in the precinct. `calidad` in `mapa.json` says how many people live in segments that cross a limit.
- Domestic violence is never shown by precinct, and homicides are only shown by department.
- `walking.py` measures the walk from each address to the nearest place of each kind. Each area shows the median of its residents.
- The hour of a report is shown only for offenses where at least 90% of the reports have one. Most thefts do not.
- The areas of the agricultural census come in `areas-agro.geojson`, and the planted forests in `montes.json` and `montes.pmtiles` (`stands.py`). A release without those sources leaves them out.
- `python -m atlas_data parcels` needs `cadastre-map` and `cadastre`. It takes about two minutes and stops if more than 5% of the parcels are missing. With a bucket, it uploads them to `catastro/<edition>` and ends at once if that edition is already there.
- If a layer loses more than 35% of its places, or a series ends earlier than before, the published files stay and the command ends in error.

After running it, run `python scripts/build-explorer.py --catalog-only` from the repository to update the source catalog.

## Editions

`publish` takes the latest release, adds one table for each dataset of the map (`mapa_*`, in `atlas_data/tables.py`), uploads the files that changed and moves `site/latest.json` last. An edition is not published if a needed file is missing, if it has fewer than 90% of the previous files, or if the national map comes from another release.

To go back, copy an earlier `site/editions/<edition>.json` over `site/latest.json`.

## When something goes wrong

- A source that fails, loses columns, drops more than 10% of its rows or ends earlier than before keeps its last good version. The others continue and the run ends in error.
- After reviewing a real drop, accept it with `python -m atlas_data run <source> --accept-drop`. The map has its own check: set `ATLAS_ACCEPTED_DROPS` to the same names when building its files. The workflow does both with **Aceptar menos filas**.
- A release is published only when no place, feature or observation is repeated and every observation has a known place and indicator.

## Privacy

Columns are chosen one by one, so names, telephones and emails are not copied. A column whose name looks personal stops the build. Domestic violence, sexual offenses, homicides and road deaths are published only as totals. The database of an edition answers public queries, so `protect` in `editions.py` removes the coordinates of reports about people who sleep in the street. The originals can hold personal data, so the bucket must stay private.

## Very large files

A month of bus trips has about 25 million rows. Those files have a `reduce` rule: the run downloads one, writes its totals and deletes it. Only the totals are kept, with the hash and size of the original. Raise the number after `@` to download and summarize every month again. The first run summarizes 24 months, so it can take more than an hour. Later runs only add the new month.

## Records without coordinates

Some sources only have addresses. `transform: places:geocoded` looks for the street and number in the official address map, inside the same department and town. The number can differ by 40 at most. Anything else stays without a point, and the run reports how many.

## Adding a source

1. Create `sources/<id>.yaml`. Copy one with the same kind of data.
2. For points, lines or areas, map the columns with `transform: places`. For anything else, add a function in `atlas_data/transforms/` that returns its tables.
3. Declare the checks of every table: minimum rows, unique keys and required columns.
4. Run it, look at the counts it reports, and run the tests.

A dashboard without a download uses `fetch: {type: link}`. It appears in the catalog and is never downloaded.

New files are found by matching names in the source catalog. Do not write a year or a file address unless the source has no catalog.

When the files are only linked from an official page, use `fetch: {type: page}`: each file has its `page` and a `link` pattern for its address, and `newest: true` takes the last one when the page also keeps earlier editions. The server's version mark avoids downloading a file that did not change.
