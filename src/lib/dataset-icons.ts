export const datasetSpriteUrl = "/icons/datasets.svg";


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
