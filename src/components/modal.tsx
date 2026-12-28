"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export default function Modal({
  title,
  children,
  onClose,
  panel = false,
  wide = false,
  lead,
  footer,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  panel?: boolean;
  wide?: boolean;
  /** One line under the title. */
  lead?: ReactNode;
  /** Stays visible below the scrolling body. */
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`modal ${panel ? "layer-panel" : ""} ${footer ? "modal-with-footer" : ""} ${wide ? "modal-wide" : ""}`}
      aria-labelledby="modal-title"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-header">
        <div><h2 id="modal-title">{title}</h2>{lead && <p>{lead}</p>}</div>
        <button className="icon-button" aria-label="Cerrar" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      <div className="modal-body">{children}</div>
      {footer && <div className="modal-footer">{footer}</div>}
    </dialog>
  );
}
