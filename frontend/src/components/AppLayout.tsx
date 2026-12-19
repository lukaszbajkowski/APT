import { createContext, Fragment, Suspense, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { LanguagePicker, useLang, useT } from "../lib/i18n";
import { Link, Outlet, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { ActionIcon, AppShell, Avatar, Badge, Box, Group, Menu, NavLink, ScrollArea, Stack, Text, Tooltip, UnstyledButton } from "@mantine/core";
import { Drawer } from "./AptDrawer";
import { useMediaQuery } from "@mantine/hooks";
import { IconAddressBook, IconLayoutGrid,
  IconBook,
  IconLayoutSidebarLeftCollapse,
  IconSettings,
  IconLayoutSidebarLeftExpand,
  IconLayoutSidebarRightCollapse,
  IconLayoutSidebarRightExpand,
  IconChartBar,
  IconCertificate2,
  IconChecklist,
  IconListCheck,
  IconChevronDown,
  IconRoute,
  IconChevronLeft,
  IconHelpCircle,
  IconX,
  IconChevronRight,
  IconClipboardCheck,
  IconClockShield,
  IconFileSpreadsheet,
  IconFileText,
  IconFingerprint,
  IconHeartbeat,
  IconTool,
  IconPalette,
  IconHome,
  IconId,
  IconKey,
  IconListDetails,
  IconLogout,
  IconMenu2,
  IconMessage,
  IconScan,
  IconSchool,
  IconUsers,
  IconFlask,
  IconPresentation,
  IconMailForward,
  IconDatabase,
  IconSelector,
  IconShieldCheck,
  IconSignature,
  IconSpeakerphone,
  IconSwitchHorizontal,
  IconTargetArrow,
  IconUserCircle,
  IconUserCog,
  IconUserPlus,
  IconUsersGroup,
  IconLanguage,
  IconStar,
  IconFlag,
  IconStarFilled,
} from "@tabler/icons-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useAuth } from "../auth";
import { ScreenErrorBoundary } from "./ErrorBoundary";
import { SimulationBanner, SimulationMenu } from "./Simulation";
import { DemoBanner } from "./Demo";
import { SheetHandle } from "./Mobile";
import { storedCardAppLink } from "../lib/cardApp";
import { CallDock, CallHost, CallNotePrompt, CallScreen } from "./VoiceCall";
import { Tour, startTour } from "./Tour";
import { PageHelpButton, PageTourHint, TourCards } from "./TourCards";
import { ExercisePanel } from "./DemoTraining";
import { Loading, NetworkBanner } from "./States";
import { preloadPages } from "../lib/pages";
import { ServiceNoticeBanner } from "./ServiceNotices";
import { api, ROLE_LABELS } from "../api";
import { homeFor, markStartShown } from "../lib/startScreen";
import { useResponsiveTables } from "../lib/responsiveTables";
import { useDocTitle } from "../lib/docTitle";
import { MobileHeaderProvider, useEdgeSwipeBack, useMobileHeaderValue, useNavHeightVar } from "./Mobile";
import { useCases } from "./TodayInbox";
import { dockLook, dockSplit } from "../lib/dock";
import { useMessageSound } from "../lib/sound";
import { setRingVolume } from "../lib/call";
import { useIsPhone } from "../lib/device";
import { useLiveConnection } from "../lib/live";
import { reducedMotion } from "../lib/motion";

export type NavSide = "left" | "right" | "dock";
type NavItem = { to: string; label: string; icon: typeof IconHome; show: boolean; badge?: number; group?: string; /** krótsza etykieta w dolnym menu telefonu */ tab?: string };

const ADMIN_GROUP = "Administracja";
const PIN_GROUP = "Przypięte";

function isActivePath(to: string, path: string) {
  return to === "/" || to === "/moje-konto" ? path === to : path === to || path.startsWith(to + "/");
}

const ROUTE_TITLES: Record<string, string> = {
  "/": "Dziś",
  "/pracownicy": "Pracownicy",
  "/pracownicy/nowy": "Nowy pracownik",
  "/pracownicy/import": "Import z arkusza",
  "/skaner": "Skaner kart",
  "/do-zrobienia": "Do zrobienia",
  "/wiadomosci": "Wiadomości",
  "/komunikaty": "Komunikaty",
  "/listy-odbiorcow": "Listy odbiorców",
  "/zadania": "Zadania",
  "/szkolenia": "Szkolenia",
  "/szkolenia/import": "Import szkoleń",
  "/dokumenty-pobytowe": "Dokumenty pobytowe",
  "/braki": "Braki w danych",
  "/checklisty": "Checklisty",
  "/zgloszenia": "Zgłoszenia",
  "/zestawienia": "Zestawienia",
  "/raporty": "Raporty",
  "/konta-pracownikow": "Konta pracowników",
  "/slowniki": "Słowniki",
  "/szablony": "Szablony",
  "/uzytkownicy": "Użytkownicy",
  "/uzytkownicy/wylaczeni": "Wyłączeni użytkownicy",
  "/przeglad-dostepu": "Przegląd dostępu",
  "/retencja": "Retencja danych",
  "/stan-systemu": "Stan systemu",
  "/pilot": "Pilot",
  "/dane-demo": "Dane i stan",
  "/demo": "Start demo",
  "/demo/pokazy": "Pokazy",
  "/demo/uczestnicy": "Uczestnicy",
  "/demo/wysylki": "Co by wyszło",
  "/dzis": "Dziś",
  "/ustawienia": "Ustawienia",
  "/moje-konto/ustawienia": "Ustawienia",
  "/cwiczenia": "Ćwiczenia",
  "/komunikaty-techniczne": "Komunikaty techniczne",
  "/tlumaczenia": "Tłumaczenia",
  "/dziennik": "Dziennik zdarzeń",
  "/wzornik": "Wzornik",
  "/moje-konto": "Start",
  "/moje-konto/do-podpisu": "Do podpisu",
  "/moje-konto/komunikaty": "Komunikaty",
  "/moje-konto/wiadomosci": "Wiadomości",
  "/moje-konto/klucze": "Logowanie i powiadomienia",
  "/moje-konto/dane": "Moje dane",
  "/moje-konto/karta": "Moja karta",
};
// ekrany „pierwszego poziomu”: bez strzałki powrotu
const TOP_LEVEL = new Set(["/moje-konto", "/moje-konto/do-podpisu", "/moje-konto/komunikaty", "/moje-konto/wiadomosci", "/moje-konto/dane", "/moje-konto/klucze"]);

function headerFor(path: string): { title: string; back?: string } {
  const clean = path.replace(/\/+$/, "") || "/";
  const parts = clean.split("/").filter(Boolean);
  const top = parts.length <= 1 || TOP_LEVEL.has(clean);
  const parent = "/" + parts.slice(0, -1).join("/");
  let title = ROUTE_TITLES[clean];
  if (!title) {
    if (/^\/pracownicy\/\d+\/edycja$/.test(clean)) title = "Edycja danych";
    else if (/^\/pracownicy\/\d+$/.test(clean)) title = "Pracownik";
    else title = ROUTE_TITLES[parent] ?? "";
  }
  return { title, back: top ? undefined : parent };
}

/** Tytuł karty przeglądarki z nazwy ekranu (albo własnego tytułu ekranu, np. „Komunikat”). */
function DocTitle() {
  const location = useLocation();
  const own = useMobileHeaderValue();
  const t = useT();
  const { hasRole } = useAuth();
  const auto = headerFor(location.pathname);
  if (location.pathname === "/moje-konto") auto.title = hasRole("employee") ? "Start" : "Logowanie i powiadomienia";
  useDocTitle(t(own.title ?? auto.title) || null);
  return null;
}

/** Pasek górny telefonu: powrót, nazwa ekranu, konto. Na ekranach głównych nazwa pojawia się po przewinięciu (duży tytuł jest w treści). */
function MobileTopBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const own = useMobileHeaderValue();
  const t = useT();
  const { hasRole: role } = useAuth();
  const auto = headerFor(location.pathname);
  if (location.pathname === "/moje-konto" && !role("employee")) auto.title = "Logowanie i powiadomienia";
  const back = own.onBack ? "#" : own.back ?? auto.back;
  const [scrolled, setScrolled] = useState(false);
  const [deep, setDeep] = useState(false);
  useEffect(() => {
    const on = () => {
      setScrolled(window.scrollY > 48);
      setDeep(window.scrollY > 110);
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [location.pathname]);
  // iOS (aplikacja na ekranie głównym): przesunięcie od lewej krawędzi = strzałka „Wróć”
  useEdgeSwipeBack(back && !own.close ? () => (own.onBack ? own.onBack() : navigate(back)) : own.close && own.onBack ? () => own.onBack?.() : null);
  const swap = deep && !!own.scrolledTitle;
  const title = swap ? own.scrolledTitle! : own.title ?? auto.title;
  const subtitle = swap ? own.scrolledSubtitle : own.subtitle;
  const showTitle = !!back || !!own.title || scrolled;
  return (
    <div className="topbar">
      {own.close ? (
        <span className="topbar-btn" aria-hidden />
      ) : back ? (
        <UnstyledButton
          className="topbar-btn"
          aria-label="Wróć"
          onClick={() => (own.onBack ? own.onBack() : navigate(back))}
        >
          <IconChevronLeft size={26} stroke={2.2} />
        </UnstyledButton>
      ) : (
        <span className="topbar-btn topbar-help">
          <PageHelpButton size={36} />
        </span>
      )}
      <div className="topbar-title" data-visible={showTitle || undefined} aria-hidden={!showTitle} key={swap ? "deep" : "top"}>
        {own.title ? <h1 className="topbar-title-main">{title}</h1> : <span className="topbar-title-main">{title}</span>}
        {subtitle && <span className="topbar-title-sub">{subtitle}</span>}
      </div>
      {own.close ? (
        <UnstyledButton className="topbar-btn" aria-label={t("Zamknij")} onClick={() => own.onBack?.()}>
          <IconX size={26} stroke={2.2} />
        </UnstyledButton>
      ) : (
        <span className="topbar-right">
          {/* z lewej jest „Wróć” – „?” obok konta, żeby był na każdym ekranie */}
          {back && !own.close && <PageHelpButton size={36} />}
          <AccountMenu compact />
        </span>
      )}
    </div>
  );
}

/**
 * Pasek boczny pamięta, dokąd był przewinięty (osobno wąski z ikonami i szeroki) – po przejściu na inną stronę
 * albo odświeżeniu wraca w to samo miejsce, zamiast skakać na górę.
 */
function useNavScroll() {
  const refs = useRef<Record<string, HTMLDivElement | null>>({});
  const location = useLocation();
  const restore = (k: string) => {
    const el = refs.current[k];
    if (!el) return;
    try {
      const v = Number(sessionStorage.getItem(`apt-nav-scroll-${k}`) ?? 0);
      if (v && Math.abs(el.scrollTop - v) > 1) el.scrollTop = v;
    } catch {
      /* brak dostępu do pamięci sesji */
    }
  };
  // po zmianie strony (i po pierwszym narysowaniu) – przywrócenie zapamiętanej pozycji
  useEffect(() => {
    const id = requestAnimationFrame(() => Object.keys(refs.current).forEach(restore));
    return () => cancelAnimationFrame(id);
  }, [location.pathname]);
  return (k: string) => ({
    viewportRef: (el: HTMLDivElement | null) => {
      const fresh = el && refs.current[k] !== el;
      refs.current[k] = el;
      if (fresh) requestAnimationFrame(() => restore(k));
    },
    onScrollPositionChange: ({ y }: { x: number; y: number }) => {
      try {
        sessionStorage.setItem(`apt-nav-scroll-${k}`, String(Math.round(y)));
      } catch {
        /* brak dostępu do pamięci sesji */
      }
    },
  });
}

export type NavPref = { value: "auto" | "rail" | "full"; onChange: (v: "auto" | "rail" | "full") => void; side: NavSide; onSide: (v: NavSide) => void; items?: { to: string; label: string; group?: string }[] };
const NavPrefContext = createContext<NavPref | undefined>(undefined);
/** Ustawienia menu bocznego (tryb, strona) – dla ekranu „Ustawienia”; na telefonie brak. */
export const useNavPref = () => useContext(NavPrefContext);

export function AppLayout() {
  // Android z aplikacją APT Karta: dotknięcie „Moja karta” od razu otwiera aplikację (Chrome wymaga dotknięcia, samo wejście nie wystarczy)
  useEffect(() => {
    const on = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || new URL(a.href, location.href).pathname !== "/moje-konto/karta") return;
      const link = storedCardAppLink();
      if (!link) return;
      e.preventDefault();
      e.stopPropagation();
      location.href = link;
    };
    document.addEventListener("click", on, true);
    return () => document.removeEventListener("click", on, true);
  }, []);
  // po wyświetleniu aplikacji pozostałe ekrany doczytują się w tle
  useEffect(() => preloadPages(), []);
  return (
    <MobileHeaderProvider>
      <DocTitle />
      <AppLayoutInner />
    </MobileHeaderProvider>
  );
}

function AppLayoutInner() {
  const { me, setMe } = useAuth();
  // po wejściu na dowolny inny ekran „Dziś” już nie przekierowuje na ekran startowy (do końca pracy w tej karcie)
  const startUser = me?.user.id;
  const onHome = useLocation().pathname === homeFor(me?.user.role);
  useEffect(() => {
    if (startUser && !onHome) markStartShown(startUser);
  }, [startUser, onHome]);
  const liveQc = useQueryClient();
  // rozmowa na żywo: jedno połączenie dla kadr i pracownika (konto w kluczu – przełączenie konta łączy od nowa)
  useLiveConnection(!!me && ["admin", "hr", "manager", "agency", "employee"].includes(me.user.role), liveQc, me?.user.id);
  const navScroll = useNavScroll();
  const mobile = useIsPhone();
  const navHidden = useHideNavOnScroll(mobile);
  // wysokość dolnego menu (z paskiem iPhone'a) jako --apt-nav-h – formularze i toasty ustawiają się tuż nad nim
  useNavHeightVar(mobile);
  const [moreOpen, setMoreOpen] = useState(false);
  useResponsiveTables();
  const { hasRole } = useAuth();
  const location = useLocation();
  // nowy ekran zaczyna się od góry; „Wstecz” (POP) zostawia pozycję, którą przywraca przeglądarka
  const navType = useNavigationType();
  useLayoutEffect(() => {
    if (navType !== "POP") window.scrollTo(0, 0);
  }, [location.pathname, navType]);
  const t = useT();
  const lang = useLang();
  // pasek boczny: same ikony poniżej 1440 px albo z wyboru (zapamiętane w przeglądarce). Próg jest wyżej niż wszystkie
  // progi układu ekranów liczone przy pełnym menu (najwyższy: ok. 1420 px okna) – inaczej zwinięcie menu poszerza
  // treść i ekran przeskakuje z wąskiego z powrotem na szeroki, a potem znowu na wąski
  const narrow = useMediaQuery("(max-width: 1439.98px)", false, { getInitialValueInEffect: false });
  const [railPref, setRailPref] = useState<"auto" | "rail" | "full">(() => {
    try {
      return (localStorage.getItem("apt-nav-rail") as "rail" | "full" | null) ?? "auto";
    } catch {
      return "auto";
    }
  });
  // bardzo wąskie okno (< 800 px): zawsze same ikony – bez zmiany zapisanego wyboru; po poszerzeniu wraca ustawienie użytkownika
  const tight = useMediaQuery("(max-width: 49.99em)", false, { getInitialValueInEffect: false });
  const rail = !mobile && (tight || railPref === "rail" || (railPref === "auto" && narrow));
  const chooseRail = (next: "auto" | "rail" | "full") => {
    setRailPref(next);
    try {
      if (next === "auto") localStorage.removeItem("apt-nav-rail");
      else localStorage.setItem("apt-nav-rail", next);
    } catch {
      /* bez pamięci przeglądarki – działa do odświeżenia */
    }
  };
  const toggleRail = () => chooseRail(rail ? "full" : "rail");
  // strona menu bocznego (komputer) – zapamiętana na koncie; od razu zmienia układ, zapis w tle
  const [side, setSide] = useState<NavSide>(me?.nav_side ?? "left");
  useEffect(() => setSide(me?.nav_side ?? "left"), [me?.nav_side]);
  useEffect(() => {
    const root = document.documentElement;
    if (side !== "left" && !mobile) root.dataset.navSide = side;
    else delete root.dataset.navSide;
    return () => {
      delete root.dataset.navSide;
    };
  }, [side, mobile]);
  const dock = side === "dock" && !mobile;
  // gęstość list (komputer, tablet; telefon zawsze wygodny)
  const compact = me?.prefs?.density === "compact" && !mobile;
  useEffect(() => {
    const root = document.documentElement;
    if (compact) root.dataset.density = "compact";
    else delete root.dataset.density;
    return () => {
      delete root.dataset.density;
    };
  }, [compact]);
  const chooseSide = (next: NavSide) => {
    setSide(next);
    if (me) setMe({ ...me, nav_side: next });
    void api("/auth/nav-side", { method: "POST", body: { side: next } }).catch(() => undefined);
  };
  const navPref = mobile ? undefined : { value: railPref, onChange: chooseRail, side, onSide: chooseSide };
  const [collapsed, setCollapsed] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("apt-nav-collapsed-v2") ?? JSON.stringify([ADMIN_GROUP])) as string[];
    } catch {
      return [ADMIN_GROUP];
    }
  });
  const toggleGroup = (g: string) =>
    setCollapsed((c) => {
      const next = c.includes(g) ? c.filter((x) => x !== g) : [...c, g];
      try {
        localStorage.setItem("apt-nav-collapsed-v2", JSON.stringify(next));
      } catch {
        /* pamięć przeglądarki niedostępna – zwijanie działa do odświeżenia */
      }
      return next;
    });

  const count = useQuery({
    queryKey: ["hr-count"],
    queryFn: () => api<{ new: number; unread: number }>("/hr-messages/count"),
    enabled: hasRole("admin", "hr"),
    refetchInterval: 8000,
    refetchOnWindowFocus: true,
  });
  const myCount = useQuery({
    queryKey: ["my-msg-count"],
    queryFn: () => api<{ unread: number }>("/me/messages/count"),
    enabled: hasRole("employee"),
    refetchInterval: 8000,
    refetchOnWindowFocus: true,
  });
  const bcCount = useQuery({
    queryKey: ["my-bc-count"],
    queryFn: () => api<{ unread: number }>("/me/broadcasts/count"),
    enabled: hasRole("employee"),
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });
  const sigCount = useQuery({
    queryKey: ["my-sig-count"],
    queryFn: () => api<{ pending: number }>("/me/signatures/count"),
    enabled: hasRole("employee"),
    refetchInterval: 8000,
    refetchOnWindowFocus: true,
  });

  const staff = hasRole("admin", "hr");
  const demoAdmin = me?.real_role === "admin" && !me?.sim_role;
  const canScan = !hasRole("agency", "employee");
  const inbox = !mobile && !hasRole("employee");
  const cases = useCases(inbox);
  // dźwięki (Ustawienia): głośność dzwonka i sygnał nowej wiadomości przy otwartej aplikacji
  const ringVol = me?.prefs?.sound_ring ?? 70;
  useEffect(() => setRingVolume(ringVol), [ringVol]);
  useMessageSound(hasRole("employee") ? myCount.data?.unread : staff ? count.data?.unread : undefined, me?.prefs?.sound_msg ?? true, ringVol || 70);
  const items: NavItem[] = [
    // pracownik
    { to: "/moje-konto", label: "Start", icon: IconHome, show: hasRole("employee") },
    { to: "/moje-konto/do-podpisu", label: "Do podpisu", icon: IconSignature, show: hasRole("employee"), badge: sigCount.data?.pending ?? 0 },
    // pracownik: płaska lista w kolejności dolnego paska telefonu, bez grup (tylko 6 pozycji)
    { to: "/moje-konto/komunikaty", label: "Komunikaty", icon: IconSpeakerphone, show: hasRole("employee"), badge: bcCount.data?.unread ?? 0 },
    { to: "/moje-konto/wiadomosci", label: "Wiadomości", icon: IconMessage, show: hasRole("employee"), badge: myCount.data?.unread ?? 0 },
    { to: "/moje-konto/dane", label: "Moje dane", icon: IconId, show: hasRole("employee") },
    { to: "/moje-konto/klucze", label: "Logowanie i powiadomienia", icon: IconFingerprint, show: hasRole("employee") },
    // personel
    // tryb demo: sekcja „Demo” na górze (administrator – wszystko, uczestnik szkolenia – Ćwiczenia)
    { to: "/demo", label: "Start demo", icon: IconFlask, show: !!me?.demo && demoAdmin, group: "Demo" },
    { to: "/demo/pokazy", label: "Pokazy", icon: IconPresentation, show: !!me?.demo && demoAdmin, group: "Demo" },
    { to: "/cwiczenia", label: "Ćwiczenia", icon: IconSchool, show: !!me?.demo, group: "Demo" },
    { to: "/demo/uczestnicy", label: "Uczestnicy", icon: IconUsers, show: !!me?.demo && demoAdmin, group: "Demo" },
    { to: "/demo/wysylki", label: "Co by wyszło", icon: IconMailForward, show: !!me?.demo && demoAdmin, group: "Demo" },
    { to: "/dane-demo", label: "Dane i stan", icon: IconDatabase, show: !!me?.demo && demoAdmin, group: "Demo" },
    { to: me?.demo ? "/dzis" : "/", label: "Dziś", icon: IconHome, show: !hasRole("employee"), badge: inbox ? (cases.data?.total ?? 0) : 0 },
    { to: "/pracownicy", label: "Pracownicy", icon: IconUsersGroup, show: !hasRole("employee") },
    { to: "/skaner", label: "Skaner kart", icon: IconScan, show: canScan },
    // na komputerze kadry mają to wszystko w „Dziś”
    { to: "/do-zrobienia", label: "Do zrobienia", icon: IconTargetArrow, show: staff && !inbox },

    { to: "/wiadomosci", label: "Wiadomości", icon: IconMessage, show: staff, badge: count.data?.unread ?? 0, group: "Komunikacja" },
    { to: "/komunikaty", label: "Komunikaty", icon: IconSpeakerphone, show: staff, group: "Komunikacja" },
    { to: "/listy-odbiorcow", label: "Listy odbiorców", icon: IconAddressBook, show: staff, group: "Komunikacja" },

    { to: "/zadania", label: "Zadania", icon: IconListCheck, show: hasRole("admin", "hr", "manager"), group: "Kadry" },
    { to: "/szkolenia", label: "Szkolenia", icon: IconSchool, show: hasRole("admin", "hr", "manager"), group: "Kadry" },
    { to: "/dokumenty-pobytowe", label: "Dokumenty pobytowe", icon: IconCertificate2, show: staff, group: "Kadry" },
    { to: "/braki", label: "Braki w danych", icon: IconClipboardCheck, show: hasRole("admin", "hr", "manager") && !inbox, group: "Kadry" },
    { to: "/zgloszenia", label: "Zgłoszenia nowych osób", icon: IconUserPlus, show: hasRole("admin", "hr", "agency"), group: "Kadry", tab: "Zgłoszenia" },
    { to: "/zestawienia", label: "Zestawienia dla agencji", icon: IconFileSpreadsheet, show: hasRole("admin", "hr", "agency"), group: "Kadry", tab: "Zestawienia" },
    { to: "/raporty", label: "Raporty", icon: IconChartBar, show: hasRole("admin", "hr", "manager"), group: "Kadry" },

    { to: "/konta-pracownikow", label: "Konta pracowników", icon: IconUserCircle, show: staff, group: ADMIN_GROUP },
    { to: "/slowniki", label: "Słowniki", icon: IconBook, show: staff, group: ADMIN_GROUP },
    { to: "/checklisty", label: "Checklisty", icon: IconChecklist, show: staff, group: ADMIN_GROUP },
    { to: "/szablony", label: "Szablony dokumentów", icon: IconFileText, show: hasRole("admin"), group: ADMIN_GROUP },
    { to: "/uzytkownicy", label: "Użytkownicy", icon: IconUserCog, show: hasRole("admin"), group: ADMIN_GROUP },
    { to: "/przeglad-dostepu", label: "Przegląd dostępu", icon: IconShieldCheck, show: hasRole("admin"), group: ADMIN_GROUP },
    { to: "/retencja", label: "Retencja danych", icon: IconClockShield, show: hasRole("admin"), group: ADMIN_GROUP },
    { to: "/stan-systemu", label: "Stan systemu", icon: IconHeartbeat, show: hasRole("admin"), group: ADMIN_GROUP },
    { to: "/pilot", label: "Pilot", icon: IconFlag, show: hasRole("admin"), group: ADMIN_GROUP },
    { to: "/komunikaty-techniczne", label: "Komunikaty techniczne", icon: IconTool, show: hasRole("admin"), group: ADMIN_GROUP },
    { to: "/tlumaczenia", label: "Tłumaczenia", icon: IconLanguage, show: hasRole("admin"), group: ADMIN_GROUP },
    { to: "/dziennik", label: "Dziennik zdarzeń", icon: IconListDetails, show: hasRole("admin"), group: ADMIN_GROUP },
    { to: "/wzornik", label: "Wzornik", icon: IconPalette, show: hasRole("admin"), group: ADMIN_GROUP },
  ]
    .filter((i) => i.show)
    // w demo zwykłe pozycje pod nagłówkiem „Aplikacja” – inaczej wpadłyby wizualnie do sekcji „Demo”
    .map((i) => (me?.demo && !i.group ? { ...i, group: "Aplikacja" } : i));

  // dolny pasek na telefonie: najczęstsze miejsca + skaner na środku
  const byPath = (p: string) => items.find((i) => i.to === p);
  const home = me?.demo ? (demoAdmin ? "/demo" : me.sim_role ? "/dzis" : "/cwiczenia") : "/";
  const tabPaths0 = hasRole("employee")
    ? ["/moje-konto", "/moje-konto/do-podpisu", "/moje-konto/komunikaty", "/moje-konto/wiadomosci", "/moje-konto/dane"]
    : hasRole("agency")
      ? ["/", "/pracownicy", "/zgloszenia", "/zestawienia"]
      : staff
        ? ["/", "/pracownicy", "/wiadomosci"]
        : ["/", "/pracownicy"];
  const tabPaths = tabPaths0.map((p) => (p === "/" ? home : p));
  const tabs = tabPaths.map(byPath).filter((x): x is NavItem => !!x);
  const moreBadge = items.filter((i) => !tabPaths.includes(i.to)).reduce((n, i) => n + (i.badge ?? 0), 0);
  // „Więcej” na telefonie: tylko to, czego nie ma w pasku; jedna grupa – bez nagłówka grupy; pusto – bez przycisku
  const more0 = items.filter((i) => !tabPaths.includes(i.to) && !(canScan && i.to === "/skaner"));
  const moreItems = new Set(more0.map((i) => i.group)).size === 1 ? more0.map((i) => ({ ...i, group: undefined })) : more0;

  // przypięte pozycje (komputer, menu z boku): sekcja „Przypięte” pod pozycjami bez grupy, zapis na koncie
  const pins = me?.prefs?.pins ?? [];
  const pinned = pins.map(byPath).filter((x): x is NavItem => !!x?.group).map((i) => ({ ...i, group: PIN_GROUP }));
  const sideItems = [...items.filter((i) => !i.group), ...pinned, ...items.filter((i) => i.group && !pins.includes(i.to))];
  const togglePin = (to: string) => {
    if (!me) return;
    const next = pins.includes(to) ? pins.filter((p) => p !== to) : [...pins, to];
    setMe({ ...me, prefs: { ...me.prefs, pins: next.length ? next : undefined } });
    void api("/auth/prefs", { method: "PATCH", body: { pins: next.length ? next : null } }).catch(() => undefined);
  };

  return (
    <AppShell
      header={{ height: 52, collapsed: !mobile }}
      footer={{ height: 58, collapsed: !mobile }}
      // menu boczne zależy od rodzaju urządzenia (lib/device.ts), nie od szerokości okna: próg 0 = Mantine zawsze
      // w trybie „komputer”, telefon chowa menu (ma dolny pasek); wąskie okno komputera dostaje pasek ikon
      navbar={{ width: rail ? 64 : 256, breakpoint: 0, collapsed: { mobile: true, desktop: mobile || dock } }}
      padding={mobile ? "sm" : "lg"}
    >
      {mobile && (
        <AppShell.Header
          onClick={(e) => {
            if (navHidden && !(e.target as HTMLElement).closest("button,a,input")) window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        >
          <MobileTopBar />
        </AppShell.Header>
      )}

      <CallHost />
      {!hasRole("employee") && <CallNotePrompt />}
      {(hasRole("employee") || mobile) && <CallScreen staff={!hasRole("employee")} />}
      <AppShell.Navbar p={rail ? 8 : "sm"} className="ui-nav" data-rail={rail || undefined}>
        {rail ? (
          <>
            <AppShell.Section>
              <Tooltip label="Identyfikacja pracowników APT" position={side === "right" ? "left" : "right"} withArrow>
                <Link to={hasRole("employee") ? "/moje-konto" : "/"} className="brand-link ui-rail-brand" aria-label="Strona główna">
                  <BrandMark />
                </Link>
              </Tooltip>
            </AppShell.Section>
            <AppShell.Section grow component={ScrollArea} type="never" {...navScroll("rail")}>
              <RailList items={sideItems} path={location.pathname} />
            </AppShell.Section>
            <AppShell.Section pt={8} className="ui-rail-foot">
              {!hasRole("employee") && <CallDock rail />}
              <AccountMenu compact rail navPref={navPref} />
              {!tight && (
                <Tooltip label="Rozwiń menu" position={side === "right" ? "left" : "right"} withArrow>
                  <ActionIcon variant="subtle" color="gray" size={36} onClick={toggleRail} aria-label="Rozwiń menu">
                    {side === "right" ? <IconLayoutSidebarRightExpand size={20} /> : <IconLayoutSidebarLeftExpand size={20} />}
                  </ActionIcon>
                </Tooltip>
              )}
            </AppShell.Section>
          </>
        ) : (
          <>
        <AppShell.Section>
          <Link to={hasRole("employee") ? "/moje-konto" : "/"} className="brand-link">
            <Group gap={12} wrap="nowrap" px={8} pt={4} pb="md">
              <BrandMark />
              <Box style={{ lineHeight: 1.2, minWidth: 0 }}>
                <Text fw={750} size="sm" className="brand-title">
                  Identyfikacja
                </Text>
                <Text size="xs" c="dimmed">
                  pracowników APT
                </Text>
              </Box>
            </Group>
          </Link>
        </AppShell.Section>
        <AppShell.Section grow component={ScrollArea} type="auto" scrollbarSize={8} {...navScroll("full")}>
          <NavList items={sideItems} path={location.pathname} collapsed={collapsed} toggleGroup={toggleGroup} pins={pins} onPin={togglePin} />
        </AppShell.Section>
        <AppShell.Section pt="xs" style={{ borderTop: "1px solid var(--apt-line)" }}>
          {!hasRole("employee") && <CallDock rail={false} />}
          <Group gap={4} wrap="nowrap" align="center">
            <Box style={{ flex: 1, minWidth: 0 }}>
              <AccountMenu navPref={navPref} />
            </Box>
            {!mobile && (
              <Tooltip label="Zwiń menu do ikon" withArrow>
                <ActionIcon variant="subtle" color="gray" size={36} onClick={toggleRail} aria-label="Zwiń menu do ikon">
                  {side === "right" ? <IconLayoutSidebarRightCollapse size={20} /> : <IconLayoutSidebarLeftCollapse size={20} />}
                </ActionIcon>
              </Tooltip>
            )}
          </Group>
        </AppShell.Section>
          </>
        )}
      </AppShell.Navbar>

      {dock && <DockBar items={items.filter((i) => i.show)} path={location.pathname} navPref={navPref} />}

      {mobile && (
        <AppShell.Footer data-nav-hidden={navHidden || undefined}>
          <nav aria-label={t("Menu główne")} className="tabbar">
            {hasRole("employee") ? (
              tabs.map((i) => <TabLink key={i.to} item={i} active={isActivePath(i.to, location.pathname)} label={t(i.tab ?? i.label)} />)
            ) : (
              <>
            {tabs.slice(0, 2).map((i) => (
              <TabLink key={i.to} item={i} active={isActivePath(i.to, location.pathname)} label={t(i.tab ?? i.label)} />
            ))}
            {canScan ? (
              <Link to="/skaner" className="tabbar-item tabbar-scan" aria-current={location.pathname === "/skaner" ? "page" : undefined} data-active={location.pathname === "/skaner" || undefined}>
                <span className="tabbar-icon">
                  <IconScan size={22} stroke={2} />
                </span>
                <span className="tabbar-label">{t("Skanuj")}</span>
              </Link>
            ) : (
              tabs[2] && <TabLink item={tabs[2]} active={isActivePath(tabs[2].to, location.pathname)} label={t(tabs[2].tab ?? tabs[2].label)} />
            )}
            {tabs.slice(canScan ? 2 : 3, canScan ? 3 : 4).map((i) => (
              <TabLink key={i.to} item={i} active={isActivePath(i.to, location.pathname)} label={t(i.tab ?? i.label)} />
            ))}
{moreItems.length > 0 && (
            <UnstyledButton className="tabbar-item" onClick={() => setMoreOpen(true)} aria-haspopup="dialog" data-active={moreOpen || undefined}>
              <span className="tabbar-icon">
                <IconMenu2 size={22} stroke={1.9} />
                {moreBadge > 0 && <span className="tabbar-badge">{moreBadge}</span>}
              </span>
              <span className="tabbar-label">{t("Więcej")}</span>
            </UnstyledButton>
            )}
              </>
            )}
          </nav>
        </AppShell.Footer>
      )}

      {/* „Więcej” – ten sam arkusz co menu akcji (ActionSheet): uchwyt, tytuł, wiersze; grupy jako krótkie podpisy */}
      <Drawer
        opened={moreOpen}
        onClose={() => setMoreOpen(false)}
        position="bottom"
        size="auto"
        radius="lg"
        withCloseButton={false}
        classNames={{ content: "ui-sheet" }}
        aria-label={t("Więcej")}
      >
        <SheetHandle onClose={() => setMoreOpen(false)}>
          <div className="ui-sheet-head">
            <div className="ui-sheet-title">{t("Więcej")}</div>
          </div>
        </SheetHandle>
        {moreItems.map((i, k) => {
          const head = i.group && i.group !== moreItems[k - 1]?.group;
          const Icon = i.icon;
          return (
            <Fragment key={i.to}>
              {head && <div className="ui-sheet-group">{t(i.group!)}</div>}
              <UnstyledButton
                component={Link}
                to={i.to}
                className="ui-sheet-action"
                aria-current={isActivePath(i.to, location.pathname) ? "page" : undefined}
                onClick={() => setMoreOpen(false)}
              >
                <span className="ui-sheet-icon"><Icon size={20} /></span>
                <span className="ui-row-text"><span className="ui-row-title">{t(i.label)}</span></span>
                {i.badge ? <span className="ui-thread-count">{i.badge}</span> : null}
              </UnstyledButton>
            </Fragment>
          );
        })}
        <UnstyledButton className="ui-sheet-close" onClick={() => setMoreOpen(false)}>
          {t("Zamknij")}
        </UnstyledButton>
      </Drawer>

      <AppShell.Main>
        <DemoBanner />
        <SimulationBanner />
        <ServiceNoticeBanner />
        <NetworkBanner />
        <PageTourHint />
        {lang && lang !== "pl" && hasRole("employee") && !mobile && (
          <Text size="xs" c="dimmed" mb="sm">
            {t("Tłumaczenie automatyczne. W razie wątpliwości wiążąca jest polska wersja dokumentów i wiadomości.")}
          </Text>
        )}
        <Box maw={1760} mx="auto" className="ui-route" key={location.pathname}>
          <ScreenErrorBoundary>
            {/* ekran wczytuje się przy pierwszym wejściu – menu zostaje, w miejscu treści szkielet */}
            <Suspense fallback={<Loading />}>
              <NavPrefContext.Provider value={navPref && { ...navPref, items: items.filter((i) => i.show).map(({ to, label, group }) => ({ to, label, group })) }}>
                <Outlet />
              </NavPrefContext.Provider>
            </Suspense>
          </ScreenErrorBoundary>
        </Box>
        {/* na telefonie informacja nie spycha tytułu ekranu – stoi pod treścią */}
        {lang && lang !== "pl" && hasRole("employee") && mobile && (
          <p className="ui-lang-note">
            <IconLanguage size={16} aria-hidden />
            <span>{t("Tłumaczenie automatyczne. W razie wątpliwości wiążąca jest polska wersja dokumentów i wiadomości.")}</span>
          </p>
        )}
        <ExercisePanel />
        <Tour role={me?.sim_role ?? me?.user.role ?? ""} paths={items.map((i) => i.to)} nav={navPref} />
        <TourCards role={me?.sim_role ?? me?.user.role ?? ""} paths={items.map((i) => i.to)} />
      </AppShell.Main>
    </AppShell>
  );
}

/** Znak APT iD: litera I to pracownik (głowa, barki, ręce wzdłuż ciała), obok D. Kolory z motywu – płytka w kolorze akcentu. */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 256 256"
      style={{ flex: "none", display: "block" }}
    >
      <rect width="256" height="256" rx="58" fill="var(--mantine-primary-color-filled)" />
      <g fill="var(--mantine-primary-color-contrast)" transform="translate(12.8 12.8) scale(0.9)">
        <g transform="translate(28.00 68.00) scale(1.25)"><path d="M43.00 10.00 A13 13 0 1 1 17.00 10.00 A13 13 0 1 1 43.00 10.00 Z" fillRule="evenodd"/><path d="M7 84 V55 A16 16 0 0 1 23 39 H37 A16 16 0 0 1 53 55 V84 A5 5 0 0 1 43 84 V100 H17 V84 A5 5 0 0 1 7 84 Z" fillRule="evenodd"/></g><g transform="translate(106.75 68.00) scale(1.25)"><path d="M0 0 H40 A50 50 0 0 1 40 100 H0 Z M22 22 V78 H40 A28 28 0 0 0 40 22 Z" fillRule="evenodd"/></g>
      </g>
    </svg>
  );
}

