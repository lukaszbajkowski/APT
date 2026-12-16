import type { Role } from "../api";

/** Ekrany do wyboru jako startowe – tylko te, które rola może otworzyć. */
export const START_SCREENS: { to: string; label: string; roles: Role[] }[] = [
  { to: "/", label: "Dziś", roles: ["admin", "hr", "manager", "agency"] },
  {
    to: "/pracownicy",
    label: "Pracownicy",
    roles: ["admin", "hr", "manager", "agency"],
  },
  { to: "/wiadomosci", label: "Wiadomości", roles: ["admin", "hr"] },
  { to: "/zadania", label: "Zadania", roles: ["admin", "hr", "manager"] },
];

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
  if (typeof start !== "string" || start === "/") return null;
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
