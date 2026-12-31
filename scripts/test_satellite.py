import importlib.util
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

import numpy as np
from PIL import Image

spec = importlib.util.spec_from_file_location("satellite", Path(__file__).with_name("build-satellite.py"))
satellite = importlib.util.module_from_spec(spec)
spec.loader.exec_module(satellite)
BOX = (*satellite.mercator(*satellite.BOUNDS[:2]), *satellite.mercator(*satellite.BOUNDS[2:]))


class Satellite(unittest.TestCase):
    def test_reads_every_kind_of_interval(self):
        days = satellite.available([("2026-01-30", "2026-02-01", "P1D"), ("2026-03-01", "2026-05-01", "P1M"), ("2023-01-01", "2024-01-01", "P1Y")])
        self.assertEqual([day.isoformat() for day in days], ["2023-01-01", "2024-01-01", "2026-01-30", "2026-01-31", "2026-02-01", "2026-03-01", "2026-04-01", "2026-05-01"])
        with self.assertRaises(ValueError):
            satellite.available([("2026-01-01", "2026-01-09", "P8D")])

    def test_rounds_do_not_overlap_and_the_open_one_goes_back_a_whole_round(self):
        days = satellite.available([("2026-06-17", "2026-07-15", "P1D")])
        rounds = satellite.windows({"modo": "mosaico", "dias": 12, "desde": "2026-06-17"}, days)
        self.assertEqual([(a.isoformat(), b.isoformat(), len(c)) for a, b, c in rounds],
                         [("2026-06-17", "2026-06-28", 12), ("2026-06-29", "2026-07-10", 12), ("2026-07-04", "2026-07-15", 12)])

    def test_months_and_chosen_days(self):
        days = satellite.available([("2026-01-01", "2026-02-15", "P1D")])
        self.assertEqual([b.isoformat() for _, b, _ in satellite.windows({"modo": "foto", "desde": "2026-01-01"}, days)], ["2026-01-31", "2026-02-15"])
        self.assertEqual([b.isoformat() for _, b, _ in satellite.windows({"modo": "dia", "fechas": [1, 21]}, days)], ["2026-01-01", "2026-01-21", "2026-02-01", "2026-02-15"])

    def test_the_newest_radar_and_the_clearest_photo_go_on_top(self):
        inside = np.ones((10, 10), bool)
        half, most, none = np.zeros_like(inside), np.zeros_like(inside), np.zeros_like(inside)
        half[:5], most[1:] = True, True
        masks = {date(2026, 1, 3): half, date(2026, 1, 1): most, date(2026, 1, 2): none}
        self.assertEqual(satellite.mosaic(masks, inside, True), ([date(2026, 1, 1), date(2026, 1, 3)], 100.0))
        self.assertEqual(satellite.mosaic(masks, inside, False), ([date(2026, 1, 3), date(2026, 1, 1)], 100.0))

    def test_clouds_and_empty_corners_do_not_count_as_ground(self):
        picture = Image.new("RGBA", (4, 1))
        for x, color in enumerate([(240, 240, 245, 255), (70, 90, 50, 255), (0, 0, 0, 255), (0, 0, 0, 0)]):
            picture.putpixel((x, 0), color)
        self.assertEqual(satellite.seen("foto", picture).tolist(), [[False, True, False, False]])
        self.assertEqual(satellite.seen("mosaico", picture).tolist(), [[True, True, True, False]])

    def test_the_extent_holds_the_pixels(self):
        pixels = np.zeros((330, 300), bool)
        pixels[100:200, 100:200] = True
        west, south, east, north = satellite.extent(pixels, BOX)
        self.assertTrue(satellite.BOUNDS[0] < west < -56.7 and -55 < east < satellite.BOUNDS[2] and south < -32.5 and north > -32)

    def test_an_empty_image_gives_its_place_to_a_near_day(self):
        inside, asked = np.ones((4, 4), bool), []

        def image(layer, day, box, size):
            asked.append(day)
            return Image.new("RGBA", size, (0, 0, 0, 0) if day in ("2023-10-01", "2023-11-04") else (9, 9, 9, 255))

        layer = {"id": "sat-luces", "capa": "LUCES", "modo": "dia", "fechas": [1]}
        old = [{"desde": "2023-09-01", "hasta": "2023-09-01", "imagenes": []}, {"desde": "2023-10-01", "hasta": "2023-10-01", "imagenes": []}]
        with mock.patch.object(satellite, "image", image):
            rows = satellite.periods(layer, [("2023-09-01", "2023-11-04", "P1D")], old, inside, BOX, date(2026, 12, 31))
            self.assertEqual([row["hasta"] for row in rows], ["2023-09-01", "2023-10-02", "2023-11-01", "2023-11-03"])
            asked.clear()
            satellite.periods(layer, [("2023-09-01", "2023-11-04", "P1D")], rows, inside, BOX, date(2026, 12, 31))
        self.assertEqual(asked, ["2023-10-01", "2023-10-02", "2023-11-04", "2023-11-03"])

    def test_a_layer_that_loses_periods_keeps_the_published_file(self):
        layer = lambda count: {"id": "sat-agua", "periodos": [{"hasta": f"2026-{month:02}-01"} for month in range(1, count + 1)]}
        satellite.review([layer(12)], {"capas": [layer(11)]})
        for worse in (layer(5), layer(10), layer(0)):
            with self.assertRaises(ValueError):
                satellite.review([worse], {"capas": [layer(11)]})


if __name__ == "__main__":
    unittest.main()
