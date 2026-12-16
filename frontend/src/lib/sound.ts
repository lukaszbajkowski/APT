/** Krótki sygnał nowej wiadomości, gdy aplikacja jest otwarta (Ustawienia → „Dźwięki”). */
import { useEffect, useRef } from "react";

// Jeden wspólny kontekst dźwięku, odblokowany pierwszym kliknięciem lub klawiszem – przeglądarki nie
// pozwalają grać dźwięku, zanim osoba czegoś nie dotknie, a nowy kontekst bez tego zostaje wyciszony.
let shared: AudioContext | null = null;
function audio(): AudioContext | null {
  if (shared) return shared;
  const Ctx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return null;
  shared = new Ctx();
  return shared;
}
if (typeof window !== "undefined") {
  const unlock = () => {
    const ctx = audio();
    if (ctx && ctx.state !== "running")
      void ctx.resume().catch(() => undefined);
  };
  for (const ev of ["pointerdown", "keydown", "touchend"])
    window.addEventListener(ev, unlock, { capture: true, passive: true });
}

export function playChime(volume: number) {
  if (volume <= 0) return;
  const ctx = audio();
  if (!ctx) return;
  void ctx.resume().catch(() => undefined);
  const t = ctx.currentTime + 0.02;
  const vol = (0.2 * volume) / 100;
  for (const [f, at] of [
    [988, 0],
    [1319, 0.12],
  ] as const) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = f;
    g.gain.setValueAtTime(0, t + at);
    g.gain.linearRampToValueAtTime(vol, t + at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.35);
    o.connect(g).connect(ctx.destination);
    o.start(t + at);
    o.stop(t + at + 0.4);
  }
}

// ustawienia z konta (AppLayout) – sygnał przy wiadomości w otwartej rozmowie
let msgOn = true;
let msgVol = 70;
export function setMessageSound(on: boolean, volume: number) {
  msgOn = on;
  msgVol = volume;
}
/** Nowa wiadomość od drugiej strony w otwartej rozmowie (licznik nieprzeczytanych wtedy nie rośnie). */
export function incomingChime() {
  if (msgOn && document.visibilityState === "visible") playChime(msgVol);
}

/** Gra, gdy liczba nieprzeczytanych rośnie (nie przy pierwszym wczytaniu). */
export function useMessageSound(
  unread: number | undefined,
  on: boolean,
  volume: number,
) {
  const prev = useRef<number | undefined>(undefined);
  useEffect(() => setMessageSound(on, volume), [on, volume]);
  useEffect(() => {
    if (unread === undefined) return;
    if (
      on &&
      prev.current !== undefined &&
      unread > prev.current &&
      document.visibilityState === "visible"
    )
      playChime(volume);
    prev.current = unread;
  }, [unread, on, volume]);
}
