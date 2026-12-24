import { z } from "zod";

const code = z.enum(["401", "441", "821", "1421", "1422"]);
const count = z.int().nonnegative();
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const day = z.iso.date();
const signal = z.object({
  id: z.string(), code, stop: z.string().regex(/^\d+$/), name: z.string().min(1),
  count, days: z.int().min(2), first: day, last: day,
  reports: z.array(z.object({ date: day, received: count, processing: count })),
});
const snapshot = z.object({
  version: z.literal(1), generatedAt: z.iso.datetime({ offset: true }),
  start: day, through: day, stopsDate: day, surHash: hash, stopsHash: hash,
  // Snapshots from before the lighting rollout still contain the original four categories.
  totals: z.partialRecord(code, z.object({ label: z.string(), total: z.int().positive(), open: count, nearby: count, stops: count }))
    .refine(totals => code.options.every(key => key === "821" || totals[key])),
  cases: z.array(signal.extend({ active: z.boolean(), status: z.string(), through: day })),
});

export function publishedScan(data, state) {
  const { cases, generatedAt, version, ...scan } = snapshot.parse(data);
  if (state.publishedAt && Date.parse(generatedAt) < Date.parse(state.publishedAt))
    throw new Error("La publicación de Acción retrocedió");
  const ids = new Set();
  scan.signals = [];
  for (const { active, status, through, ...s } of cases) {
    if (!scan.totals[s.code] || ids.has(s.id) || s.id !== s.code + "-" + s.stop) throw new Error("Caso inválido o duplicado");
    ids.add(s.id);
    if (!active) continue;
    if (through !== scan.through || s.first < scan.start || s.last > through ||
        s.reports.length !== s.days || s.reports[0].date !== s.first || s.reports.at(-1).date !== s.last ||
        s.reports.reduce((n, d) => n + d.received + d.processing, 0) !== s.count)
      throw new Error("Evidencia incompleta en Acción");
    scan.signals.push({ ...s, publicStatus: status });
  }
  if (state.publishedIds?.some(id => !ids.has(id))) throw new Error("Falta historial de Acción");
  return { scan, publishedAt: generatedAt, publishedIds: [...ids] };
}

export function mark(c, status, today) {
  if (c.status === status && c.decisions.at(-1)?.status === status) return;
  c.status = status;
  c.decisions.push({ date: today, status });
}

export function update(state, scan, today) {
  if (scan.through > today || (state.scan &&
      (scan.through < state.scan.through || scan.stopsDate < state.scan.stopsDate)))
    throw new Error("Cobertura futura o anterior al último corte guardado.");
  const changes = [];
  const active = new Set(scan.signals.map(s => s.id));
  if (active.size !== scan.signals.length || scan.signals.some(s => s.id !== s.code + "-" + s.stop))
    throw new Error("Caso inválido o duplicado");
  for (const c of Object.values(state.cases)) {
    if (c.active && !active.has(c.id)) {
      c.active = false;
      changes.push(c.id + " salió del filtro, sin verificar resolución");
    }
  }
  for (const s of scan.signals) {
    const c = (state.cases[s.id] ??= { id: s.id, history: [], decisions: [], status: "revisar" });
    const prior = c.history.at(-1);
    const changed = !prior || ["count", "days", "first", "last", "name"].some(k => prior[k] !== s[k]) ||
      (prior.reports && JSON.stringify(prior.reports) !== JSON.stringify(s.reports));
    const publicChange = s.publicStatus && s.publicStatus !== (c.publicStatus ?? "Detectado");
    if (changed || !c.active || publicChange) {
      changes.push(s.id + (!prior ? " nuevo" : !c.active ? " volvió al filtro" : " cambió"));
      // A corrected archive can remove and then restore the newest report.
      // Never undo a decision for a filing already known or made before review.
      if (c.status !== "consultado" && s.last > (c.decisions.at(-1)?.date ?? "") &&
          c.history.every(h => s.last > h.last)) c.status = "revisar";
    }
    if (changed) c.history.push({ ...s, observed: today, through: scan.through, source: scan.surHash });
    else if (!prior.reports) prior.reports = s.reports;
    if (s.publicStatus) c.publicStatus = s.publicStatus;
    c.active = true;
  }
  state.scan = scan;
  state.checked = today;
  return changes;
}
