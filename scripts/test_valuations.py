import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

spec = importlib.util.spec_from_file_location("valuations", Path(__file__).with_name("ingest-valuations.py"))
valuations = importlib.util.module_from_spec(spec)
spec.loader.exec_module(valuations)


class ValuationTest(unittest.TestCase):
    def test_scopes_the_match_by_city_regime_and_area(self):
        def urban(padron, land, dept="V", regime="CO"):
            return f"{regime},{dept},AA,{padron},,,0,400,0,{land},0,{land},{land},,\n"

        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            archive = directory / "source.zip"
            with ZipFile(archive, "w") as source:
                source.writestr("Departamentos.csv", "A,CANELONES\nV,MONTEVIDEO\n")
                source.writestr("Localidades.csv", "A,AA,CANELONES\nV,AA,MONTEVIDEO\n")
                source.writestr("Padrones Rurales.csv", "V,13,17,100,100,100\n")
                source.writestr("Padrones Urbanos.csv", "".join([
                    urban(10, 300_000, dept="A"), urban(10, 400_000),
                    urban(11, 900_000, regime="PH"), urban(12, 500_000),
                    urban(13, 600_000), urban(14, 700_000), urban(14, 800_000),
                    urban(15, 200_000),
                ]))
            (directory / "manifest.json").write_text(json.dumps({"prefixes": [str(i) for i in range(10, 16)]}))
            for number in range(10, 16):
                # The only eligible match must agree with the cadastral area.
                geometry = [None, 450 if number == 12 else 400, 1 if number == 15 else 0, None]
                (directory / f"lookup-{number}.json").write_text(json.dumps({str(number): [[], geometry]}))
            shards, eligible = valuations.match_parcels(valuations.read_valuations(archive), directory)
            self.assertEqual(eligible, 5)
            self.assertEqual(dict(shards), {"10": {"10": (400_000, 0, 400_000)}})
