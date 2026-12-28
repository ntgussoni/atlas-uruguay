"""Locate the parcels that the Intendencia lists in its Plan Veredas.

The list is a PDF with parcel numbers only. Their outlines come from the official cadastre.
With --refresh it reads the plan page again and rebuilds only when the page or a list changed.
"""
import argparse
import hashlib
import html
import io
import json
import re
import subprocess
import unicodedata
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import unquote, urljoin

import originals

ROOT = Path(__file__).resolve().parents[1]
PAGE = "https://montevideo.gub.uy/plan-veredas"
WFS = "https://montevideo.gub.uy/app/geoserver/ows"
PARCELS = "mapstore-base:cb_v_mdg_parcelas_citim"
CURL = ["curl", "-fsSL", "--retry", "5", "--retry-all-errors", "--max-time", "180"]
FRONT_METRES = 20
# Words that the plan page and the street layer write differently.
STREET_WORDS = {"av", "avda", "bv", "bvar", "cno", "camino", "gral", "general"}


def fetch(url, *options):
    return subprocess.run([*CURL, *options, url], check=True, capture_output=True).stdout


def plain(markup):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", markup)).split())


def list_after(page, phrase):
    """Items of the first list that follows a phrase of the page."""
    match = re.search(re.escape(phrase) + r".*?<ul[^>]*>(.*?)</ul>", page, re.DOTALL)
    items = [plain(item) for item in re.findall(r"<li[^>]*>(.*?)</li>", match[1], re.DOTALL)] if match else []
    names = [re.sub(r"\s*\(.*?\)", "", name).strip(" .") for item in items for name in item.split(",")]
    if not any(names):
        raise ValueError(f"La página del Plan Veredas ya no tiene la lista «{phrase}»")
    return [name for name in names if name]


def read_page(page):
    links = sorted({urljoin(PAGE, html.unescape(link)) for link in re.findall(r'href="([^"]+\.pdf)"', page) if "PADRON" in unquote(link).upper()})
    if not links:
        raise ValueError("La página del Plan Veredas ya no enlaza una lista de padrones")
    stages = [int(match[1]) if (match := re.search(r"ETAPA[ _-]*(\d+)", unquote(link), re.IGNORECASE)) else None for link in links]
    return {"listas": list(zip(stages, links)), "calles": list_after(page, "abarca estas calles"),
            "avenidas": list_after(page, "las siguientes avenidas")}


def parcel_numbers(text):
    """Unique parcel numbers in a list. Any other content means that the format changed."""
    # The header can come out after the numbers of its page.
    words = [word for word in text.split() if word.lower() not in ("padron", "padrón", "padrones")]
    if not words or not all(word.isdigit() for word in words):
        raise ValueError("Cambió el formato de la lista de padrones")
    return sorted(set(map(int, words)))


def street_key(name):
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    ascii_name = re.sub(r"\b(de (la|las|los|el)|del?)\b", " ", ascii_name)
    return tuple(word for word in re.findall(r"[a-z0-9]+", ascii_name) if word not in STREET_WORDS)


