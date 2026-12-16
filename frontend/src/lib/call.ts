/**
 * Rozmowa głosowa w aplikacji (kadry → pracownik), WebRTC. Jedna rozmowa na całą aplikację: stan żyje poza
 * ekranami, więc kadry mogą w trakcie przechodzić po systemie. Opis połączenia idzie jednym zapytaniem
 * (bez „trickle”), dzwonienie przychodzi kanałem na żywo (lib/live.ts). Bez nagrywania.
 */
import { useSyncExternalStore } from "react";
import { api } from "../api";

export type CallPeer = {
  employeeId: number;
  name: string;
  meta?: string;
  threadId?: number;
};
export type CallPhase =
  | "idle"
  | "connecting"
  | "outgoing"
  | "incoming"
  | "active";
type State = {
  phase: CallPhase;
  id: number | null;
  peer: CallPeer | null;
  muted: boolean;
  speaker: boolean; // dźwięk z głośnika głównego (domyślnie słuchawka przy uchu)
  startedAt: number | null; // odebranie – od tej chwili liczy się czas rozmowy
  ended: { status: string; seconds: number } | null; // ostatnia rozmowa (krótki komunikat po zakończeniu)
  error: string | null;
  // kod bezpieczeństwa: skrót odcisków kluczy obu stron, taki sam u obu tylko bez nikogo pośrodku
  code: string | null;
};

const IDLE: State = {
  phase: "idle",
  id: null,
  peer: null,
  muted: false,
  speaker: false,
  startedAt: null,
  ended: null,
  error: null,
  code: null,
};
let state: State = IDLE;
const subs = new Set<() => void>();
const set = (s: Partial<State>) => {
  state = { ...state, ...s };
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};
export const useCall = (): State =>
  useSyncExternalStore(subscribe, () => state);

let pc: RTCPeerConnection | null = null;

/** Odciski certyfikatów DTLS faktycznie użytych w połączeniu (z obu stron), posortowane i skrócone do
 * 8 cyfr. Serwer, który podstawiłby własne klucze, dałby każdej stronie inny kod – porównanie na głos to wykrywa. */
async function securityCode(p: RTCPeerConnection): Promise<string | null> {
  try {
    const stats = await p.getStats();
    const byId = new Map<string, Record<string, unknown>>();
    stats.forEach((r) => byId.set(r.id, r as Record<string, unknown>));
    const fps: string[] = [];
    stats.forEach((r) => {
      if (r.type !== "transport" || !r.localCertificateId) return;
      for (const id of [r.localCertificateId, r.remoteCertificateId]) {
        const fp = byId.get(id as string)?.fingerprint;
        if (typeof fp === "string") fps.push(fp.toLowerCase());
      }
    });
    if (fps.length < 2) return null;
    fps.sort();
    const hash = new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(fps.join("|")),
      ),
    );
    const n =
      ((hash[0] << 24) | (hash[1] << 16) | (hash[2] << 8) | hash[3]) >>> 0;
    const d = String(n % 100000000).padStart(8, "0");
    return `${d.slice(0, 4)} ${d.slice(4)}`;
  } catch {
    return null;
  }
}
let mic: MediaStream | null = null;
let offer: string | null = null; // dzwonienie przychodzące: opis od kadr
let alive: number | null = null;
let audio: HTMLAudioElement | null = null;

function audioEl(): HTMLAudioElement {
  if (!audio) {
    audio = document.createElement("audio");
    audio.autoplay = true;
    audio.setAttribute("playsinline", "");
    document.body.appendChild(audio);
  }
  return audio;
}

// Dźwięk dzwonienia z syntezatora przeglądarki (bez plików): u pracownika dwa tony co 3 s, u kadr – sygnał
// oczekiwania. Przeglądarka gra dźwięk tylko po wcześniejszym kliknięciu na stronie – w aplikacji zwykle było.
let tone: { ctx: AudioContext; timer: number } | null = null;

