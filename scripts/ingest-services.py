"""Publish official education, care, emergency and charging locations in Montevideo."""

import argparse
import csv
import hashlib
import io
import json
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from urllib.parse import urlencode, urlparse

from ingest import CACHE, PUBLIC, download

DAG = "Licencia de Datos Abiertos de Uruguay"
CAIF = "https://sit.mvot.gub.uy/arcgis/rest/services/07_EXTERNO/INFRAESTRUCTURA/MapServer/2"
MIEM = "https://www.gub.uy/ministerio-industria-energia-mineria/politicas-y-gestion/precios-red-carga"
# Ruta Eléctrica, embedded under "Red de carga pública: UTE" on the MIEM page.
CHARGERS = "https://www.google.com/maps/d/kml?mid=1KFRobnOPGp6_IjpEWCijy-e1BGs-pzth&forcekml=1"
# Resource IDs are pinned to location inventories, never to enrollment/individual data.
SOURCES = (
    ("schools", "Escuelas y jardines públicos", "Educación", "ANEP · DGEIP", "anep-centros-y-oferta-educativa-de-dgeip", "8add800b-48d5-474c-a53e-52406cccf698", "csv", "#94612c", 300),
    ("high-schools", "Liceos públicos", "Educación", "ANEP · DGES", "anep-centros-y-oferta-educativa-de-dges", "ef027c06-3554-450a-8db8-da4a103cac01", "csv", "#7b654a", 60),
    ("utu", "UTU · sedes y anexos", "Educación", "ANEP · DGETP", "anep-centros-y-oferta-educativa-de-dgetp", "f7db39f1-6961-4812-94bd-224f3c8b000d", "csv", "#82618e", 60),
    ("teacher-training", "Formación docente", "Educación", "ANEP · CFE", "anep-centros-y-oferta-educativa-del-cfe", "51c8c1e3-2208-457b-9b00-2ac96a63b934", "csv", "#666a95", 3),
    ("fire-stations", "Destacamentos de bomberos", "Seguridad", "Ministerio del Interior · DNB", "tic-ministerio-del-interior-destacamentos-d-n-b", "64db651d-32c3-4ea5-9516-8d14b9b0fb9a", "kml", "#ba593b", 7),
    ("police-stations", "Comisarías", "Seguridad", "Ministerio del Interior", "tic-ministerio-del-interior-comisarias-uruguay", "719964a7-70a7-4299-84a3-c64815641f1b", "kml", "#456d9a", 20),
    ("domestic-violence-units", "Comisarías de violencia doméstica y género", "Seguridad", "Ministerio del Interior", "tic-ministerio-del-interior-uevdg", "a0e573f3-da75-4693-a822-73095c5e7dfe", "kml", "#8f5b88", 3),
)


def write(path, data):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temp.replace(path)


def clean(value):
    return " ".join(str(value or "").split())


def point(ident, x, y, title, kind, color, address=""):
    if not ident or not title or not (-57 < x < -55 and -36 < y < -34):
        raise ValueError(f"Identidad o coordenadas inesperadas: {ident}")
    return {"type": "Feature", "id": ident,
            "geometry": {"type": "Point", "coordinates": [round(x, 6), round(y, 6)]},
            "properties": {"assetId": ident, "title": title, "kind": kind, "color": color,
                           "detail": " · ".join(filter(None, [kind, address]))}}


def school_rows(body, ident, color):
    rows = []
    for fields in csv.DictReader(io.StringIO(body.decode("utf-8-sig"))):
        if clean(fields["depto"]).upper() != "MONTEVIDEO":
            continue
        key = clean(fields["ruee"])
        kind = {"schools": "Inicial y primaria", "high-schools": "Secundaria",
                "teacher-training": "Formación docente", "utu": "Técnico profesional"}[ident]
        title = clean(fields["nom_centro"])
        if ident == "utu":
            # One RUEE may have several physical annexes. Preserve each inventory row.
            key += "-" + clean(fields["cod_reparticion"])
            title = clean(fields["nom_reparticion"])
            kind = clean(fields["tipo_reparticion"]).capitalize()
        rows.append(point(key, float(fields["long"]), float(fields["lat"]), title, kind, color,
                          clean(fields["calle"]) + " " + clean(fields["no_puerta"])))
    return rows


