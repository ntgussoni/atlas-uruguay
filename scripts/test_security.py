"""Check the Seguridad snapshots against the Atlas time series and boundaries."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

from shapely import coverage_is_valid, union_all
from shapely.geometry import Point, box, mapping, shape

spec = importlib.util.spec_from_file_location("security", Path(__file__).with_name("build-security.py"))
security = importlib.util.module_from_spec(spec)
spec.loader.exec_module(security)


def read(name):
    return json.loads((security.ROOT / name).read_bytes())


class SecurityChecks(unittest.TestCase):
    def test_night_hours(self):
        self.assertEqual([h for h in range(24) if security.is_night(str(h))], [0, 1, 2, 3, 4, 22, 23])
        self.assertTrue(security.is_night("04"))
        for unknown in ("", "SIN DATO", "-1", "24"):
            self.assertFalse(security.is_night(unknown))

    def test_neighborhood_coverage(self):
        atlas = read("atlas.json")
        maps = read("security.json")["mapas"]
        ids = {f["properties"]["id"] for f in read("neighborhoods.geojson")["features"]}
        for key, indicator in {**security.INDICATORS, "alumbrado": "lighting"}.items():
            data = read("alumbrado.json") if key == "alumbrado" else maps[key]
            source = "sur" if key == "alumbrado" else "crime"
            months = next(s["periods"][-12:] for s in atlas["sources"] if s["id"] == source)
            self.assertEqual((data["desde"], data["hasta"]), (months[0], months[-1]))
            self.assertEqual({row["id"] for row in data["filas"]}, ids)
            self.assertEqual(len(data["filas"]), len(ids))
            for row in data["filas"]:
                counts = [atlas["values"][indicator][m].get(row["id"], 0) for m in months]
                if key == "alumbrado":
                    self.assertEqual(row["valor"], sum(counts))
                    self.assertEqual(row["mesesConReclamos"], sum(n > 0 for n in counts))
                else:
                    self.assertEqual(row["todo"], sum(counts))
                    self.assertTrue(0 <= row["noche"] <= row["todo"])

    def test_precinct_join(self):
        geo = read("seccionales.geojson")
        rows = read("security.json")["mapas"]["homicidios"]["filas"]
        self.assertEqual(len(rows), 25)
        self.assertEqual([row["id"] for row in rows], [f["properties"]["id"] for f in geo["features"]])
        for feature in geo["features"]:
            polygon = shape(feature["geometry"])
            self.assertTrue(polygon.is_valid)
            self.assertTrue(polygon.contains(Point(feature["properties"]["center"])))

    def test_homicide_privacy_and_jurisdiction(self):
        features = [{"properties": {"id": str(i), "name": str(i)}} for i in range(1, 5)]
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "sample.csv"
            path.write_text("FECHA,DEPARTAMENTO,JURISDICCION\n"
                            "02.01.2026,CANELONES,SECCIONAL 1\n"
                            "02.01.2025,MONTEVIDEO,SECCIONAL 1\n"
                            "02.01.2026,MONTEVIDEO,SECCIONAL 2\n" +
                            "02.01.2026,MONTEVIDEO,SECCIONAL 3\n" * 4 +
                            "02.01.2026,MONTEVIDEO,SECCIONAL 4\n" * 5)
            rows = security.homicides(path, features, ["2026-01"])["filas"]
            self.assertEqual([row["valor"] for row in rows], [0, None, None, 5])
            self.assertEqual([row.get("rango") for row in rows], [None, [1, 4], [1, 4], None])
            with self.assertRaises(ValueError):
                security.homicides(path, features[:-1], ["2026-01"])
            with self.assertRaises(ValueError):
                security.homicides(path, features, ["2026-01", "2026-02"])

    def test_shared_boundaries_partition_once_and_leave_uncovered_areas_blank(self):
        # A tiny overlap between adjacent barrios and a strip outside both precincts.
        raw = [{"properties": {"nrobarrio": 1}, "geometry": mapping(box(0, 0, 1.000001, 2))},
               {"properties": {"nrobarrio": 2}, "geometry": mapping(box(1, 0, 2, 2))}]
        districts = [{"properties": {"id": "1"}, "geometry": mapping(box(0, 0, 2, 1))},
                     {"properties": {"id": "2"}, "geometry": mapping(box(0, 1, 2, 1.9))}]
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "raw.geojson"
            path.write_text(json.dumps({"features": raw}))
            parts = security.shared_boundaries(path, districts)
        faces = [g for values in parts.values() for g in values.values()]
        self.assertEqual(len(faces), 4)
        self.assertTrue(coverage_is_valid(faces))
        self.assertTrue(union_all(faces).equals(box(0, 0, 2, 1.9)))

    def test_microzone_joins_and_reconciliation(self):
        maps = read("security.json")["mapas"]
        layer = maps["microzonas"]
        features = read("microzonas.geojson")["features"]
        geometry = {f["properties"]["id"]: f for f in features}
        self.assertEqual(len(features), len(layer["filas"]))
        districts = {f["properties"]["id"]: shape(f["geometry"]) for f in read("seccionales.geojson")["features"]}
        self.assertTrue(coverage_is_valid(list(districts.values())))
        self.assertTrue(coverage_is_valid([shape(f["geometry"]) for f in features]))
        self.assertEqual(set(geometry), {row["id"] for row in layer["filas"]})
        pairs = set()
        for row in layer["filas"]:
            feature = geometry[row["id"]]
            props = feature["properties"]
            poly = shape(feature["geometry"])
            self.assertTrue(poly.is_valid and poly.contains(Point(props["center"])))
            self.assertGreaterEqual(row["superficieKm2"], security.MIN_ZONE_M2 / 1e6)
            self.assertEqual(row["seccionales"], props["seccionales"])
            self.assertEqual(row["barrio"], props["barrio"])
            self.assertEqual(row["id"], row["barrio"] + "-" + row["seccionales"][0])
            self.assertTrue(union_all([districts[code] for code in row["seccionales"]]).covers(poly))
            for code in row["seccionales"]:
                pair = row["barrio"], code
                self.assertNotIn(pair, pairs)
                pairs.add(pair)
        for key in security.INDICATORS:
            for slot in ("todo", "noche"):
                original = sum(r[slot] for r in maps[key]["filas"])
                mapped = sum(r["denuncias"][key][slot] for r in layer["filas"])
                self.assertEqual(original, mapped + layer["sinPoligono"][key][slot])
                self.assertGreater(mapped, 0.95 * original)

    def test_100m_grid(self):
        grid = read("alumbrado-100m.json")
        lighting = read("alumbrado.json")
        rows = grid["filas"]
        self.assertEqual(len(rows), len({r["id"] for r in rows}))
        self.assertEqual(sum(r["valor"] for r in rows), sum(r["valor"] for r in lighting["filas"]))
        for row in rows:
            self.assertTrue(1 <= row["mesesConReclamos"] <= min(12, row["valor"]))
            x, y = map(int, row["id"].split("-"))
            self.assertEqual((x % 100, y % 100), (0, 0))
            ring = row["esquinas"]
            self.assertEqual(len(ring), 5)
            self.assertEqual(ring[0], ring[-1])
            for point, expected in zip(ring, [(x, y), (x+100, y), (x+100, y+100), (x, y+100)]):
                for actual, target in zip(security.TO_METRES.transform(*point), expected):
                    self.assertAlmostEqual(actual, target, delta=0.02)

    def test_grid_months_are_distinct(self):
        row = security.grid_row(570000, 6130000, {"A", "B"}, {"2025-12": 3, "2026-01": 1})
        self.assertEqual((row["nombre"], row["valor"], row["mesesConReclamos"]), ("A / B", 4, 2))
