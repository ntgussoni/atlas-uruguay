"""Walking times on a small grid of streets."""
import unittest
from unittest import mock

import numpy
import shapely

from atlas_data import walking


class Walking(unittest.TestCase):
    def setUp(self):
        # Metres instead of degrees keep the numbers easy to follow.
        patch = mock.patch.object(walking, "project", lambda x, y: numpy.column_stack([x, y]))
        patch.start()
        self.addCleanup(patch.stop)

    def test_the_walk_follows_the_streets(self):
        corner = walking.Streets([shapely.LineString([(0, 0), (800, 0)]), shapely.LineString([(800, 0), (800, 800)])])
        homes = corner.nearest(numpy.array([[0.0, 40.0], [800.0, 400.0]]))
        minutes = corner.minutes(homes, numpy.array([[800.0, 800.0]]))
        # 40 m to the street and 1,600 m along two sides, not 1,100 m across.
        numpy.testing.assert_allclose(minutes, [1640 / 80, 5], atol=0.01)

    def test_a_long_or_impossible_walk_stops_at_the_limit(self):
        street = walking.Streets([shapely.LineString([(0, 0), (30000, 0)])])
        homes = street.nearest(numpy.array([[0.0, 0.0], [0.0, 5000.0]]))
        self.assertEqual(street.minutes(homes, numpy.array([[30000.0, 0.0]])).tolist(), [walking.LONGEST] * 2)
        self.assertEqual(street.minutes(homes, numpy.array([[0.0, 9000.0]])).tolist(), [walking.LONGEST] * 2)

    def test_the_middle_counts_people_and_not_places(self):
        self.assertEqual(walking.middle([1, 2, 30], [1, 1, 10]), 30)
        self.assertIsNone(walking.middle([1], [0]))


if __name__ == "__main__":
    unittest.main()
