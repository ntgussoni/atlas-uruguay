"""Join official 2011 and 2023 INE neighborhood tables to the Atlas geography."""
import argparse
import json
import re
import unicodedata
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile

import xlrd

ROOT = Path(__file__).resolve().parents[1]
INE_2011 = "https://www.gub.uy/instituto-nacional-estadistica/datos-y-estadisticas/estadisticas/censo-2011"
INE_2023 = "https://www.gub.uy/instituto-nacional-estadistica/politicas-y-gestion/tabulados-hogares-poblacion-censo-2023"
ARCHIVE_2011 = "https://www5.ine.gub.uy/documents/Demograf%C3%ADayEESS/SERIES%20Y%20OTROS/CENSO2011/Montevideo/Montevideo.rar"
TABLE_2023 = "https://www5.ine.gub.uy/documents/CENSO%202023/Tabulados/Personas/Cuadro_15_CAR_2023.xlsx"
METHODOLOGY = "https://www5.ine.gub.uy/documents/CENSO%202023/Documento_para_uso_de_Microdatos_Censales_13-05-2026.pdf#page=14"
NAME_ALIASES = {
    "CASTRO P CASTELLANOS": "CASTRO CASTELLANOS",
    "LA FIGURITA": "FIGURITA",
    "MERCADO MODELO BOLIVAR": "MERCADO MODELO Y BOLIVAR",
    "PQUE BATLLE V DOLORES": "PQUE BATLLE VILLA DOLORES",
    "PTA RIELES BELLA ITALIA": "PUNTA RIELES BELLA ITALIA",
    "TRES OMBUES VICTORIA": "TRES OMBUES PBLO VICTORIA",
    "VILLA GARCIA MANGA RUR": "VILLA GARCIA MANGA RURAL",
}


def normalized(value):
    folded = unicodedata.normalize("NFKD", value.upper())
    ascii_name = "".join(c for c in folded if not unicodedata.combining(c))
    return re.sub(r"[^A-Z0-9]+", " ", ascii_name).strip()


def table_2011(path):
    sheet = xlrd.open_workbook(path).sheet_by_name("INE")
    rows = (sheet.row_values(i) for i in range(8, 70))
    return {str(int(row[1])): int(row[2]) for row in rows}


def table_2023(path, codes):
    ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with ZipFile(path) as book:
        strings = [
            "".join(node.text or "" for node in item.findall(".//s:t", ns))
            for item in ElementTree.fromstring(book.read("xl/sharedStrings.xml")).findall("s:si", ns)
        ]
        rows = ElementTree.fromstring(book.read("xl/worksheets/sheet1.xml")).findall(".//s:row", ns)
    results = {}
    for row in rows:
        index = int(row.attrib["r"])
        if not 7 <= index <= 68:
            continue
        cells = {cell.attrib["r"]: cell.findtext("s:v", namespaces=ns) for cell in row}
        name = normalized(strings[int(cells[f"A{index}"])])
        code = codes[NAME_ALIASES.get(name, name)]
        if code in results:
            raise ValueError(f"Duplicate census neighborhood: {name}")
        results[code] = int(cells[f"B{index}"])
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("xls_2011", type=Path, help="P_6_MVD_BARRIOS.xls from the INE Montevideo RAR")
    parser.add_argument("xlsx_2023", type=Path, help="Cuadro_15_CAR_2023.xlsx from INE")
    args = parser.parse_args()
    features = json.loads((ROOT / "public/data/neighborhoods.geojson").read_text())["features"]
    codes = {normalized(f["properties"]["name"]): f["properties"]["id"] for f in features}
    snapshots = [table_2011(args.xls_2011), table_2023(args.xlsx_2023, codes)]
    for snapshot, total in zip(snapshots, (1318755, 1301362)):
        if len(snapshot) != 62 or set(snapshot) != set(codes.values()) or sum(snapshot.values()) != total:
            raise ValueError("Census coverage or totals differ from the verified INE tables")
    output = {
        "sources": [
            {"year": 2011, "url": INE_2011, "downloadUrl": ARCHIVE_2011, "table": "P 6 MVD BARRIOS"},
            {"year": 2023, "url": INE_2023, "downloadUrl": TABLE_2023, "table": "Cuadro 15 (datos ponderados)"},
        ],
        "methodologyUrl": METHODOLOGY,
        "byYear": {str(year): counts for year, counts in zip((2011, 2023), snapshots)},
    }
    (ROOT / "public/data/population.json").write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n")
    print("62 barrios · 2011: 1,318,755 · 2023: 1,301,362")


if __name__ == "__main__":
    main()
