import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("services", Path(__file__).with_name("ingest-services.py"))
services = importlib.util.module_from_spec(spec)
spec.loader.exec_module(services)


class ServiceInventoryTest(unittest.TestCase):
    def test_utu_preserves_annexes_of_one_centre_and_excludes_other_departments(self):
        body = ("ruee,cod_reparticion,nom_reparticion,nom_centro,tipo_reparticion,depto,long,lat,calle,no_puerta\n"
                "123,1,Escuela,Escuela,SEDE CENTRAL,MONTEVIDEO,-56.18,-34.9,Calle,10\n"
                "123,2,Anexo,Escuela,SEDE ANEXO,MONTEVIDEO,-56.19,-34.9,Calle,20\n"
                "456,1,Otra,Otra,SEDE CENTRAL,CANELONES,-56.2,-34.7,Calle,30\n").encode()
        rows = services.school_rows(body, "utu", "#82618e")
        self.assertEqual([row["id"] for row in rows], ["123-1", "123-2"])
        self.assertEqual(rows[1]["properties"]["title"], "Anexo")

    def test_rejects_misprojected_or_missing_coordinates(self):
        for x, y in [(580000, 6100000), (float("nan"), -34.9), (-56.2, 0)]:
            with self.assertRaises(ValueError):
                services.point("1", x, y, "Escuela", "Inicial y primaria", "#94612c")

    def test_caif_retains_source_date_and_rejects_truncation(self):
        data = {"features": [{"geometry": {"type": "Point", "coordinates": [-56.18, -34.9]},
            "properties": {"OBJECTID": 1, "NOMBRE": "Centro", "DEPARTAMEN": "MONTEVIDEO", "CALLE": "Calle",
                           "NRO": "10", "FECHAACTUA": "12-07-2025"}}]}
        rows, date = services.caif_rows(data)
        self.assertEqual(date, "2025-07-12")
        self.assertEqual(rows[0]["geometry"]["coordinates"], [-56.18, -34.9])
        with self.assertRaises(ValueError):
            services.caif_rows({**data, "exceededTransferLimit": True})

    def test_police_uses_station_locations_and_omits_contact_fields(self):
        body = b'''<kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><ExtendedData><SchemaData>
            <SimpleData name="OBJECTID">14</SimpleData><SimpleData name="DEPTO">MONTEVIDEO</SimpleData>
            <SimpleData name="SECCIONAL">1</SimpleData><SimpleData name="DIRECCION">25 de Mayo</SimpleData>
            <SimpleData name="TELEFONO">1234</SimpleData></SchemaData></ExtendedData>
            <Point><coordinates>-56.21,-34.907</coordinates></Point></Placemark></kml>'''
        row, = services.emergency_rows(body, "police-stations", "#456d9a")
        self.assertEqual(row["properties"]["title"], "Comisaría 1")
        self.assertNotIn("1234", str(row))