def emergency_rows(body, ident, color):
    ns = {"k": "http://www.opengis.net/kml/2.2"}
    rows = []
    for feature in ET.fromstring(body).findall(".//k:Placemark", ns):
        fields = {e.attrib["name"]: clean(e.text) for e in feature.findall(".//k:SimpleData", ns)}
        department = fields.get("DEPARTAMEN", fields.get("DEPTO", fields.get("DPTO", "")))
        if department not in ("MONTEVIDEO", "JEFATURA DE POLICIA DE MONTEVIDEO"):
            continue
        coords = feature.find(".//k:Point/k:coordinates", ns)
        if coords is None or not coords.text or len(coords.text.split()) != 1:
            raise ValueError("El inventario requiere un punto por establecimiento")
        x, y = map(float, coords.text.strip().split(",")[:2])
        if ident == "fire-stations":
            key, title, kind = fields["id"], fields["NOMBRE"], "Destacamento de bomberos"
        elif ident == "police-stations":
            key, title, kind = fields["OBJECTID"], "Comisaría " + fields["SECCIONAL"], "Comisaría"
        else:
            key, title, kind = fields["Id"], fields["UEVDG"], "Violencia doméstica y género"
        rows.append(point(key, x, y, title, kind, color, fields.get("DIRECCION", "")))
    return rows


def catalog_inventory(spec, offline):
    ident, label, group, publisher, slug, resource_id, fmt, color, minimum = spec
    path = download(f"https://catalogodatos.gub.uy/api/3/action/package_show?id={slug}",
                    f"services-{ident}-catalog.json", offline)
    data = json.loads(path.read_bytes())["result"]
    if (data["name"] != slug or data["license_id"] != "odc-uy" or data["private"] is not False
            or data["state"] != "active" or data["organization"]["name"] != ("anep" if fmt == "csv" else "tic-ministerio-del-interior")):
        raise ValueError(f"Fuente pública o licencia inesperada en {ident}")
    resource, = [r for r in data["resources"] if r["id"] == resource_id and r["state"] == "active"]
    url = urlparse(resource["url"])
    if (url.scheme != "https" or url.netloc != "catalogodatos.gub.uy"
            or not url.path.startswith(f"/dataset/{data['id']}/resource/{resource_id}/download/")
            or resource["format"].lower() != fmt):
        raise ValueError(f"Recurso oficial inesperado en {ident}")
    stamp = resource["last_modified"]
    datetime.fromisoformat(stamp)
    key = hashlib.sha256((resource["url"] + stamp).encode()).hexdigest()[:16]
    raw = download(resource["url"], f"services-{ident}-{key}.{fmt}", offline).read_bytes()
    rows = (school_rows if fmt == "csv" else emergency_rows)(raw, ident, color)
    description = ("Sedes y anexos de educación técnico profesional; un centro puede tener varios locales."
                   if ident == "utu" else f"Inventario oficial de {label.lower()} del departamento de Montevideo.")
    return rows, minimum, {"id": ident, "label": label, "group": group, "publisher": publisher,
        "description": description, "sourceUrl": f"https://catalogodatos.gub.uy/dataset/{slug}",
        "resourceUrl": resource["url"], "observedAt": stamp[:10], "license": DAG,
        "reuseTerms": DAG, "sha256": hashlib.sha256(raw).hexdigest(),
        "fetchedAt": datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat(), "color": color}


def caif_rows(data):
    rows, dates = [], set()
    if data.get("exceededTransferLimit") or len(data["features"]) >= 2000:
        raise ValueError("Inventario CAIF truncado; requiere paginación")
    for feature in data["features"]:
        fields = feature["properties"]
        if clean(fields["DEPARTAMEN"]).upper() != "MONTEVIDEO":
            continue
        if not feature.get("geometry") or feature["geometry"]["type"] != "Point":
            raise ValueError("CAIF requiere coordenadas puntuales")
        dates.add(datetime.strptime(fields["FECHAACTUA"], "%d-%m-%Y").date().isoformat())
        x, y = feature["geometry"]["coordinates"][:2]
        rows.append(point(str(fields["OBJECTID"]), x, y, clean(fields["NOMBRE"]), "Centro CAIF", "#ac7048",
                          " ".join(filter(None, [clean(fields["CALLE"]), clean(fields["NRO"])]))))
    if len(dates) != 1:
        raise ValueError("Las fechas de CAIF requieren una cobertura explícita")
    return rows, dates.pop()


def caif_inventory(offline):
    count_url = CAIF + "/query?" + urlencode({"where": "1=1", "returnCountOnly": "true", "f": "json"})
    expected = json.loads(download(count_url, "services-caif-count.json", offline).read_bytes())["count"]
    url = CAIF + "/query?" + urlencode({"where": "1=1", "outFields": "OBJECTID,NOMBRE,DEPARTAMEN,CALLE,NRO,FECHAACTUA",
                                      "outSR": "4326", "f": "geojson"})
    path = download(url, "services-caif.geojson", offline)
    raw = path.read_bytes()
    data = json.loads(raw)
    if len(data["features"]) != expected:
        raise ValueError("El servicio CAIF devolvió un inventario incompleto")
    rows, date = caif_rows(data)
    return rows, 100, {"id": "caif", "label": "Centros CAIF", "group": "Cuidados", "publisher": "SIG MIDES · MVOT",
        "description": "Centros de Atención a la Infancia y la Familia en Montevideo. Inventario SIG MIDES publicado por el MVOT.",
        "sourceUrl": CAIF, "resourceUrl": url, "observedAt": date, "license": None,
        "reuseTerms": "Servicio geográfico de acceso público; el servicio no especifica una licencia de reutilización. Atribución: SIG MIDES · MVOT.",
        "sha256": hashlib.sha256(raw).hexdigest(),
        "fetchedAt": datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat(), "color": "#ac7048"}


