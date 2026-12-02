/*
 * Oprowadzenie – części poza dymkami (components/Tour.tsx):
 * karty startowe na telefonie (pierwsze logowanie i menu konta), podpowiedź „Pierwszy raz tutaj?” przy pierwszej
 * wizycie na ekranie oraz przycisk „?” z instruktażem tego ekranu.
 */
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as RPointerEvent,
} from "react";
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
  closeTour,
  markPageSeen,
  pageSeen,
  pageTourCount,
  startPageTour,
  tourSections,
  useTourMode,
} from "./Tour";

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
  const [dx, setDx] = useState(0);
  const [anim, setAnim] = useState(false); // true – tor dojeżdża (przejście CSS), false – idzie za palcem
  const drag = useRef<{
    x0: number;
    y0: number;
    axis: "" | "x" | "y";
    s: [number, number][];
  } | null>(null);
  const view = useRef<HTMLDivElement>(null);
  const reduce =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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
  // przejście do sąsiedniej karty: tor dojeżdża o całą szerokość, potem zmiana numeru bez animacji
  function slide(d: number) {
    const n = i + d;
    if (n < 0 || n >= cards.length || anim) return;
    const w = view.current?.clientWidth ?? 0;
    if (reduce || !w) {
      setDx(0);
      setI(n);
      return;
    }
    setAnim(true);
    setDx(-d * w);
    window.setTimeout(() => {
      setAnim(false);
      setDx(0);
      setI(n);
    }, 300);
  }
  // przesuwanie w bok: karta za palcem (na brzegach opór), szybki ruch ≥ 0,5 px/ms (próbki z 100 ms) albo ⅓ szerokości
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (anim) return;
    drag.current = {
      x0: e.clientX,
      y0: e.clientY,
      axis: "",
      s: [[e.timeStamp, e.clientX]],
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    // kierunek ustalany po pierwszych 8 px: ruch pionowy (i po skosie bardziej w pionie) nie przesuwa kart
    if (!d.axis) {
      const ax = Math.abs(e.clientX - d.x0);
      const ay = Math.abs(e.clientY - d.y0);
      if (Math.max(ax, ay) < 8) return;
      d.axis = ax > ay ? "x" : "y";
    }
    if (d.axis === "y") return;
    d.s.push([e.timeStamp, e.clientX]);
    while (d.s.length > 2 && e.timeStamp - d.s[0][0] > 100) d.s.shift();
    const raw = e.clientX - d.x0;
    const edge = (raw > 0 && i === 0) || (raw < 0 && i === cards.length - 1);
    setDx(edge ? raw * 0.25 : raw);
  };
  const up = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.axis !== "x") return;
    const a = d.s[0];
    const b = d.s[d.s.length - 1];
    const v = b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
    const w = e.currentTarget.clientWidth;
    // odległość z położenia palca przy puszczeniu (stan z ostatniego odświeżenia bywa przy szybkim ruchu spóźniony)
    const dx = e.clientX - d.x0;
    const dir = dx < 0 ? 1 : -1;
    const go =
      (Math.abs(v) >= 0.5 && Math.sign(v) === -dir) || Math.abs(dx) > w / 3;
    const n = i + dir;
    if (go && dx !== 0 && n >= 0 && n < cards.length) slide(dir);
    else {
      setAnim(true);
      setDx(0);
      window.setTimeout(() => setAnim(false), 300);
    }
  };
  const slot = (n: number) => {
    const x = cards[n];
    if (!x) return <div className="ui-tc-card" key={`e${n}`} aria-hidden />;
    return (
      <div className="ui-tc-card" key={n} aria-hidden={n !== i || undefined}>
        {x.path ? (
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
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        >
          <div
            className="ui-tc-track"
            data-anim={anim || undefined}
            style={{ transform: `translateX(calc(-100% / 3 + ${dx}px))` }}
          >
            {slot(i - 1)}
            {slot(i)}
            {slot(i + 1)}
          </div>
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
  useTourMode();
  if (inPreview || !pageTourCount(pathname, phone)) return null;
  return (
    <Tooltip label={t("Jak działa ten ekran")} openDelay={300}>
      <ActionIcon
        variant="default"
        radius={square ? undefined : "xl"}
        size={size}
        aria-label={t("Jak działa ten ekran")}
        onClick={() => startPageTour(pathname)}
        className="ui-page-help"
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
