"""Stop timetable checks with synthetic rows, without network."""
import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("ingest_stop_times", Path(__file__).with_name("ingest-stop-times.py"))
times = importlib.util.module_from_spec(spec)
spec.loader.exec_module(times)

STOPS = {ident: {"id": ident, "name": name, "coordinates": [-56.18, -34.9]} for ident, name in
         (("1", "Av 18 De Julio Y Ejido"), ("2", "Colonia - Rio Branco"), ("3", "Plaza"))}
LINES = [{"line": "183", "variants": [{"shapeIds": ["9"], "destination": "Paso Molino", "direction": "0"}]}]
SHAPES = {"9": [[-56.18, -34.9], [-56.175, -34.9], [-56.17, -34.9]]}


def trip(day, departure, passes, marker="N", variant="9"):
    return [[str(day), variant, str(departure), str(i + 1), str(i + 1), str(time), marker] for i, time in enumerate(passes)]


class StopTimeChecks(unittest.TestCase):
    def build(self, rows):
        return times.build(rows, STOPS, LINES, SHAPES)

    def test_trips_keep_order_and_share_profiles(self):
        index, documents, skipped = self.build(trip(1, 10000, [1000, 1005, 1010]) + trip(2, 11000, [1100, 1105, 1110]))
        variant = documents["183"][0]
        self.assertEqual(variant["stops"], ["1", "2", "3"])
        self.assertEqual(variant["profiles"], [[5, 5]])
        self.assertEqual(variant["trips"], [[10000, 0, 600, 0, 0], [11000, 2, 660, 0, 0]])
        self.assertEqual(variant["shape"], [[-56.18, -34.9], [-56.17, -34.9]])
        self.assertEqual([row[:2] for row in index], [["1", "Av 18 de Julio y Ejido"], ["2", "Colonia y Rio Branco"]])
        self.assertEqual(skipped, 0)

    def test_midnight_splits_by_calendar_day(self):
        rows = trip(1, 23550, [2355, 0, 5]) + trip(1, 100, [10, 15, 20]) + trip(3, 200, [20, 25, 30], "*")
        records = self.build(rows)[1]["183"][0]["trips"]
        self.assertEqual([row[:4] for row in records], [[23550, 0, 1435, 0], [23550, 1, 0, 1], [100, 1, 10, 0], [200, 4, 20, 0]])

    def test_rejects_damaged_timetables(self):
        good = trip(1, 10000, [1000, 1005, 1010])
        with self.assertRaisesRegex(ValueError, "saltea"):
            self.build(good + [good[0][:2] + ["11000"] + good[0][3:], good[2][:2] + ["11000"] + good[2][3:]])
        with self.assertRaisesRegex(ValueError, "Hora"):
            self.build(trip(1, 10000, [1000, 1075, 1110]))
        with self.assertRaisesRegex(ValueError, "sin recorrido"):
            self.build(good + trip(1, 10000, [1000, 1005], variant="77"))
        with self.assertRaisesRegex(ValueError, "medianoche"):
            self.build(trip(2, 23550, [2355, 0, 5]))


if __name__ == "__main__":
    unittest.main()
