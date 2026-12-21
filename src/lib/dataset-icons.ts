export const datasetSpriteUrl = "/icons/datasets.svg";
export const contextMarkerLayers = ["context-symbols", "stm-stop-markers", "context-markers"];

export type DatasetIconName =
  | "bus"
  | "charger"
  | "trash"
  | "collection"
  | "recycle"
  | "rain"
  | "shield"
  | "lamp"
  | "road"
  | "drain"
  | "tree"
  | "bench"
  | "health"
  | "school"
  | "care"
  | "fire"
  | "emergency"
  | "water"
  | "services"
  | "people"
  | "parcel"
  | "boundary"
  | "records"
  | "table"
  | "walk"
  | "store"
  | "car"
  | "route"
  | "neighborhood"
  | "density"
  | "accessibility";

const reportCategories: Record<string, DatasetIconName> = {
  "Residuos y contenedores": "trash",
  Salubridad: "health",
  Transporte: "bus",
  "Saneamiento y desagües": "drain",
  "Delitos denunciados": "shield",
  Emergencias: "emergency",
  "Arbolado y espacios verdes": "tree",
  "Calles y veredas": "road",
  "Espacios públicos": "bench",
  "Operativa municipal": "services",
  "Servicios de barométrica": "collection",
  "Servicios sociales": "people",
  "Agua y ambiente": "water",
  "Alumbrado público": "lamp",
};

const pointIcons: Record<string, DatasetIconName> = {
  containers: "trash",
  collection: "collection",
  recycling: "recycle",
  rain: "rain",
  "bus-stops": "bus",
  "ev-chargers": "charger",
  "public-spaces": "bench",
  "health-centers": "health",
  schools: "school",
  "high-schools": "school",
  utu: "school",
  "teacher-training": "school",
  caif: "care",
  "fire-stations": "fire",
  "police-stations": "shield",
  "domestic-violence-units": "shield",
};

export function reportIcon(layer: {
  id: string;
  category?: string;
  sourceId: string;
}): DatasetIconName {
  if (layer.id === "sur-161-1581") return "accessibility";
  if (layer.sourceId === "local") return "table";
  if (layer.sourceId === "crime") return "shield";
  return layer.category && Object.hasOwn(reportCategories, layer.category)
    ? reportCategories[layer.category]
    : "records";
}

export function pointIcon(overlayId: string): DatasetIconName | undefined {
  return Object.hasOwn(pointIcons, overlayId)
    ? pointIcons[overlayId]
    : undefined;
}

export function markerId(icon: DatasetIconName, color: string) {
  return /^#[0-9a-f]{6}$/i.test(color)
    ? `atlas-${icon}-${color.slice(1)}`
    : undefined;
}
