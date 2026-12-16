import type { Role } from "../api";

/** Ekrany do wyboru jako startowe – tylko te, które rola może otworzyć (jak w menu). */
const STAFF: Role[] = ["admin", "hr"];
const OFFICE: Role[] = ["admin", "hr", "manager"];
export const START_SCREENS: { to: string; label: string; roles: Role[] }[] = [
  { to: "/", label: "Dziś", roles: ["admin", "hr", "manager", "agency"] },
  {
    to: "/pracownicy",
    label: "Pracownicy",
    roles: ["admin", "hr", "manager", "agency"],
  },
  { to: "/skaner", label: "Skaner kart", roles: OFFICE },
  { to: "/wiadomosci", label: "Wiadomości", roles: STAFF },
  { to: "/komunikaty", label: "Komunikaty", roles: STAFF },
  { to: "/zadania", label: "Zadania", roles: OFFICE },
  { to: "/szkolenia", label: "Szkolenia", roles: OFFICE },
  { to: "/dokumenty-pobytowe", label: "Dokumenty pobytowe", roles: STAFF },
  { to: "/braki", label: "Braki w danych", roles: OFFICE },
  {
    to: "/zgloszenia",
    label: "Zgłoszenia nowych osób",
    roles: ["admin", "hr", "agency"],
  },
  {
    to: "/zestawienia",
    label: "Zestawienia dla agencji",
    roles: ["admin", "hr", "agency"],
  },
  { to: "/raporty", label: "Raporty", roles: OFFICE },
  { to: "/moje-konto", label: "Start", roles: ["employee"] },
  { to: "/moje-konto/do-podpisu", label: "Do podpisu", roles: ["employee"] },
  { to: "/moje-konto/komunikaty", label: "Komunikaty", roles: ["employee"] },
  { to: "/moje-konto/wiadomosci", label: "Wiadomości", roles: ["employee"] },
  { to: "/moje-konto/dane", label: "Moje dane", roles: ["employee"] },
];

/** Strona główna roli – z niej (i tylko z niej) przekierowujemy na wybrany ekran startowy. */
export const homeFor = (role: Role | undefined) =>
  role === "employee" ? "/moje-konto" : "/";

export const startScreensFor = (role: Role | undefined) =>
  START_SCREENS.filter((s) => !!role && s.roles.includes(role));

const KEY = "apt-start-shown:";
/** Ekran startowy pokazujemy raz na wejście do aplikacji (w tej karcie), potem „Dziś” działa normalnie. */
/** Bez zapisu – znacznik stawia markStartShown po wejściu na inny ekran. */
export function takeStartRedirect(
  userId: number,
  role: Role | undefined,
  start: unknown,
): string | null {
  if (typeof start !== "string" || start === homeFor(role)) return null;
  if (!startScreensFor(role).some((s) => s.to === start)) return null;
  try {
    if (sessionStorage.getItem(KEY + userId)) return null;
  } catch {
    return null;
  }
  return start;
}

export function forgetStartRedirect() {
  try {
    for (const k of Object.keys(sessionStorage))
      if (k.startsWith(KEY)) sessionStorage.removeItem(k);
  } catch {
    /* bez pamięci karty */
  }
}

/** Wejście od razu na inny ekran (link, zakładka) – ekran startowy już nie przekieruje w tej karcie. */
export function markStartShown(userId: number) {
  try {
    sessionStorage.setItem(KEY + userId, "1");
  } catch {
    /* bez pamięci karty */
  }
}
