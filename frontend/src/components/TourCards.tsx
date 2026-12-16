/*
 * Oprowadzenie – części poza dymkami (components/Tour.tsx):
 * karty startowe na telefonie (pierwsze logowanie i menu konta), podpowiedź „Pierwszy raz tutaj?” przy pierwszej
 * wizycie na ekranie oraz przycisk „?” z instruktażem tego ekranu.
 */
import { useEffect, useRef, useState } from "react";
import {
  ActionIcon,
  Button,
  Portal,
  Text,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconCircleCheck,
  IconHelp,
  IconMapRoute,
  IconX,
} from "@tabler/icons-react";
import { useLocation } from "react-router-dom";

import { api } from "../api";
import { useAuth } from "../auth";
import { useT } from "../lib/i18n";
import { inPreview, useIsPhone } from "../lib/device";
import {
  useTourVersion,
  closeTour,
  markPageSeen,
  setServerSeen,
  pageSeen,
  pageHasTour,
  pageTourCount,
  startPageTour,
  tourSections,
  useTourMode,
} from "./Tour";
import { reducedMotion } from "../lib/motion";

// szkic ekranu na karcie: rysowany, w barwach aplikacji – ostry w obu motywach, bez prawdziwych danych
type Kind =
  | "today"
  | "list"
  | "scan"
  | "inbox"
  | "tasks"
  | "report"
  | "status"
  | "welcome"
  | "done";
const KIND: Record<string, Kind> = {
  "/": "today",
  "/pracownicy": "list",
  "/skaner": "scan",
  "/wiadomosci": "inbox",
  "/komunikaty": "inbox",
  "/zadania": "tasks",
  "/szkolenia": "report",
  "/dokumenty-pobytowe": "list",
  "/raporty": "report",
  "/uzytkownicy": "list",
  "/stan-systemu": "status",
  "/zgloszenia": "list",
  "/zestawienia": "list",
  "/moje-konto": "today",
  "/moje-konto/do-podpisu": "tasks",
  "/moje-konto/komunikaty": "inbox",
  "/moje-konto/wiadomosci": "inbox",
  "/moje-konto/klucze": "status",
};

function Sketch({ kind, title }: { kind: Kind; title: string }) {
  const rows = (n: number, cls = "ui-tc-row") =>
    Array.from({ length: n }, (_, k) => <span key={k} className={cls} />);
  return (
    <div className="ui-tc-sketch" aria-hidden>
      <span className="ui-tc-title">{title}</span>
      {kind === "today" && (
        <>
          <span className="ui-tc-input" />
          <span className="ui-tc-chips">{rows(4, "ui-tc-chip")}</span>
          {rows(4)}
        </>
      )}
      {kind === "list" && (
        <>
          <span className="ui-tc-input" />
          <span className="ui-tc-chips">{rows(3, "ui-tc-chip")}</span>
          {rows(5, "ui-tc-row ui-tc-person")}
        </>
      )}
      {kind === "scan" && (
        <>
          <span className="ui-tc-scan" />
          <span className="ui-tc-input" />
        </>
      )}
      {kind === "inbox" && (
        <>
          <span className="ui-tc-chips">{rows(3, "ui-tc-chip")}</span>
          {rows(5, "ui-tc-row ui-tc-person")}
        </>
      )}
      {kind === "tasks" && rows(6, "ui-tc-row ui-tc-check")}
      {kind === "report" && (
        <>
          <span className="ui-tc-chips">{rows(4, "ui-tc-chip")}</span>
          {rows(5, "ui-tc-row ui-tc-bar")}
        </>
      )}
      {kind === "status" && rows(5, "ui-tc-row ui-tc-dot")}
      {(kind === "welcome" || kind === "done") && (
        <span className="ui-tc-big">
          {kind === "welcome" ? (
            <IconMapRoute size={56} stroke={1.5} />
          ) : (
            <IconCircleCheck size={56} stroke={1.5} />
          )}
        </span>
      )}
    </div>
  );
}

