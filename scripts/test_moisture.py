import importlib.util
import unittest
from datetime import date, timedelta
from pathlib import Path

import numpy as np
from PIL import Image

spec = importlib.util.spec_from_file_location("moisture", Path(__file__).with_name("build-moisture.py"))
moisture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(moisture)


def colors(count):
    entries = "".join(f'<ColorMapEntry rgb="{i},0,0" transparent="false" value="[{i / 1000},{(i + 2) / 1000})"/>' for i in range(1, count + 1))
    return f'<ColorMaps><ColorMapEntry rgb="0,0,0" transparent="true" value="[-9999]"/>{entries}<ColorMapEntry rgb="80,80,80" transparent="false" value="[0.700,+INF)"/></ColorMaps>'


def series(values, start=date(2015, 4, 1), end=date(2026, 12, 28)):
    """The same value on every day of a year."""
    return {start + timedelta(days=i): values[(start + timedelta(days=i)).year] for i in range((end - start).days + 1)}


class Moisture(unittest.TestCase):
    def test_colors_turn_back_into_values(self):
        table = moisture.color_values(colors(250))
        picture = Image.new("RGBA", (2, 1), (10, 0, 0, 255))
        picture.putpixel((1, 0), (0, 0, 0, 0))
        values = moisture.measure(picture, table)
        self.assertAlmostEqual(values[0, 0], 0.011)
        self.assertTrue(np.isnan(values[0, 1]))
        with self.assertRaises(ValueError):
            moisture.measure(Image.new("RGBA", (2, 1), (1, 2, 3, 255)), table)
        with self.assertRaises(ValueError):
            moisture.color_values(colors(20))

    def test_closer_than_one_color_step_is_a_tie(self):
        self.assertEqual(moisture.compare(0.2, [0.202] + [0.3] * 10), {"clase": "entre-secos", "masHumedos": 10, "similares": 1, "masSecos": 0})
        self.assertEqual(moisture.compare(0.2, [0.3] * 11)["clase"], "mas-seco")

    def test_classes_are_the_same_on_both_sides(self):
        kinds = [moisture.compare(0.2, [0.3] * wetter + [0.1] * (11 - wetter))["clase"] for wetter in range(11, -1, -1)]
        self.assertEqual(kinds, ["mas-seco", "entre-secos", "entre-secos", "seco", "seco", "habitual", "habitual", "humedo", "humedo", "entre-humedos", "entre-humedos", "mas-humedo"])

    def test_the_same_dates_of_other_years(self):
        days = {date(2024, 2, 28), date(2024, 2, 29), date(2023, 2, 28), date(2025, 12, 30), date(2026, 1, 2)}
        self.assertEqual(moisture.matching([date(2024, 2, 28), date(2024, 2, 29)], -1, days), [date(2023, 2, 28)])
        # A week that crosses the new year stays together.
        self.assertEqual(moisture.matching([date(2026, 12, 30), date(2027, 1, 2)], -1, days), [date(2025, 12, 30), date(2026, 1, 2)])

    def test_summary_of_a_department(self):
        values = {year: 0.3 + (year - 2015) / 1000 * 5 for year in range(2015, 2027)}
        values[2026] = 0.25
        daily = series(values)
        row = moisture.summarize(daily, sorted(daily), 2015, 2026)
        self.assertEqual((row["clase"], row["masHumedos"], len(row["anios"]), row["diferenciaMm"], row["cambioMm"], row["tendencia"]), ("mas-seco", 11, 11, -75, 0, "estable"))
        self.assertEqual((len(row["curva"]), row["curva"][-1][0], row["curva"][-1][1]), (53, "2026-12-28", 0.25))

    def test_a_week_with_few_days_or_years_has_no_comparison(self):
        daily = series({year: 0.3 for year in range(2015, 2027)})
        for day in range(23, 28):
            del daily[date(2026, 12, day)]
        self.assertIsNone(moisture.summarize(daily, sorted(daily), 2015, 2026))
        short = series({year: 0.3 for year in range(2015, 2027)}, start=date(2020, 1, 1))
        self.assertIsNone(moisture.summarize(short, sorted(short), 2020, 2026))

    def test_a_series_that_loses_days_keeps_the_published_files(self):
        days = [date(2026, 1, 1) + timedelta(days=i) for i in range(100)]
        published = [day.isoformat() for day in days]
        moisture.review(days, published)
        for worse in (days[:90], days[:-1]):
            with self.assertRaises(ValueError):
                moisture.review(worse, published)


if __name__ == "__main__":
    unittest.main()
