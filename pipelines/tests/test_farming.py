"""The agricultural census and the map of planted forests, from small invented files."""
import gzip
import json
import unittest
from unittest import mock

import duckdb
import mapbox_vector_tile
import shapely
from pmtiles.reader import MemorySource, Reader

from atlas_data import fetch, site, stands
from atlas_data.fetch import SourceError
from atlas_data.transforms import farming, forests


class Page:
    def __init__(self, body=b"", headers=None):
        self.body, self.headers = body, headers or {}

    def read(self):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


class PageFiles(unittest.TestCase):
    RULE = {"key": "stands", "page": "https://example.org/a/page", "link": r"/Datos_20\d\d\.zip$"}

    def files(self, body, **rule):
        def request(url, headers=None):
            return Page(body.encode()) if url == self.RULE["page"] else Page(headers={"ETag": '"1"'})
        with mock.patch.object(fetch, "request", request):
            return fetch.page_files({"files": [{**self.RULE, **rule}]})

    def test_finds_the_file_by_its_name_and_marks_its_version(self):
        file, = self.files('<a href="/x%20y/Datos_2024.zip">a</a> <a href="/other.zip">b</a> <a href="/x%20y/Datos_2024.zip">again</a>')
        self.assertEqual((file.url, file.name, file.ext, file.version), ("https://example.org/x%20y/Datos_2024.zip", "Datos_2024.zip", ".zip", 'https://example.org/x%20y/Datos_2024.zip|"1"'))

    def test_only_takes_the_newest_when_the_source_says_so(self):
        body = "<a href='/Datos_2027.zip'></a><a href='/Datos_2024.zip'></a>"
        self.assertEqual(self.files(body, newest=True)[0].name, "Datos_2027.zip")
        with self.assertRaisesRegex(SourceError, "2 links"):
            self.files(body)
        with self.assertRaisesRegex(SourceError, "0 links"):
            self.files("", newest=True)


class Census(unittest.TestCase):
    def table(self, names, title="Cuadro 3. Uso del suelo, según departamento"):
        rows = [["Cuadro 2. Otra cosa"], [title], ["Departamento", "Superficie", None], [None, "Total", "Bosques"], ["Total", 19 * 10, "-"]]
        return rows + [[name, 10, "-"] for name in names] + [["Fuente: censo"]]

    def test_reads_a_table_of_the_report(self):
        found, country = farming.by_department(self.table(site.DEPARTMENTS.values()), "Uso del suelo")
        self.assertEqual(len(found), 19)
        self.assertEqual((found["RO"], country), ({"Total": 10, "Bosques": 0}, {"Total": 190, "Bosques": 0}))

    def test_stops_when_a_table_loses_a_department(self):
        with self.assertRaisesRegex(SourceError, "18 departments"):
            farming.by_department(self.table(list(site.DEPARTMENTS.values())[1:]), "Uso del suelo")
        with self.assertRaisesRegex(SourceError, "0 tables"):
            farming.by_department(self.table(site.DEPARTMENTS.values()), "Otro cuadro")

    def database(self):
        db = duckdb.connect()
        db.execute("CREATE TABLE observations (source VARCHAR, indicator VARCHAR, place_type VARCHAR, place_id VARCHAR, period VARCHAR, value DOUBLE)")
        db.execute("CREATE TABLE places (place_type VARCHAR, place_id VARCHAR, department VARCHAR, geometry BLOB)")
        db.execute("CREATE TABLE agricultural_census_sizes (department VARCHAR, from_hectares INTEGER, hectares DOUBLE)")
        return db

    def test_areas_get_a_known_town_and_a_reserved_value_stays_empty(self):
        db = self.database()
        db.execute("INSERT INTO places VALUES ('agricultural_area', 'RO-1301002', 'RO', ?)", [shapely.box(-54, -34, -53.9, -33.9).wkb])
        db.execute("INSERT INTO agricultural_census_sizes VALUES ('RO', 0, 60), ('RO', 2500, 30), ('RO', 5000, 10)")
        for indicator in farming.MEASURES:
            for kind, place in (("department", "RO"), ("agricultural_area", "RO-1301002")):
                if (indicator, kind) != ("planted-forest", "agricultural_area"):
                    db.execute("INSERT INTO observations VALUES ('agricultural-census', ?, ?, ?, '2024', ?)", [indicator, kind, place, 200 if indicator == "farm-area" else 20])
        areas = {"departamento": [{"id": "RO", "shape": shapely.box(-55, -35, -53, -33)}, {"id": "MO", "shape": shapely.box(-57, -35, -56, -34)}],
                 "localidad": [{"id": "RO-1", "name": "Rocha", "department": "RO", "shape": shapely.box(-54.3, -34.5, -54.2, -34.4)},
                               {"id": "RO-2", "name": "Paraje", "department": "RO", "shape": shapely.box(-54, -34, -53.99, -33.99)}]}
        found = []
        series = {row[0]: row for row in site.farming(db, areas, {"localidad": {"RO-1": 25000, "RO-2": 40}}, found)}
        self.assertEqual((found[0]["name"], found[0]["farms"], found[0]["hectares"]), ("Cerca de Rocha (área 13-01-002)", 20, 200))
        self.assertEqual(series["bosque-plantado"][7], {"departamento": {"2024": [10, None]}, "agro": {"2024": [None]}})
        self.assertIn("tres o menos", series["bosque-plantado"][8])
        self.assertEqual(series["campo-natural"][7]["agro"], {"2024": [30]})
        self.assertEqual(series["tamano-campo"][7]["agro"], {"2024": [10]})
        self.assertEqual(series["campos-grandes"][7], {"departamento": {"2024": [40, 0]}})

    def test_a_release_without_the_census_adds_nothing(self):
        self.assertEqual(list(site.farming(self.database(), {}, {}, [])), [])


