import { useEffect, useState } from "react";
import { withAcct } from "../api";

/*
 * Strony podglądu ze znakiem wodnym (komunikaty) serwer wysyła z „no-store” – przeglądarka ich nie zapamiętuje.
 * Żeby otwarcie na pełnym ekranie nie pobierało ich drugi raz, trzymamy je tylko w pamięci otwartej aplikacji
 * (obiekty blob, najwyżej MAX stron, najstarsze wypadają; po zamknięciu karty nic nie zostaje).
 */
const MAX = 40;
const done = new Map<string, string>();
const pending = new Map<string, Promise<string>>();

const key = (url: string) => withAcct(url);

/** Pobiera stronę do pamięci aplikacji (jeśli jeszcze jej nie ma). Adres z „/api”, bez konta (dopisywane tu). */
export function loadPage(url: string): Promise<string> {
  const k = key(url);
  const hit = done.get(k);
  if (hit) return Promise.resolve(hit);
  const p0 = pending.get(k);
  if (p0) return p0;
  const p = fetch(k, { credentials: "same-origin" })
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.blob();
    })
    .then((b) => {
      const u = URL.createObjectURL(b);
      done.set(k, u);
      while (done.size > MAX) {
        const [old, ou] = done.entries().next().value as [string, string];
        done.delete(old);
        URL.revokeObjectURL(ou);
      }
      return u;
    })
    .finally(() => pending.delete(k));
  pending.set(k, p);
  return p;
}

/**
 * Adres obrazu strony: z pamięci aplikacji, gdy strona tam jest albo właśnie się wczytuje (wtedy chwilę bez adresu –
 * bez drugiego pobierania); inaczej zwykły adres. `keep` – pobierz przez pamięć aplikacji, żeby podgląd użył jej potem.
 */
export function usePageSrc(url: string, keep = false): string | undefined {
  const k = key(url);
  const cached = done.get(k);
  const via = keep || pending.has(k);
  const [src, setSrc] = useState<string | undefined>(cached ?? (via ? undefined : k));
  useEffect(() => {
    const hit = done.get(k);
    if (hit) return setSrc(hit);
    if (!keep && !pending.has(k)) return setSrc(k);
    let live = true;
    setSrc(undefined);
    loadPage(url).then(
      (u) => live && setSrc(u),
      () => live && setSrc(k), // błąd – zwykły adres, obraz spróbuje sam (i pokaże stan błędu jak dotąd)
    );
    return () => {
      live = false;
    };
  }, [k, keep]);
  return cached ?? src;
}