function TabLink({ item, active, label }: { item: NavItem; active: boolean; label: string }) {
  return (
    <Link to={item.to} className="tabbar-item" data-active={active || undefined} aria-current={active ? "page" : undefined}>
      <span className="tabbar-icon">
        <item.icon size={22} stroke={1.9} />
        {!!item.badge && <span className="tabbar-badge">{item.badge}</span>}
      </span>
      <span className="tabbar-label">{label}</span>
    </Link>
  );
}

function NavList({
  items,
  path,
  collapsed,
  toggleGroup,
  onNavigate,
  pins,
  onPin,
}: {
  items: NavItem[];
  path: string;
  collapsed: string[];
  toggleGroup: (g: string) => void;
  onNavigate?: () => void;
  pins?: string[];
  onPin?: (to: string) => void;
}) {
  const t = useT();
  return (
    <Stack gap={4}>
      {items.map((i, idx, arr) => {
        const active = isActivePath(i.to, path);
        const first = !!i.group && i.group !== arr[idx - 1]?.group;
        // grupa z otwartym ekranem nie zwija się – wtedy nagłówek bez strzałki (zwykły tekst, nie przycisk)
        const locked = !!i.group && arr.some((x) => x.group === i.group && isActivePath(x.to, path));
        const closed = !!i.group && collapsed.includes(i.group) && !locked;
        const groupBadge = first && closed ? arr.filter((x) => x.group === i.group).reduce((n, x) => n + (x.badge ?? 0), 0) : 0;
        return (
          <Fragment key={i.to + i.label}>
            {first && i.group && locked && (
              <div className="nav-group" style={{ marginTop: idx === 0 ? 0 : "var(--mantine-spacing-md)" }}>
                <Text size="xs" fw={700} c="dimmed">
                  {t(i.group)}
                </Text>
              </div>
            )}
            {first && i.group && !locked && (
              <UnstyledButton
                onClick={() => toggleGroup(i.group as string)}
                aria-expanded={!closed}
                className="nav-group"
                mt={idx === 0 ? 0 : "md"}
              >
                <Text size="xs" fw={700} c="dimmed">
                  {t(i.group)}
                </Text>
                <Group gap={4} wrap="nowrap">
                  {groupBadge > 0 && <CountBadge n={groupBadge} />}
                  {closed ? <IconChevronRight size={14} aria-hidden /> : <IconChevronDown size={14} aria-hidden />}
                </Group>
              </UnstyledButton>
            )}
            {!closed && (() => {
              const link = (
                <NavLink
                  component={Link}
                  to={i.to}
                  active={active}
                  aria-current={active ? "page" : undefined}
                  label={t(i.label)}
                  leftSection={<i.icon size={19} stroke={1.8} />}
                  rightSection={i.badge ? <CountBadge n={i.badge} /> : undefined}
                  onClick={onNavigate}
                  className="nav-item"
                />
              );
              if (!onPin || !i.group) return link;
              const on = !!pins?.includes(i.to);
              return (
                <div className="ui-pin-wrap">
                  {link}
                  <Tooltip label={on ? t("Odepnij") : t("Przypnij na górze")} openDelay={300} withArrow>
                    <UnstyledButton className="ui-pin" data-on={on || undefined} aria-pressed={on} aria-label={`${on ? t("Odepnij") : t("Przypnij")}: ${t(i.label)}`} onClick={() => onPin(i.to)}>
                      {on ? <IconStarFilled size={16} /> : <IconStar size={16} stroke={1.8} />}
                    </UnstyledButton>
                  </Tooltip>
                </div>
              );
            })()}
          </Fragment>
        );
      })}
    </Stack>
  );
}

