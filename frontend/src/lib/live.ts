/**
 * Rozmowa na żywo: jedno połączenie ze strumieniem zdarzeń serwera (`/api/live`, SSE) na całą aplikację.
 * „msg” – odśwież wiadomości od razu, „typing” – druga strona pisze, „presence” – czy ktoś z kadr ma aplikację
 * otwartą. Gdy połączenia nie ma (zerwane, stara przeglądarka), działa dotychczasowe odświeżanie co kilka sekund.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { api, withAcct } from "../api";
import { onCallEvent } from "./call";

type Typing = { staff: boolean; name: string | null; until: number };
type State = { connected: boolean; staffOnline: boolean; typing: Record<number, Typing> };

const TTL = 5000; // „pisze…” znika po 5 s bez kolejnego sygnału
let state: State = { connected: false, staffOnline: false, typing: {} };
const subs = new Set<() => void>();
const set = (s: Partial<State>) => {
  state = { ...state, ...s };
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};

const MSG_KEYS = new Set(["thread", "threads", "hr-count", "my-msg-count", "my-bc-count", "my-broadcasts", "broadcasts"]);

/** Montowane raz (układ aplikacji) dla kadr i pracownika. */
export function useLiveConnection(enabled: boolean, qc: QueryClient, key: string | number | undefined) {
  useEffect(() => {
    if (!enabled || typeof EventSource === "undefined") return;
    const es = new EventSource(withAcct("/api/live"), { withCredentials: true });
    const timers = new Set<number>();
    es.onopen = () => set({ connected: true });
    es.onerror = () => set({ connected: false }); // przeglądarka sama łączy się ponownie
    es.onmessage = (e) => {
      let ev: { t: string; staff?: boolean; thread?: number; name?: string | null; kind?: string; id?: number };
      try {
        ev = JSON.parse(e.data);
      } catch {
        return;
      }
      if (ev.t === "call") onCallEvent(ev);
      else if (ev.t === "msg") {
        qc.invalidateQueries({ predicate: (q) => MSG_KEYS.has(String(q.queryKey[0])) });
        set({ typing: {} }); // wiadomość wysłana – „pisze…” znika
      } else if (ev.t === "card") {
        // karta w aplikacji: skan przy wejściu albo zmiana stanu przez kadry
        if ("status" in ev) qc.invalidateQueries({ queryKey: ["my-employee"] });
        window.dispatchEvent(new CustomEvent("apt-card", { detail: ev }));
      } else if (ev.t === "presence") set({ staffOnline: !!ev.staff });
      else if (ev.t === "typing" && ev.thread) {
        const id = ev.thread;
        set({ typing: { ...state.typing, [id]: { staff: !!ev.staff, name: ev.name ?? null, until: Date.now() + TTL } } });
        const h = window.setTimeout(() => {
          timers.delete(h);
          const cur = state.typing[id];
          if (cur && cur.until <= Date.now()) {
            const rest = { ...state.typing };
            delete rest[id];
            set({ typing: rest });
          }
        }, TTL + 50);
        timers.add(h);
      }
    };
    return () => {
      es.close();
      timers.forEach((h) => window.clearTimeout(h));
      set({ connected: false, staffOnline: false, typing: {} });
    };
  }, [enabled, qc, key]);
}

export function useLive(): State {
  return useSyncExternalStore(subscribe, () => state);
}

/** Odświeżanie w tle: przy połączeniu na żywo rzadko (zapas), bez niego – jak dotąd. */
export function useLiveInterval(ms: number): number {
  const { connected } = useLive();
  return connected ? Math.max(ms, 30000) : ms;
}

const lastSent: Record<number, number> = {};
/** Sygnał „pisze…” – najwyżej raz na 3 s na rozmowę; błędy bez znaczenia. */
export function sendTyping(threadId: number) {
  if (!state.connected) return;
  const now = Date.now();
  if (now - (lastSent[threadId] ?? 0) < 3000) return;
  lastSent[threadId] = now;
  api("/live/typing", { method: "POST", body: { thread_id: threadId } }).catch(() => undefined);
}
