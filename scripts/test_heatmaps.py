"""Cross-check public cells against the source inventories."""
import importlib.util
import json
import math
import unittest
from pathlib import Path
from statistics import median

spec = importlib.util.spec_from_file_location("heatmaps", Path(__file__).with_name("build-heatmaps.py"))
heat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(heat)


def snapshot(name):
    return json.loads((heat.ROOT / name).read_bytes())


class HeatChecks(unittest.TestCase):
    def test_published_access_distances(self):
        data = snapshot("access.json")
        self.assertEqual(data["inputs"], heat.hashes(heat.ROOT, data["inputs"]))
        sample = next(row for row in data["cells"] if row["area"] == "Centro")
        x, y = map(int, sample["id"].split("-"))
        origin = x + 125, y + 125
        for index, sources in enumerate(data["categories"].values()):
            nearest = min(math.dist(origin, heat.PROJECT(*f["geometry"]["coordinates"][:2]))
                          for source in sources for f in snapshot(source + ".geojson")["features"])
            self.assertAlmostEqual(sample["metres"][index], nearest, delta=0.051)

            place = data["places"][sample["nearest"][index]]
            self.assertIn(place["source"], sources)
            self.assertAlmostEqual(math.dist(origin, heat.PROJECT(*place["coordinates"])), nearest, delta=0.01)

    def test_distinct_bus_lines_within_each_radius(self):
        data = snapshot("access.json")
        stops = snapshot("bus-stops.geojson")["features"]
        for area in ("Centro", "Casavalle", "Pocitos"):
            sample = next(row for row in data["cells"] if row["area"] == area)
            origin = [int(n) + 125 for n in sample["id"].split("-")]
            listed = []
            for radius, band in zip(data["lineRadii"], sample["lineBands"]):
                expected = {line for stop in stops
                            if math.dist(origin, heat.PROJECT(*stop["geometry"]["coordinates"])) <= radius
                            for line in stop["properties"]["lines"]}
                listed.extend(band)
                self.assertEqual(sorted(expected), sorted(listed))

    def test_land_uses_median_of_verified_land_per_square_metre(self):
        data = snapshot("land.json")
        self.assertEqual(data["inputs"], heat.hashes(heat.ROOT, data["inputs"]))
        sample = next(row for row in data["cells"] if row["area"] == "Centro" and row["count"] > 5)
        x, y = map(int, sample["id"].split("-"))
        values = []
        for prefix in snapshot("avaluos/manifest.json")["prefixes"]:
            locations = snapshot(f"padrones/lookup-{prefix}.json")
            for key, amounts in snapshot(f"avaluos/padron-{prefix}.json")["values"].items():
                (west, south, east, north), attributes = locations[key]
                px, py = heat.PROJECT((west + east) / 2, (south + north) / 2)
                if x <= px < x + 250 and y <= py < y + 250:
                    values.append(amounts[0] / attributes[1])
        self.assertEqual(sample["count"], len(values))
        self.assertEqual(sample["value"], round(median(values), 2))


