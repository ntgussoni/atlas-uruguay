"""GTFS ingestion checks using synthetic ZIPs, without network or credentials."""
import importlib.util
import tempfile
import unittest
import zipfile
from pathlib import Path

spec = importlib.util.spec_from_file_location("ingest_gtfs", Path(__file__).with_name("ingest-gtfs.py"))
gtfs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gtfs)

TABLES = {
    "routes.txt": 'route_id,route_short_name,route_long_name\nr1,522,"Centro, Puerto"\n',
    "stops.txt": "stop_id,stop_name,stop_lat,stop_lon\ns1,Plaza,-34.9,-56.18\n",
    "trips.txt": "route_id,service_id,trip_id,shape_id\nr1,weekday,t1,shape1\n",
    "stop_times.txt": "trip_id,stop_id,stop_sequence,arrival_time,departure_time\nt1,s1,1,25:10:00,25:10:00\n",
    "shapes.txt": "shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nshape1,-34.91,-56.19,2\nshape1,-34.9,-56.18,1\n",
}


class GTFSChecks(unittest.TestCase):
    def build(self, changes=None, missing=None):
        tables = {**TABLES, **(changes or {})}
        if missing:
            del tables[missing]
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "feed.zip"
            with zipfile.ZipFile(path, "w") as archive:
                for name, content in tables.items():
                    archive.writestr(name, "\ufeff" + content)
            return gtfs.build(path)

    def test_csv_quotes_bom_and_shape_order(self):
        manifest, geo = self.build()
        self.assertEqual(manifest["counts"], {"routes": 1, "stops": 1, "trips": 1, "stopTimes": 1, "shapes": 1})
        self.assertEqual(manifest["routes"][0]["name"], "Centro, Puerto")
        self.assertEqual(len(manifest["sha256"]), 64)
        self.assertNotIn("observedAt", manifest)
        self.assertEqual(geo["features"][0]["properties"]["lines"], ["522"])
        self.assertEqual(geo["features"][0]["geometry"]["coordinates"], [[-56.18, -34.9], [-56.19, -34.91]])

    def test_regular_week_uses_clock_day_and_excludes_terminal_and_no_pickup(self):
        calendar = [dict.fromkeys(gtfs.DAYS, "0")]
        calendar[0].update(service_id="sun", sunday="1")
        def departure(sequence, time, pickup="0"):
            return dict(trip_id="t", stop_id="s", stop_sequence=str(sequence), departure_time=time, pickup_type=pickup)
        rows = [departure(4, "25:15:00"), departure(1, "23:55:00"),
                departure(3, "25:10:00"), departure(2, "24:05:00", "1")]
        result = gtfs.weekly_schedule(calendar, {"t": "sun"}, {"s": {"id": "s"}}, rows)
        counts = result["stops"][0]["departures"]
        self.assertEqual(len(counts), 168)
        self.assertEqual((counts[167], counts[1], sum(counts)), (1, 1, 2))

    def test_missing_required_table(self):
        with self.assertRaisesRegex(ValueError, "Falta shapes.txt"):
            self.build(missing="shapes.txt")

    def test_published_feed_validity(self):
        manifest, geo = self.build({"feed_info.txt":
            "feed_publisher_name,feed_publisher_url,feed_lang,feed_start_date,feed_end_date,feed_version\n"
            "STM,https://montevideo.gub.uy,es,20261207,20270107,1.1\n"})
        self.assertEqual(manifest["feed"]["validFrom"], "2026-12-07")
        self.assertEqual(manifest["feed"]["validThrough"], "2027-01-07")
        self.assertEqual(geo["feed"], manifest["feed"])

    def test_reversed_feed_validity(self):
        with self.assertRaisesRegex(ValueError, "vigencia invertida"):
            self.build({"feed_info.txt":
                "feed_publisher_name,feed_publisher_url,feed_lang,feed_start_date,feed_end_date\n"
                "STM,https://montevideo.gub.uy,es,20270107,20261207\n"})

    def test_broken_trip_reference(self):
        with self.assertRaisesRegex(ValueError, "sin línea válida"):
            self.build({"trips.txt": TABLES["trips.txt"].replace("r1,weekday", "missing,weekday")})

    def test_broken_stop_reference(self):
        with self.assertRaisesRegex(ValueError, "sin viaje o parada"):
            self.build({"stop_times.txt": TABLES["stop_times.txt"].replace("t1,s1", "t1,missing")})

    def test_bad_coordinates_or_duplicate_sequences(self):
        with self.assertRaisesRegex(ValueError, "Coordenada o secuencia"):
            self.build({"shapes.txt": TABLES["shapes.txt"].replace("-34.91", "nan")})
        with self.assertRaisesRegex(ValueError, "Coordenada o secuencia"):
            self.build({"shapes.txt": TABLES["shapes.txt"].replace("-56.19,2", "-56.19,1")})

    def test_empty_feed(self):
        with self.assertRaisesRegex(ValueError, "vacío"):
            self.build({name: value.splitlines()[0] + "\n" for name, value in TABLES.items()})


if __name__ == "__main__":
    unittest.main()
