import gzip
import hashlib
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import duckdb

from atlas_data import editions
from atlas_data.fetch import SourceError
from atlas_data.store import LocalStore, read_json, write_json

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))


class Editions(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        environment = mock.patch.dict(os.environ, {"ATLAS_STORE": str(self.root / "store"), "ATLAS_WORK": str(self.root / "work")})
        environment.start()
        self.addCleanup(environment.stop)
        os.environ.pop("ATLAS_BUCKET", None)
        tables = mock.patch.object(editions, "add_site_tables", lambda db, root, notes: db.execute("CREATE TABLE mapa_test AS SELECT 1 AS n") and {"mapa_test": 1})
        tables.start()
        self.addCleanup(tables.stop)
        self.store, self.data = LocalStore(self.root / "store"), self.root / "data"
        for name in editions.NEEDED:
            self.write(name, {"name": name})
        self.release("one")

    def write(self, name, value):
        path = self.data / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(value), encoding="utf-8")

    def release(self, version, mapped=True):
        path = self.root / f"{version}.duckdb"
        db = duckdb.connect(str(path))
        db.execute(f"CREATE TABLE release AS SELECT '{version}' AS version")
        db.close()
        self.store.put(f"releases/{version}/atlas.duckdb", path)
        write_json(self.store, "latest.json", {"version": version, "database": f"releases/{version}/atlas.duckdb"})
        if mapped:
            self.write("pais/mapa.json", {"release": version})

    def database(self, entry):
        path = self.root / "read.duckdb"
        self.store.get(entry["database"], path)
        db = duckdb.connect(str(path), read_only=True)
        self.addCleanup(db.close)
        return db

    def test_publishes_files_and_a_database_with_the_map_tables(self):
        entry, tables = editions.publish(self.store, self.data)
        self.assertEqual(tables, {"mapa_test": 1})
        self.assertEqual(read_json(self.store, editions.LATEST), entry)
        file = entry["files"]["atlas.json"]
        self.assertEqual(json.loads(gzip.decompress((self.root / "store" / file["key"]).read_bytes())), {"name": "atlas.json"})
        self.assertEqual(self.database(entry).execute("SELECT version, n FROM release, mapa_test").fetchall(), [("one", 1)])

    def test_reports_about_people_in_the_street_lose_their_point(self):
        db = duckdb.connect()
        self.addCleanup(db.close)
        db.execute("CREATE TABLE operations_center_requests_requests AS SELECT * FROM (VALUES ('Situación de calle', 'Centro', -56.1::DOUBLE, -34.9::DOUBLE), ('Voluminosos', 'Centro', -56.1, -34.9)) t(kind, neighborhood, lon, lat)")
        editions.protect(db)
        self.assertEqual(db.execute("SELECT * FROM operations_center_requests_requests ORDER BY kind").fetchall(),
                         [("Situación de calle", "Centro", None, None), ("Voluminosos", "Centro", -56.1, -34.9)])

    def test_only_changed_files_are_stored_again(self):
        first, _ = editions.publish(self.store, self.data)
        self.write("atlas.json", {"name": "new"})
        second, _ = editions.publish(self.store, self.data)
        self.assertEqual({n for n in first["files"] if first["files"][n]["key"] != second["files"][n]["key"]}, {"atlas.json"})
        self.assertTrue(self.store.exists(first["files"]["atlas.json"]["key"]))

    def test_an_incomplete_edition_does_not_replace_the_published_one(self):
        first, _ = editions.publish(self.store, self.data)
        (self.data / "facts.json").unlink()
        with self.assertRaisesRegex(SourceError, "facts.json"):
            editions.publish(self.store, self.data)
        self.assertEqual(read_json(self.store, editions.LATEST), first)

    def test_the_map_and_the_database_come_from_the_same_release(self):
        editions.publish(self.store, self.data)
        self.release("two", mapped=False)
        kept, _ = editions.publish(self.store, self.data)
        self.assertEqual(kept["release"], "one")
        self.write("pais/mapa.json", {"release": "unknown"})
        with self.assertRaisesRegex(SourceError, "unknown"):
            editions.publish(self.store, self.data)

    def test_pull_brings_the_published_files_and_checks_them(self):
        self.assertIsNone(editions.pull(self.store, self.root / "copy"))
        entry, _ = editions.publish(self.store, self.data)
        editions.pull(self.store, self.root / "copy")
        self.assertEqual((self.root / "copy/stm/index.json").read_bytes(), (self.data / "stm/index.json").read_bytes())
        (self.root / "store" / entry["files"]["graph.json"]["key"]).write_bytes(gzip.compress(b"{}"))
        with self.assertRaisesRegex(SourceError, "graph.json"):
            editions.pull(self.store, self.root / "other")

    def test_the_notice_leaves_the_hash_of_its_code_in_the_bucket(self):
        store, seen = LocalStore(self.root / "store"), []

        def answer(request, timeout):
            notice = read_json(store, editions.NOTICE)
            self.assertEqual(notice, {"edition": "2026-01-04-abc", "sha256": hashlib.sha256(request.data).hexdigest()})
            seen.append(request.data)
            return io.BytesIO(b'{"edicion": "2026-01-04-abc"}')

        with self.assertRaises(SourceError):
            editions.announce(store)
        write_json(store, editions.LATEST, {"edition": "2026-01-04-abc"})
        with mock.patch.object(editions.urllib.request, "urlopen", answer):
            self.assertEqual(editions.announce(store), "2026-01-04-abc")
            editions.announce(store)
        self.assertRegex(seen[0].decode(), "^[0-9a-f]{64}$")
        self.assertNotEqual(*seen)


class Originals(unittest.TestCase):
    def test_the_map_reads_the_file_that_the_pipelines_saved(self):
        import originals
        from atlas_data import catalog, fetch

        with tempfile.TemporaryDirectory() as folder, mock.patch.dict(os.environ, {"ATLAS_STORE": f"{folder}/store", "ATLAS_WORK": f"{folder}/work"}):
            os.environ.pop("ATLAS_BUCKET", None)
            store, path = LocalStore(f"{folder}/store"), Path(folder) / "crime.csv"
            path.write_text("a;b\n", encoding="utf-8")
            file = fetch.archive(store, "crime-reports", fetch.File("reports", "Crime", "https://example.org/crime.csv", ".csv"), path)
            write_json(store, "state/crime-reports.json", {"files": fetch.dump([file])})
            with mock.patch.object(catalog, "load", lambda: {"crime-reports": {"fetch": {"type": "ckan"}}}):
                target = Path(folder) / "copy.csv"
                self.assertTrue(originals.restore("https://example.org/crime.csv", target))
                self.assertEqual(target.read_text(encoding="utf-8"), "a;b\n")
                self.assertFalse(originals.restore("https://example.org/other.csv", target))
            originals.keep("https://example.org/other.csv", target)
            note, = (json.loads(p.read_text()) for p in (Path(folder) / "work/originals").glob("*.json"))
            self.assertTrue(store.exists(note["original"]))


if __name__ == "__main__":
    unittest.main()