class UrbanChecks(unittest.TestCase):
    def test_scoring_and_routing_revisions_are_current(self):
        for name in ("urban.json", "urban-drive.json"):
            data = snapshot(name)
            self.assertEqual(data["method"], heat.hashes(Path(__file__).resolve().parents[1], data["method"]))


    def test_population_and_service_at_zone_points(self):
        data = snapshot("urban.json")
        self.assertEqual(data["inputs"], heat.hashes(heat.ROOT, data["inputs"]))
        census = snapshot("urban-census.geojson")["features"]
        self.assertEqual([(z["id"], z["population"]) for z in data["zones"]],
                         [(f["properties"]["id"], f["properties"]["population"]) for f in census])
        stops = snapshot("frequency.json")["stops"]
        for z in data["zones"][::959]:
            nearby = [s for s in stops if math.dist(heat.PROJECT(*z["center"]), heat.PROJECT(*s["coordinates"])) <= 400]
            self.assertEqual(z["departures"], [max((s["departures"][h] for s in nearby), default=0) for h in range(168)])
            self.assertEqual(len(set(z["nearby"])), len(z["nearby"]))
            self.assertEqual(len(z["walkMetres"]), len(z["nearby"]))
            for index, distance in zip(z["nearby"], z["walkMetres"]):
                self.assertLessEqual(distance, 1200)
                other = data["zones"][index]
                self.assertGreater(other["population"], 0)
                self.assertIsNotNone(other["metres"])
                self.assertLessEqual(math.dist(heat.PROJECT(*z["site"]), heat.PROJECT(*other["center"])), distance + 1)

    def test_walks_along_streets_with_offset_and_distance_limit(self):
        import urban
        lines = [heat.shapely.LineString([(0, 0), (600, 0)]), heat.shapely.LineString([(600, 0), (600, 900)])]
        points = heat.shapely.points([(50, 20), (610, 600), (600, 750), (20, 230)])
        graph, offsets, _ = urban.network(lines, points)
        nearby = dict(urban.routes(graph, [(offsets[0], 0)], 1200))
        self.assertAlmostEqual(nearby[1] + offsets[1], 1180)
        self.assertNotIn(2, nearby)
        self.assertNotIn(3, nearby)

    def test_existing_and_proposed_sites_use_the_same_street_projection(self):
        import urban
        lines = [heat.shapely.LineString([(0, 0), (1200, 0)])]
        points = heat.shapely.points([(0, 40), (1050, 150), (1050, 0)])
        graph, offsets, _ = urban.network(lines, points)
        existing = urban.site_distances(graph, [1], offsets, {0}, 1)
        proposed = dict(urban.routes(graph, [(0, 2)]))[0] + offsets[0]
        self.assertEqual(existing, [1090])
        self.assertEqual(existing[0], proposed)

    def test_sidewalk_metres_follow_the_shortest_route(self):
        import urban
        line = heat.shapely.LineString
        lines = [line([(0, 0), (400, 0)]), line([(400, 0), (400, 200)]), line([(0, 0), (0, 900), (400, 900), (400, 200)])]
        # Both sides of the first street, half of the second and all of the long detour.
        survey = [(line([(0, 10), (400, 10)]), "aceptable"), (line([(0, -10), (400, -10)]), "sin-vereda"),
                  (line([(410, 100), (410, 200)]), "regular"), (line([(-10, 100), (-10, 800)]), "inadecuada")]
        shares = urban.surveyed_streets(lines, survey)
        for share, expected in zip(shares[0], (1, 0, 0.5)):
            self.assertAlmostEqual(share, expected, delta=0.02)
        edges = {}
        graph, offsets, _ = urban.network(lines, heat.shapely.points([(0, 0), (400, 200)]), edges)
        distance, metres = urban.sidewalk_routes(graph, edges, [(0, 1)], shares)[0]
        self.assertAlmostEqual(distance, 600)
        for value, expected in zip(metres, (600, 500, 100, 200)):
            self.assertAlmostEqual(value, expected, delta=10)

    def test_sidewalk_metres_never_exceed_the_walk(self):
        for zone in snapshot("urban.json")["zones"]:
            for door, (street, surveyed, regular, poor) in zip(zone["doorMetres"] or [], zone["sidewalkMetres"] or []):
                self.assertLessEqual(street, door + 1)
                self.assertLessEqual(surveyed, street + 1)
                self.assertLessEqual(regular + poor, surveyed + 1)

    def test_investment_sources_and_filters(self):
        data = snapshot("urban.json")
        self.assertEqual(list(data["sources"])[:6], data["categories"])
        self.assertEqual(len(data["sources"]) + len(data["variants"]), len(next(z["metres"] for z in data["zones"] if z["metres"])))
        for key in ("policia", "bomberos", "genero", "cargadores", "contenedores", "docentes"):
            source = data["sources"][key][0]
            eligible = {f["properties"]["assetId"]: f["geometry"]["coordinates"][:2]
                        for f in snapshot(source + ".geojson")["features"]
                        if (key != "cargadores" or f["properties"]["kind"] == "Público")
                        and (key != "contenedores" or not f["properties"]["inactivityReason"])}
            points = data["inventory"][source]
            self.assertEqual(data["matched"][key], [len(points), len(eligible)])
            for ident, _, lon, lat in points:
                self.assertEqual([lon, lat], eligible[ident])

    def test_scenario_reference_subsets(self):
        data = snapshot("urban.json")
        schedules = snapshot("frequency.json")["stops"]
        connected = {row[0] for row in data["inventory"]["bus-stops"]}
        for key, slot in [("lunes8", 8), ("domingo22", 166)]:
            frequent = {stop["id"] for stop in schedules if stop["departures"][slot] >= 6}
            self.assertEqual(set(data["variants"][key]["ids"]), frequent & connected)
        primary = {f["properties"]["assetId"] for f in snapshot("health-centers.geojson")["features"]
                   if f["properties"]["detail"].endswith("· PRIMER NIVEL")
                   and "PPL" not in f["properties"]["title"].upper()}
        self.assertEqual(set(data["variants"]["primaria"]["ids"]), primary & {p[0] for p in data["inventory"]["health-centers"]})
        for row in data["zones"]:
            if row["metres"]:
                for key, category in [("primaria", 1), ("lunes8", 0), ("domingo22", 0)]:
                    self.assertGreaterEqual(row["metres"][data["variants"][key]["index"]], row["metres"][category])

    def test_vehicle_network(self):
        drive = snapshot("urban-drive.json")
        self.assertEqual(drive["inputs"], heat.hashes(heat.ROOT, drive["inputs"]))
        self.assertEqual(set(drive["sources"]), {"policia", "bomberos", "cargadores"})
        self.assertEqual(drive["maxMetres"], 2000)
        for site in drive["zones"]:
            self.assertEqual(len(site["roadMetres"]), len(set(site["nearby"])))
            self.assertLessEqual(max(site["roadMetres"], default=0), drive["maxMetres"])