// iOS (Safari 17+): rodzaj sesji dźwięku decyduje, skąd leci dźwięk. Dzwonek – „playback” (głośnik),
// rozmowa – „play-and-record” (słuchawka przy uchu, jak zwykły telefon); po rozmowie „auto”.
type AudioSessionType = "auto" | "playback" | "play-and-record";
function session(t: AudioSessionType) {
  const s = (navigator as Navigator & { audioSession?: { type: string } })
    .audioSession;
  if (s)
    try {
      s.type = t;
    } catch {
      /* starsza przeglądarka */
    }
}
// głośnik: Android/komputer – wybór wyjścia (setSinkId); iOS – dźwięk rozmowy przez Web Audio (gra z głośnika
// głównego, a element <audio> w trybie rozmowy – ze słuchawki)
let spk: { ctx: AudioContext; src: MediaStreamAudioSourceNode } | null = null;
function speakerOff() {
  if (spk) {
    spk.src.disconnect();
    void spk.ctx.close().catch(() => undefined);
    spk = null;
  }
  if (audio) audio.muted = false;
}
async function outputs(): Promise<MediaDeviceInfo[]> {
  try {
    return (await navigator.mediaDevices.enumerateDevices()).filter(
      (d) => d.kind === "audiooutput",
    );
  } catch {
    return [];
  }
}
export async function toggleSpeaker() {
  const on = !state.speaker;
  const el = audioEl();
  const sink = (el as unknown as { setSinkId?: (id: string) => Promise<void> })
    .setSinkId;
  const outs = typeof sink === "function" ? await outputs() : [];
  const loud = outs.find((d) => /speaker|głośnik|glosnik/i.test(d.label));
  const ear = outs.find((d) => /earpiece|słuchawk|receiver/i.test(d.label));
  if (typeof sink === "function" && loud && ear) {
    await sink.call(el, (on ? loud : ear).deviceId).catch(() => undefined);
  } else {
    speakerOff();
    const stream = el.srcObject as MediaStream | null;
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (on && stream && Ctx) {
      const ctx = new Ctx();
      void ctx.resume().catch(() => undefined);
      const src = ctx.createMediaStreamSource(stream);
      src.connect(ctx.destination);
      spk = { ctx, src };
      el.muted = true;
    }
  }
  set({ speaker: on });
}
/** Głośność dzwonka i sygnału oczekiwania (Ustawienia → „Dźwięki”): 0–100, 0 = bez dźwięku. */
let ringVolume = 70;
export function setRingVolume(v: number) {
  ringVolume = v;
}
function startTone(kind: "ring" | "back") {
  stopTone();
  if (ringVolume <= 0) return;
  if (kind === "ring") session("playback");
  const Ctx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  void ctx.resume().catch(() => undefined);
  const beep = (freq: number, at: number, len: number, vol: number) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + 0.02);
    g.gain.setValueAtTime(vol, at + len - 0.05);
    g.gain.linearRampToValueAtTime(0, at + len);
    o.connect(g).connect(ctx.destination);
    o.start(at);
    o.stop(at + len);
  };
  const play = () => {
    const t = ctx.currentTime + 0.05;
    if (kind === "ring") {
      for (let i = 0; i < 2; i++) {
        beep(880, t + i * 0.5, 0.2, (0.26 * ringVolume) / 100);
        beep(660, t + i * 0.5 + 0.22, 0.2, (0.26 * ringVolume) / 100);
      }
    } else beep(425, t, 1, (0.11 * ringVolume) / 100);
  };
  play();
  tone = {
    ctx,
    timer: window.setInterval(play, kind === "ring" ? 3000 : 4000),
  };
}
function stopTone() {
  if (!tone) return;
  window.clearInterval(tone.timer);
  void tone.ctx.close().catch(() => undefined);
  tone = null;
}

function micError(e: unknown): string {
  const n = (e as { name?: string })?.name;
  if (n === "NotAllowedError" || n === "SecurityError")
    return "Brak dostępu do mikrofonu. Zezwól na mikrofon w ustawieniach przeglądarki.";
  if (n === "NotFoundError") return "Nie znaleziono mikrofonu.";
  return "Nie udało się włączyć mikrofonu.";
}

