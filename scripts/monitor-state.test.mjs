import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { mark, publishedScan, update } from "./monitor-state.mjs";

const published = JSON.parse(readFileSync("public/data/action.json", "utf8"));
const first = {
  id: "401-1", code: "401", stop: "1", name: "Parada", count: 2, days: 2,
  first: "2026-01-03", last: "2026-01-05",
  reports: [
    { date: "2026-01-03", received: 1, processing: 0 },
    { date: "2026-01-05", received: 0, processing: 1 },
  ],
};
const today = "2026-01-31";
const scan = { through: today, stopsDate: today, surHash: "sample", signals: [first] };

it("accepts pre-lighting snapshots and rejects lighting cases without totals", () => {
  const legacy = structuredClone(published);
  delete legacy.totals["821"];
  legacy.cases = legacy.cases.filter(c => c.code !== "821");
  expect(() => publishedScan(legacy, {})).not.toThrow();
  expect(() => publishedScan({ ...published, totals: legacy.totals }, {})).toThrow();
});

it("replays the public snapshot and upgrades earlier ledgers without adding cases or observations", () => {
  const { scan } = publishedScan(published, {});
  const state = { cases: {} };
  expect(update(state, scan, scan.through)).toHaveLength(scan.signals.length);
  for (const c of Object.values(state.cases)) delete c.history[0].reports;
  expect(update(state, scan, scan.through)).toEqual([]);
  expect(update(state, { ...scan, surHash: "repacked" }, scan.through)).toEqual([]);
  expect(Object.keys(state.cases)).toHaveLength(scan.signals.length);
  for (const signal of scan.signals) {
    const c = state.cases[signal.id];
    expect(c.history).toHaveLength(1);
    expect(c.history[0].reports).toEqual(signal.reports);
  }
});

it("keeps decisions through retirement, return and repeated marks", () => {
  const state = { cases: {} };
  update(state, scan, today);
  const c = state.cases[first.id];
  mark(c, "consultado", today);
  mark(c, "consultado", today);
  const gone = { ...scan, signals: scan.signals.slice(1) };
  expect(update(state, gone, today)).toHaveLength(1);
  expect(update(state, gone, today)).toEqual([]);
  expect(update(state, scan, today)).toEqual([first.id + " volvió al filtro"]);
  expect(update(state, scan, today)).toEqual([]);
  expect(c.status).toBe("consultado");
  expect(c.decisions).toHaveLength(1);
  expect(c.history).toHaveLength(1);
});

it("tracks evidence corrections once, reopening only for filings after a decision", () => {
  for (const status of ["reparado", "consultado"]) {
    const state = { cases: {} };
    update(state, scan, today);
    const c = state.cases[first.id];
    mark(c, status, today);
    const corrected = structuredClone(scan);
    const row = corrected.signals[0].reports[0];
    [row.received, row.processing] = row.received ? [row.received - 1, row.processing + 1]
      : [row.received + 1, row.processing - 1];
    expect(update(state, corrected, today)).toEqual([first.id + " cambió"]);
    expect(update(state, corrected, today)).toEqual([]);
    expect(c.status).toBe(status);
    const later = new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10);
    const next = structuredClone(scan);
    next.through = next.signals[0].last = later;
    next.signals[0].days++;
    next.signals[0].count++;
    next.signals[0].reports.push({ date: later, received: 1, processing: 0 });
    expect(update(state, next, later)).toEqual([first.id + " cambió"]);
    expect(c.status).toBe(status === "consultado" ? status : "revisar");
    expect(c.decisions).toHaveLength(1);
  }
});

it("rejects regressions, duplicate cases and truncated publications before changing state", () => {
  const state = { cases: {} };
  update(state, scan, today);
  const saved = structuredClone(state);
  expect(() => update(state, { ...scan, through: "2001-01-31" }, today)).toThrow();
  expect(() => update(state, { ...scan, signals: [...scan.signals, first] }, today)).toThrow();
  const prior = publishedScan(published, state);
  expect(() => publishedScan({ ...published, cases: [] }, prior)).toThrow();
  expect(() => publishedScan({ ...published, totals: {} }, prior)).toThrow();
  expect(state).toEqual(saved);
});
