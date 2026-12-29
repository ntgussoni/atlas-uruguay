"""Intercity trips and the spelling of places."""
import unittest

import duckdb
import shapely

from atlas_data import buses
from atlas_data.names import spanish


class Buses(unittest.TestCase):
    def test_stops_keep_their_order_past_midnight_and_find_their_town(self):
        db = duckdb.connect()
        db.execute("CREATE TABLE features (source VARCHAR, id VARCHAR, lon DOUBLE, lat DOUBLE)")
        db.execute("INSERT INTO features VALUES ('intercity-stops', 'SA-salto', 0.5, 0.5), ('intercity-stops', 'PA-cruce', 5.01, 0.5)")
        db.execute("CREATE TABLE intercity_buses_timetable (trip INTEGER, company VARCHAR, days VARCHAR, stop VARCHAR, stop_department VARCHAR, stop_time VARCHAR, departs VARCHAR, valid_from DATE, valid_until DATE)")
        for stop, department, clock in (("CRUCE", "PA", "01:10"), ("SALTO", "SA", "23:00"), ("TRES CRUCES", "MO", "07:00")):
            db.execute("INSERT INTO intercity_buses_timetable VALUES (1, 'UNO', 'Lu', ?, ?, ?, '23:00', '2026-01-01', '2026-02-01')", [stop, department, clock])
        towns = [{"id": "SA-120", "name": "Salto", "department": "SA", "shape": shapely.box(0, 0, 1, 1)}, {"id": "PA-1", "name": "Porvenir", "department": "PA", "shape": shapely.box(4, 0, 5, 1)}]
        result = buses.intercity(db, towns)
        stops = result["paradas"]
        self.assertEqual([(stops[i]["nombre"], minute) for i, minute in result["viajes"][0][2]], [("Salto", 1380), ("Cruce", 70), ("Tres Cruces", 420)])
        self.assertEqual({s["nombre"]: s.get("localidad") for s in stops}, {"Salto": "SA-120", "Cruce": "PA-1", "Tres Cruces": None})

    def test_abbreviations_are_read_from_the_official_names(self):
        places = [{"name": name} for name in ("José Pedro Varela", "José Batlle y Ordóñez", "Parque del Plata", "Paso De La Arena", "Paso Carrasco", "Parque Carrasco")]
        for raw, good in (("JOSE P. VARELA", "José Pedro Varela"), ("JOSE B. Y ORDOÑEZ", "José Batlle y Ordóñez"), ("P.DEL PLATA", "Parque del Plata"), ("P.DE LA ARENA", "Paso de la Arena"),
                          ("EST. P. DEL PLATA", "Estación Parque del Plata"),
                          # Two places fit, or none: the initial is not guessed.
                          ("P.CARRASCO", "P. Carrasco"), ("P.PLATA", "P. Plata"), ("EMP. 1 Y 3", "Empalme 1 y 3")):
            self.assertEqual(buses.readable(raw, places), good)

    def test_an_abbreviated_stop_finds_its_town(self):
        db = duckdb.connect()
        db.execute("CREATE TABLE features (source VARCHAR, id VARCHAR, lon DOUBLE, lat DOUBLE)")
        db.execute("CREATE TABLE intercity_buses_timetable (trip INTEGER, company VARCHAR, days VARCHAR, stop VARCHAR, stop_department VARCHAR, stop_time VARCHAR, departs VARCHAR, valid_from DATE, valid_until DATE)")
        db.execute("INSERT INTO intercity_buses_timetable VALUES (1, 'UNO', 'Lu', 'JOSE B. Y ORDOÑEZ', 'LA', '08:00', '08:00', '2026-01-01', '2026-02-01')")
        towns = [{"id": "LA-521", "name": "José Batlle y Ordóñez", "department": "LA", "shape": shapely.box(0, 0, 1, 1)}]
        self.assertEqual(buses.intercity(db, towns)["paradas"], [{"nombre": "José Batlle y Ordóñez", "departamento": "LA", "localidad": "LA-521"}])

    def test_place_names_are_written_in_spanish(self):
        for raw, good in (("PUNTA DEL ESTE", "Punta del Este"), ("Paso De Los Toros", "Paso de los Toros"), ("La Paloma", "La Paloma"), ("Joaquin Suarez", "Joaquín Suárez"),
                          ("18 De Julio (Pueblo Nuevo)", "18 de Julio (Pueblo Nuevo)"), ("Sarandi Del Yi", "Sarandí del Yí"), ("Nuñez", "Núñez"), ("Pta. Rubia", "Punta Rubia")):
            self.assertEqual(spanish(raw), good)


if __name__ == "__main__":
    unittest.main()
