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
from atlas_data.transforms import montevideo, osm, places, reduce, safety, water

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


class Large(Workspace):
    TRIPS = ("fecha_evento,cantidad_pasajeros,codigo_parada_origen,dsc_linea,ordinal_de_tramo\n"
             "2026-11-02 08:10:00,2,100,183,1\n2026-11-02 08:50:00,1,100,183,2\n2026-11-07 09:00:00,1,100,183,1\n2026-11-02 08:00:00,0,100,183,1\n")

    def test_trips_are_totals(self):
        # The name says .zip and the content is a plain CSV, as in some published months.
        (self.root / "t.zip").write_text(self.TRIPS)
        reduce.trips(self.root / "t.zip", self.root / "t.parquet")
        rows = duckdb.sql(f"SELECT day_type, hour, records, passengers, transfers FROM '{self.root / 't.parquet'}' ORDER BY hour").fetchall()
        self.assertEqual(rows, [("weekday", 8, 2, 3, 1), ("saturday", 9, 1, 1, None)])

    def test_a_summary_is_made_once_and_the_original_is_not_kept(self):
        store, scratch = LocalStore(self.root / "store"), self.root / "x.csv"
        self.web["https://example.org/t.csv"] = self.TRIPS
        rule = {"key": "t", "reduce": "reduce:trips@1"}
        def ask(rule):
            return fetch.reduced(store, "trips", fetch.File("t", "Viajes", "https://example.org/t.csv", ".csv", version="v1"), rule, scratch)
        first = ask(rule)
        self.assertFalse(scratch.exists())
        self.assertEqual(first.extra["original_bytes"], len(self.TRIPS))
        self.web.clear()
        self.assertEqual(ask(rule).sha256, first.sha256)
        with self.assertRaisesRegex(fetch.SourceError, "503"):
            ask({**rule, "reduce": "reduce:trips@2"})


class Context:
    """The parts of a build that a transform uses."""

    def __init__(self, source=None, paths=None, parents=None):
        import collections
        self.id, self.source, self.report, self.db = "test", source or {}, collections.Counter(), duckdb.connect()
        self.path, self.parent = (paths or {}).get, lambda source, table: parents[source]
        self.register = self.db.register