/** Pasek z samymi ikonami: nazwa w dymku (mysz i klawiatura), grupy oddzielone kreską, liczniki na ikonie. */
function RailList({ items, path }: { items: NavItem[]; path: string }) {
  const t = useT();
  const out = useAuth().me?.nav_side === "right" ? "left" : "right";
  return (
    <Stack gap={4} align="center">
      {items.map((i, idx, arr) => {
        const active = isActivePath(i.to, path);
        const first = !!i.group && i.group !== arr[idx - 1]?.group;
        return (
          <Fragment key={i.to + i.label}>
            {first && idx > 0 && <div className="ui-rail-sep" aria-hidden />}
            <Tooltip label={t(i.label)} position={out} withArrow openDelay={150}>
              <Link to={i.to} className="ui-rail-item" data-active={active || undefined} aria-current={active ? "page" : undefined} aria-label={t(i.label)}>
                <i.icon size={20} stroke={1.8} />
                {!!i.badge && <span className="ui-rail-badge">{i.badge > 99 ? "99+" : i.badge}</span>}
              </Link>
            </Tooltip>
          </Fragment>
        );
      })}
    </Stack>
  );
}

function CountBadge({ n }: { n: number }) {
  return (
    <Badge size="sm" variant="filled" aria-label={`${n} nowych`}>
      {n}
    </Badge>
  );
}

