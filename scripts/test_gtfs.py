"""GTFS ingestion checks using synthetic ZIPs, without network or credentials."""
import importlib.util
import tempfile
import unittest
import zipfile
from datetime import date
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
    def build(self, changes=None, missing=None, explorer=None):
        tables = {**TABLES, **(changes or {})}
        if missing:
            del tables[missing]
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "feed.zip"
            with zipfile.ZipFile(path, "w") as archive:
                for name, content in tables.items():
                    archive.writestr(name, "\ufeff" + content)
            return gtfs.build(path, explorer=explorer)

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

    def test_explorer_preserves_variants_stops_and_origin_departures(self):
        explorer = {}
        self.build({
            "stops.txt": TABLES["stops.txt"] + "s2,Terminal,-34.91,-56.19\n",
            "trips.txt": "route_id,service_id,trip_id,shape_id,direction_id,trip_headsign\nr1,sun,t1,shape1,0,Terminal\n",
            "stop_times.txt": "trip_id,stop_id,stop_sequence,arrival_time,departure_time\nt1,s2,2,25:30:00,25:30:00\nt1,s1,1,25:10:00,25:10:00\n",
            "calendar.txt": "service_id,start_date,end_date,monday,tuesday,wednesday,thursday,friday,saturday,sunday\nsun,20261207,20270107,0,0,0,0,0,0,1\n",
        }, explorer=explorer)
        line = explorer["lines"]["lines"][0]
        variant = line["variants"][0]
        self.assertEqual((variant["direction"], variant["destination"], variant["shapeIds"]), ("0", "Terminal", ["shape1"]))
        self.assertEqual((variant["originIds"], variant["terminalIds"], variant["stopIds"]), (["s1"], ["s2"], ["s1", "s2"]))
        self.assertEqual((line["departures"][1], sum(line["departures"])), (1, 1))
        self.assertEqual(line["departures"], variant["departures"])

    def test_corridors_count_distinct_lines_between_vertices(self):
        def feature(line, coordinates):
            return {"geometry": {"coordinates": coordinates}, "properties": {"lines": [line]}}
        points = [[-56.1801, -34.9001], [-56.1751, -34.9001]]
        cells = gtfs.corridor_cells([feature("CE1", points), feature("ce1", points[::-1]), feature("522", points)])
        self.assertGreater(len(cells), 3)
        self.assertTrue(all(cell["properties"] == {"count": 2, "lines": ["522", "CE1"]} for cell in cells))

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

    def test_validity_covers_the_next_run(self):
        feed = {"validThrough": "2027-01-07"}
        gtfs.check_validity(feed, date(2026, 12, 30), 7)
        gtfs.check_validity(feed, date(2027, 1, 7))
        with self.assertRaisesRegex(ValueError, "vence antes de la próxima"):
            gtfs.check_validity(feed, date(2027, 1, 6), 7)
        with self.assertRaisesRegex(ValueError, "ya venció"):
            gtfs.check_validity(feed, date(2027, 1, 8), 7)
        with self.assertRaisesRegex(ValueError, "no declara"):
            gtfs.check_validity({}, date(2027, 1, 8))

    def test_replacement_rejects_regressions(self):
        def manifest(end="2027-02-07", trips=100):
            return {"feed": {"validThrough": end}, "counts": {"trips": trips}}
        week = {"stops": [{"departures": [1] * 168}]}
        previous, day = manifest("2027-01-07"), date(2026, 12, 23)
        gtfs.check_replacement(manifest(trips=80), week, previous, day)
        for new, frequency, message in (
            (manifest("2026-12-22"), week, "ya venció"),
            (manifest("2027-01-06"), week, "retrocedió"),
            (manifest(trips=60), week, "Cambio inesperado"),
            (manifest(trips=200), week, "Cambio inesperado"),
            (manifest(), {"stops": [{"departures": [1] * 144 + [0] * 24}]}, "sunday"),
        ):
            with self.subTest(message), self.assertRaisesRegex(ValueError, message):
                gtfs.check_replacement(new, frequency, previous, day)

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
