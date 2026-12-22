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

    def resources(self):
        def item(name, kind="CSV", modified="2023-01-01"):
            return {"name": name, "format": kind, "url": "https://example.org/" + name, "last_modified": modified}
        return {
            "multas": [item("Tipos de vehículo"), item("Origen de la multa (a partir de 2015)"), item("Multas 2013, 2014", "CSV ZIP"), item("Multas 2015", "CSV ZIP")],
            "lesionados": [item("Lesionadas - 2022")],
            "fallecidos": [item("Fallecidos 2019"), item("Fallecidos 2019", "XLS")],
            "conteo": [item(f"Conteo {month} {year}") for year in (2022, 2023) for month in ("Marzo", "Abril", "Junio", "Octubre")],
        }

    def test_new_or_replaced_releases_are_found_and_unchanged_ones_are_not(self):
        resources = self.resources()
        files = traffic.select(resources)
        self.assertEqual(list(files), ["conteo-2022-03", "conteo-2022-06", "conteo-2022-10", "fallecidos-2019",
                                       "lesionados-2022", "multas-2013-2014", "multas-2015"])
        published = {"archivos": [{"nombre": name, **entry} for name, entry in files.items()]}
        self.assertEqual(traffic.changes(published, files), [])
        resources["multas"][3]["last_modified"] = "2027-01-01"
        resources["fallecidos"].append({**resources["fallecidos"][0], "name": "Fallecidos 2020"})
        self.assertEqual(traffic.changes(published, traffic.select(resources)), ["fallecidos-2020", "multas-2015"])
        resources["lesionados"].append({**resources["lesionados"][0], "name": "Lesionadas - 2023"})
        latest = traffic.select(resources)
        self.assertIn("conteo-2023-06", latest)
        self.assertNotIn("lesionados-2022", latest)

    def test_missing_counts_and_lost_coverage_are_rejected(self):
        resources = self.resources()
        resources["conteo"] = resources["conteo"][:2]
        with self.assertRaises(ValueError):
            traffic.select(resources)
        base = {"periodos": {"multas": ["2013", "2018"], "siniestros": ["2022", "2022"], "fallecidos": ["2013", "2019"]},
                "cobertura": {"multas": 100, "siniestros": 100, "fallecidos": 100}}
        traffic.check_coverage(base, {**base, "cobertura": {"multas": 120, "siniestros": 80, "fallecidos": 100}})
        with self.assertRaises(ValueError):
            traffic.check_coverage(base, {**base, "cobertura": {"multas": 50, "siniestros": 100, "fallecidos": 100}})


if __name__ == "__main__":
    unittest.main()
