"""Tiles of a few invented parcels."""
import gzip
import tempfile
import unittest
from pathlib import Path

import duckdb
import mapbox_vector_tile
import shapely
from pmtiles.reader import MmapSource, all_tiles

from atlas_data import parcels


class Parcels(unittest.TestCase):
    def test_every_parcel_is_drawn_with_the_values_of_its_register(self):
        with tempfile.TemporaryDirectory() as folder:
            shapes, register = f"{folder}/shapes.parquet", f"{folder}/register.parquet"
            db = duckdb.connect()
            db.execute("CREATE TABLE m (geometry BLOB, lon DOUBLE, lat DOUBLE, parcel INTEGER, department VARCHAR, locality VARCHAR, regime VARCHAR)")
            for parcel, x in ((1, -54.0), (2, -53.99)):
                db.execute("INSERT INTO m VALUES (?, ?, -34.0, ?, 'RO', 'AA', 'PC')", [shapely.box(x, -34.0005, x + 0.0005, -34).wkb, x, parcel])
            db.execute(f"COPY m TO '{shapes}' (FORMAT parquet)")
            db.execute("CREATE TABLE p AS SELECT 'RO' AS department, 'AA' AS locality, 1 AS parcel, 'CO' AS regime, 300.0 AS land_m2, 0.0 AS built_m2, 9000.0 AS land_value, 9000.0 AS total_value, NULL::INTEGER AS oldest_year, 1 AS units")
            db.execute(f"COPY p TO '{register}' (FORMAT parquet)")
            department, kind, count, lost, matched, bounds, search = parcels.tile("RO", "urbano", shapes, register, folder)
            self.assertEqual((department, kind, count, lost, matched), ("RO", "urbano", 2, 0, 1))
            with (Path(folder) / "ro-urbano.pmtiles").open("rb") as file:
                found = {f["properties"]["padron"]: f["properties"] for _, data in all_tiles(MmapSource(file))
                         for f in mapbox_vector_tile.decode(gzip.decompress(data))["urbano"]["features"]}
            self.assertEqual(found[1], {"padron": 1, "loc": "AA", "reg": "CO", "terreno": 300, "edificado": 0, "vterreno": 9000, "vtotal": 9000, "unidades": 1})
            self.assertEqual(found[2], {"padron": 2, "loc": "AA", "reg": "CO"})
            self.assertEqual(search[0], (1, ["AA", -54.0, -34.0, 300, 0, 9000, 9000, None, 1]))

    def test_an_upload_ends_with_the_manifest(self):
        class Store:
            keys = []

            def put(self, key, path):
                self.keys.append(key)

        with tempfile.TemporaryDirectory() as folder:
            files = Path(folder) / "abc"
            (files / "buscar").mkdir(parents=True)
            for path in (files / "ro-urbano.pmtiles", files / "buscar/0.json", Path(folder) / "manifest.json"):
                path.write_text("{}")
            parcels.upload(Store(), files, "abc")
        self.assertEqual(sorted(Store.keys[:-1]), ["catastro/abc/buscar/0.json", "catastro/abc/ro-urbano.pmtiles"])
        self.assertEqual(Store.keys[-1], "catastro/abc/manifest.json")


if __name__ == "__main__":
    unittest.main()
