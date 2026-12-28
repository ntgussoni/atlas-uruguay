"use client";

import { useId, useRef, type ReactNode } from "react";
import { Info as InfoIcon } from "lucide-react";
import styles from "./explorer.module.css";

const gap = 8;

/** Explanations stay behind this button. It opens on hover, focus or tap, over everything else. */
export default function Info({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const open = () => {
    clearTimeout(timer.current);
    const note = box.current, from = button.current?.getBoundingClientRect();
    if (!note || !from || note.matches(":popover-open")) return;
    note.showPopover();
    const { width, height } = note.getBoundingClientRect();
    const below = from.bottom + gap + height < innerHeight || from.top < height + gap;
    note.style.left = `${Math.max(gap, Math.min(from.left - 14, innerWidth - width - gap))}px`;
    note.style.top = `${below ? Math.min(from.bottom + gap, Math.max(gap, innerHeight - height - gap)) : from.top - gap - height}px`;
  };
  const close = () => { timer.current = setTimeout(() => box.current?.matches(":popover-open") && box.current.hidePopover(), 180); };
  // A finger has no hover, so there the tap itself opens the note.
  const mouse = (action: () => void) => (event: React.PointerEvent) => { if (event.pointerType === "mouse") action(); };
  return <span className={styles.info} onPointerEnter={mouse(open)} onPointerLeave={mouse(close)}>
    <button ref={button} type="button" aria-label={label} aria-describedby={id} onClick={(event) => { event.stopPropagation(); open(); }} onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) open(); }} onBlur={close}>
      <InfoIcon size={15} aria-hidden="true" /></button>
    <div ref={box} id={id} popover="auto" className={styles.note}>{children}</div>
  </span>;
}
