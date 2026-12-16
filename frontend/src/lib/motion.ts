/** „Ogranicz ruch”: ustawienie systemu albo ręczny wybór na koncie (Ustawienia → „Ruch”, atrybut data-motion na <html>). */
export function reducedMotion() {
  if (typeof window === "undefined") return false;
  return document.documentElement.dataset.motion === "reduce" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