class Transforms(Workspace):
    def addresses(self):
        path = self.root / "addresses.parquet"
        duckdb.sql(f"""COPY (SELECT * FROM (VALUES ('MO', 'MONTEVIDEO', 'AVENIDA ITALIA', '4440', -56.1, -34.88), ('MO', 'MONTEVIDEO', 'AVENIDA ITALIA', '2500', -56.15, -34.89),
            ('CO', 'JUAN LACAZE', 'JOSE SALVO', '291', -57.45, -34.43)) t(department, locality, street, number, lon, lat)) TO '{path}'""")
        return path

    def test_routes_in_a_map_of_places_are_not_places(self):
        path = self.root / "map.kml"
        mark = "<Placemark><name>{}</name><{}><coordinates>{}</coordinates></{}></Placemark>"
        path.write_text('<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Folder><name>Red</name>' + mark.format("Plaza", "Point", "-56.18,-34.9", "Point")
                        + mark.format("Ruta de Plaza a Puerto", "LineString", "-56.18,-34.9 -56.2,-34.91", "LineString") + "</Folder></Document></kml>", encoding="utf-8")
        ctx = Context()
        ctx.files = lambda key: [mock.Mock(path=path, ext=".kml")]
        rows = places.layer(ctx, {"file": "map", "shape": "Point", "kind": "ev-charger", "name": "Name"})
        self.assertEqual([row["name"] for row in rows], ["Plaza"])
        self.assertEqual(ctx.report["other_shapes"], 1)

    def test_an_address_needs_its_street_town_and_a_close_number(self):
        import geopandas
        rows = [("Av. Italia 4444", None, "MO"), ("Av. Italia 3000", None, "MO"), ("Av. Italia s/n", None, "MO"), ("José Salvo 291", "Juan Lacaze", "CO"), ("José Salvo 291", "Carmelo", "CO")]
        frame = geopandas.GeoDataFrame([{"address": a, "locality": t, "stated_department": d, "lon": None, "lat": None, "geometry": None} for a, t, d in rows], geometry="geometry", crs=4326)
        ctx = Context(parents={"addresses": self.addresses()})
        found = places.geocode(ctx, frame)
        self.assertEqual([x == x and x is not None for x in found["lon"]], [True, False, False, True, False])
        self.assertEqual(ctx.report["address_not_found"], 3)

    def test_short_town_names_need_a_single_match(self):
        path = self.root / "places.parquet"
        duckdb.sql(f"""COPY (SELECT 'census_locality' AS place_type, * FROM (VALUES ('CA', 'Parque Del Plata', 'CA-1'), ('CA', 'San Ramon', 'CA-2'), ('CA', 'Santa Rosa', 'CA-3'),
            ('CA', 'San Rafael', 'CA-4'), ('CA', 'La Paz', 'CA-5')) t(department, name, place_id)) TO '{path}'""")
        names = {"P.DEL PLATA": "CA-1", "S.RAMON": "CA-2", "S.R.": None, "LA PAZ1": "CA-5", "OTRO": None, "STA.ROSA": "CA-3"}
        found = water.towns(Context(parents={"census-areas": path}), [("CA", name) for name in names])
        self.assertEqual({name: ident for (_, name), ident in found.items()}, names)

    def test_openstreetmap_answers(self):
        path = self.root / "osm.json"
        path.write_text(json.dumps({"elements": [
            {"type": "node", "id": 1, "lat": -34.9, "lon": -56.2, "tags": {"amenity": "pharmacy", "name": "A", "phone": "099"}},
            {"type": "way", "id": 2, "center": {"lat": -34.9, "lon": -56.2}, "tags": {"shop": "bakery;deli"}}, {"type": "node", "id": 3, "lat": 0, "lon": 0, "tags": {"shop": "x"}}]}))
        rows = osm.run(Context(paths={"places": path}))["features"]
        self.assertEqual(list(rows["kind"]), ["amenity-pharmacy", "shop-bakery"])
        self.assertNotIn("099", rows["properties"].str.cat())
        path.write_text(json.dumps({"elements": [], "remark": "runtime error: timed out"}))
        with self.assertRaisesRegex(fetch.SourceError, "incomplete"):
            osm.run(Context(paths={"places": path}))

    def test_months_need_enough_days_of_air_readings(self):
        path = self.root / "air.csv"
        hours = [f"2026-{m:02}-{d:02} {h:02}:00:00,{10 if h else 5000},A,-56.1,-34.8" for m, days in ((1, 25), (2, 10)) for d in range(1, days + 1) for h in range(24)]
        path.write_text("fecha,pm2_5,estacion,longitud,latitud\n" + "\n".join(hours))
        ctx = Context({"options": {"column": "pm2_5", "indicator": ["pm25", "PM"], "highest": 1000}})
        ctx.files = lambda key: [mock.Mock(path=path)]
        tables = montevideo.air(ctx)
        self.assertEqual(ctx.db.execute(tables["observations"]).fetchall(), [("pm25", "air_station", "a", "2026-01", 10.0)])
        self.assertEqual(ctx.report["out_of_range"], 35)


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


    def test_arcgis_rings_keep_their_holes(self):
        ring = [[-56, -34], [-56, -33], [-55, -33], [-55, -34], [-56, -34]]
        hole = [[-55.6, -33.6], [-55.4, -33.6], [-55.4, -33.4], [-55.6, -33.4], [-55.6, -33.6]]
        shape = shapely.geometry.shape(fetch.polygon([ring, hole]))
        self.assertAlmostEqual(shape.area, 0.96)


class Values(unittest.TestCase):
    def test_contact_details_inside_an_address_are_removed(self):
        for value, expected in {"Godoy s/n. (Ana Pérez 099 836 110)": "Godoy s/n.", "Tabaré esq. Solís, cita al 098362274": "Tabaré esq. Solís, cita al", "SANTA MONICA 2533 ana_85 @hot mail": "SANTA MONICA 2533",
                                "OLLA VECIN@S": "OLLA VECIN@S", "Ruta 9 km 98.500": "Ruta 9 km 98.500", "Inversión: $ 92.754.317": "Inversión: $ 92.754.317", "-56.19830912": "-56.19830912", "cel. 099-123-456": None}.items():
            self.assertEqual(places.text(value), expected)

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

    def test_yaml_words_that_become_booleans_are_rejected(self):
        import yaml
        with self.assertRaisesRegex(catalog.CatalogError, "Quote words"):
            catalog.validate("x", yaml.safe_load(SOURCE + "extra: {on: column}\n"))

    def test_a_cycle_is_an_error(self):
        with self.assertRaisesRegex(catalog.CatalogError, "Circular"):
            catalog.ordered({"a": {"depends": ["b"]}, "b": {"depends": ["a"]}})


if __name__ == "__main__":
    unittest.main()
