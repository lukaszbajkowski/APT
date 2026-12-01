/*
 * Oprowadzenie po aplikacji: przy pierwszym wejściu na konto kolejne pozycje menu tej roli z krótkim opisem.
 * Komputer – dymek przy pozycji menu, reszta przyciemniona; telefon – arkusz od dołu i podświetlona zakładka.
 * Koniec albo „Pomiń” zapisuje się na koncie (nie wraca na innym urządzeniu); ponownie – menu konta.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { Button, Group, Portal, Text, UnstyledButton } from "@mantine/core";

import { api } from "../api";
import { useAuth } from "../auth";
import { useT } from "../lib/i18n";
import { useIsPhone } from "../lib/device";

type Step = { to?: string; title: string; text: string };

// opis każdej pozycji menu – oprowadzenie bierze tylko te, które ta rola widzi
const ABOUT: Record<string, Omit<Step, "to">> = {
  "/": {
    title: "Dziś",
    text: "Wszystko, co wymaga działania: zgłoszenia, kończące się badania i szkolenia, wiadomości. Sprawa znika, gdy ją załatwisz.",
  },
  "/dzis": {
    title: "Dziś",
    text: "Wszystko, co wymaga działania: zgłoszenia, kończące się badania i szkolenia, wiadomości.",
  },
  "/do-zrobienia": {
    title: "Do zrobienia",
    text: "Sprawy czekające na Twoją decyzję – od najpilniejszych.",
  },
  "/pracownicy": {
    title: "Pracownicy",
    text: "Kartoteka osób, które widzisz: wyszukiwanie, karta z danymi, badaniami, szkoleniami i dokumentami.",
  },
  "/skaner": {
    title: "Skaner kart",
    text: "Telefon jako czytnik: zeskanuj kartę i od razu zobacz, kto to i czy jest aktywnym pracownikiem.",
  },
  "/wiadomosci": {
    title: "Wiadomości",
    text: "Rozmowy z pracownikami. Aplikacja tłumaczy je na język pracownika i z powrotem.",
  },
  "/komunikaty": {
    title: "Komunikaty",
    text: "Ogłoszenia do wybranych osób lub wydziałów – widać, kto przeczytał, i można przypomnieć.",
  },
  "/zadania": {
    title: "Zadania",
    text: "Checklisty wdrożenia i odejścia – zadania przypisane Tobie.",
  },
  "/szkolenia": {
    title: "Szkolenia",
    text: "Szkolenia i uprawnienia wszystkich osób, z terminami ważności.",
  },
  "/dokumenty-pobytowe": {
    title: "Dokumenty pobytowe",
    text: "Karty pobytu, wizy i zezwolenia na pracę – z datami końca ważności.",
  },
  "/zgloszenia": {
    title: "Zgłoszenia nowych osób",
    text: "Agencja zgłasza nową osobę, kadry przyjmują ją do kartoteki.",
  },
  "/zestawienia": {
    title: "Zestawienia dla agencji",
    text: "Miesięczne zestawienie osób z agencji – do pobrania.",
  },
  "/raporty": {
    title: "Raporty",
    text: "Zestawienia zatrudnienia, badań i szkoleń do pobrania.",
  },
  "/uzytkownicy": {
    title: "Użytkownicy i ustawienia",
    text: "Konta personelu i ich uprawnienia. W grupie „Administracja” są też słowniki, szablony i checklisty.",
  },
  "/stan-systemu": {
    title: "Stan systemu",
    text: "Kopie zapasowe, błędy aplikacji i działanie serwera.",
  },
  "/moje-konto": {
    title: "Moje konto",
    text: "Twoja karta, dane i najważniejsze sprawy w jednym miejscu.",
  },
  "/moje-konto/do-podpisu": {
    title: "Do podpisu",
    text: "Dokumenty do przeczytania i podpisania. Nowe są oznaczone.",
  },
  "/moje-konto/komunikaty": {
    title: "Komunikaty",
    text: "Ogłoszenia od firmy.",
  },
  "/moje-konto/wiadomosci": {
    title: "Napisz do kadr",
    text: "Napisz w swoim języku – kadry dostaną tłumaczenie.",
  },
  "/moje-konto/klucze": {
    title: "Logowanie i powiadomienia",
    text: "Klucze dostępu na Twoich urządzeniach, powiadomienia i język aplikacji.",
  },
};

// kroki każdej roli (zatwierdzona makieta) – z tego tylko pozycje, które są w menu
const ORDER: Record<string, string[]> = {
  admin: [
    "/",
    "/pracownicy",
    "/skaner",
    "/wiadomosci",
    "/zadania",
    "/raporty",
    "/uzytkownicy",
    "/stan-systemu",
  ],
  hr: [
    "/",
    "/pracownicy",
    "/skaner",
    "/wiadomosci",
    "/komunikaty",
    "/zadania",
    "/raporty",
  ],
  manager: ["/", "/pracownicy", "/skaner", "/zadania", "/raporty"],
  viewer: ["/", "/pracownicy", "/skaner"],
  agency: ["/", "/pracownicy", "/zgloszenia", "/zestawienia"],
  employee: [
    "/moje-konto",
    "/moje-konto/do-podpisu",
    "/moje-konto/wiadomosci",
    "/moje-konto/komunikaty",
    "/moje-konto/klucze",
  ],
};

// sterowanie z menu konta („Oprowadzenie po aplikacji”)
let openFlag = false;
const subs = new Set<() => void>();
export function startTour() {
  openFlag = true;
  subs.forEach((f) => f());
}
const close = () => {
  openFlag = false;
  subs.forEach((f) => f());
};
const useOpen = () =>
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => openFlag,
  );

function target(to: string | undefined, phone: boolean): HTMLElement | null {
  if (!to) return null;
  const root = document.querySelector(
    phone ? ".tabbar" : ".mantine-AppShell-navbar",
  );
  const el = root?.querySelector<HTMLElement>(`a[href="${to}"]`);
  if (el) return el;
  // na telefonie pozycje spoza dolnego paska są w „Więcej”
  return phone
    ? (root?.querySelector<HTMLElement>(".tabbar-item:last-child") ?? null)
    : null;
}

export function Tour({ role, paths }: { role: string; paths: string[] }) {
  const { me, setMe } = useAuth();
  const t = useT();
  const phone = useIsPhone();
  const open = useOpen();
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  // samo przy pierwszym wejściu (nie w symulacji ról, nie przy zmianie hasła / logowaniu dwuetapowym)
  useEffect(() => {
    if (
      me?.tour_pending &&
      !me.sim_role &&
      !me.mfa_pending &&
      !me.user.must_change_password
    )
      startTour();
  }, [
    me?.tour_pending,
    me?.sim_role,
    me?.mfa_pending,
    me?.user.must_change_password,
  ]);
  useEffect(() => {
    if (open) setI(0);
  }, [open]);

  const first = me?.user.full_name.split(" ")[0] ?? "";
  const steps: Step[] = [
    {
      title: t("Witaj w aplikacji"),
      text: t(
        "Pokażemy Ci w kilku krokach, co tu znajdziesz. Możesz w każdej chwili pominąć.",
      ),
    },
    ...(ORDER[role] ?? [])
      .map((p) =>
        p === "/" && !paths.includes("/") && paths.includes("/dzis")
          ? "/dzis"
          : p,
      )
      .filter((p) => paths.includes(p) && ABOUT[p])
      .map((p) => ({
        to: p,
        title: t(ABOUT[p].title),
        text: t(ABOUT[p].text),
      })),
    {
      title: t("To wszystko"),
      text: t(
        "Oprowadzenie możesz włączyć ponownie w menu konta: „Oprowadzenie po aplikacji”.",
      ),
    },
  ];
  const step = steps[Math.min(i, steps.length - 1)];

  const finish = useCallback(() => {
    close();
    if (me?.tour_pending) {
      setMe({ ...me, tour_pending: false });
      api("/auth/tour", { method: "POST", body: { done: true } }).catch(
        () => undefined,
      );
    }
  }, [me, setMe]);

  useLayoutEffect(() => {
    if (!open) return;
    const upd = () =>
      setRect(target(step.to, phone)?.getBoundingClientRect() ?? null);
    target(step.to, phone)?.scrollIntoView({ block: "nearest" });
    upd();
    window.addEventListener("resize", upd);
    return () => window.removeEventListener("resize", upd);
  }, [open, step.to, phone]);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      if (e.key === "ArrowRight")
        setI((x) => Math.min(x + 1, steps.length - 1));
      if (e.key === "ArrowLeft") setI((x) => Math.max(x - 1, 0));
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, finish, steps.length]);

  if (!open) return null;
  const last = i >= steps.length - 1;
  const counter = `${t("Krok")} ${i + 1} ${t("z")} ${steps.length}`;
  // dymek obok pozycji menu; bez celu (powitanie, koniec) – na środku
  const cardStyle: React.CSSProperties | undefined =
    !phone && rect
      ? {
          left: rect.right + 16,
          top: Math.max(16, Math.min(rect.top - 12, window.innerHeight - 260)),
        }
      : undefined;
  return (
    <Portal>
      <div className="ui-tour" data-phone={phone || undefined}>
        {rect ? (
          <div
            className="ui-tour-hole"
            style={{
              left: rect.left - 4,
              top: rect.top - 4,
              width: rect.width + 8,
              height: rect.height + 8,
            }}
            aria-hidden
          />
        ) : (
          <div className="ui-tour-dim" aria-hidden />
        )}
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="ui-tour-title"
          className="ui-tour-card"
          data-centered={(!phone && !rect) || undefined}
          style={cardStyle}
        >
          {phone && <div className="ui-tour-grip" aria-hidden />}
          <Text size="xs" c="dimmed">
            {phone
              ? counter
              : `${t("Oprowadzenie")} · ${counter.toLowerCase()}`}
          </Text>
          <Text component="h2" id="ui-tour-title" fw={600} size="lg" m={0}>
            {i === 0 && first ? `${step.title}, ${first}` : step.title}
          </Text>
          <Text size="md">{step.text}</Text>
          <div className="ui-tour-dots" aria-hidden>
            {steps.map((s, n) => (
              <span key={s.title + n} data-on={n <= i || undefined} />
            ))}
          </div>
          <Group gap="xs" wrap="nowrap" className="ui-tour-actions">
            {!phone && !last && (
              <UnstyledButton className="ui-tour-skip" onClick={finish}>
                {t("Pomiń oprowadzenie")}
              </UnstyledButton>
            )}
            {i > 0 && (
              <Button variant="default" onClick={() => setI(i - 1)}>
                {t("Wstecz")}
              </Button>
            )}
            <Button
              onClick={() => (last ? finish() : setI(i + 1))}
              data-autofocus
              autoFocus
            >
              {last ? t("Zakończ") : t("Dalej")}
            </Button>
          </Group>
          {phone && !last && (
            <UnstyledButton className="ui-tour-skip" onClick={finish}>
              {t("Pomiń oprowadzenie")}
            </UnstyledButton>
          )}
        </section>
      </div>
    </Portal>
  );
}
