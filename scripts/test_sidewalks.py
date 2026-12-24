import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("sidewalks", Path(__file__).with_name("build-sidewalks.py"))
sidewalks = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sidewalks)


class SidewalkChecks(unittest.TestCase):
    def test_condition_follows_the_survey_form(self):
        for exists, surface, expected in [(0, None, "sin-vereda"), (1, None, "incompleta"), (2, 0, "inadecuada"),
                                          (2, 1, "regular"), (2, 2, "aceptable"), (2, None, None), (0, 2, None), (None, None, None)]:
            self.assertEqual(sidewalks.condition({"EXIST_VER": exists, "TRANSITAB": surface}), expected)

    def test_month_comes_from_the_earliest_photo(self):
        self.assertEqual(sidewalks.surveyed_month({"FOTO_VER": "", "FOTO_HUN1": "1634134772382.jpg", "FOTO_DES": "1628093906901-19_3_20.jpg"}), "2021-08")
        self.assertIsNone(sidewalks.surveyed_month({"FOTO_VER": "", "OBSERVACIO": "1634134772382"}))

    def test_digest_ignores_order_and_notices_changes(self):
        a, b = ({"geometry": None, "properties": {"ID_VEREDA": ident, "TRANSITAB": 1}} for ident in ("1", "2"))
        self.assertEqual(sidewalks.digest([a, b]), sidewalks.digest([b, a]))
        self.assertNotEqual(sidewalks.digest([a, b]), sidewalks.digest([a, {**b, "properties": {"ID_VEREDA": "2", "TRANSITAB": 0}}]))

    def test_layers_and_coverage(self):
        xml = "<Name>x:acc_veredas_accesibles</Name><Name>x:calles</Name><Name>x:Veredas_2027</Name>"
        self.assertEqual(sidewalks.survey_layers(xml), ["x:Veredas_2027", "x:acc_veredas_accesibles"])
        base = {"hasta": "2021-12", "total": 100}
        sidewalks.check_coverage(base, {"hasta": "2022-01", "total": 96})
        for worse in ({"hasta": "2021-11", "total": 100}, {"hasta": "2021-12", "total": 90}):
            with self.assertRaises(ValueError):
                sidewalks.check_coverage(base, worse)

    def test_street_names(self):
        self.assertEqual(sidewalks.street_name("AV 8 DE  OCTUBRE"), "Av 8 de Octubre")
        self.assertEqual(sidewalks.street_name("LA PAZ"), "La Paz")


if __name__ == "__main__":
    unittest.main()
