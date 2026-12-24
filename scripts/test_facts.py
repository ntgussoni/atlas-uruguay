import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("facts", Path(__file__).with_name("build-facts.py"))
facts = importlib.util.module_from_spec(spec)
spec.loader.exec_module(facts)


class SpearmanTest(unittest.TestCase):
    def test_tied_ranks_and_direction(self):
        self.assertEqual(facts.rank([4, 2, 2, 8]), [3, 1.5, 1.5, 4])
        self.assertEqual(facts.spearman([(2, 7), (2, 7), (4, 4), (8, 2)], 4), -1)

    def test_sparse_or_constant_series_have_no_coefficient(self):
        self.assertIsNone(facts.spearman([(1, 1), (2, 2)], 12))
        self.assertIsNone(facts.spearman([(3, 1), (3, 2), (3, 4)], 3))

    def test_interannual_reference_preserves_month(self):
        self.assertEqual(facts.year_ago("2026-01"), "2025-01")

    def test_spatial_reference_requires_continuous_coverage(self):
        self.assertTrue(facts.consecutive(["2025-11", "2025-12", "2026-01"]))
        self.assertFalse(facts.consecutive(["2025-11", "2026-01"]))


class FactsSnapshotTest(unittest.TestCase):
    def setUp(self):
        root = facts.ROOT / "public/data"
        self.release = facts.load(root / "facts.json")
        self.security = facts.load(root / "security.json")

    def test_plan_requires_a_hypothesis_per_view_and_a_use_before_calculating(self):
        plan = facts.load(facts.PLAN)
        facts.validate_plan(plan)
        first = next(c for c in plan if "monthly" in c["hypothesis"])
        for bad in (dict(first, purpose=" "), dict(first, note=""),
                    dict(first, hypothesis={"cross": "Solo barrios"}),
                    dict(first, hypothesis={"monthly": " ", "cross": "Una hipótesis"})):
            with self.assertRaises(ValueError):
                facts.validate_plan([bad])
        with self.assertRaises(ValueError):
            facts.validate_plan([first, first])

    def test_every_reviewed_comparison_is_published_with_its_purpose_and_limits(self):
        plan = facts.load(facts.PLAN)
        comparisons = self.release["comparisons"]
        self.assertEqual([c["id"] for c in comparisons], [c["id"] for c in plan])
        self.assertNotIn("alumbrado-arbolado", {c["id"] for c in comparisons})
        for definition, item in zip(plan, comparisons):
            for key in ("question", "hypothesis", "purpose", "note"):
                self.assertEqual(item[key], definition[key])
            self.assertEqual("monthly" in item, "monthly" in item["hypothesis"])
            self.assertEqual([layer["id"] for layer in item["layers"]], [layer[0] for layer in definition["layers"]])

    def test_comparisons_use_the_published_series_and_night_counts(self):
        data = facts.load(facts.ROOT / "public/data/atlas.json")
        comparisons = self.release["comparisons"]
        self.assertEqual(len({c["id"] for c in comparisons}), len(comparisons))
        night = [c for c in comparisons if "securityMap" in c]
        self.assertEqual([c for c in comparisons if "monthly" not in c], night)
        self.assertEqual(len(night), 3)
        for item in night:
            window = item["cross"]
            self.assertNotIn("previous", window)
            self.assertEqual(len(window["counts"]), 62)
            layer = self.security["mapas"][item["securityMap"]]
            self.assertEqual(window, facts.night_comparison(item, layer))
            self.assertEqual(item["allHours"]["periods"], window["periods"])
            rows = {r["id"]: r for r in layer["filas"]}
            rates = []
            for index, (area, population, reports, crimes) in enumerate(window["counts"]):
                self.assertEqual(reports, sum(data["values"]["lighting"][m].get(area, 0) for m in window["periods"]))
                self.assertEqual(crimes, rows[area]["noche"])
                self.assertEqual(item["allHours"]["counts"][index], [area, population, reports, rows[area]["todo"]])
                rates.append((reports * 1000 / population, crimes * 1000 / population))
            self.assertEqual(window["rho"], facts.spearman(rates, 20))

    def test_night_pairs_reject_misaligned_dates_and_missing_or_impossible_counts(self):
        layer = self.security["mapas"]["arrebatos"]
        item = next(c for c in self.release["comparisons"] if c.get("securityMap") == "arrebatos")
        for change in ({"hasta": "1999-01"}, {"filas": layer["filas"][:-1]},
                       {"filas": [dict(row, noche=row["todo"] + 1) for row in layer["filas"]]}):
            with self.subTest(field=next(iter(change))), self.assertRaises(ValueError):
                facts.night_comparison(item, {**layer, **change})
