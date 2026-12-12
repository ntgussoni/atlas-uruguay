"""Publish Catastro's fiscal values for verified, common-property urban parcels."""
import argparse
import csv
import io
import json
import re
from collections import defaultdict
from urllib.parse import urlparse
from zipfile import ZipFile

from ingest import CACHE, PUBLIC, download

DATASET = "direccion-nacional-de-catastro-padrones-urbanos-y-rurales"
DATASET_ID = "a0ff3085-b886-454b-8e8b-88f59bd980cc"
CATALOG = f"https://catalogodatos.gub.uy/dataset/{DATASET}"
API = f"https://catalogodatos.gub.uy/api/3/action/package_show?id={DATASET_ID}"
OUTPUT = PUBLIC / "avaluos"


def load_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def latest_release(offline):
    dataset = load_json(download(API, "dnc-valuations-catalog.json", offline))["result"]
    if (
        dataset["id"] != DATASET_ID
        or dataset["organization"]["name"] != "direccion-nacional-de-catastro"
        or dataset["state"] != "active"
        or dataset["private"] is not False
        or dataset["license_id"] != "odc-uy"
    ):
        raise ValueError("El conjunto de Catastro debe estar activo y publicado con la Licencia de Datos Abiertos de Uruguay")
    releases = []
    for resource in dataset["resources"]:
        url = urlparse(resource["url"])
        resource_id = resource["id"]
        path_prefix = f"/dataset/{DATASET_ID}/resource/{resource_id}/download/"
        if (
            resource["state"] != "active"
            or url.scheme != "https"
            or url.netloc != "catalogodatos.gub.uy"
            or not url.path.startswith(path_prefix)
        ):
            continue
        filename = url.path.removeprefix(path_prefix)
        if match := re.fullmatch(r"datosabiertosdnc(\d{4}-\d{2})\.zip", filename, re.I):
            releases.append((match[1], resource["url"], resource_id))
    if not releases:
        raise ValueError("El catálogo no informó archivos mensuales de Catastro")
    return max(releases)


def rows(archive, name):
    matching = [path for path in archive.namelist() if path.rsplit("/", 1)[-1].casefold() == name.casefold()]
    if len(matching) != 1:
        raise ValueError(f"El archivo de Catastro debe incluir {name}")
    with archive.open(matching[0]) as stream:
        yield from csv.reader(io.TextIOWrapper(stream, encoding="latin-1", newline=""))


def read_valuations(path):
    with ZipFile(path) as archive:
        department, = [code for code, name in rows(archive, "Departamentos.csv") if name.strip() == "MONTEVIDEO"]
        locality, = [code for dept, code, name in rows(archive, "Localidades.csv") if dept == department and name.strip() == "MONTEVIDEO"]
        rural = {row[1].strip() for row in rows(archive, "Padrones Rurales.csv") if row and row[0] == department}
        values, ambiguous = {}, set()
        for row in rows(archive, "Padrones Urbanos.csv"):
            if not row:
                continue
            if len(row) != 15:
                raise ValueError("Cambió el esquema de padrones urbanos de Catastro")
            if row[:3] != ["CO", department, locality]:
                continue
            padron = row[3].strip()
            if not padron.isascii() or not padron.isdecimal():
                raise ValueError("Identificador catastral inesperado")
            if padron in values:
                ambiguous.add(padron)
                continue
            values[padron] = None
            if row[6] != "0" or padron in rural:
                continue
            try:
                area, land, improvements, total = (int(row[i]) for i in (7, 9, 10, 11))
            except ValueError:
                continue
            if area > 0 and land > 0 and improvements >= 0 and total >= land:
                values[padron] = (area, land, improvements, total)
    return {padron: value for padron, value in values.items() if value is not None and padron not in ambiguous}


def match_parcels(values, parcel_dir):
    manifest = load_json(parcel_dir / "manifest.json")
    shards = defaultdict(dict)
    eligible = 0
    for prefix in manifest["prefixes"]:
        lookup = load_json(parcel_dir / f"lookup-{prefix}.json")
        for padron, (_, details) in lookup.items():
            if details is None or details[2] != 0:
                continue
            eligible += 1
            official_area = details[1]
            entry = values.get(padron)
            if entry is not None and official_area is not None and abs(official_area - entry[0]) <= 1:
                shards[prefix][padron] = entry[1:]
    return shards, eligible


def write_json(path, data):
    temporary = path.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="Use the cached public files")
    args = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    period, url, resource_id = latest_release(args.offline)
    archive = download(url, f"dnc-valuations-{period}.zip", args.offline, use_ranges=True)
    shards, eligible = match_parcels(read_valuations(archive), PUBLIC / "padrones")
    matched = sum(map(len, shards.values()))
    if not matched or matched < eligible * 0.75:
        raise ValueError(f"Cobertura inesperada en los avalúos: {matched} de {eligible}")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    manifest_path = OUTPUT / "manifest.json"
    if manifest_path.exists():
        previous = load_json(manifest_path)
        if period < previous["period"] or matched < previous["count"] * 0.95:
            raise ValueError("Retrocedió la cobertura del avalúo de Catastro")
    for prefix, values in sorted(shards.items()):
        write_json(OUTPUT / f"padron-{prefix}.json", {"period": period, "values": values})
    write_json(manifest_path, {
        "period": period, "count": matched, "eligible": eligible,
        "prefixes": sorted(shards), "lookupBase": "/data/avaluos/padron-",
        "sourceUrl": f"{CATALOG}/resource/{resource_id}", "attribution": "Dirección Nacional de Catastro",
    })
    for old in OUTPUT.glob("padron-*.json"):
        if old.stem.removeprefix("padron-") not in shards:
            old.unlink()
    print(f"Avalúos de Catastro {period}: {matched} de {eligible} padrones comunes")


if __name__ == "__main__":
    main()
