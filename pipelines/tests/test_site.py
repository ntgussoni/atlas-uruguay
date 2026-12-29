"""The files of the national map, from a small invented country."""
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import duckdb
import numpy
import shapely

from atlas_data import site
from atlas_data.fetch import SourceError


class Site(unittest.TestCase):
    def database(self):
        db = duckdb.connect()
        db.execute("CREATE TABLE observations (source VARCHAR, indicator VARCHAR, place_type VARCHAR, place_id VARCHAR, period VARCHAR, value DOUBLE)")
        return db

    def test_monthly_series_have_twelve_months_and_full_years(self):
        db = self.database()
        db.executemany("INSERT INTO observations VALUES ('s', 'i', 'department', ?, ?, ?)",
                       [("MO", "2024-01", 1), ("MO", "2025-09", 2), ("MO", "2025-10", 4), ("RO", "2026-09", 8)])
        periods, values = site.yearly(db, "s", "i", "department")
        self.assertEqual([p["id"] for p in periods], ["12m", "2025", "2024"])
        self.assertEqual((periods[0]["desde"], periods[0]["hasta"]), ("2025-10", "2026-09"))
        self.assertEqual(values["12m"], {"MO": 4, "RO": 8})
        self.assertEqual(values["2025"], {"MO": 6})

    def test_a_series_that_ends_in_december_keeps_that_year(self):
        db = self.database()
        db.executemany("INSERT INTO observations VALUES ('s', 'i', 'department', 'MO', ?, 1)", [(f"2025-{m:02}",) for m in range(1, 13)])
        periods, values = site.yearly(db, "s", "i", "department")
        self.assertEqual([p["id"] for p in periods], ["12m", "2025"])
        self.assertEqual(values["12m"], values["2025"])

    def test_residents_go_to_the_precinct_with_most_of_the_segment(self):
        db = self.database()
        db.execute("CREATE TABLE places (source VARCHAR, place_type VARCHAR, place_id VARCHAR, geometry BLOB)")
        for ident, box, people in (("a", (0, 0, 1, 1), 100), ("b", (0.6, 1, 1.6, 2), 10)):
            db.execute("INSERT INTO places VALUES ('census-areas', 'census_segment', ?, ?)", [ident, shapely.box(*box).wkb])
            db.execute("INSERT INTO observations VALUES ('census-areas', 'population', 'census_segment', ?, '2023', ?)", [ident, people])
        areas = {"seccional": [{"id": "MO-01", "shape": shapely.box(0, 0, 1, 2)}, {"id": "MO-02", "shape": shapely.box(1, 0, 2, 2)}]}
        totals, quality = site.population(db, areas)
        self.assertEqual(totals["seccional"], {"MO-01": 100, "MO-02": 10})
        self.assertEqual(quality, {"repartida": 9.1, "sinSeccional": 0})

    def test_a_point_far_from_its_department_is_left_out(self):
        db = self.database()
        db.execute("CREATE TABLE features (source VARCHAR, kind VARCHAR, id VARCHAR, name VARCHAR, address VARCHAR, locality VARCHAR, lon DOUBLE, lat DOUBLE, geometry BLOB, properties JSON, department VARCHAR, police_precinct VARCHAR, neighborhood VARCHAR)")
        for ident, name, lon in (("1", "Frog Frog 24", 0.5), ("2", "Sin Cadena Isla", 1.1), ("3", "Lejos", 3), ("4", None, None)):
            db.execute("INSERT INTO features VALUES ('s', 'k', ?, ?, NULL, NULL, ?, 0.5, NULL, '{}', 'MO', NULL, '7')", [ident, name, lon])
        layer, missing, inside = site.feature_layer(db, ("x", "", "s", ("k",), "", "Lugar", "", "", None, None, None), {"MO": shapely.box(0, 0, 1, 1)})
        self.assertEqual([f["properties"]["title"] for f in layer["features"]], ["Frog 24", "Isla"])
        self.assertEqual(missing, 2)
        self.assertEqual(inside, {"7": 2})

    def test_a_loss_of_coverage_stops_the_update(self):
        def files(total, last):
            return {"mapa.json": {"areas": {"departamento": [{}] * 19, "seccional": [{}] * 280}, "lugares": [{"id": "escuelas", "fuente": "primary-schools", "total": total}],
                                  "indicadores": [{"id": "hurtos", "periodos": [{"hasta": last}]}]}}
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "mapa.json").write_text(json.dumps(files(100, "2026-09")["mapa.json"]), encoding="utf-8")
            site.review(files(98, "2026-12"), folder)
            for worse in (files(40, "2026-12"), files(100, "2026-06")):
                with self.assertRaises(SourceError):
                    site.review(worse, folder)
            with mock.patch.dict(os.environ, {"ATLAS_ACCEPTED_DROPS": "ev-chargers primary-schools"}):
                site.review(files(40, "2026-12"), folder)

    def test_squares_count_each_parcel_once_and_stay_in_their_department(self):
        # Four parcels at one place and one of them cut in two. A fifth, next to them, is in another department.
        lon, lat = numpy.full(6, -56.0), numpy.full(6, -33.0)
        value, year = numpy.array([10, 20, 30, 40, 40, 99.0]), numpy.array([1950, 1970, numpy.nan, numpy.nan, numpy.nan, 1999])
        text = lambda *values: numpy.array(values, dtype=object)
        owners = {"departamento": text("DU", "DU", "DU", "DU", "DU", "FD"), "seccional": text(*["DU-02", "DU-01", "DU-01", "DU-02", "DU-02", None]),
                  "barrio": text(*[None] * 6), "localidad": text(*[None] * 6), "zona": text(*["DU-01-001"] * 5, None)}
        grid, shapes = site.squares(lon, lat, value, year, numpy.array([1, 2, 3, 4, 4, 5]), owners)
        self.assertEqual(len(grid["areas"]), 1)
        square = grid["areas"][0]
        self.assertEqual((square["id"][:3], square["padrones"], square["seccional"], square["zona"]), ("DU-", 4, "DU-01", "DU-01-001"))
        self.assertNotIn("barrio", square)
        self.assertEqual(grid["valores"]["valor-terreno"]["actual"], [25])
        # Only two of them have a year.
        self.assertEqual(grid["valores"]["anio-construccion"]["actual"], [None])
        self.assertEqual([f["properties"]["id"] for f in shapes["DU"]["features"]], [square["id"]])
        self.assertEqual(shapes["FD"]["features"], [])
        self.assertTrue(shapely.geometry.shape(shapes["DU"]["features"][0]["geometry"]).contains(shapely.Point(-56, -33)))

    def test_hours_are_shown_only_where_nearly_every_report_has_one(self):
        db = self.database()
        db.execute("INSERT INTO observations VALUES ('crime-reports', 'theft', 'department', 'RO', '2025-12', 1)")
        db.execute("CREATE TABLE crime_reports_by_hour (year INTEGER, department VARCHAR, offense VARCHAR, weekday INTEGER, hour INTEGER, attempted BOOLEAN, reports INTEGER)")
        db.executemany("INSERT INTO crime_reports_by_hour VALUES (2025, 'RO', ?, 1, ?, false, ?)",
                       [("theft", 3, 5), ("theft", None, 95), ("robbery", 22, 19), ("robbery", None, 1)])
        cards = site.cards(db)
        self.assertEqual(list(cards["horas"]["valores"]["RO"]), ["rapinas"])
        self.assertEqual(cards["horas"]["valores"]["RO"]["rapinas"][22], 19)


if __name__ == "__main__":
    unittest.main()
