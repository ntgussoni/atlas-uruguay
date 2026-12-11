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
