import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("traffic", Path(__file__).with_name("build-traffic.py"))
traffic = importlib.util.module_from_spec(spec)
spec.loader.exec_module(traffic)


class TrafficTest(unittest.TestCase):
    def test_divided_avenue_is_one_corner_and_distant_crossings_stay_unlocated(self):
        corner_of, members = traffic.group_corners([
            (1, 2, (0, 0)), (2, 1, (40, 0)),  # two carriageways
            (3, 4, (1000, 0)), (3, 4, (2000, 0)),  # the same streets cross twice
        ])
        self.assertEqual(sorted(members[corner_of[frozenset((1, 2))]]), [(0, 0), (40, 0)])
        self.assertNotIn(frozenset((3, 4)), corner_of)
        self.assertEqual(len(members), 3)

    def test_fines_are_split_by_origin_and_article(self):
        self.assertEqual(traffic.fine_kind("1", "103", "2", "MNL"), "velocidadRoja")
        self.assertEqual(traffic.fine_kind("1", "106", "1", ""), "velocidadRoja")
        self.assertEqual(traffic.fine_kind("1", "103", "2", "CGM"), "camaras")
        self.assertIsNone(traffic.fine_kind("1", "103", "2", "RIM"))
        self.assertIsNone(traffic.fine_kind("1", "103", "1", "MNL"))
        self.assertEqual(traffic.fine_kind("1", "110", "A", "MNL"), "estacionar")

    def test_partial_correlation_removes_a_shared_factor(self):
        control = list(range(40))
        a = [c + (5 if c % 2 else 0) for c in control]
        b = [c + (5 if c % 4 < 2 else 0) for c in control]
        self.assertGreater(traffic.spearman(a, b), 0.9)
        self.assertLess(abs(traffic.spearman(a, b, control)), 0.3)


if __name__ == "__main__":
    unittest.main()
