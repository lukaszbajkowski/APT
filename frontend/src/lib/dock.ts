/** Pasek u dołu (komputer, tablet) – ustawienia zapisane na koncie (prefs.dock_*). */
export type DockPrefs = {
  dock_size?: number;
  dock_mag?: number;
  dock_alpha?: number;
  dock_labels?: boolean;
  dock_items?: string[];
};

export const DOCK_DEFAULT = { size: 25, mag: 50, alpha: 30, labels: false };

export function dockLook(p: DockPrefs | undefined) {
  const size = p?.dock_size ?? DOCK_DEFAULT.size;
  const mag = p?.dock_mag ?? DOCK_DEFAULT.mag;
  const alpha = p?.dock_alpha ?? DOCK_DEFAULT.alpha;
  return {
    size,
    mag,
    alpha,
    labels: p?.dock_labels ?? DOCK_DEFAULT.labels,
    /** ikona 40–72 px */
    icon: Math.round(40 + (size * 32) / 100),
    /** największe powiększenie ikony pod kursorem: 1 (wyłączone) – 2 */
    maxScale: 1 + mag / 100,
    /** krycie tła paska: 100% (pełne tło) – 40% */
    bg: Math.round(100 - (alpha * 60) / 100),
  };
}

type Item = { to: string; group?: string };
const ADMIN_GROUP = "Administracja";

/** Kolejność ikon: zapisana na koncie albo domyślna (bez Administracji i Demo – te w „Więcej”). */
export function dockSplit<T extends Item>(
  items: T[],
  saved: string[] | undefined,
) {
  if (saved) {
    const bar = saved
      .map((to) => items.find((i) => i.to === to))
      .filter((i): i is T => !!i);
    return { bar, more: items.filter((i) => !bar.includes(i)) };
  }
  const bar = items.filter(
    (i) => i.group !== ADMIN_GROUP && i.group !== "Demo",
  );
  return { bar, more: items.filter((i) => !bar.includes(i)) };
}