async function peer(): Promise<RTCPeerConnection> {
  const ice = await api<{ iceServers: RTCIceServer[]; relay: boolean }>(
    "/live/ice",
  );
  // z TURN dźwięk idzie zawsze przez nasz serwer – strony nie widzą swoich adresów IP
  const p = new RTCPeerConnection({
    iceServers: ice.iceServers,
    iceTransportPolicy: ice.relay ? "relay" : "all",
  });
  mic = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  });
  mic.getTracks().forEach((t) => p.addTrack(t, mic!));
  p.ontrack = (e) => {
    audioEl().srcObject = e.streams[0];
    void audioEl()
      .play()
      .catch(() => undefined);
  };
  p.onconnectionstatechange = () => {
    if (p.connectionState === "failed") void hangup();
    if (p.connectionState === "connected")
      void securityCode(p).then((code) => pc === p && set({ code }));
  };
  pc = p;
  if (import.meta.env.DEV)
    (window as unknown as { __pc?: RTCPeerConnection }).__pc = p; // testy dwóch przeglądarek
  return p;
}

/** Czeka, aż przeglądarka zbierze wszystkie adresy (najwyżej 3 s) – wtedy opis idzie jednym zapytaniem. */
function gathered(p: RTCPeerConnection): Promise<string> {
  return new Promise((resolve) => {
    const done = () => resolve(p.localDescription?.sdp ?? "");
    if (p.iceGatheringState === "complete") return done();
    const t = window.setTimeout(done, 3000);
    p.addEventListener("icegatheringstatechange", () => {
      if (p.iceGatheringState === "complete") {
        window.clearTimeout(t);
        done();
      }
    });
  });
}

function cleanup(ended: State["ended"] = null, error: string | null = null) {
  pc?.close();
  pc = null;
  mic?.getTracks().forEach((t) => t.stop());
  mic = null;
  offer = null;
  if (alive) window.clearInterval(alive);
  alive = null;
  speakerOff();
  if (audio) audio.srcObject = null;
  navigator.vibrate?.(0);
  stopTone();
  session("auto");
  state = { ...IDLE, ended, error };
  subs.forEach((f) => f());
  if (ended || error)
    window.setTimeout(
      () => state.phase === "idle" && set({ ended: null, error: null }),
      6000,
    );
}

function startAlive(id: number) {
  // co minutę – rozmowa jest aktywnością, sesja nie wygasa w jej trakcie
  alive = window.setInterval(
    () =>
      void api(`/live/call/${id}/alive`, { method: "POST" }).catch(
        () => undefined,
      ),
    60000,
  );
}

const errText = (e: unknown) =>
  e instanceof Error ? e.message : "Nie udało się połączyć.";

/** Kadry: zadzwoń do pracownika. */
export async function startCall(p: CallPeer) {
  if (state.phase !== "idle") return;
  set({ ...IDLE, phase: "connecting", peer: p });
  try {
    const c = await peer();
    await c.setLocalDescription(await c.createOffer());
    const sdp = await gathered(c);
    const r = await api<{ id: number }>("/live/call", {
      method: "POST",
      body: { employee_id: p.employeeId, sdp, thread_id: p.threadId ?? null },
    });
    set({ phase: "outgoing", id: r.id });
    startTone("back");
  } catch (e) {
    cleanup(null, e instanceof DOMException ? micError(e) : errText(e));
  }
}

/** Pracownik: odbierz. */
export async function answer() {
  if (state.phase !== "incoming" || !state.id || !offer) return;
  const id = state.id;
  const o = offer;
  navigator.vibrate?.(0);
  stopTone();
  session("play-and-record"); // rozmowa ze słuchawki przy uchu
  set({ phase: "connecting" });
  try {
    const c = await peer();
    await c.setRemoteDescription({ type: "offer", sdp: o });
    await c.setLocalDescription(await c.createAnswer());
    const sdp = await gathered(c);
    await api(`/live/call/${id}/answer`, { method: "POST", body: { sdp } });
    set({ phase: "active", startedAt: Date.now() });
    startAlive(id);
  } catch (e) {
    void api(`/live/call/${id}/end`, { method: "POST" }).catch(() => undefined);
    cleanup(null, e instanceof DOMException ? micError(e) : errText(e));
  }
}