def charger_rows(body, color):
    ns = {"k": "http://www.opengis.net/kml/2.2"}
    rows = []
    for place in ET.fromstring(body).findall(".//k:Placemark", ns):
        # The KML also includes driving routes between stations.
        if place.find("k:LineString", ns) is not None:
            continue
        fields = {e.attrib["name"]: e.findtext("k:value", "", ns).strip()
                  for e in place.findall("k:ExtendedData/k:Data", ns)}
        if not fields.get("Departamento"):
            raise ValueError("Punto de carga sin departamento")
        if fields["Departamento"].upper() != "MONTEVIDEO":
            continue
        coords = place.findall("k:Point/k:coordinates", ns)
        if len(coords) != 1 or len((coords[0].text or "").split()) != 1:
            raise ValueError("Se requiere una ubicación por punto de carga")
        x, y = map(float, coords[0].text.strip().split(",")[:2])
        title = clean(place.findtext("k:name", "", ns))
        access = fields["Uso exclusivo para taxis"]
        if access == "Publico":
            access = "Público"
        if access not in ("Público", "Uso exclusivo para taxis"):
            raise ValueError(f"Acceso desconocido en {title}")
        address, power = clean(fields["Direccion"]), clean(fields["Potencia"])
        connectors = [clean(line) for line in fields["Tipo"].splitlines() if line.strip()]
        if not address or not power or not connectors:
            raise ValueError(f"Ficha de carga incompleta en {title}")
        # No source ID. Technical revisions should not change a site's identity.
        ident = "ute-" + hashlib.sha256(f"{title}|{x}|{y}".encode()).hexdigest()[:16]
        row = point(ident, x, y, title, access, color, address)
        props = row["properties"]
        props.update(address=address, power=power, connectors=connectors, cable=fields["Tiene Cable"])
        props["detail"] = " · ".join([access, address, *connectors])
        rows.append(row)
    return rows


def charger_inventory(offline):
    path = download(CHARGERS, "services-ev-chargers.kml", offline)
    raw = path.read_bytes()
    fetched = datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat()
    color = "#097866"
    return charger_rows(raw, color), 10, {
        "id": "ev-chargers", "label": "Cargadores eléctricos · UTE", "group": "Transporte",
        "publisher": "MIEM · UTE", "sourceUrl": MIEM, "resourceUrl": CHARGERS,
        "description": "Ubicaciones de la Ruta Eléctrica de UTE en Montevideo que muestra el MIEM. "
                       "Incluye dirección, acceso, conectores y potencia en kW. La fecha indica cuándo se consultó "
                       "el mapa. La cobertura es parcial y no se informa disponibilidad en tiempo real.",
        "license": None, "reuseTerms": "Mapa público de UTE difundido por el MIEM. El archivo no indica "
                                      "una licencia de reutilización. Consultá las condiciones de la fuente.",
        "fetchedAt": fetched, "observedAt": fetched[:10], "color": color,
        "sha256": hashlib.sha256(raw).hexdigest(),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="Rebuild the same snapshots from cached public downloads")
    args = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    # Validate every upstream before replacing any published inventory.
    inventories = [catalog_inventory(spec, args.offline) for spec in SOURCES]
    inventories.extend([caif_inventory(args.offline), charger_inventory(args.offline)])
    for rows, minimum, metadata in inventories:
        if len(rows) < minimum or len({f["id"] for f in rows}) != len(rows):
            raise ValueError(f"Cobertura o identificadores inesperados en {metadata['id']}")
    atlas = json.loads((PUBLIC / "atlas.json").read_bytes())
    for rows, _, metadata in inventories:
        ident = metadata["id"]
        rows.sort(key=lambda f: f["id"])
        write(PUBLIC / f"{ident}.geojson", {"type": "FeatureCollection", **metadata, "features": rows})
        overlay = {**metadata, "url": f"/data/{ident}.geojson", "count": len(rows)}
        atlas["overlays"] = [item for item in atlas["overlays"] if item["id"] != ident] + [overlay]
        print(f"{metadata['label']}: {len(rows)} puntos · {metadata['observedAt']}")
    write(PUBLIC / "atlas.json", atlas)


if __name__ == "__main__":
    main()
