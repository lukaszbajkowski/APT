/** Aplikacja APT Karta (Android): link otwierający ją z danymi karty (łączy albo odświeża kartę).
 *  Bez aplikacji Chrome wraca na „Moja karta” z ?bez-aplikacji=1 (prośba o instalację). */
const STORE = "apt-card-key";

export const isAndroid = () => typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

export function cardPairLink(key: unknown): string {
  let who: unknown = null;
  let photo: string | null = null;
  try {
    who = JSON.parse(localStorage.getItem(STORE + "-who") || "null");
    photo = localStorage.getItem(STORE + "-photo");
  } catch {
    /* bez zapisu */
  }
  const json = JSON.stringify({ key, who, photo, base: location.origin });
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(json))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `aptkarta://pair?d=${b64}`;
}

export function cardAppLink(key: unknown): string {
  return (
    cardPairLink(key).replace("aptkarta://", "intent://") +
    `#Intent;scheme=aptkarta;package=pl.apt.karta.proto;S.browser_fallback_url=${encodeURIComponent(`${location.origin}/moje-konto/karta?bez-aplikacji=1`)};end`
  );
}

/** Klucz karty zapisany przy poprzednim wejściu w „Moja karta” – gdy jest i aplikacja jest do pobrania, wejście idzie od razu do aplikacji. */
export function storedCardAppLink(): string | null {
  try {
    if (!isAndroid() || localStorage.getItem("apt-app-available") !== "1") return null;
    const raw = localStorage.getItem(STORE);
    return raw ? cardAppLink(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}
