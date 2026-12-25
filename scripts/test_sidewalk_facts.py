import importlib.util
import json
import unittest
from pathlib import Path


def module(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), Path(__file__).with_name(name + ".py"))
    loaded = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(loaded)
    return loaded


plan, facts = module("build-sidewalk-plan"), module("build-sidewalk-facts")
DATA = Path(__file__).resolve().parents[1] / "public/data"
PAGE = """<p>Se priorizaron las siguientes avenidas por sectores:&nbsp;</p><ul><li>Av. Gral. Flores, Av. Instrucciones</li><li>Mataojo</li></ul>
<p><span>La primera etapa abarca estas calles:</span></p><ul><li>Grecia (municipio A)</li><li>&Aacute;ngel Salvo (municipio A)</li></ul>
<a href="https://x.uy/ETAPA%201%20ANEXO%20PADRONES.pdf">lista</a> <a href="/otro.pdf">otro</a>"""


class PlanChecks(unittest.TestCase):
    def test_reads_the_lists_of_the_page(self):
        self.assertEqual(plan.read_page(PAGE), {"listas": [(1, "https://x.uy/ETAPA%201%20ANEXO%20PADRONES.pdf")],
                                                "calles": ["Grecia", "Ángel Salvo"], "avenidas": ["Av. Gral. Flores", "Av. Instrucciones", "Mataojo"]})
        for broken in (PAGE.replace("PADRONES", "x"), PAGE.replace("abarca", "cubre")):
            with self.assertRaises(ValueError):
                plan.read_page(broken)

    def test_accepts_only_parcel_numbers(self):
        self.assertEqual(plan.parcel_numbers("147\n146\npadron\n146"), [146, 147])
        for broken in ("padron", "146 12b"):
            with self.assertRaises(ValueError):
                plan.parcel_numbers(broken)

    def test_street_names_match_across_sources(self):
        for page, layer in [("Av. Instrucciones", "AV DE LAS INSTRUCCIONES"), ("Av. César Mayo Gutiérrez", "AV CESAR MAYO GUTIERREZ"), ("Camino Carrasco", "CNO CARRASCO")]:
            self.assertEqual(plan.street_key(page), plan.street_key(layer))
        self.assertNotEqual(plan.street_key("Av. Gral. Flores"), plan.street_key("LAS FLORES"))


class FactChecks(unittest.TestCase):
    def test_a_sidewalk_needs_every_condition(self):
        good = {"estado": "aceptable", "ancho": "aceptable", "rampa": True, "problemas": [], "riesgo": False}
        rows = [good, {**good, "riesgo": True}, {**good, "riesgo": None}, {**good, "rampa": None}, {**good, "problemas": ["x"], "riesgo": True}, {**good, "estado": "incompleta"}]
        result = facts.access_facts({"desde": "a", "hasta": "b"}, rows)
        self.assertEqual([result[key] for key in ("completas", "cumplen", "cumplenSinNingunAviso", "sinVeredaOIncompletas")], [5, 2, 1, 1])

    def test_windows_have_twelve_published_months(self):
        months = [f"{year}-{month:02d}" for year in (2024, 2025) for month in range(1, 13)] + ["2026-01"]
        atlas = {"layers": [{"id": ident, "periods": months} for _, ident, _ in facts.SERIES], "values": {ident: {m: {"1": 1, "2": 1} for m in months} for _, ident, _ in facts.SERIES}}
        self.assertEqual(facts.complaint_facts(atlas)["series"][0]["periodos"], [["2025-01", 24], ["2026-01", 24]])

    def test_published_file_adds_up(self):
        data = json.loads((DATA / "hechos-veredas.json").read_bytes())
        listed, access = data["plan"], data["accesibilidad"]
        self.assertEqual(listed["padrones"], listed["enCalles"] + listed["enOtras"] + listed["sinUbicar"])
        self.assertEqual(listed["padrones"] - listed["sinUbicar"], sum(count for _, count in listed["barrios"]))
        self.assertEqual(access["relevadas"], access["completas"] + access["sinVeredaOIncompletas"])


if __name__ == "__main__":
    unittest.main()
