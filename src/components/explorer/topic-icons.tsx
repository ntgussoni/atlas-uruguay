import { Accessibility, Ambulance, Baby, Backpack, Bandage, Beef, BusFront, CalendarClock, Car, ClipboardCheck, Clock3, Construction, Droplet, Droplets, FlaskConical, Footprints, Globe, GraduationCap,
  Grid3x3, HandCoins, HeartCrack, House, KeyRound, LandPlot, Laptop, Lightbulb, MapPinned, MessageSquareWarning, Moon, PersonStanding, Pill, Receipt, Recycle, Repeat2, Route, School, ShieldAlert,
  ShieldCheck, ShoppingCart, Siren, Stethoscope, Toilet, Trash2, Trees, TrendingUp, TriangleAlert, Users, UserX, Waves, Wifi, Wrench, BriefcaseBusiness, Bike, Cake, SignpostBig, Satellite, Radar, Camera, Sprout, Thermometer, Axe, CloudRainWind, Tractor, TreePine, Wheat, Leaf, Cloudy, Scaling, Maximize, type LucideIcon } from "lucide-react";

export const groupIcons: Record<string, LucideIcon> = {
  Seguridad: ShieldAlert, "Cerca de casa": Footprints, "Calles y reclamos": Construction, Población: Users, "Vivienda y terrenos": House, "Transporte y tránsito": BusFront, Campo: Tractor, Lugares: MapPinned, "Desde el satélite": Satellite,
};
const icons: Record<string, LucideIcon> = {
  hurtos: Backpack, rapinas: HandCoins, lesiones: Bandage, abigeato: Beef, "violencia-domestica": HeartCrack, homicidios: UserX,
  "servicios-15": MapPinned, "a-pie-escuelas": School, "a-pie-liceos": GraduationCap, "a-pie-utu": Wrench, "a-pie-caif": Baby, "a-pie-salud-asse": Stethoscope,
  "a-pie-espacios-publicos": Trees, "a-pie-comisarias": ShieldCheck, "a-pie-supermercados": ShoppingCart, "a-pie-farmacias": Pill, "a-pie-reciclaje": Recycle,
  "valor-terreno": LandPlot, "anio-construccion": CalendarClock,
  poblacion: Users, densidad: Grid3x3, "cambio-poblacion": TrendingUp, "menores-15": Baby, "mayores-65": Cake, "nacidos-exterior": Globe, universidad: GraduationCap, desocupacion: BriefcaseBusiness,
  "roturas-agua": Wrench, "falta-agua": Droplet, "perdidas-agua": Droplets, "calidad-agua": FlaskConical, saneamiento: Toilet, "agua-red": Droplet, internet: Wifi, computadora: Laptop,
  "bosque-plantado": TreePine, "montes-plantados": Trees, "campo-natural": Sprout, cultivos: Wheat, praderas: Leaf, "monte-nativo": Trees, vacunos: Beef, ovinos: Cloudy, ganaderas: Tractor, "tamano-campo": Scaling, "campos-grandes": Maximize,
  propia: KeyRound, alquiler: Receipt, inundadas: Waves,
  "muertes-transito": TriangleAlert, "omnibus-semana": BusFront,
  "mvd-delitos": ShieldAlert, "mvd-arrebatos": Backpack, "mvd-rapinas-peatones": PersonStanding, "mvd-rapinas-motociclistas": Bike, "mvd-homicidios": UserX, "mvd-microzonas": Siren,
  "mvd-caminata": Accessibility, "mvd-servicios": MapPinned, "mvd-brechas": TriangleAlert, "mvd-inversion": Construction, "mvd-salud": Stethoscope, "mvd-educacion": School, "mvd-caif": Baby,
  "mvd-espacios": Trees, "mvd-reciclaje": Recycle, "mvd-poblacion": Grid3x3, "mvd-cambio": TrendingUp, "mvd-suelo": LandPlot,
  "mvd-reclamos": MessageSquareWarning, "mvd-tendencias": TrendingUp, "mvd-accion": Repeat2, "mvd-alumbrado": Lightbulb, "mvd-alumbrado-100m": Lightbulb, "mvd-plan-veredas": ClipboardCheck, "mvd-veredas": Footprints, "mvd-recoleccion": Trash2,
  "sat-radar": Radar, "sat-foto": Camera, "sat-agua": Waves, "sat-humedad": CloudRainWind, "sat-vegetacion": Sprout, "sat-temperatura": Thermometer, "sat-cambios": Axe, "sat-luces": Moon,
  "mvd-omnibus": Clock3, "mvd-frecuencia": BusFront, "mvd-nocturno": Moon, "mvd-lineas": Route, "mvd-paradas": SignpostBig, "mvd-transporte": BusFront, "mvd-siniestros": Ambulance, "mvd-multas": Receipt, "mvd-fallecidos": TriangleAlert,
};
export function TopicIcon({ id, grupo, size = 18 }: { id: string; grupo: string; size?: number }) {
  const Icon = icons[id] ?? groupIcons[grupo] ?? MapPinned;
  return <Icon size={size} aria-hidden="true" />;
}