/** Prawdziwy ekran aplikacji, pomniejszony, na żywo i bez klikania (ramka z tą samą sesją; w środku bez oprowadzenia). */
function LivePreview({ path, title }: { path: string; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0.5);
  const W = 390;
  const H = 844;
  const [flat, setFlat] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      // pion: na całą szerokość karty (ekran przycięty u dołu); poziom: cały ekran telefonu zmieszczony w wysokości
      const flat = el.clientWidth > el.clientHeight;
      setK(Math.min(el.clientWidth / W, flat ? el.clientHeight / H : 1, 1));
      setFlat(flat);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="ui-tc-live" ref={box} aria-hidden>
      <iframe
        src={path}
        title={title}
        tabIndex={-1}
        style={{
          width: W,
          height: flat ? H : `${100 / k}%`,
          transform: `scale(${k})`,
        }}
      />
    </div>
  );
}

/** Karty startowe (telefon): po jednej na sekcję, przesuwane w bok; bez ucieczki – zamyka tylko „Pomiń” albo koniec. */
export function TourCards({ role, paths }: { role: string; paths: string[] }) {
  const t = useT();
  const { me, setMe } = useAuth();
  const mode = useTourMode();
  const [i, setI] = useState(0);
  const view = useRef<HTMLDivElement>(null);
  const reduce =
    typeof window !== "undefined" &&
    reducedMotion();
  const open = mode === "cards";
  useEffect(() => {
    if (open) setI(0);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      if (e.key === "ArrowRight") slide(1);
      if (e.key === "ArrowLeft") slide(-1);
    };
    // bez ucieczki: fokus zostaje na kartach (Tab nie wychodzi do strony pod spodem)
    const f = (e: FocusEvent) => {
      if (!(e.target as HTMLElement)?.closest?.(".ui-tc"))
        document
          .querySelector<HTMLElement>(".ui-tc-actions button:last-child")
          ?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", k);
    document.addEventListener("focusin", f);
    return () => {
      window.removeEventListener("keydown", k);
      document.removeEventListener("focusin", f);
      html.style.overflow = prev;
    };
  });
  if (!open) return null;
  const first = me?.user.full_name.split(" ")[0] ?? "";
  const cards = [
    {
      kind: "welcome" as Kind,
      title: first
        ? `${t("Witaj w aplikacji")}, ${first}`
        : t("Witaj w aplikacji"),
      text: t(
        "Krótko pokażemy, co tu znajdziesz. Przesuń w bok albo stuknij „Dalej”.",
      ),
      sketch: "",
      path: "",
    },
    ...tourSections(role, paths).map((s) => ({
      kind: KIND[s.path] ?? "list",
      title: t(s.title),
      text: t(s.text),
      sketch: t(s.title),
      path: s.path === "/" && paths.includes("/dzis") ? "/dzis" : s.path,
    })),
    {
      kind: "done" as Kind,
      title: t("Gotowe"),
      text: t(
        "Na każdym ekranie „?” w nagłówku pokaże krok po kroku, jak go używać. Oprowadzenie wróci z menu konta.",
      ),
      sketch: "",
      path: "",
    },
  ];
  const last = i >= cards.length - 1;
  function finish() {
    closeTour();
    if (me?.tour_pending) {
      setMe({ ...me, tour_pending: false });
      api("/auth/tour", { method: "POST", body: { done: true } }).catch(
        () => undefined,
      );
    }
  }
  // natywne przewijanie z przyciąganiem do karty (jak galerie iOS): bezwładność, odbicie na brzegach i blokada pionu
  // robi przeglądarka; numer karty z położenia przewinięcia, przyciski przewijają płynnie
  function slide(d: number) {
    const v = view.current;
    const n = i + d;
    if (!v || n < 0 || n >= cards.length) return;
    v.scrollTo({
      left: n * v.clientWidth,
      behavior: reduce ? "auto" : "smooth",
    });
  }
  const onScroll = () => {
    const v = view.current;
    if (!v || !v.clientWidth) return;
    const n = Math.round(v.scrollLeft / v.clientWidth);
    if (n !== i && n >= 0 && n < cards.length) setI(n);
  };
  const slot = (n: number) => {
    const x = cards[n];
    return (
      <div className="ui-tc-card" key={n} aria-hidden={n !== i || undefined}>
        {x.path && Math.abs(n - i) <= 1 ? (
          <LivePreview path={x.path} title={x.title} />
        ) : (
          <Sketch kind={x.kind} title={x.sketch} />
        )}
        <div className="ui-tc-body">
          <Text
            component="h2"
            id={n === i ? "ui-tc-title" : undefined}
            fw={600}
            size="xl"
            m={0}
          >
            {x.title}
          </Text>
          <Text size="md">{x.text}</Text>
        </div>
      </div>
    );
  };
  return (
    <Portal>
      <section
        className="ui-tc"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ui-tc-title"
      >
        <div className="ui-tc-progress" aria-hidden>
          {cards.map((_, n) => (
            <span key={n} data-on={n <= i || undefined} />
          ))}
        </div>
        <div className="ui-tc-top">
          <Text size="sm" c="dimmed">
            {t("Oprowadzenie")} · {i + 1} {t("z")} {cards.length}
          </Text>
          {!last && (
            <UnstyledButton className="ui-tc-skip" onClick={finish}>
              {t("Pomiń")}
            </UnstyledButton>
          )}
        </div>
        <div
          className="ui-tc-view"
          ref={view}
          onScroll={onScroll}
          tabIndex={0}
          role="group"
          aria-label={t("Karty oprowadzenia – strzałki w lewo i w prawo")}
        >
          {cards.map((_, n) => slot(n))}
        </div>
        <div className="ui-tc-actions">
          {i > 0 && (
            <Button variant="default" size="md" onClick={() => slide(-1)}>
              {t("Wstecz")}
            </Button>
          )}
          <Button
            size="md"
            onClick={() => (last ? finish() : slide(1))}
            data-autofocus
            autoFocus
          >
            {last
              ? t("Zaczynamy")
              : i + 1 < cards.length - 1
                ? `${t("Dalej")} · ${cards[i + 1].title}`
                : t("Dalej")}
          </Button>
        </div>
      </section>
    </Portal>
  );
}