function AccountMenu({
  compact,
  rail,
  dock,
}: {
  compact?: boolean;
  rail?: boolean;
  /** komputer: menu boczne – automatycznie (ikony poniżej 1440 px), zawsze pełne albo zawsze ikony */
  navPref?: NavPref;
  /** menu u dołu (Dock): kółko z inicjałami i podpis „Konto”, menu otwiera się w górę */
  dock?: boolean;
}): ReactNode {
  const { me, logout, hasRole, accounts, switchAccount, addAccount } = useAuth();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const t = useT();
  const initials = (me?.user.full_name ?? "?")
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const role = me ? ROLE_LABELS[me.user.role] + (me.sim_role ? " (symulacja)" : "") : "";

  const phoneMenu = useIsPhone();
  return (
    <Menu position={dock ? "top-end" : rail ? (me?.nav_side === "right" ? "left-end" : "right-end") : compact ? "bottom-end" : "top-start"} width={270} closeOnItemClick opened={open} onChange={setOpen}>
      <Menu.Target>
        {dock ? (
          <UnstyledButton aria-label={t("Konto użytkownika")} className="ui-dock-item">
            <Avatar radius="xl" size="var(--dock-icon, 48px)" color="orzech" variant="filled">
              {initials}
            </Avatar>
            <span className="ui-dock-label">{t("Konto")}</span>
            <span className="ui-dock-tip" aria-hidden>
              {t("Konto")}
            </span>
          </UnstyledButton>
        ) : compact ? (
          <UnstyledButton aria-label={t("Konto użytkownika")} p={4}>
            <Avatar radius="xl" size={36} color="orzech" variant="filled">
              {initials}
            </Avatar>
          </UnstyledButton>
        ) : (
          <UnstyledButton aria-label={t("Konto użytkownika")} className="account-button">
            <Avatar radius="xl" size={36} color="orzech" variant="filled">
              {initials}
            </Avatar>
            <Box style={{ lineHeight: 1.25, minWidth: 0, flex: 1 }}>
              <Text size="sm" fw={600} truncate>
                {me?.user.full_name}
              </Text>
              <Text size="xs" c="dimmed" truncate>
                {role}
              </Text>
            </Box>
            <IconSelector size={16} aria-hidden />
          </UnstyledButton>
        )}
      </Menu.Target>
      <Menu.Dropdown>
        {/* telefon: menu konta jako arkusz od dołu – ten sam uchwyt co w innych arkuszach (stuknięcie, ruch w dół) */}
        {phoneMenu && <SheetHandle onClose={() => setOpen(false)} />}
        {(compact || dock) && (
          <Box px="sm" py={8}>
            <Text size="sm" fw={600}>
              {me?.user.full_name}
            </Text>
            <Text size="xs" c="dimmed">
              {role}
            </Text>
          </Box>
        )}
        <Menu.Label>{t("Konta w tej przeglądarce")}</Menu.Label>
        {accounts
          .filter((a) => a.id !== me?.user.id)
          .map((a) => (
            <Menu.Item key={a.id} leftSection={<IconSwitchHorizontal size={16} />} onClick={() => switchAccount(a.id)}>
              <Text size="sm">{a.full_name}</Text>
              <Text size="xs" c="dimmed">
                {ROLE_LABELS[a.role]} · {a.username}
              </Text>
            </Menu.Item>
          ))}
        <Menu.Item leftSection={<IconUserPlus size={16} />} onClick={addAccount}>
          {t("Dodaj konto")}
        </Menu.Item>
        <Menu.Divider />
        <SimulationMenu onDone={() => setOpen(false)} />
        <Menu.Item leftSection={<IconSettings size={16} />} onClick={() => navigate(hasRole("employee") ? "/moje-konto/ustawienia" : "/ustawienia")}>
          {t("Ustawienia")}
        </Menu.Item>
        <Menu.Divider />
        {hasRole("employee") && (
          <>
            <Menu.Label>{t("Język aplikacji")}</Menu.Label>
            <Box px="xs" pb="xs">
              <LanguagePicker size="xs" inMenu />
            </Box>
            <Menu.Divider />
          </>
        )}
        {!hasRole("employee") && (
          <>
            <Menu.Item leftSection={<IconKey size={16} />} onClick={() => navigate("/zmiana-hasla")}>
              Zmień hasło
            </Menu.Item>
          </>
        )}
        <Menu.Item leftSection={<IconFingerprint size={16} />} onClick={() => navigate(hasRole("employee") ? "/moje-konto/klucze" : "/moje-konto")}>
          {t("Logowanie i powiadomienia")}
        </Menu.Item>
        <Menu.Item leftSection={<IconRoute size={16} />} onClick={startTour}>
          {t("Oprowadzenie po aplikacji")}
        </Menu.Item>
        <Menu.Item leftSection={<IconHelpCircle size={16} />} onClick={() => navigate("/pomoc")}>
          {t("Pomoc i prywatność")}
        </Menu.Item>
        <Menu.Item
          color="red"
          leftSection={<IconLogout size={16} />}
          onClick={async () => {
            await logout();
            navigate("/login");
          }}
        >
          {t("Wyloguj")}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

/** Telefon w poziomie: dolne menu chowa się przy przewijaniu w dół, wraca przy ruchu w górę, na górze i na końcu strony. */
function useHideNavOnScroll(enabled: boolean) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!enabled) return setHidden(false);
    const land = window.matchMedia("(orientation: landscape)");
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const end = y + window.innerHeight >= document.documentElement.scrollHeight - 8;
      if (!land.matches || y < 48 || end) setHidden(false);
      else if (y > last + 4) setHidden(true);
      else if (y < last - 4) setHidden(false);
      last = y;
    };
    const onLand = () => setHidden(false);
    window.addEventListener("scroll", onScroll, { passive: true });
    land.addEventListener("change", onLand);
    return () => {
      window.removeEventListener("scroll", onScroll);
      land.removeEventListener("change", onLand);
    };
  }, [enabled]);
  return hidden;
}

