import type { ContextPoints, Dataset, Layer } from "./data";
import { markerId, pointIcon } from "./dataset-icons";

const categories: Record<string, string> = {
  "Waste & containers": "Residuos y contenedores",
  "Environmental health": "Salubridad",
  Transport: "Transporte",
  "Drainage & sewage": "Saneamiento y desagües",
  Crime: "Delitos denunciados",
  "Emergency response": "Emergencias",
  "Trees & green spaces": "Arbolado y espacios verdes",
  "Roads & sidewalks": "Calles y veredas",
  "Public spaces": "Espacios públicos",
  "Municipal operations": "Operativa municipal",
  "Sanitation services": "Servicios de barométrica",
  "Social services": "Servicios sociales",
  "Water & environment": "Agua y ambiente",
  "Street lighting": "Alumbrado público",
};

const labels: Record<string, string> = {
  waste: "Limpieza",
  lighting: "Alumbrado público",
  theft: "Hurtos",
  robbery: "Rapiñas",
  injuries: "Lesiones",
  "domestic-violence": "Denuncias de violencia doméstica",
  "cattle-theft": "Abigeato",
  "full-containers": "Contenedores llenos",
  "waste-outside": "Residuos fuera del contenedor",
  potholes: "Baches",
  "blocked-drains": "Bocas de tormenta obstruidas",
  "sur-161-1581": "Accesibilidad en ómnibus",
};

const descriptions: Record<string, string> = {
  "sur-161-1581": "Reclamos sobre rampas, espacio y cinturones.",
};

const victimTypes: Record<string, string> = {
  Businesses: "Comercios",
  Homes: "Viviendas",
  "Other recorded types": "Otros tipos registrados",
  "Sin Datos": "Sin datos",
  "Sin Dato": "Sin datos",
  "Snatch theft from pedestrians": "Arrebatos a peatones",
  "Theft from vehicles": "Del interior de vehículos",
  "Vehicle theft": "De vehículos",
  Buses: "Ómnibus",
  "Delivery workers": "Repartidores",
  Minors: "Menores",
  Motorcyclists: "Motociclistas",
  Motorists: "Automovilistas",
  Pedestrians: "Peatones",
  "Taxi drivers": "Taxistas",
};

const contextText: Record<string, { label: string; description: string }> = {
  "police-stations": {
    label: "Policía · comisarías",
    description: "Ubicaciones de las comisarías del inventario oficial del Ministerio del Interior.",
  },
  "domestic-violence-units": {
    label: "Policía · violencia doméstica y género",
    description: "Ubicaciones de las comisarías especializadas en violencia doméstica y género del Ministerio del Interior.",
  },
  containers: {
    label: "Contenedores y horarios de recolección",
    description:
      "Inventario y horarios previstos. Incluye ubicaciones inactivas. La fuente no indica si cada contenedor está lleno o limpio.",
  },
  collection: {
    label: "Días desde la última recolección",
    description:
      "Último registro por recorrido y posición. El naranja indica 3 días o más desde el último levante registrado. El dato no mide la capacidad del contenedor.",
  },
  recycling: {
    label: "Puntos de reciclaje de residuos secos",
    description:
      "Puntos de recepción. Consultá los horarios, los materiales aceptados y las condiciones de acceso con cada local.",
  },
  rain: {
    label: "Estaciones pluviométricas",
    description:
      "Última medición validada por estación. Cada punto muestra una observación en hora de Montevideo.",
  },
};

const sourceText: Record<string, { frequency: string; description: string }> = {
  crime: {
    frequency: "Trimestral",
    description:
      "Delitos denunciados agrupados por el barrio que figura en la fuente. Las cifras incluyen tentativas.",
  },
  sur: {
    frequency: "Publicación mensual",
    description:
      "Solicitudes y reclamos agrupados por mes de ingreso y ubicación. El estado registrado no confirma que el problema se haya resuelto.",
  },
};

function layerLabel(layer: Layer, category: string | undefined) {
  if (labels[layer.id]) return labels[layer.id];
  if (layer.sourceId === "crime" && layer.parentId) {
    const kind = layer.label.split(" · ")[1];
    return `${labels[layer.parentId]} · ${victimTypes[kind] ?? layer.subtitle}`;
  }
  if (layer.sourceId === "sur") {
    if (layer.scope === "summary" && category) return `${category} · total`;
    return layer.subtitle;
  }
  return layer.label;
}

export function localizeDataset(dataset: Dataset): Dataset {
  return {
    ...dataset,
    geography: "Montevideo · 62 barrios del INE",
    layers: dataset.layers.map((layer) => {
      const category = layer.category
        ? (categories[layer.category] ?? layer.category)
        : undefined;
      const label = layerLabel(layer, category);
      const description = descriptions[layer.id];
      return {
        ...layer,
        label,
        category,
        description,
        subtitle:
          description ??
          layer.subtitle.replace("all recorded requests", "todos los reclamos"),
        unit: layer.sourceId === "crime" ? "denuncias" : "reclamos",
      };
    }),
    sources: dataset.sources.map((source) => ({
      ...source,
      ...sourceText[source.id],
    })),
    overlays: dataset.overlays?.map((overlay) => ({
      ...overlay,
      ...contextText[overlay.id],
    })),
  };
}

export function localizeContext(
  points: ContextPoints,
  overlayId: string,
): ContextPoints {
  const icon = pointIcon(overlayId);
  return {
    ...points,
    features: points.features.map((feature) => {
      const p = feature.properties;
      const title = p.title
        .replace(/^Container /, "Contenedor ")
        .replace(
          /^(\d+(?:\.\d+)?) days since recorded collection$/,
          (_, days) =>
            `${Number(days).toLocaleString("es-UY")} días desde la última recolección registrada`,
        )
        .replace(/^Recycling point$/, "Punto de reciclaje");
      const detail = p.detail
        .replace("Inactivity note:", "Motivo de inactividad:")
        .replace(/^Snapshot /, "Datos del ")
        .replace(" · route ", " · recorrido ")
        .replace(" · position ", " · posición ")
        .replace(
          "Latest validated precipitation reading:",
          "Última medición validada de precipitación:",
        )
        .replace("(Montevideo time)", "(hora de Montevideo)");
      return {
        ...feature,
        properties: {
          ...p,
          title,
          detail,
          icon,
          marker: icon && markerId(icon, p.color),
        },
      };
    }),
  };
}
