"use client";

import { useState } from "react";
import { Check, Copy as CopyIcon } from "lucide-react";

/** Copies a dated sentence with its source, for whoever quotes the number. */
export default function Copy({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { window.prompt("Copiá el texto", text); }
  };
  return <button type="button" onClick={copy}>{copied ? <Check size={16} aria-hidden="true" /> : <CopyIcon size={16} aria-hidden="true" />}<span aria-live="polite">{copied ? "Copiado" : "Copiar este dato para citarlo"}</span></button>;
}