/** Menu u dołu jak Dock w macOS (komputer i tablet, wybór w Ustawieniach): ikony powiększają się pod kursorem,
 *  nazwa w dymku (albo podpisy pod ikonami), wybrany ekran wypełniony z kropką. Wielkość, powiększanie,
 *  przezroczystość i ikony na pasku – na koncie (Ustawienia → „Pasek u dołu”). Kolejność: przeciągnięcie ikony
 *  (mysz po ruszeniu o 5 px, palec po przytrzymaniu); upuszczenie na „Więcej” chowa ikonę. Co się nie mieści – w „Więcej”. */
function DockBar({ items, path, navPref }: { items: NavItem[]; path: string; navPref?: NavPref }) {
  const t = useT();
  const { me, setMe } = useAuth();
  const look = dockLook(me?.prefs);
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const saved = me?.prefs?.dock_items;
  const split = dockSplit(items, saved);
  const [order, setOrder] = useState<string[] | null>(null); // kolejność w trakcie przeciągania
  const barAll = order ? (order.map((to) => items.find((i) => i.to === to)).filter(Boolean) as NavItem[]) : split.bar;
  const ITEM = Math.max(look.labels ? 88 : 0, look.icon + 12) + 4;
  const fit = Math.max(3, Math.floor((w - 64 - 2 * ITEM - 48) / ITEM));
  const shown = barAll.slice(0, fit);
  const rest = items.filter((i) => !shown.includes(i));
  const short = (i: NavItem) => t(i.tab ?? (i.label.length > 12 ? i.label.split(" ")[0] : i.label));
  const restGroups = [...new Set(rest.map((i) => i.group ?? ""))];
  const restBadge = rest.reduce((n, i) => n + (i.badge ?? 0), 0);
  const moreActive = rest.some((i) => isActivePath(i.to, path));
  const motion = !reducedMotion();

  useEffect(() => {
    const r = document.documentElement.style;
    r.setProperty("--dock-icon", `${look.icon}px`);
    r.setProperty("--dock-extra", look.labels ? "22px" : "0px");
    // kapsuła rozmowy stoi nad najwyżej powiększoną ikoną i ma to samo tło co pasek
    r.setProperty("--dock-lift", `${Math.round(look.icon * (look.maxScale - 1))}px`);
    r.setProperty("--dock-bg", `${look.bg}%`);
    return () => {
      for (const k of ["--dock-icon", "--dock-extra", "--dock-lift", "--dock-bg"]) r.removeProperty(k);
    };
  }, [look.icon, look.labels, look.maxScale, look.bg]);
  const navRef = useRef<HTMLElement>(null);
  // wysokość paska w spoczynku (bez powiększenia) – kapsuła rozmowy stoi nad nim
  useEffect(() => {
    const h = navRef.current?.offsetHeight;
    const r = document.documentElement.style;
    if (h) r.setProperty("--dock-h", `${h}px`);
    return () => {
      r.removeProperty("--dock-h");
    };
  }, [look.icon, look.labels]);
  const moreRef = useRef<HTMLButtonElement>(null);
  const els = useRef(new Map<string, HTMLElement>());
  const base = useRef<{ c: number[]; left: number } | null>(null);
  const [dragTo, setDragTo] = useState<string | null>(null);
  const drag = useRef<{ to: string; grab: number; x: number; y: number; on: boolean; timer?: number; overMore?: boolean } | null>(null);
  const eat = useRef(false);

  // powiększanie jak w macOS: odległość kursora od środka ikony (pozycje sprzed powiększenia)
  const magnify = (x: number | null) => {
    const list = [...els.current.values()];
    if (x === null || look.maxScale <= 1.01 || !motion || drag.current?.on) {
      base.current = null;
      for (const el of list) el.style.setProperty("--k", "1");
      return;
    }
    if (!base.current) {
      const nav = navRef.current!.getBoundingClientRect();
      base.current = { left: nav.left + nav.width / 2, c: list.map((el) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2 - (nav.left + nav.width / 2); }) };
    }
    const nav = navRef.current!.getBoundingClientRect();
    const rel = x - (nav.left + nav.width / 2);
    const R = look.icon * 2.6;
    list.forEach((el, n) => {
      const d = Math.abs(rel - base.current!.c[n]);
      const f = d < R ? (Math.cos((Math.PI * d) / R) + 1) / 2 : 0;
      el.style.setProperty("--k", (1 + (look.maxScale - 1) * f).toFixed(3));
    });
  };

  const save = (next: string[]) => {
    if (!me) return;
    setMe({ ...me, prefs: { ...me.prefs, dock_items: next } });
    void api("/auth/prefs", { method: "PATCH", body: { dock_items: next } }).catch(() => undefined);
  };
  const place = (clientX: number) => {
    const d = drag.current!;
    const el = els.current.get(d.to);
    if (!el) return;
    const cur = order ?? barAll.map((i) => i.to);
    const others = shown.map((i) => i.to).filter((to) => to !== d.to);
    let idx = others.length;
    for (let n = 0; n < others.length; n++) {
      const r = els.current.get(others[n])!.getBoundingClientRect();
      if (clientX < r.left + r.width / 2) { idx = n; break; }
    }
    const next = [...others.slice(0, idx), d.to, ...others.slice(idx), ...cur.filter((to) => !shown.some((i) => i.to === to))];
    if (next.join() !== cur.join()) setOrder(next);
    requestAnimationFrame(() => {
      const r = el.getBoundingClientRect();
      const tx = new DOMMatrix(getComputedStyle(el).transform).m41;
      el.style.transform = `translate(${clientX - d.grab - (r.left - tx)}px, -12px)`;
    });
    const m = moreRef.current?.getBoundingClientRect();
    d.overMore = !!m && clientX >= m.left && clientX <= m.right;
    moreRef.current?.toggleAttribute("data-drop", d.overMore);
  };
  const start = (to: string, e: React.PointerEvent) => {
    const el = els.current.get(to)!;
    const r = el.getBoundingClientRect();
    drag.current = { ...drag.current!, on: true, grab: drag.current!.x - r.left };
    magnify(null);
    setDragTo(to);
    setOrder(barAll.map((i) => i.to));
    el.setPointerCapture?.(e.pointerId);
    place(drag.current.x);
  };
  const down = (to: string, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    drag.current = { to, grab: 0, x: e.clientX, y: e.clientY, on: false };
    if (e.pointerType !== "mouse") {
      const pe = { pointerId: e.pointerId } as React.PointerEvent;
      drag.current.timer = window.setTimeout(() => drag.current && start(to, pe), 300);
    }
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return magnify(e.pointerType === "mouse" ? e.clientX : null);
    if (!d.on) {
      const far = Math.hypot(e.clientX - d.x, e.clientY - d.y);
      if (e.pointerType === "mouse" && far > 5) { d.x = e.clientX; start(d.to, e); }
      else if (e.pointerType !== "mouse" && far > 8) { clearTimeout(d.timer); drag.current = null; }
      return;
    }
    e.preventDefault();
    d.x = e.clientX;
    place(e.clientX);
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    clearTimeout(d.timer);
    if (!d.on) return;
    eat.current = true;
    const el = els.current.get(d.to);
    if (el) el.style.transform = "";
    moreRef.current?.removeAttribute("data-drop");
    const cur = order ?? barAll.map((i) => i.to);
    save(d.overMore ? cur.filter((to) => to !== d.to) : cur);
    setOrder(null);
    setDragTo(null);
  };

  const groups: NavItem[][] = [];
  for (const i of shown) {
    const last = groups[groups.length - 1];
    if (last && (last[0].group ?? "") === (i.group ?? "") ) last.push(i);
    else groups.push([i]);
  }
  return (
    <>
    <CallDock rail bar />
    <nav
      ref={navRef}
      className="ui-dock"
      aria-label={t("Menu główne")}
      data-labels={look.labels || undefined}
      data-dragging={dragTo ? "" : undefined}
      style={{ ["--dock-bg" as string]: `${look.bg}%` }}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={(e) => e.pointerType === "mouse" && !drag.current && magnify(null)}
      onClickCapture={(e) => {
        if (eat.current) { eat.current = false; e.preventDefault(); e.stopPropagation(); }
      }}
    >
      {groups.map((g, gi) => (
        <Fragment key={gi}>
          {g.map((i) => {
            const on = isActivePath(i.to, path);
            return (
              <Link
                key={i.to}
                ref={(el) => { if (el) els.current.set(i.to, el); else els.current.delete(i.to); }}
                to={i.to}
                className="ui-dock-item"
                data-on={on || undefined}
                data-lifted={dragTo === i.to || undefined}
                aria-current={on ? "page" : undefined}
                aria-label={look.labels ? undefined : t(i.label)}
                draggable={false}
                onPointerDown={(e) => down(i.to, e)}
                onContextMenu={(e) => (drag.current ? e.preventDefault() : undefined)}
              >
                <span className="ui-dock-icon">
                  <i.icon stroke={1.8} aria-hidden />
                </span>
                {look.labels ? <span className="ui-dock-label">{short(i)}</span> : <span className="ui-dock-tip" aria-hidden>{t(i.label)}</span>}
                {!!i.badge && <span className="ui-dock-badge">{i.badge > 99 ? "99+" : i.badge}</span>}
              </Link>
            );
          })}
        </Fragment>
      ))}
      <span className="ui-dock-sep" aria-hidden />
      {(rest.length > 0 || dragTo) && (
        <Menu position="top" width={280} withinPortal>
          <Menu.Target>
            <UnstyledButton ref={moreRef} className="ui-dock-item" data-on={moreActive || undefined} aria-label={t("Więcej")}>
              <span className="ui-dock-icon">
                <IconLayoutGrid stroke={1.8} aria-hidden />
              </span>
              {look.labels ? <span className="ui-dock-label">{t("Więcej")}</span> : <span className="ui-dock-tip" aria-hidden>{dragTo ? t("Upuść, żeby schować") : t("Więcej")}</span>}
              {restBadge > 0 && <span className="ui-dock-badge">{restBadge > 99 ? "99+" : restBadge}</span>}
            </UnstyledButton>
          </Menu.Target>
          <Menu.Dropdown>
            {restGroups.map((g) => (
              <Fragment key={g}>
                {g && <Menu.Label>{t(g)}</Menu.Label>}
                {rest
                  .filter((i) => (i.group ?? "") === g)
                  .map((i) => (
                    <Menu.Item key={i.to} component={Link} to={i.to} leftSection={<i.icon size={18} aria-hidden />} rightSection={i.badge ? <Badge size="sm" circle>{i.badge}</Badge> : undefined} data-active={isActivePath(i.to, path) || undefined}>
                      {t(i.label)}
                    </Menu.Item>
                  ))}
              </Fragment>
            ))}
            {navPref && (
              <>
                <Menu.Divider />
                <Menu.Item component={Link} to="/ustawienia" leftSection={<IconSettings size={18} aria-hidden />}>
                  {t("Ustawienia paska")}
                </Menu.Item>
              </>
            )}
          </Menu.Dropdown>
        </Menu>
      )}
      <AccountMenu dock navPref={navPref} />
    </nav>
    </>
  );
}
