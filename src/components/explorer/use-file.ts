import { useEffect, useState } from "react";

const saved = new Map<string, unknown>();

/** Loads a public file once per visit. `failed` stays until the path changes. */
export function useFile<T>(path?: string | null): { data?: T; failed: boolean } {
  const [state, setState] = useState<{ path: string; data?: T }>();
  useEffect(() => {
    if (!path || saved.has(path)) return;
    const controller = new AbortController();
    fetch(path, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error(path);
      const data: T = await response.json();
      saved.set(path, data);
      setState({ path, data });
    }).catch(() => { if (!controller.signal.aborted) setState({ path }); });
    return () => controller.abort();
  }, [path]);
  if (!path) return { failed: false };
  if (saved.has(path)) return { data: saved.get(path) as T, failed: false };
  return state?.path === path ? { data: state.data, failed: !state.data } : { failed: false };
}
