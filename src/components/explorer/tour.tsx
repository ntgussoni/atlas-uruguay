"use client";

import { useEffect, useMemo, useRef } from "react";
import { NextStep, NextStepProvider, useNextStep, type CardComponentProps, type Tour as Steps } from "nextstepjs";
import type { Place } from "@/lib/explorar";
import type { AreaRef } from "@/lib/pais";
import styles from "./tour.module.css";

const target = (name: string) => `[data-tour="${name}"]`;
/** What the map shows during each step. It starts from the whole country, so going back works too. */
export type TourView = Partial<Pick<Place, "mapa" | "lugar" | "area" | "ver">> & { /** On a phone, opens the panel of the place. */ panel?: boolean };
const salto: AreaRef = { division: "localidad", id: "SA-120" };
type Stop = { title: string; content: string; /** How close the map is. */ level?: string; on?: string; side?: Side; phone?: Side; view?: TourView };
type Side = NonNullable<Steps["steps"][number]["side"]>;
/** Written for someone who never used a map like this one: it moves by itself, one idea at a time. */
const stops: Stop[] = [
  { title: "Te damos la bienvenida", content: "Acá podés ver cómo es cada lugar de Uruguay: su gente, su seguridad, sus servicios. Te lo mostramos en un minuto. El mapa se mueve solo: vos tocá Siguiente." },
  { level: "Todo el país", title: "Los colores cuentan algo", content: "Ahora el mapa muestra los hurtos que se denunciaron. Cuanto más oscuro es el color, más hurtos hubo por habitante.", on: "colores", side: "right-top", phone: "bottom" },
  { level: "Todo el país", title: "Acá está el número", content: "Este panel te cuenta los datos del lugar que estás mirando. Por ahora, son los de todo Uruguay.", on: "lugar", side: "left-top", phone: "top", view: { panel: true } },
  { level: "Un departamento", title: "Acercate a un departamento", content: "Si tocás uno en el mapa, entrás. Este es Salto. Ahora los colores comparan sus zonas entre sí.", on: "mapa", side: "top", view: { lugar: "SA" } },
  { level: "Un departamento", title: "Cambiá de tema", content: "Con estos botones elegís qué querés saber. Tocamos Población, y ahora el mapa muestra dónde vive la gente de Salto.", on: "temas", side: "right-top", phone: "bottom", view: { mapa: "poblacion", lugar: "SA" } },
  { level: "Una ciudad", title: "Y más cerca todavía", content: "Llegamos a la ciudad de Salto, y el panel ya habla de ella. En Montevideo podés mirar barrio por barrio.", on: "lugar", side: "left-top", phone: "top", view: { mapa: "poblacion", lugar: "SA", area: salto, panel: true } },
  { level: "Una ciudad", title: "Mirá a dónde llega el ómnibus", content: "En Conexiones ves qué ómnibus salen de ese lugar y a dónde van. El mapa dibuja una línea a cada destino.", on: "lugar", side: "left-top", phone: "top", view: { mapa: "poblacion", lugar: "SA", area: salto, ver: "conexiones", panel: true } },
  { level: "Todo el país", title: "¿Te perdiste?", content: "Tocá el logo de Atlas y volvés a ver todo el país. Si querés repetir este recorrido, tocá Ayuda.", on: "inicio", side: "bottom-left" },
  { title: "Preguntá con tus palabras", content: "Si usás Claude, ChatGPT u otro asistente, conectalo acá y preguntale por estos datos. Si no, podés saltearlo.", on: "conectar", side: "right-bottom", phone: "bottom-right" },
  { title: "Ahora buscá tu lugar", content: "Escribí el nombre de tu ciudad, tu barrio o tu departamento, y elegilo de la lista.", on: "buscar", side: "bottom" },
];
const stepsFor = (phone: boolean): Steps[] => [{ tour: "mapa", steps: stops.map(({ title, content, level, on, side, phone: below }) => ({
  icon: level ?? null, title, content, ...(on && { selector: target(on), side: phone && below ? below : side, pointerPadding: on === "mapa" ? 0 : 6, pointerRadius: on === "mapa" ? 0 : 14, cardOffset: 14, disableInteraction: true }) })) }];

function Card({ step, currentStep, totalSteps, nextStep, prevStep, skipTour }: CardComponentProps) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => { card.current?.focus({ preventScroll: true }); }, [currentStep]);
  const first = currentStep === 0, last = currentStep === totalSteps - 1, { on } = stops[currentStep];
  // The map fills most of the window, so its card goes inside, near the bottom edge.
  const inside = on === "mapa" ? { transform: `translateY(${document.querySelector(target(on))?.clientHeight ?? 0}px)` } : undefined;
  return <div ref={card} className={styles.card} style={inside} data-on={on} role="dialog" aria-label={step.title} aria-describedby="tour-text" tabIndex={-1}>
    {step.icon && <small>{step.icon}</small>}
    <h2>{step.title}</h2>
    <p id="tour-text">{step.content}</p>
    <footer>
      {first ? <button onClick={skipTour}>Ahora no</button> : <button onClick={prevStep}>Atrás</button>}
      {!first && <span>{currentStep} de {totalSteps - 1}</span>}
      <button className={styles.next} onClick={nextStep}>{first ? "Empezar" : last ? "Listo" : "Siguiente"}</button>
    </footer>
    {!first && !last && <button className={styles.skip} onClick={skipTour}>Salir</button>}
  </div>;
}

/** Starts the tour, and tells when it is over in any way, such as the back button of the browser. */
function Run({ onEnd }: { onEnd: () => void }) {
  const { startNextStep, isNextStepVisible } = useNextStep();
  const start = useRef(startNextStep), shown = useRef(false);
  useEffect(() => { start.current("mapa"); }, []);
  useEffect(() => {
    if (isNextStepVisible) shown.current = true;
    else if (shown.current) onEnd();
  }, [isNextStepVisible, onEnd]);
  return null;
}

/** Moves the map and explains its parts one by one. It loads only when it is going to be shown. */
export default function Tour({ onView, onEnd }: { onView: (view: TourView) => void; onEnd: () => void }) {
  const transition = useMemo(() => ({ duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 0.28, ease: "easeOut" as const }), []);
  const steps = useMemo(() => stepsFor(window.matchMedia("(max-width: 820px)").matches), []);
  useEffect(() => { onView({}); }, [onView]);
  // The cards are drawn at the end of the page. What stays here must not take a place in the layout.
  return <div hidden><NextStepProvider><NextStep steps={steps} cardComponent={Card} cardTransition={transition} shadowRgb="16,35,74" shadowOpacity="0.55" displayArrow={false}
    disableConsoleLogs noInViewScroll scrollToTop={false} onStepChange={(step) => onView(stops[step].view ?? {})}><Run onEnd={onEnd} /></NextStep></NextStepProvider></div>;
}
