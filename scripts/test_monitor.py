import importlib.util
import unittest
from datetime import date
from pathlib import Path

from monitor_sur import analyze

spec = importlib.util.spec_from_file_location("action", Path(__file__).with_name("build-action.py"))
action = importlib.util.module_from_spec(spec)
spec.loader.exec_module(action)


def stop(identifier, longitude):
    return {"properties": {"stopId": identifier, "title": "Parada"},
            "geometry": {"coordinates": [longitude, -34.9]}}


def report(number, day, status="41", longitude=-56.19999):
    return number, day, status, "401", "-34.9", str(longitude)


class MonitorTest(unittest.TestCase):
    def test_lighting_requires_its_own_open_dates_at_each_stop(self):
        records = [report("1", "2026-01-02"),
                   ("2", "2026-01-03", "41", "821", "-34.9", "-56.2"),
                   ("3", "2026-01-04", "40", "821", "-34.9", "-56.2")]
        stops = [stop("1", -56.2)]
        through = date(2026, 2, 28)
        self.assertEqual(analyze(records, stops, through)["signals"], [])
        records.append(("4", "2026-01-05", "39", "821", "-34.9", "-56.2"))
        scan = analyze(records, stops, through)
        self.assertEqual([s["id"] for s in scan["signals"]], ["821-1"])
        self.assertEqual(scan["signals"][0]["reports"], [
            {"date": "2026-01-03", "received": 1, "processing": 0},
            {"date": "2026-01-05", "received": 0, "processing": 1}])

    def test_nearest_stop_across_grid_boundary_and_year(self):
        stops = [stop("near", -56.20001), stop("far", -56.1998)]
        records = [report("1", "2025-11-30"), report("2", "2025-12-01"),
                   report("3", "2026-02-28", "39"), report("4", "2026-01-03", "40"),
                   report("5", "2026-02-11", longitude=-56.201)]
        scan = analyze(records, stops, date(2026, 2, 28))
        self.assertEqual(scan["totals"]["401"]["total"], 4)
        self.assertEqual(scan["totals"]["401"]["open"], 3)
        self.assertEqual(scan["totals"]["401"]["nearby"], 2)
        self.assertEqual([s["id"] for s in scan["signals"]], ["401-near"])

    def test_duplicates_and_same_day_do_not_establish_recurrence(self):
        records = [report("1", "2026-01-01"), report("1", "2026-01-01"),
                   report("2", "2026-01-01"), report("3", "2026-01-03", "38")]
        scan = analyze(records, [stop("1", -56.2)], date(2026, 2, 28))
        self.assertEqual(scan["signals"], [])
        self.assertEqual(scan["totals"]["401"]["nearby"], 2)

    def test_conflicting_duplicates_are_not_order_dependent(self):
        records = [report("1", "2026-01-01"), report("1", "2026-01-02")]
        for rows in (records, records[::-1]):
            with self.assertRaises(ValueError):
                analyze(rows, [stop("1", -56.2)], date(2026, 2, 28))


class PublicCasesTest(unittest.TestCase):
    def setUp(self):
        self.stops = {"1": [-56.2, -34.9]}
        self.scan = analyze([report("1", "2026-01-01"), report("2", "2026-01-03")],
                            [stop("1", -56.2)], date(2026, 2, 28))
        self.scan.update(surHash="sur", stopsHash="stm", stopsDate="2026-03-01")
        self.event = {"date": "2026-03-02", "status": "Reportado", "text": "Consulta enviada."}
        self.old = action.assemble({"cases": []}, self.scan, {}, self.stops, [], "2026-03-01")

    def build(self, old, scan, events=()):
        return action.assemble(old, scan, {"401-1": list(events)}, self.stops, [], "2026-04-04")

    def test_replay_and_metadata_only_changes_are_quiet(self):
        self.assertEqual(self.old, self.build(self.old, self.scan))
        result = self.build(self.old, dict(self.scan, surHash="another zip"))
        self.assertFalse(any(action.changes(self.old, result).values()))

    def test_archive_return_and_duplicate_events_preserve_one_case(self):
        marked = self.build(self.old, self.scan, [self.event, self.event])
        self.assertEqual(marked["cases"][0]["events"], [self.event])
        gone = self.build(marked, dict(self.scan, signals=[]), [self.event])
        self.assertEqual(action.changes(marked, gone)["Fuera del filtro"], ["401-1"])
        self.assertEqual(self.build(gone, dict(self.scan, signals=[]), [self.event]), gone)
        back = self.build(gone, self.scan, [self.event])
        self.assertEqual(back, marked)
        self.assertEqual(action.changes(gone, back)["Volvieron al filtro"], ["401-1"])
        self.assertEqual(action.changes(gone, back)["Nuevos"], [])

    def test_later_evidence_keeps_open_followup_and_rechecks_closed_case(self):
        updated = analyze([report("1", "2026-01-01"), report("3", "2026-03-03")],
                          [stop("1", -56.2)], date(2026, 3, 31))
        for status, expected in [("Reportado", "Reportado"), ("Resuelto", "Detectado")]:
            events = [dict(self.event, status=status)]
            result = self.build(self.old, {**self.scan, **updated}, events)
            self.assertEqual(result["cases"][0]["status"], expected)
            self.assertEqual(action.changes(self.old, result)["Actualizados"], ["401-1"])

    def test_reject_duplicate_ids_regressions_and_lost_history(self):
        for scan in [dict(self.scan, signals=self.scan["signals"] * 2),
                     dict(self.scan, through="2026-01-31"), dict(self.scan, through="2026-05-31"),
                     dict(self.scan, stopsDate="2026-02-01")]:
            with self.assertRaises(ValueError):
                self.build(self.old, scan)
        with self.assertRaises(ValueError):
            action.changes(self.old, {"cases": []})
        with self.assertRaises(ValueError):
            action.changes(self.build(self.old, self.scan, [self.event]), self.old)
