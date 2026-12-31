import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, it } from "vitest";
import { createAtlasMcp } from "./atlas-mcp";
import { findPlanParcel, repairText, sidewalkQuestions, type SidewalkFacts, type SidewalkPlan } from "./sidewalk-facts";

const plan: SidewalkPlan = JSON.parse(readFileSync("public/data/plan-veredas.geojson", "utf8"));
const facts: SidewalkFacts = JSON.parse(readFileSync("public/data/hechos-veredas.json", "utf8"));
const first = plan.features[0].properties.padron;

it("finds listed parcels however the number is written", () => {
  const long = plan.features.find((row) => row.properties.padron.length > 4)!.properties.padron;
  for (const query of [long, `padrón ${long}`, `${long.slice(0, -3)}.${long.slice(-3)}`])
    expect(findPlanParcel(plan, query)?.feature?.properties.padron).toBe(long);
  expect(findPlanParcel(plan, "999999999")).toEqual({ padron: "999999999", feature: null });
  expect(findPlanParcel(plan, "Grecia 123")).toBeUndefined();
});

it("says what the list asks of each parcel", () => {
  const parcel = { padron: "1", etapa: 1, calle: null, barrio: null };
  expect(repairText(parcel)).toBeNull();
  expect(repairText({ ...parcel, metros: 0, metrosPropietario: 0 })).toBe("La lista indica 0 m² de vereda por reparar.");
  expect(repairText({ ...parcel, metros: 1.5, metrosPropietario: 1.5 })).toBe("La lista indica 1,5 m² de vereda por reparar, todos a cargo del propietario.");
  expect(repairText({ ...parcel, metros: 33.2, metrosPropietario: 13.2 })).toBe("La lista indica 33,2 m² de vereda por reparar, 13,2 a cargo del propietario.");
  expect(repairText({ ...parcel, metros: 1, metrosPropietario: 0 })).toBe("La lista indica 1 m² de vereda por reparar, a cargo de la Intendencia.");
});

it("has a card for every approved question", () => {
  expect(facts.preguntas.map(({ id }) => id)).toEqual([...sidewalkQuestions]);
  expect(facts.plan.padrones).toBe(plan.features.length);
});

it("serves the same list and facts through the MCP", async () => {
  const server = createAtlasMcp();
  const client = new Client({ name: "atlas-plan-check", version: "1.0.0" });
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const extract = async (args: Record<string, string | number>) =>
    (await client.callTool({ name: "extraer_dataset", arguments: args })).structuredContent;
  const catalog = await client.callTool({ name: "listar_fuentes", arguments: {} });
  expect(catalog.structuredContent).toMatchObject({ sources: expect.arrayContaining(["plan-veredas", "hechos-veredas"].map((id) => expect.objectContaining({ id }))) });
  expect(await extract({ fuente: "plan-veredas", limite: 2 })).toMatchObject({ total: plan.features.length, filas: plan.features.slice(0, 2) });
  expect(await extract({ fuente: "plan-veredas", padron: first })).toMatchObject({ total: 1, filas: [plan.features[0]] });
  expect(await extract({ fuente: "plan-veredas", padron: "999999999" })).toMatchObject({ total: 0 });
  expect(await extract({ fuente: "hechos-veredas" })).toMatchObject({ ...facts });
  await client.close();
  await server.close();
});
