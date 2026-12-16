/** Krótki sygnał nowej wiadomości, gdy aplikacja jest otwarta (Ustawienia → „Dźwięki”). */
import { useEffect, useRef } from "react";

export function playChime(volume: number) {
  if (volume <= 0) return;
  const Ctx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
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
  window.setTimeout(() => void ctx.close().catch(() => undefined), 1000);
}

/** Gra, gdy liczba nieprzeczytanych rośnie (nie przy pierwszym wczytaniu). */
export function useMessageSound(
  unread: number | undefined,
  on: boolean,
  volume: number,
) {
  const prev = useRef<number | undefined>(undefined);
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