/** Odświeżanie „?” i podpowiedzi: zmiana stanu oprowadzenia oraz co chwilę (części ekranu doczytują się z opóźnieniem). */
function useTourTick() {
  useTourVersion();
  const [, set] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => set((x) => x + 1), 800);
    return () => window.clearInterval(id);
  }, []);
}

/** „?” przy tytule ekranu (komputer: obok tytułu strony, telefon: w górnym pasku) – instruktaż tego ekranu. */
export function PageHelpButton({
  size = 36,
  square = false,
}: {
  size?: number;
  square?: boolean;
}) {
  const t = useT();
  const phone = useIsPhone();
  const { pathname } = useLocation();
  useTourTick();
  if (inPreview || !pageHasTour(pathname, phone)) return null;
  return (
    <Tooltip label={t("Jak działa ten ekran")} openDelay={300}>
      <ActionIcon
        variant="default"
        radius={square ? undefined : "xl"}
        size={size}
        aria-label={t("Jak działa ten ekran")}
        onClick={() => startPageTour(pathname)}
        className="ui-page-help ui-hit"
      >
        {/* jak inne ikony przycisków nagłówka (16 px, linia 2); kółko optycznie większe, więc 18 */}
        <IconHelp size={square ? 18 : Math.round(size * 0.6)} stroke={2} />
      </ActionIcon>
    </Tooltip>
  );
}

/** „Pierwszy raz tutaj?” – tylko przy pierwszej wizycie na ekranie z instruktażem; „×” ukrywa na zawsze. */
export function PageTourHint() {
  const t = useT();
  const phone = useIsPhone();
  const { me } = useAuth();
  const { pathname } = useLocation();
  const mode = useTourMode();
  useTourTick();
  useEffect(() => setServerSeen(me?.seen_hints), [me?.seen_hints]);
  const n = pageTourCount(pathname, phone);
  if (
    inPreview ||
    !n ||
    mode ||
    me?.tour_pending ||
    me?.sim_role ||
    pageSeen(pathname)
  )
    return null;
  return (
    <div className="ui-tour-hint" role="note">
      <div style={{ flex: 1, minWidth: 0 }}>
        <Text fw={600}>{t("Pierwszy raz tutaj?")}</Text>
        <Text size="sm" c="dimmed">
          {n}{" "}
          {n === 1
            ? t("krótki krok")
            : n < 5
              ? t("krótkie kroki")
              : t("krótkich kroków")}{" "}
          – {t("pokażemy, jak działa ten ekran")}
        </Text>
      </div>
      <Button size="sm" onClick={() => startPageTour(pathname)}>
        {t("Pokaż")}
      </Button>
      <ActionIcon
        variant="subtle"
        color="gray"
        size={36}
        aria-label={t("Nie pokazuj więcej")}
        onClick={() => markPageSeen(pathname)}
      >
        <IconX size={18} />
      </ActionIcon>
    </div>
  );
}