def build(root, plan, stages, parcels):
    import shapely
    from pyproj import Transformer
    from shapely.geometry import shape
    from shapely.strtree import STRtree

    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32721", always_xy=True)

    def project(geometry):
        return shapely.transform(geometry, to_utm.transform, interleaved=False)

    areas = json.loads((root / "neighborhoods.geojson").read_bytes())["features"]
    area_shapes = [project(shape(f["geometry"])) for f in areas]
    streets = [(f["properties"]["name"], project(shape(f["geometry"])))
               for f in json.loads((root / "urban-streets.geojson").read_bytes())["features"] if f["properties"]["name"]]
    names = {}
    for name, _ in streets:
        names.setdefault(street_key(name), set()).add(name)
    if missing := [name for name in plan["calles"] + plan["avenidas"] if street_key(name) not in names]:
        raise ValueError("Calles del plan sin ubicar: " + ", ".join(missing))
    announced = [(name, shapely.union_all([line for street, line in streets if street_key(street) == street_key(name)])) for name in plan["calles"]]
    outlines = {}
    for feature in parcels:
        outlines.setdefault(int(feature["properties"]["padron"]), []).append(shape(feature["geometry"]))
    rows = []
    for padron in sorted(stages):
        properties = {"padron": str(padron), "etapa": stages[padron], "calle": None, "barrio": None}
        geometry = None
        if padron in outlines:
            outline = shapely.union_all(outlines[padron])
            metric = project(outline)
            street, distance = min(((name, line.distance(metric)) for name, line in announced), key=lambda pair: pair[1])
            properties["calle"] = street if distance <= FRONT_METRES else None
            area = STRtree(area_shapes).query_nearest(metric.representative_point(), all_matches=False)[0]
            properties["barrio"] = areas[int(area)]["properties"]["name"]
            geometry = json.loads(shapely.to_geojson(shapely.set_precision(outline, 1e-6)))
        rows.append({"type": "Feature", "geometry": geometry, "properties": properties})
    if sum(row["geometry"] is None for row in rows) > len(rows) * 0.05:
        raise ValueError("El catastro no devolvió los padrones del Plan Veredas")
    avenues = [{"nombre": name, "calles": sorted(names[street_key(name)])} for name in plan["avenidas"]]
    return {"type": "FeatureCollection", "calles": plan["calles"], "avenidas": avenues, "metrosFrente": FRONT_METRES, "features": rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT / "public/data")
    parser.add_argument("--refresh", action="store_true", help="Rebuild only when the plan page or a list changed")
    args = parser.parse_args()
    target = args.data / "plan-veredas.geojson"
    previous = json.loads(target.read_bytes()) if target.exists() else None
    plan = read_page(fetch(PAGE).decode())
    files = [(stage, url, fetch(url)) for stage, url in plan["listas"]]
    digest = hashlib.sha256(json.dumps([plan, [hashlib.sha256(body).hexdigest() for *_, body in files]], ensure_ascii=False).encode()).hexdigest()
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    if args.refresh and previous and previous["sha256"] == digest:
        data = {**previous, "checkedAt": now}
        print("Plan Veredas: sin cambios en las listas")
    else:
        from pypdf import PdfReader

        stages, lists = {}, []
        for stage, url, body in files:
            originals.keep_bytes(url, "plan-veredas.pdf", body)
            numbers = parcel_numbers("\n".join(page.extract_text() for page in PdfReader(io.BytesIO(body)).pages))
            modified = re.findall(r"(?im)^last-modified:\s*(.+?)\s*$", fetch(url, "--head").decode())
            lists.append({"etapa": stage, "url": url, "padrones": len(numbers),
                          "publicado": parsedate_to_datetime(modified[-1]).date().isoformat() if modified else None})
            for number in numbers:
                stages.setdefault(number, stage)
        if previous and len(stages) < len(previous["features"]) * 0.5:
            raise ValueError("Caída inesperada en la cantidad de padrones del Plan Veredas")
        query = json.loads(fetch(WFS, "--data-urlencode", "service=WFS", "--data-urlencode", "version=2.0.0", "--data-urlencode", "request=GetFeature",
                                 "--data-urlencode", "typeNames=" + PARCELS, "--data-urlencode", "outputFormat=application/json",
                                 "--data-urlencode", "srsName=EPSG:4326",
                                 "--data-urlencode", "cql_filter=padron IN (" + ",".join(map(str, sorted(stages))) + ")"))
        if len(query["features"]) != query["numberMatched"]:
            raise ValueError("El catastro devolvió una respuesta incompleta")
        data = {**build(args.data, plan, stages, query["features"]), "generatedAt": now, "checkedAt": now,
                "resourceUrl": PAGE, "sha256": digest, "listas": lists}
        print(json.dumps({"padrones": len(data["features"]), "listas": lists}, ensure_ascii=False))
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(target)


if __name__ == "__main__":
    main()
