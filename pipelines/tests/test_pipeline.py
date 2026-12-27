import json
import os
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

import duckdb
import numpy
import pandas
import shapely

from atlas_data import build, catalog, fetch, geo, read, release
from atlas_data.__main__ import run
from atlas_data.store import LocalStore, read_json
from atlas_data.transforms import places, safety

SOURCE = """
title: Test places
publisher: Test
theme: test
description: Places for a test.
url: https://example.org
license: Open
coverage: Whole country
place: point
fetch: {type: http, files: [{key: places, url: "https://example.org/places.csv"}]}
transform: places
options:
  layers:
    - {file: places, kind: school, id: code, name: name, department: depto, lat: lat, lon: lon}
checks:
  features: {min_rows: 2, unique: [kind, id], filled: {lon: 0.5}}
"""
ROWS = "code,name,depto,lat,lon,telefono\n1,Uno,Montevideo,-34.9,-56.2,099\n2,Dos,TACUEREMBO,-31.7,-55.9,098\n3,Tres,Salto,,,097\n"


class Workspace(unittest.TestCase):
    """A catalog, a store and a web that live in a temporary folder."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.catalog = self.root / "sources"
        self.catalog.mkdir()
        self.web = {"https://example.org/places.csv": ROWS}
        environment = mock.patch.dict(os.environ, {"ATLAS_STORE": str(self.root / "store"), "ATLAS_WORK": str(self.root / "work")})
        environment.start()
        self.addCleanup(environment.stop)
        os.environ.pop("ATLAS_BUCKET", None)
        for patch in (mock.patch.object(catalog.load, "__defaults__", (self.catalog,)), mock.patch.object(fetch, "download", self.download)):
            patch.start()
            self.addCleanup(patch.stop)

    def download(self, url, target):
        if url not in self.web:
            raise fetch.SourceError(f"HTTP 503 at {url}")
        Path(target).write_text(self.web[url], encoding="utf-8")

    def add(self, name, text=SOURCE):
        (self.catalog / f"{name}.yaml").write_text(text, encoding="utf-8")


class Runs(Workspace):
    def test_builds_checks_and_skips_when_nothing_changed(self):
        self.add("schools")
        store, _, states, failed = run([])
        self.assertEqual(failed, {})
        entry = states["schools"]["tables"]["features"]
        self.assertEqual(entry["rows"], 3)
        self.assertNotIn("telefono", json.dumps(entry["columns"]))
        with mock.patch.object(build, "isolated", side_effect=AssertionError("rebuilt")):
            _, _, again, failed = run([])
        self.assertEqual(failed, {})
        self.assertEqual(again["schools"]["fingerprint"], states["schools"]["fingerprint"])

    def test_one_broken_source_does_not_stop_the_others(self):
        self.add("schools")
        self.add("broken", SOURCE.replace("places.csv", "missing.csv"))
        store, sources, states, failed = run([])
        self.assertEqual(list(failed), ["broken"])
        self.assertEqual(states["schools"]["status"], "ok")
        self.assertEqual(states["broken"]["status"], "never_loaded")
        release.publish(store, sources, states)
        store.get(read_json(store, "latest.json")["database"], self.root / "out.duckdb")
        with duckdb.connect(str(self.root / "out.duckdb"), read_only=True) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM features").fetchone()[0], 3)
            self.assertEqual(db.execute("SELECT status FROM sources WHERE id='broken'").fetchone()[0], "never_loaded")

    def test_a_drop_keeps_the_last_good_version(self):
        self.add("schools")
        good = run([])[2]["schools"]
        self.web["https://example.org/places.csv"] = "\n".join(ROWS.splitlines()[:3]) + "\n"
        _, _, states, failed = run([])
        self.assertIn("down from 3", failed["schools"])
        self.assertEqual(states["schools"]["tables"], good["tables"])
        self.assertEqual(states["schools"]["status"], "failed")
        _, _, states, failed = run(["schools"], accept=True)
        self.assertEqual(failed, {})
        self.assertEqual(states["schools"]["tables"]["features"]["rows"], 2)

    def test_offline_rebuilds_from_saved_originals(self):
        self.add("schools")
        run([])
        self.web.clear()
        _, _, states, failed = run([], offline=True, force=True)
        self.assertEqual(failed, {})
        self.assertEqual(states["schools"]["tables"]["features"]["rows"], 3)

    def test_a_renamed_column_is_reported_by_name(self):
        self.add("schools")
        self.web["https://example.org/places.csv"] = ROWS.replace("depto", "departamento")
        self.assertIn("no longer has depto", run([])[3]["schools"])


class Archive(Workspace):
    def test_originals_are_stored_once_and_verified(self):
        store = LocalStore(self.root / "store")
        for _ in range(2):
            path = self.root / "a.csv"
            path.write_text("a\n1\n")
            file = fetch.archive(store, "x", fetch.File("k", "n", "u", ".csv"), path)
        self.assertEqual(len([p for p in (self.root / "store/raw").rglob("*") if p.is_file()]), 1)
        file.path.unlink()
        self.assertEqual(fetch.materialize(store, file).read_text(), "a\n1\n")
        file.path.unlink()
        import zstandard
        (store.root / file.raw).write_bytes(zstandard.compress(b"other"))
        with self.assertRaisesRegex(fetch.SourceError, "damaged"):
            fetch.materialize(store, file)

    def test_archives_cannot_write_outside_their_folder(self):
        path = self.root / "bad.zip"
        with zipfile.ZipFile(path, "w") as archive:
            archive.writestr("../evil.csv", "x")
        with self.assertRaisesRegex(fetch.SourceError, "Unsafe path"):
            read.members(path, self.root / "out")


class Discovery(unittest.TestCase):
    def package(self, *names):
        return {"result": {"resources": [{"id": f"{i:08}", "name": n, "format": "CSV", "url": f"https://example.org/{i}.csv", "last_modified": f"2026-01-{28 - i:02}"} for i, n in enumerate(names)]}}

    def test_latest_uses_the_date_in_the_name(self):
        rule = {"dataset": "d", "resources": [{"key": "k", "name": "^Datos", "latest": 1}]}
        with mock.patch.object(fetch, "get_json", return_value=self.package("Datos 09/2026", "Datos 12/2026", "Datos 11/2026", "Metadatos 12/2027")):
            self.assertEqual([f.name for f in fetch.ckan_files(rule)], ["Datos 12/2026"])

    def test_an_ambiguous_or_missing_resource_is_an_error(self):
        rule = {"dataset": "d", "resources": [{"key": "k", "name": "Datos"}]}
        for names, message in ((("Datos a", "Datos b"), "2 resources"), (("Otro",), "no resource")):
            with mock.patch.object(fetch, "get_json", return_value=self.package(*names)), self.assertRaisesRegex(fetch.SourceError, message):
                fetch.ckan_files(rule)

    def test_release_dates(self):
        for name, expected in {"Precios enero 2026": "2026-01", "Setiembre de 2025": "2025-09", "viajes 03/2024": "2024-03", "Datos 2019": "2019", "Datos": None}.items():
            self.assertEqual(fetch.release_date(name), expected)

    def test_arcgis_pages_must_be_complete(self):
        def answer(url):
            if "returnCountOnly" in url:
                return {"count": 3}
            if "returnIdsOnly" in url:
                return {"objectIds": [5, 1, 9]}
            if "f=geojson" in url:
                return {"features": [{"id": 1}]}
            return {"name": "x", "maxRecordCount": 2, "fields": [{"name": "FID", "type": "esriFieldTypeOID"}]}
        with mock.patch.object(fetch, "get_json", side_effect=answer), self.assertRaisesRegex(fetch.SourceError, "returned 1 of 2"):
            fetch.arcgis_file({"layer": 1}, "https://example.org/MapServer")


class Values(unittest.TestCase):
    def test_departments(self):
        for text, code in {"TACUEREMBO": "TA", "Paysandú": "PA", "UYSA": "SA", "Treinta y Tres": "TT", "JEFATURA DE POLICIA DE ARTIGAS": "AR", "mo": "MO", "Narnia": None, "": None, None: None}.items():
            self.assertEqual(geo.department(text), code, text)
        self.assertEqual([geo.department_number(n) for n in (1, "02", "19", 20, "x")], ["MO", "AR", "TT", None, None])

    def test_numbers(self):
        for text, value in {"1.234,5": 1234.5, "12.5": 12.5, "-34,88": -34.88, "": None, "abc": None, "nan": None}.items():
            self.assertEqual(geo.number(text), value)

    def test_coordinates_without_their_decimal_point(self):
        self.assertAlmostEqual(places.coordinate("-342029254", -90, 90), -34.2029254)
        self.assertAlmostEqual(places.coordinate("-34,888", -90, 90), -34.888)
        self.assertIsNone(places.coordinate("", -90, 90))

    def test_last_complete_month(self):
        day = lambda text: pandas.Timestamp(text)
        self.assertEqual([safety.last_complete_month(day(d)) for d in ("2026-09-30", "2026-09-29", "2026-01-15", "2024-02-29")], ["2026-09", "2026-08", "2025-12", "2024-02"])

    def test_points_take_the_first_area_and_the_nearest_coast(self):
        areas = [shapely.box(0, 0, 1, 1), shapely.box(1, 0, 2, 1)]
        lon, lat = numpy.array([0.5, 1.0, 1.5, 2.001, 9, numpy.nan]), numpy.array([0.5] * 6)
        self.assertEqual(list(release.assign(lon, lat, areas, ["a", "b"])), ["a", "a", "b", None, None, None])
        self.assertEqual(list(release.assign(lon, lat, areas, ["a", "b"], 0.005)), ["a", "a", "b", "b", None, None])


class Checks(unittest.TestCase):
    def check(self, sql, rules, previous=None):
        with tempfile.TemporaryDirectory() as folder:
            path, db = Path(folder) / "t.parquet", duckdb.connect()
            db.execute(f"COPY ({sql}) TO '{path}' (FORMAT parquet)")
            return build.check(db, "t", path, rules, previous, *build.describe(db, path))

    def test_rejections(self):
        two = "SELECT * FROM (VALUES (1, '2026-01'), (1, NULL)) t(id, month)"
        for sql, rules, previous, message in (
                (two, {"min_rows": 3}, None, "at least 3"),
                (two, {"unique": ["id"]}, None, "repeated"),
                (two, {"not_null": ["month"]}, None, "without month"),
                (two, {"filled": {"month": .9}}, None, "filled in 50.0%"),
                (two, {}, {"rows": 100, "columns": {}}, "down from 100"),
                (two, {}, {"rows": 2, "columns": {"id": "", "gone": ""}}, "no longer present: gone"),
                (two, {"period": "month"}, {"rows": 2, "columns": {}, "latest": "2026-02"}, "before 2026-02"),
                ("SELECT 'a' AS \"Correo Electronico\"", {}, None, "personal data"),
                ("SELECT 'a' AS telefono", {}, None, "personal data")):
            with self.subTest(message), self.assertRaisesRegex(build.CheckError, message):
                self.check(sql, rules, previous)
        self.assertEqual(self.check(two, {"period": "month"}, {"rows": 2, "columns": {"id": ""}, "latest": "2026-01"}), "2026-01")


class Catalog(unittest.TestCase):
    def test_every_source_is_valid(self):
        sources = catalog.load()
        self.assertGreater(len(sources), 40)
        self.assertEqual(sorted(catalog.ordered(sources)), sorted(sources))

    def test_a_cycle_is_an_error(self):
        with self.assertRaisesRegex(catalog.CatalogError, "Circular"):
            catalog.ordered({"a": {"depends": ["b"]}, "b": {"depends": ["a"]}})


if __name__ == "__main__":
    unittest.main()
