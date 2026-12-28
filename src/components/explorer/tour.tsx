"use client";

import { useEffect, useMemo, useRef } from "react";
import { NextStep, NextStepProvider, useNextStep, type CardComponentProps, type Tour as Steps } from "nextstepjs";
import styles from "./tour.module.css";

const target = (name: string) => `[data-tour="${name}"]`;
const spot = { pointerPadding: 6, pointerRadius: 14, cardOffset: 14, disableInteraction: true };
/** On a phone everything is stacked, so each card goes above or below its part. */
const stepsFor = (phone: boolean): Steps[] => [{ tour: "mapa", steps: [
  { icon: null, title: "Uruguay en datos abiertos", content: "Este mapa reúne datos públicos de todo el país. En cinco pasos te mostramos cómo usarlo." },
  { icon: null, title: "Elegí qué mirar", content: "Cada botón abre sus temas: seguridad, distancias a pie, catastro, población y más.", selector: target("temas"), side: phone ? "bottom" : "right-top", ...spot },
  { icon: null, title: "Elegí un lugar", content: "Buscá un departamento, una localidad, un barrio o un padrón. También podés tocarlo en el mapa.", selector: target("buscar"), side: "bottom", ...spot },
  { icon: null, title: "Leé los colores", content: "Acá ves qué significa cada color, y podés cambiar la división y el período.", selector: target("colores"), side: phone ? "bottom" : "right-top", ...spot },
  { icon: null, title: "Conocé ese lugar", content: "Datos reúne todo lo que se sabe de él. Conexiones muestra qué ómnibus lo unen con otros.", selector: target("lugar"), side: phone ? "top" : "left-top", ...spot },
  { icon: null, title: "Preguntale a tu asistente", content: "Conectá Claude, ChatGPT u otro asistente y consultá estos datos con tus palabras.", selector: target("conectar"), side: phone ? "bottom-right" : "right-bottom", ...spot },
] }];

function Card({ step, currentStep, totalSteps, nextStep, prevStep, skipTour }: CardComponentProps) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => { card.current?.focus({ preventScroll: true }); }, [currentStep]);
  const first = currentStep === 0, last = currentStep === totalSteps - 1;
  return <div ref={card} className={styles.card} data-last={last || undefined} role="dialog" aria-label={step.title} aria-describedby="tour-text" tabIndex={-1}>
    <h2>{step.title}</h2>
    <p id="tour-text">{step.content}</p>
    <footer>
      {first ? <button onClick={skipTour}>Ahora no</button> : <button onClick={prevStep}>Atrás</button>}
      {!first && <span aria-label={`Paso ${currentStep} de ${totalSteps - 1}`}>{Array.from({ length: totalSteps - 1 }, (_, i) => <i key={i} data-on={i < currentStep || undefined} />)}</span>}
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

/** Shows the parts of the map one by one. It loads only when it is going to be shown. */
export default function Tour({ onEnd }: { onEnd: () => void }) {
  const transition = useMemo(() => ({ duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 0.28, ease: "easeOut" as const }), []);
  const steps = useMemo(() => stepsFor(window.matchMedia("(max-width: 820px)").matches), []);
  // The cards are drawn at the end of the page. What stays here must not take a place in the layout.
  return <div hidden><NextStepProvider><NextStep steps={steps} cardComponent={Card} cardTransition={transition} shadowRgb="16,35,74" shadowOpacity="0.55" displayArrow={false}
    disableConsoleLogs noInViewScroll scrollToTop={false}><Run onEnd={onEnd} /></NextStep></NextStepProvider></div>;
}