/** Rozłącz / Odrzuć (obie strony). */
export async function hangup() {
  const id = state.id;
  const secs = state.startedAt
    ? Math.round((Date.now() - state.startedAt) / 1000)
    : 0;
  const was = state.phase;
  cleanup(
    was === "active"
      ? { status: "completed", seconds: secs }
      : was === "outgoing" && id
        ? { status: "missed", seconds: 0 } // dzwoniący rozłączył się przed odebraniem
        : null,
  );
  if (id)
    await api(`/live/call/${id}/end`, { method: "POST" }).catch(
      () => undefined,
    );
}

export function toggleMute() {
  const m = !state.muted;
  mic?.getAudioTracks().forEach((t) => (t.enabled = !m));
  set({ muted: m });
}

export function saveNote(id: number, note: string) {
  return api(`/live/call/${id}/note`, { method: "PUT", body: { note } });
}

/** Zdarzenie z kanału na żywo. */
export function onCallEvent(ev: {
  kind?: string;
  id?: number;
  offer?: string;
  answer?: string;
  status?: string;
  thread_id?: number | null;
  who?: string | null;
}) {
  if (!ev.id) return;
  if (ev.kind === "ring") {
    if (state.phase !== "idle" || state.id === ev.id) return;
    offer = ev.offer ?? null;
    set({
      ...IDLE,
      phase: "incoming",
      id: ev.id,
      // kierownik i agencja: „Jan Nowak · kierownik”; kadry – bez nazwiska
      peer: { employeeId: 0, name: ev.who ?? "Kadry" },
    });
    navigator.vibrate?.([600, 400, 600, 400, 600, 400, 600, 400, 600]);
    startTone("ring");
  } else if (ev.kind === "answer" && ev.id === state.id && pc && ev.answer) {
    stopTone();
    void pc.setRemoteDescription({ type: "answer", sdp: ev.answer });
    set({ phase: "active", startedAt: Date.now() });
    startAlive(ev.id);
  } else if (
    ev.kind === "answered" &&
    ev.id === state.id &&
    state.phase === "incoming"
  ) {
    cleanup(); // odebrane na innym urządzeniu
  } else if (ev.kind === "end" && ev.id === state.id) {
    // pracownik po rozmowie (albo odrzuceniu) trafia do wątku, w którym jest wpis o rozmowie
    if (ev.thread_id && ev.status !== "missed") afterCall?.(ev.thread_id);
    const secs = state.startedAt
      ? Math.round((Date.now() - state.startedAt) / 1000)
      : 0;
    cleanup({ status: ev.status ?? "completed", seconds: secs });
  }
}

if (typeof window !== "undefined")
  window.addEventListener("beforeunload", (e) => {
    if (state.phase === "active" || state.phase === "outgoing")
      e.preventDefault();
  });

let afterCall: ((threadId: number) => void) | null = null;
/** Pracownik: co zrobić po rozmowie – AppLayout przekazuje przejście do wątku. */
export function setAfterCall(fn: ((threadId: number) => void) | null) {
  afterCall = fn;
}

export function callDuration(startedAt: number | null, now: number): string {
  if (!startedAt) return "0:00";
  const s = Math.max(0, Math.floor((now - startedAt) / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

/** Wpis rozmowy głosowej w rozmowie tekstowej („status:sekundy”). */
export function callText(body: string, staff: boolean): string {
  const [st, secs] = body.split(":");
  if (st === "missed")
    return staff ? "Nieodebrana rozmowa" : "Nieodebrana rozmowa od kadr";
  if (st === "declined") return "Rozmowa odrzucona";
  const s = Number(secs) || 0;
  return `Rozmowa głosowa · ${s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`}`;
}
