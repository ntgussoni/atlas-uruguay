"use client";

import { useEffect, useState } from "react";
import type { StyleSpecification } from "maplibre-gl";

/** The streets behind a map. Undefined while they load, and null when their server does not answer. */
export function useBaseStyle() {
  const [base, setBase] = useState<StyleSpecification | null>();
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(() => controller.abort(), 4500);
    fetch("https://tiles.openfreemap.org/styles/positron", { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null).catch(() => null)
      .then((style) => { if (active) setBase(style); }).finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, []);
  return base;
}
