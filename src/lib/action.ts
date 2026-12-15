import { normalizeName } from "./data";

export const actionPath = "/data/action.json";

export type CaseEvent = {
  date: string;
  status: string;
  text: string;
  photo?: string;
  credit?: string;
  alt?: string;
};

export type ActionCase = {
  id: string;
  code: string;
  stop: string;
  name: string;
  neighborhood: string | null;
  coordinates: [number, number];
  count: number;
  days: number;
  first: string;
  last: string;
  reports: { date: string; received: number; processing: number }[];
  office: string;
  officeUrl: string;
  summary: string;
  status: string;
  detected: string;
  events: CaseEvent[];
  active: boolean;
  start: string;
  through: string;
  stopsDate: string;
};

export type ActionData = {
  generatedAt: string;
  start: string;
  through: string;
  method: string;
  model: string;
  stages: string[];
  totals: Record<string, { label: string; total: number; open: number; nearby: number; stops: number }>;
  cases: ActionCase[];
};

export type CaseFilter = {
  caso?: string;
  motivo?: string;
  estado?: string;
  buscar?: string;
  vigente?: boolean;
};

export function filterCases(cases: ActionCase[], filter: CaseFilter) {
  const search = normalizeName(filter.buscar ?? "");
  return cases.filter(c =>
    (!filter.caso || c.id === filter.caso) &&
    (!filter.motivo || c.code === filter.motivo) &&
    (!filter.estado || normalizeName(c.status) === normalizeName(filter.estado)) &&
    (filter.vigente === undefined || c.active === filter.vigente) &&
    (!search || normalizeName([c.name, c.neighborhood, c.stop, c.id].join(" ")).includes(search))
  );
}
