import { useSyncExternalStore } from "react";
import { api, ApiError, getAccountId } from "../api";

/*
 * Kolejka wiadomości wysłanych bez sieci (Wiadomości – kadry i pracownik). Wiadomość zostaje w rozmowie z zegarem
 * („Czeka na sieć”) i wysyła się sama, gdy wróci połączenie – także po zamknięciu i ponownym otwarciu aplikacji
 * (zapis w IndexedDB na tym urządzeniu, razem ze zdjęciami i nagraniami). Wysyłka po kolei, w kolejności pisania.
 * Każda wiadomość ma klucz z urządzenia (client_key) – serwer nie zapisze jej drugi raz, gdy połączenie zerwie się
 * po zapisie. Odrzucona przez serwer (np. za duży plik) – „Nie wysłano” z „Spróbuj ponownie” i „Usuń”.
 * Wylogowanie (ręczne) czyści kolejkę tego konta; wylogowanie po bezczynności – nie (wiadomość ma dojść).
 */
export type QueuedFile = { name: string; type: string; blob: Blob };
export type Queued = {
  key: string;
  acct: number | null;
  base: string;
  thread: number;
  text: string;
  files: QueuedFile[];
  voice?: boolean;
  at: number;
  state: "wait" | "fail";
  error?: string;
};

const DB = "apt-outbox";
const STORE = "items";
let items: Queued[] = [];
const subs = new Set<() => void>();
const emit = () => {
  items = [...items];
  subs.forEach((f) => f());
};

function db(): Promise<IDBDatabase | null> {
  return new Promise((res) => {
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "key" });
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch {
      res(null); // prywatne okno / brak IndexedDB – kolejka tylko w pamięci, dopóki aplikacja jest otwarta
    }
  });
}
async function tx(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => void): Promise<void> {
  const d = await db();
  if (!d) return;
  await new Promise<void>((res) => {
    try {
      const t = d.transaction(STORE, mode);
      fn(t.objectStore(STORE));
      t.oncomplete = () => res();
      t.onerror = () => res();
      t.onabort = () => res();
    } catch {
      res();
    }
  });
}
const save = (q: Queued) => tx("readwrite", (s) => s.put(q));
const drop = (key: string) => tx("readwrite", (s) => s.delete(key));

let loaded: Promise<void> | null = null;
function load(): Promise<void> {
  if (!loaded)
    loaded = (async () => {
      const d = await db();
      if (!d) return;
      const all = await new Promise<Queued[]>((res) => {
        try {
          const r = d.transaction(STORE, "readonly").objectStore(STORE).getAll();
          r.onsuccess = () => res(r.result as Queued[]);
          r.onerror = () => res([]);
        } catch {
          res([]);
        }
      });
      const known = new Set(items.map((x) => x.key));
      items = [...items, ...all.filter((x) => !known.has(x.key))].sort((a, b) => a.at - b.at);
      emit();
    })();
  return loaded;
}

/** Wynik wysłania z kolejki trafia tu (main.tsx: odświeżenie rozmowy, listy i liczników). */
let onSent: (base: string, thread: number, result: unknown) => void = () => undefined;
export function setOnSent(f: typeof onSent) {
  onSent = f;
}

/** Brak sieci / serwer chwilowo niedostępny / sesja do odnowienia – czekamy, a nie „Nie wysłano”. */
export function isRetryable(e: unknown): boolean {
  // 429 (limit wiadomości) to nie brak sieci – „Nie wysłano” z komunikatem serwera i „Spróbuj ponownie”
  return e instanceof ApiError && [0, 401, 408, 502, 503, 504].includes(e.status);
}

export const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export function enqueue(q: { base: string; thread: number; text: string; files?: File[]; voice?: boolean; key?: string }): string {
  const item: Queued = {
    key: q.key ?? newKey(),
    acct: getAccountId(),
    base: q.base,
    thread: q.thread,
    text: q.text,
    files: (q.files ?? []).map((f) => ({ name: f.name, type: f.type, blob: f })),
    voice: q.voice,
    at: Date.now(),
    state: "wait",
  };
  items = [...items, item];
  emit();
  void save(item);
  void flush();
  return item.key;
}

export function remove(key: string) {
  items = items.filter((x) => x.key !== key);
  emit();
  void drop(key);
}

export function retry(key: string) {
  const q = items.find((x) => x.key === key);
  if (!q) return;
  q.state = "wait";
  q.error = undefined;
  emit();
  void save(q);
  void flush();
}

/** Ręczne wylogowanie: kolejka tego konta znika z urządzenia. */
export function clearAccount(acct: number | null) {
  for (const q of items.filter((x) => x.acct === acct)) void drop(q.key);
  items = items.filter((x) => x.acct !== acct);
  emit();
}

/** Wysyłka jednej wiadomości (także zwykła, z klawisza „Wyślij”) – z kluczem przeciw duplikatom. */
export function post(base: string, thread: number, text: string, files: { name: string; blob: Blob }[], key: string) {
  if (files.length) {
    const fd = new FormData();
    fd.append("body", text);
    fd.append("client_key", key);
    for (const f of files) fd.append("files", f.blob, f.name);
    return api(`${base}/${thread}/files`, { method: "POST", form: fd });
  }
  return api(`${base}/${thread}/messages`, { method: "POST", body: { body: text, client_key: key } });
}

let ready = false;
/** Sesja potwierdzona (auth.tsx): od teraz kolejka może wysyłać; zaraz po starcie aplikacji jeszcze nie. */
export function setReady(v: boolean) {
  ready = v;
  if (v) void flush();
}

let running = false;
export async function flush(): Promise<void> {
  if (running || !ready) return;
  running = true;
  try {
    await load();
    for (;;) {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      // tylko wiadomości konta, na którym jesteśmy (nagłówek konta idzie z api) – inne poczekają na przełączenie
      const q = items.find((x) => x.state === "wait" && x.acct === getAccountId());
      if (!q) return;
      try {
        const res = await post(q.base, q.thread, q.text, q.files, q.key);
        remove(q.key);
        onSent(q.base, q.thread, res);
      } catch (e) {
        if (isRetryable(e)) return; // spróbujemy przy następnym „online” / co 20 s
        q.state = "fail";
        q.error = e instanceof ApiError ? e.message : String(e);
        emit();
        void save(q);
      }
    }
  } finally {
    running = false;
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => void flush());
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void flush());
  setInterval(() => items.some((x) => x.state === "wait") && void flush(), 20_000);
  void load();
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};
/** Wiadomości z kolejki dla rozmowy (bieżące konto). */
export function useOutbox(base: string, thread: number): Queued[] {
  const all = useSyncExternalStore(subscribe, () => items);
  const acct = getAccountId();
  return all.filter((x) => x.base === base && x.thread === thread && x.acct === acct);
}