class Stands(unittest.TestCase):
    def rows(self):
        def square(x, y, size):
            return shapely.box(x, y, x + size, y + size).wkb
        # A large one, two that touch and one that nobody can see from far away.
        return [("eucalyptus", "Eucalyptus dunnii", "3-6 años", 900.0, square(-56, -32, 0.05), "TA", "2024"), ("pine", "Pinus pinaster", None, 40.0, square(-55, -32, 0.004), "TA", "2024"),
                ("pine", "Pinus pinaster", None, 40.0, square(-54.996, -32, 0.004), "TA", "2024"), ("shelter", "Montes de abrigo y Cortinas", None, 0.3, square(-55.5, -32, 0.0005), "RO", "2024")]

    def test_tiles_have_every_stand_up_close_and_joined_ones_from_far(self):
        reader = Reader(MemorySource(stands.archive(self.rows())))
        head = reader.header()
        self.assertEqual((head["min_zoom"], head["max_zoom"]), (5, 11))
        seen = {}
        for zoom in (5, 11):
            for x, y in {(x, y) for r in self.rows() for x, y in [self.place(shapely.from_wkb(r[4]).centroid, zoom)]}:
                body = reader.get(zoom, x, y)
                for feature in mapbox_vector_tile.decode(gzip.decompress(body))["montes"]["features"] if body else []:
                    seen.setdefault(zoom, []).append(feature["properties"])
        self.assertEqual({p["tipo"] for p in seen[5]}, {"eucalipto"})
        self.assertNotIn("especie", seen[5][0])
        self.assertIn({"tipo": "eucalipto", "especie": "Eucalyptus dunnii", "edad": "3-6 años", "ha": 900}, seen[11])
        self.assertEqual({p["tipo"] for p in seen[11]}, {"eucalipto", "pino", "abrigo"})

    @staticmethod
    def place(point, zoom):
        x, y = stands.mercator(shapely.get_coordinates(point))[0]
        span = 2 * stands.WORLD / 2 ** zoom
        return int((x + stands.WORLD) // span), int((stands.WORLD - y) // span)

    def test_totals_say_the_hectares_of_the_source(self):
        found = stands.summary(self.rows(), "2024")
        self.assertEqual((found["anio"], found["montes"], found["hectareas"]), ("2024", 4, 980.3))
        self.assertEqual(found["tipos"], {"eucalipto": 900, "pino": 80, "otras": 0, "joven": 0, "abrigo": 0.3})
        self.assertEqual(next(d for d in found["departamentos"] if d["id"] == "RO")["hectareas"], 0.3)
        json.dumps(found, allow_nan=False)

    def test_an_unknown_category_stops_the_update(self):
        self.assertEqual([forests.kind(name) for name in ("Eucalyptus grandis (inc. híbridos y clones)", "Monte Cosechado", "Reforestación", "Salix sp. y Populus sp.")], ["eucalyptus", "young", "young", "other"])
        with self.assertRaises(SourceError):
            forests.kind("Palmeras")

    def test_a_release_without_the_map_adds_nothing(self):
        self.assertEqual(stands.build(duckdb.connect()), {})


if __name__ == "__main__":
    unittest.main()
