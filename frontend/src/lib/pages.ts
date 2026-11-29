import { lazy, type ComponentType } from "react";

/*
 * Ekrany wczytywane dopiero przy wejściu (mniejszy pierwszy pakiet JS – szybsze pierwsze otwarcie na słabym łączu).
 * Po wyświetleniu aplikacji pozostałe ekrany doczytują się w wolnej chwili, więc kolejne przejścia są natychmiastowe.
 */
const loaders: (() => Promise<unknown>)[] = [];

// komponenty ekranów mają różne właściwości
export function page<M>(load: () => Promise<M>, pick: (m: M) => ComponentType<any>) {
  loaders.push(load);
  return Object.assign(
    lazy(() =>
      load().then(
        (m) => ({ default: pick(m) }),
        (e) => (reloadAfterDeploy() ? new Promise<never>(() => {}) : Promise.reject(e)),
      ),
    ),
    { preload: () => void load().catch(() => undefined) },
  );
}

/**
 * Ekran z adresu, pod który wchodzimy, pobiera się od razu – równolegle ze sprawdzeniem logowania
 * (inaczej czekałby na nie i otwarcie trwałoby o jedno pobieranie dłużej).
 */
export function warmRoute(table: [RegExp, { preload: () => void }[]][]) {
  if (typeof window === "undefined") return;
  const path = window.location.pathname;
  for (const [re, pages] of table) if (re.test(path)) pages.forEach((p) => p.preload());
}

/**
 * Po wdrożeniu nowej wersji otwarta karta nie znajdzie starych plików ekranów – zamiast błędu przeładowanie
 * (raz na minutę, żeby przy prawdziwym braku sieci nie przeładowywać w kółko; wtedy błąd pokazuje ekran błędu).
 */
function reloadAfterDeploy(): boolean {
  const key = "apt-reload-after-deploy";
  if (!navigator.onLine) return false; // bez sieci przeładowanie pokazałoby stronę błędu przeglądarki
  try {
    const last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

let started = false;
/** Doczytanie wszystkich ekranów w tle – po kolei, w wolnych chwilach; przy „oszczędzaniu danych” i 2G – nie. */
export function preloadPages() {
  if (started) return;
  started = true;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (conn?.saveData || /2g/.test(conn?.effectiveType ?? "")) return;
  const idle = (cb: () => void) =>
    "requestIdleCallback" in window ? window.requestIdleCallback(cb, { timeout: 3000 }) : setTimeout(cb, 300);
  const queue = [...loaders];
  // dopiero gdy bieżący ekran się wczyta (i chwilę później) – tło nie zabiera łącza temu, co widać
  const start = () => setTimeout(() => idle(next), 3000);
  const next = () => {
    const load = queue.shift();
    if (!load) return;
    load().then(
      () => idle(next),
      () => idle(next),
    );
  };
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}
