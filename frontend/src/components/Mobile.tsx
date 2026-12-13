/*
 * Wspólne klocki ekranów (zaprojektowane najpierw pod telefon, działają też na komputerze).
 * Zasady: jedna wypełniona akcja na ekran, akcje sekcji jako tekst, wiersz listy = tytuł + jedna
 * linia opisu + strzałka, akcje wiersza w arkuszu od dołu z podpisami, pusta sekcja = jeden wiersz,
 * akcje nieodwracalne osobno w ramce z opisem skutku, stan zawsze z ikoną i słowem.
 */
import { PageHelpButton } from "./TourCards";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type TouchEvent , type KeyboardEvent, type PointerEvent, useLayoutEffect} from "react";
import { Link } from "react-router-dom";
import { createPortal } from "react-dom";
import { useT } from "../lib/i18n";
import { useConfirm } from "../lib/confirm";
import { RowsSkeleton } from "./States";
import { ActionIcon, Anchor, Button, Group, Menu, Modal, Text, Title, UnstyledButton } from "@mantine/core";
import { Drawer } from "./AptDrawer";
import { IconAlertTriangle, IconArchive, IconCheck, IconChevronDown, IconChevronRight, IconClock, IconDots, IconX } from "@tabler/icons-react";
import { isPhone, useIsPhone } from "../lib/device";

/* ——— tytuł i powrót w pasku górnym telefonu ——— */
export interface MobileHeader {
  title?: string;
  subtitle?: string;
  back?: string;
  /** własna akcja strzałki (np. cofnięcie kroku formularza) – ma pierwszeństwo przed `back` */
  onBack?: () => void;
  /** tytuł po przewinięciu poniżej nagłówka ekranu (np. imię i nazwisko zamiast „Pracownik”) */
  scrolledTitle?: string;
  scrolledSubtitle?: string;
  /** podgląd na pełnym ekranie: zamiast strzałki i menu konta krzyżyk „Zamknij” po prawej (wywołuje onBack) */
  close?: boolean;
}
const HeaderCtx = createContext<{ header: MobileHeader; set: (h: MobileHeader | null) => void }>({ header: {}, set: () => undefined });

export function MobileHeaderProvider({ children }: { children: ReactNode }) {
  const [header, setHeader] = useState<MobileHeader>({});
  return <HeaderCtx.Provider value={{ header, set: (h) => setHeader(h ?? {}) }}>{children}</HeaderCtx.Provider>;
}

/** Ekran ustawia własny tytuł (np. imię i nazwisko) i adres powrotu w pasku górnym telefonu. */
export function useMobileHeader(h: MobileHeader | null) {
  const { set } = useContext(HeaderCtx);
  const cb = useRef(h?.onBack);
  cb.current = h?.onBack;
  const key = JSON.stringify(h) + (h?.onBack ? "+cb" : "");
  useEffect(() => {
    set(h && h.onBack ? { ...h, onBack: () => cb.current?.() } : h);
    return () => set(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

export function useMobileHeaderValue() {
  return useContext(HeaderCtx).header;
}

/* ——— sekcja: nagłówek + opcjonalna akcja tekstowa ——— */
export function Section({
  title,
  action,
  children,
  plain,
}: {
  title: string;
  action?: { label: string; onClick?: () => void; to?: string; icon?: ReactNode };
  children: ReactNode;
  plain?: boolean;
}) {
  return (
    <section className="ui-section">
      <div className="ui-section-head">
        <h2 className="ui-section-title">{title}</h2>
        {action &&
          (action.to ? (
            <Link to={action.to} className="ui-text-action">
              {action.icon}
              {action.label}
            </Link>
          ) : (
            <UnstyledButton className="ui-text-action" onClick={action.onClick}>
              {action.icon}
              {action.label}
            </UnstyledButton>
          ))}
      </div>
      {plain ? children : <div className="ui-group">{children}</div>}
    </section>
  );
}

/* ——— wiersz „etykieta – wartość” ——— */
export function InfoRow({ label, children, stacked }: { label: string; children: ReactNode; stacked?: boolean }) {
  return (
    <div className={stacked ? "ui-info ui-info-stacked" : "ui-info"}>
      <span className="ui-info-k">{label}</span>
      <span className="ui-info-v">{children}</span>
    </div>
  );
}

/* ——— wiersz listy: ikona, tytuł, jedna linia opisu, strzałka lub akcja ——— */
export function ListRow({
  title,
  description,
  leading,
  trailing,
  to,
  onClick,
  muted,
  pressed,
}: {
  title: ReactNode;
  description?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  to?: string;
  onClick?: () => void;
  muted?: boolean;
  /** wiersz jako przełącznik (tryb zaznaczania): czytnik ekranu ogłasza „zaznaczony” / „niezaznaczony” */
  pressed?: boolean;
}) {
  const body = (
    <>
      {leading && <span className="ui-row-leading">{leading}</span>}
      <span className="ui-row-text">
        <span className="ui-row-title" data-muted={muted || undefined}>
          {title}
        </span>
        {description && <span className="ui-row-desc">{description}</span>}
      </span>
      {trailing ?? ((to || onClick) && <IconChevronRight size={18} className="ui-row-chevron" aria-hidden />)}
    </>
  );
  if (to)
    return (
      <Link to={to} className="ui-row" data-interactive>
        {body}
      </Link>
    );
  if (onClick)
    return (
      <UnstyledButton className="ui-row" data-interactive onClick={onClick} aria-pressed={pressed}>
        {body}
      </UnstyledButton>
    );
  return <div className="ui-row">{body}</div>;
}

/* ——— wiersz z akcjami jak w iOS ———
 * Przesunięcie w lewo odsłania przyciski (jak w Poczcie); stuknięcie w wiersz albo przesunięcie z powrotem je chowa.
 * Przytrzymanie (0,5 s) otwiera menu z akcjami (jak menu kontekstowe w iOS) – także klawiszem menu / Shift+F10
 * i prawym przyciskiem myszy. Gest nie jest jedynym dostępem: te same akcje są na karcie / w „⋯”. */
export interface RowAction {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  /** kolor przycisku po przesunięciu: główna akcja (orzech) albo zwykła (szara) */
  tone?: "accent" | "neutral";
  /** tylko w menu po przytrzymaniu, nie pod przesunięciem */
  menuOnly?: boolean;
  description?: string;
}
const ACT_W = 76;
let openRowClose: (() => void) | null = null; // otwarty może być jeden wiersz naraz

export function SwipeRow({ actions, menuTitle, menuSubtitle, children }: { actions: RowAction[]; menuTitle: string; menuSubtitle?: ReactNode; children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState(false);
  const [holding, setHolding] = useState(false);
  const swipe = actions.filter((a) => !a.menuOnly);
  const W = swipe.length * ACT_W;
  const st = useRef({ x0: 0, y0: 0, lock: "" as "" | "x" | "y", off: 0, base: 0, s: [] as [number, number][], suppress: false, timer: 0, held: false, hide: 0 });
  const place = (x: number, anim: boolean) => {
    const el = body.current;
    if (!el) return;
    el.style.transition = anim ? `transform 300ms ${SHEET_EASE}` : "none";
    el.style.transform = x ? `translateX(${x}px)` : "";
    st.current.off = x;
    // przyciski pod wierszem istnieją tylko wtedy, gdy wiersz jest odsunięty (po zamknięciu – po animacji)
    const wrap = el.parentElement;
    window.clearTimeout(st.current.hide);
    if (x) wrap?.setAttribute("data-shown", "");
    else if (anim) st.current.hide = window.setTimeout(() => wrap?.removeAttribute("data-shown"), 300);
    else wrap?.removeAttribute("data-shown");
  };
  const close = () => {
    place(0, true);
    if (openRowClose === close) openRowClose = null;
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  const cancelHold = () => {
    window.clearTimeout(st.current.timer);
    setHolding(false);
  };
  useEffect(() => () => window.clearTimeout(st.current.timer), []);

  useEffect(() => {
    const el = body.current?.parentElement;
    if (!el) return;
    const start = (e: globalThis.TouchEvent) => {
      const c = st.current;
      if (e.touches.length !== 1 || atBackEdge(e.touches[0].clientX)) return;
      if (openRowClose && openRowClose !== closeRef.current) openRowClose();
      c.x0 = e.touches[0].clientX;
      c.y0 = e.touches[0].clientY;
      c.lock = "";
      c.base = c.off;
      c.s = [[e.timeStamp, c.x0]]; // czas zdarzenia, nie obsługi – odporne na przycięcia strony
      c.suppress = c.off !== 0; // stuknięcie w otwarty wiersz tylko go zamyka
      c.held = false;
      // przytrzymanie: menu po 0,5 s bez ruchu
      setHolding(true);
      c.timer = window.setTimeout(() => {
        setHolding(false);
        c.suppress = true;
        c.held = true;
        c.lock = "y";
        navigator.vibrate?.(10);
        closeRef.current();
        setMenu(true);
      }, 500);
    };
    const move = (e: globalThis.TouchEvent) => {
      const c = st.current;
      if (e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - c.x0;
      const dy = e.touches[0].clientY - c.y0;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) cancelHold();
      if (!c.lock) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        // w lewo – akcje wiersza; w prawo tylko na odsuniętym wierszu (zamyka), inaczej ruch należy do zakładek strony
        c.lock = Math.abs(dx) > Math.abs(dy) && ((W > 0 && dx < 0) || c.base) ? "x" : "y";
      }
      if (c.lock !== "x" || !e.cancelable) return;
      e.preventDefault();
      c.suppress = true;
      const now = e.timeStamp;
      c.s.push([now, e.touches[0].clientX]);
      while (c.s.length > 2 && now - c.s[0][0] > 100) c.s.shift();
      let x = c.base + dx;
      if (x > 0) x = x * 0.2; // w prawo – opór
      if (x < -W) x = -W + (x + W) * 0.25; // dalej niż przyciski – opór
      place(x, false);
    };
    const end = (e: globalThis.TouchEvent) => {
      const c = st.current;
      cancelHold();
      // po przytrzymaniu puszczenie palca nie może „kliknąć” – trafiłoby w tło otwartego menu i je zamknęło
      if (c.held && e.cancelable) e.preventDefault();
      if (c.lock !== "x") return;
      const a = c.s[0];
      const b = c.s[c.s.length - 1];
      // palec zatrzymany na dłużej przed puszczeniem = ruch powolny
      const v = e.timeStamp - b[0] > 120 || b[0] <= a[0] ? 0 : (b[1] - a[1]) / (b[0] - a[0]);
      const open = v < -0.3 || (v <= 0.3 && c.off < -W / 2);
      if (open) {
        place(-W, true);
        openRowClose = closeRef.current;
      } else closeRef.current();
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [W]);

  return (
    <div className="ui-swipe">
      {swipe.length > 0 && (
        <div className="ui-swipe-acts" aria-hidden>
          {swipe.map((a) => (
            <button
              key={a.label}
              type="button"
              tabIndex={-1}
              className="ui-swipe-act"
              data-tone={a.tone ?? "neutral"}
              onClick={() => {
                closeRef.current();
                a.onClick();
              }}
            >
              {a.icon}
              <span>{a.label}</span>
            </button>
          ))}
        </div>
      )}
      <div
        ref={body}
        className="ui-swipe-body"
        data-holding={holding || undefined}
        onClickCapture={(e) => {
          if (st.current.suppress) {
            e.preventDefault();
            e.stopPropagation();
            st.current.suppress = false;
            if (st.current.off) closeRef.current();
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          cancelHold();
          setMenu(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
            e.preventDefault();
            setMenu(true);
          }
        }}
      >
        {children}
      </div>
      <ActionSheet
        opened={menu}
        onClose={() => setMenu(false)}
        title={menuTitle}
        subtitle={menuSubtitle}
        actions={actions.map((a) => ({ label: a.label, icon: a.icon, description: a.description, onClick: a.onClick }))}
      />
    </div>
  );
}

/* ——— pusta sekcja jako jeden wiersz ——— */
export function CompactEmpty({ title, text, action }: { title: string; text?: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="ui-row">
      <span className="ui-row-text">
        <span className="ui-row-title">{title}</span>
        {text && <span className="ui-row-desc">{text}</span>}
      </span>
      {action && (
        <UnstyledButton className="ui-text-action" onClick={action.onClick}>
          {action.label}
        </UnstyledButton>
      )}
    </div>
  );
}

/* ——— przeciąganie arkusza w dół, żeby go zamknąć (jak w iOS) ——— */
/** Zamykanie arkusza jak w iOS: arkusz idzie za palcem w dół, po puszczeniu zamyka się przy szybkim ruchu
 *  (≥ 0,5 px/ms) albo po przeciągnięciu o ⅓ wysokości, inaczej wraca sprężyście. W górę – tylko lekki opór.
 *  Zwraca obsługę uchwytu (zdarzenia wskaźnika) oraz begin/move/end dla gestu w treści arkusza. */
export const SHEET_EASE = "cubic-bezier(.32,.72,0,1)"; // krzywa arkuszy iOS
export function useDragToClose(onClose: () => void, moved?: { current: boolean }) {
  const cb = useRef(onClose);
  cb.current = onClose;
  const st = useRef<{ y0: number; dy: number; id: number | null; el: HTMLElement | null; h: number; s: [number, number][] }>({ y0: 0, dy: 0, id: null, el: null, h: 0, s: [] });
  const begin = (el: HTMLElement, y: number) => {
    st.current = { ...st.current, y0: y, dy: 0, el, h: el.getBoundingClientRect().height, s: [[performance.now(), y]] };
    if (moved) moved.current = false;
    el.style.transition = "none";
  };
  const move = (y: number) => {
    const c = st.current;
    if (!c.el) return;
    const now = performance.now();
    c.s.push([now, y]);
    while (c.s.length > 2 && now - c.s[0][0] > 100) c.s.shift();
    const raw = y - c.y0;
    c.dy = raw > 0 ? raw : raw * 0.15; // w górę arkusz prawie stoi (opór)
    if (moved && Math.abs(raw) > 6) moved.current = true;
    c.el.style.transform = `translateY(${c.dy}px)`;
  };
  const end = () => {
    const c = st.current;
    const el = c.el;
    c.id = null;
    if (!el) return;
    c.el = null;
    const first = c.s[0];
    const last = c.s[c.s.length - 1];
    const v = performance.now() - last[0] > 80 || last[0] <= first[0] ? 0 : (last[1] - first[1]) / (last[0] - first[0]);
    const go = (v >= 0.5 && c.dy > 8) || c.dy > c.h / 3;
    el.style.transition = `transform ${go ? 220 : 320}ms ${SHEET_EASE}`;
    if (go) {
      el.style.transform = "translateY(100%)";
      window.setTimeout(() => {
        cb.current();
        el.style.transform = "";
        el.style.transition = "";
      }, 200);
    } else el.style.transform = "";
  };
  return {
    begin,
    move,
    end,
    handle: {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        const el = e.currentTarget.closest<HTMLElement>(".mantine-Drawer-content, .mantine-Menu-dropdown");
        if (!el) return;
        st.current.id = e.pointerId;
        begin(el, e.clientY);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* starsze przeglądarki – działa bez przechwycenia */
        }
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        if (st.current.id === e.pointerId) move(e.clientY);
      },
      onPointerUp: (e: PointerEvent<HTMLElement>) => {
        if (st.current.id === e.pointerId) end();
      },
      onPointerCancel: (e: PointerEvent<HTMLElement>) => {
        if (st.current.id === e.pointerId) end();
      },
    },
  };
}

/** Gest w treści arkusza (iOS): ruch w dół należy do arkusza, gdy przewijany obszar pod palcem jest na samej górze.
 *  `onDown` – czy przejąć ruch (np. arkusz zmieniający wysokość przejmuje też ruch w górę). */
function attachSheetBodyGesture(
  root: HTMLElement,
  skip: string,
  want: (dy: number, scroller: HTMLElement | null) => boolean,
  g: { begin: (el: HTMLElement, y: number) => void; move: (y: number) => void; end: () => void },
) {
  let x0 = 0;
  let y0 = 0;
  let own: boolean | null = null;
  const scrollerOf = (t: EventTarget | null) => {
    let el = t instanceof HTMLElement ? t : null;
    while (el && el !== root) {
      const o = getComputedStyle(el).overflowY;
      if ((o === "auto" || o === "scroll") && el.scrollHeight > el.clientHeight + 1) return el;
      el = el.parentElement;
    }
    return null;
  };
  let scroller: HTMLElement | null = null;
  const start = (e: globalThis.TouchEvent) => {
    own = null;
    if (e.touches.length !== 1 || (e.target instanceof Element && e.target.closest(skip))) {
      own = false;
      return;
    }
    x0 = e.touches[0].clientX;
    y0 = e.touches[0].clientY;
    scroller = scrollerOf(e.target);
  };
  const mv = (e: globalThis.TouchEvent) => {
    if (own === false || e.touches.length !== 1) return;
    const y = e.touches[0].clientY;
    if (own === null) {
      const dy = y - y0;
      const dx = e.touches[0].clientX - x0;
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      own = e.cancelable && Math.abs(dy) > Math.abs(dx) && want(dy, scroller);
      if (!own) return;
      const el = root.closest<HTMLElement>(".mantine-Drawer-content") ?? root;
      g.begin(el, y0);
    }
    e.preventDefault();
    g.move(y);
  };
  const up = () => {
    if (own) g.end();
    own = null;
  };
  root.addEventListener("touchstart", start, { passive: true });
  root.addEventListener("touchmove", mv, { passive: false });
  root.addEventListener("touchend", up);
  root.addEventListener("touchcancel", up);
  return () => {
    root.removeEventListener("touchstart", start);
    root.removeEventListener("touchmove", mv);
    root.removeEventListener("touchend", up);
    root.removeEventListener("touchcancel", up);
  };
}

/* ——— cofanie przesunięciem od lewej krawędzi (iOS) ———
 * W Safari ten gest daje przeglądarka; w aplikacji dodanej do ekranu głównego (iOS, tryb „standalone”) go nie ma,
 * więc dokładamy własny: dotyk przy lewej krawędzi + ruch w prawo przesuwa ekran za palcem, po puszczeniu
 * dalej niż ⅓ szerokości albo szybkim ruchem – „Wróć” (to samo co strzałka w górnym pasku). */
export const EDGE_PX = 24;
export const edgeBackOn = (): boolean =>
  isPhone && typeof navigator !== "undefined" && (navigator as Navigator & { standalone?: boolean }).standalone === true;
/** Czy dotyk zaczął się w strefie cofania – inne gesty poziome go wtedy pomijają. */
export const atBackEdge = (x: number) => edgeBackOn() && x <= EDGE_PX;

export function useEdgeSwipeBack(onBack: (() => void) | null) {
  const cb = useRef(onBack);
  cb.current = onBack;
  useEffect(() => {
    if (!edgeBackOn()) return;
    let c: { x0: number; y0: number; own: boolean | null; el: HTMLElement | null; s: [number, number][]; dx: number } | null = null;
    const target = () => {
      // ekran pełnoekranowy (formularz, rozmowa) przykrywa resztę – przesuwamy jego; inaczej treść strony
      const full = [...document.querySelectorAll<HTMLElement>(".ui-inpage, .ui-chat")].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === "fixed");
      return full[full.length - 1] ?? document.querySelector<HTMLElement>(".mantine-AppShell-main");
    };
    const start = (e: globalThis.TouchEvent) => {
      c = null;
      if (!cb.current || e.touches.length !== 1 || e.touches[0].clientX > EDGE_PX) return;
      if (document.querySelector(".mantine-Drawer-content, .mantine-Modal-content")) return; // otwarty arkusz / okno – nie cofamy pod nim
      c = { x0: e.touches[0].clientX, y0: e.touches[0].clientY, own: null, el: null, s: [[performance.now(), e.touches[0].clientX]], dx: 0 };
    };
    const move = (e: globalThis.TouchEvent) => {
      if (!c || e.touches.length !== 1) return;
      const x = e.touches[0].clientX;
      const dx = x - c.x0;
      const dy = e.touches[0].clientY - c.y0;
      if (c.own === null) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        c.own = dx > 0 && dx > Math.abs(dy) * 1.2 && e.cancelable;
        if (!c.own) {
          c = null;
          return;
        }
        c.el = target();
        if (c.el) {
          c.el.style.transition = "none";
          c.el.style.boxShadow = "-12px 0 32px rgba(0,0,0,.14)";
        }
      }
      e.preventDefault();
      const now = performance.now();
      c.s.push([now, x]);
      while (c.s.length > 2 && now - c.s[0][0] > 100) c.s.shift();
      c.dx = Math.max(0, dx);
      if (c.el) c.el.style.transform = `translateX(${c.dx}px)`;
    };
    const end = () => {
      if (!c || !c.own) {
        c = null;
        return;
      }
      const { el, s, dx } = c;
      c = null;
      const first = s[0];
      const last = s[s.length - 1];
      const v = performance.now() - last[0] > 80 || last[0] <= first[0] ? 0 : (last[1] - first[1]) / (last[0] - first[0]);
      const go = dx > window.innerWidth / 3 || (v > 0.5 && dx > 20);
      const reset = () => {
        if (!el) return;
        el.style.transition = "";
        el.style.transform = "";
        el.style.boxShadow = "";
      };
      if (!el) return;
      el.style.transition = `transform ${go ? 220 : 300}ms ${SHEET_EASE}`;
      if (!go) {
        el.style.transform = "";
        window.setTimeout(reset, 300);
        return;
      }
      el.style.transform = "translateX(100%)";
      window.setTimeout(() => {
        cb.current?.();
        // nowy ekran pojawia się na miejscu; gdy powrót zatrzymało pytanie o niezapisane zmiany – stary wraca
        requestAnimationFrame(() => requestAnimationFrame(() => {
          el.style.transition = "none";
          reset();
        }));
      }, 210);
    };
    document.addEventListener("touchstart", start, { passive: true });
    document.addEventListener("touchmove", move, { passive: false });
    document.addEventListener("touchend", end);
    document.addEventListener("touchcancel", end);
    return () => {
      document.removeEventListener("touchstart", start);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", end);
      document.removeEventListener("touchcancel", end);
    };
  }, []);
}

/** Czy poziomy ruch należy do wiersza z akcjami (SwipeRow), a nie do zakładek strony:
 *  odsunięty wiersz – każdy ruch; zamknięty – tylko w lewo (odsłania akcje). */
export function rowOwnsSwipe(t: EventTarget | null, dx: number) {
  const row = t instanceof Element ? t.closest(".ui-swipe") : null;
  if (!row) return false;
  return row.hasAttribute("data-shown") || dx < 0;
}

/** Przesunięcie palcem w bok (np. między zakładkami). Ignoruje ruchy pionowe i przewijane w bok elementy. */
export function useSwipe(onLeft: () => void, onRight: () => void) {
  const st = useRef<{ x: number; y: number; skip: boolean; t: EventTarget | null }>({ x: 0, y: 0, skip: false, t: null });
  return {
    onTouchStart: (e: TouchEvent) => {
      const t = e.target as HTMLElement;
      const skip = atBackEdge(e.touches[0].clientX) || !!t.closest("input, textarea, select, .mantine-Tabs-list, .mantine-ScrollArea-root, [data-no-swipe], .mantine-TableScrollContainer-scrollContainer");
      st.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, skip, t: e.target };
    },
    onTouchEnd: (e: TouchEvent) => {
      if (st.current.skip) return;
      const dx = e.changedTouches[0].clientX - st.current.x;
      const dy = e.changedTouches[0].clientY - st.current.y;
      if (rowOwnsSwipe(st.current.t, dx)) return;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (dx < 0) onLeft();
      else onRight();
    },
  };
}

/**
 * Strony obok siebie przesuwane palcem: treść jedzie za palcem, po puszczeniu dojeżdża do sąsiedniej strony.
 * Wszystkie strony są wczytane od razu, więc sąsiednia treść jest gotowa w trakcie przesuwania.
 */
export function SwipePager({ index, onIndex, children }: { index: number; onIndex: (i: number) => void; children: ReactNode[] }) {
  const wrap = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const pages = useRef<(HTMLDivElement | null)[]>([]);
  const st = useRef({ x: 0, y: 0, t: 0, dx: 0, lock: "" as "" | "x" | "y", skip: false });
  const [height, setHeight] = useState<number | undefined>(undefined);
  const n = children.length;

  const place = (dx: number, animate: boolean) => {
    const el = track.current;
    if (!el) return;
    el.style.transition = animate ? "transform 280ms cubic-bezier(.2,.8,.2,1)" : "none";
    el.style.transform = `translate3d(calc(${-index * 100}% + ${dx}px), 0, 0)`;
  };
  useEffect(() => place(0, true));

  // wysokość = wysokość bieżącej strony (bez pustego miejsca pod krótszymi zakładkami)
  useEffect(() => {
    const el = pages.current[index];
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    setHeight(el.offsetHeight);
    return () => ro.disconnect();
  }, [index, n]);

  // przesuwanie działa w całym ekranie (także w pustym miejscu pod krótką listą i nad nią)
  const handlers = useRef({ start: (_e: globalThis.TouchEvent) => {}, move: (_e: globalThis.TouchEvent) => {}, end: () => {} });
  handlers.current.start = (e) => {
    const t = e.target as HTMLElement;
    const skip =
      atBackEdge(e.touches[0].clientX) ||
      typeof t?.closest !== "function" ||
      !!t.closest("input, textarea, select, [data-no-swipe], .mantine-ScrollArea-root, .mantine-TableScrollContainer-scrollContainer, .mantine-Drawer-root, .mantine-Modal-root, .mantine-Popover-dropdown, .ui-chat, .tabbar, .mantine-AppShell-navbar");
    st.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dx: 0, lock: "", skip };
  };
  handlers.current.move = (e) => {
    const c = st.current;
    if (c.skip) return;
    const dx = e.touches[0].clientX - c.x;
    const dy = e.touches[0].clientY - c.y;
    if (!c.lock) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      c.lock = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (c.lock === "x" && rowOwnsSwipe(e.target, dx)) {
        c.skip = true;
        c.lock = "";
        return;
      }
    }
    if (c.lock !== "x") return;
    // opór na pierwszej i ostatniej stronie
    const edge = (index === 0 && dx > 0) || (index === n - 1 && dx < 0);
    c.dx = edge ? dx / 3 : dx;
    place(c.dx, false);
  };
  handlers.current.end = () => {
    const c = st.current;
    if (c.lock !== "x") return;
    const w = wrap.current?.offsetWidth ?? 390;
    const fast = Math.abs(c.dx) / Math.max(1, Date.now() - c.t) > 0.4;
    let next = index;
    if ((c.dx < -w * 0.25 || (fast && c.dx < -30)) && index < n - 1) next = index + 1;
    if ((c.dx > w * 0.25 || (fast && c.dx > 30)) && index > 0) next = index - 1;
    c.lock = "";
    if (next !== index) onIndex(next);
    else place(0, true);
  };
  useEffect(() => {
    const s0 = (e: globalThis.TouchEvent) => handlers.current.start(e);
    const m0 = (e: globalThis.TouchEvent) => handlers.current.move(e);
    const e0 = () => handlers.current.end();
    document.addEventListener("touchstart", s0, { passive: true });
    document.addEventListener("touchmove", m0, { passive: true });
    document.addEventListener("touchend", e0, { passive: true });
    document.addEventListener("touchcancel", e0, { passive: true });
    return () => {
      document.removeEventListener("touchstart", s0);
      document.removeEventListener("touchmove", m0);
      document.removeEventListener("touchend", e0);
      document.removeEventListener("touchcancel", e0);
    };
  }, []);

  return (
    <div
      ref={wrap}
      className="ui-pager"
      style={{ height, transition: "height 200ms ease" }}
    >
      <div ref={track} className="ui-pager-track">
        {children.map((c, i) => (
          <div
            key={i}
            ref={(el) => {
              pages.current[i] = el;
            }}
            className="ui-pager-page"
            role="tabpanel"
            aria-hidden={i !== index}
            {...((i !== index ? { inert: "" } : {}) as object)}
          >
            {c}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ——— arkusz z wysokościami jak w iOS ———
 * Trzy wysokości (35 / 60 / 92% ekranu, najniższa co najmniej 220 px). Arkusz idzie za palcem, a po puszczeniu:
 *  • szybki ruch w dół (≥ 0,5 px/ms, ok. 500 px/s) – zamyka, z dowolnej wysokości,
 *  • szybki ruch w górę – największa wysokość,
 *  • powolny ruch – najbliższa z trzech wysokości (z lekkim „rzutem” w kierunku ruchu, jak w iOS);
 *    powolny ruch nigdy nie zamyka – pod najniższą wysokością arkusz stawia opór i wraca.
 * Gest działa na uchwycie i w treści: w treści przewiniętej do góry ruch w dół należy do arkusza,
 * a ruch w górę najpierw powiększa arkusz (do maksimum), dopiero potem przewija treść. */
export const SHEET_MIN_VH = 35;
export const SHEET_MAX_VH = 92;
const SHEET_STOPS_VH = [35, 60, 92];
const SHEET_MIN_PX = 220; // najniższy arkusz dalej mieści nagłówek i „Gotowe” (niski ekran w poziomie)
const SHEET_FLICK = 0.5; // px/ms

export interface SheetResize {
  handle: {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void;
    onPointerMove: (e: PointerEvent<HTMLElement>) => void;
    onPointerUp: (e: PointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: PointerEvent<HTMLElement>) => void;
  };
  bodyRef: (node: HTMLElement | null) => void;
  moved: { current: boolean };
  step: (dir: 1 | -1, from: HTMLElement) => void;
}

/** Wysokości arkusza w px dla bieżącego ekranu (rosnąco, bez dublowania na niskim ekranie). */
function sheetStops() {
  const vh = window.innerHeight / 100;
  const max = SHEET_MAX_VH * vh;
  const out: number[] = [];
  for (const f of SHEET_STOPS_VH) {
    const px = Math.min(max, Math.max(SHEET_MIN_PX, f * vh));
    if (!out.length || px - out[out.length - 1] > 24) out.push(px);
  }
  return { vh, stops: out, min: out[0], max };
}

export function useSheetResize(onClose: () => void, onResize: (vh: number) => void): SheetResize {
  const cb = useRef({ onClose, onResize });
  cb.current = { onClose, onResize };
  const moved = useRef(false);
  // s: próbki ruchu [czas, y] z ostatnich ~100 ms – z nich prędkość w chwili puszczenia
  const g = useRef<{ y0: number; h0: number; h: number; s: [number, number][]; el: HTMLElement | null; stop: boolean }>({
    y0: 0, h0: 0, h: 0, s: [], el: null, stop: false,
  });
  const EASE = "cubic-bezier(.2,.8,.2,1)";
  const begin = (el: HTMLElement, y: number) => {
    const h0 = el.getBoundingClientRect().height;
    g.current = { y0: y, h0, h: h0, s: [[performance.now(), y]], el, stop: false };
    moved.current = false;
    el.style.transition = "none";
    el.classList.add("ui-sheet-sized");
    el.style.setProperty("--sheet-h", `${h0}px`);
  };
  const move = (y: number) => {
    const s = g.current;
    if (!s.el) return;
    const now = performance.now();
    s.s.push([now, y]);
    while (s.s.length > 2 && now - s.s[0][0] > 100) s.s.shift();
    const dy = y - s.y0;
    if (Math.abs(dy) > 6) moved.current = true;
    const { min, max } = sheetStops();
    // arkusz idzie za palcem; nad maksimum i pod minimum – opór
    let h = s.h0 - dy;
    let shift = 0;
    if (h > max) h = max + (h - max) * 0.2;
    if (h < min) {
      shift = (min - h) * 0.5; // pod minimum arkusz zjeżdża wolniej niż palec – widać, że to już „zamykanie”
      h = min;
      if (!s.stop) {
        s.stop = true;
        navigator.vibrate?.(8); // Android: krótkie „stuknięcie” na granicy
      }
    } else s.stop = false;
    s.h = h - shift;
    s.el.style.setProperty("--sheet-h", `${h}px`);
    s.el.style.transform = shift ? `translateY(${shift}px)` : "";
  };
  const end = () => {
    const s = g.current;
    const el = s.el;
    if (!el) return;
    s.el = null;
    if (!moved.current) {
      el.style.transition = "";
      el.style.transform = "";
      return;
    }
    // prędkość (px/ms, dodatnia = w dół) z ostatnich ~100 ms; palec zatrzymany przed puszczeniem = brak prędkości
    const first = s.s[0];
    const last = s.s[s.s.length - 1];
    const v = performance.now() - last[0] > 80 || last[0] <= first[0] ? 0 : (last[1] - first[1]) / (last[0] - first[0]);
    const { vh, stops, max } = sheetStops();
    if (v >= SHEET_FLICK) {
      el.style.transition = `transform 200ms ${EASE}`;
      el.style.transform = "translateY(100%)";
      window.setTimeout(() => {
        cb.current.onClose();
        el.style.transform = "";
        el.style.transition = "";
      }, 190);
      return;
    }
    let target: number;
    if (v <= -SHEET_FLICK) target = max;
    else {
      // jak w iOS: wysokość „rzucona” w kierunku ruchu (ok. 150 ms dalej), potem najbliższa z trzech
      const projected = s.h - v * 150;
      target = stops.reduce((a, b) => (Math.abs(b - projected) < Math.abs(a - projected) ? b : a));
    }
    const pct = Math.round((target / vh) * 10) / 10;
    el.style.transition = `height 260ms ${EASE}, transform 260ms ${EASE}`;
    el.style.transform = "";
    el.style.setProperty("--sheet-h", `${pct}dvh`);
    cb.current.onResize(pct);
  };

  // uchwyt: zdarzenia wskaźnika z przechwyceniem (touch-action: none w CSS)
  const pid = useRef<number | null>(null);
  const handle = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const el = e.currentTarget.closest<HTMLElement>(".mantine-Drawer-content");
      if (!el) return;
      pid.current = e.pointerId;
      begin(el, e.clientY);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* starsze przeglądarki – działa bez przechwycenia */
      }
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (pid.current === e.pointerId) move(e.clientY);
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      if (pid.current !== e.pointerId) return;
      pid.current = null;
      end();
    },
    onPointerCancel: (e: PointerEvent<HTMLElement>) => {
      if (pid.current !== e.pointerId) return;
      pid.current = null;
      end();
    },
  };

  // treść: przejmujemy gest tylko wtedy, gdy przewijanie i tak nie miałoby dokąd iść
  const body = useRef<{ node: HTMLElement | null; off: (() => void) | null }>({ node: null, off: null });
  const bodyRef = useCallback((node: HTMLElement | null) => {
    body.current.off?.();
    body.current = { node, off: null };
    if (!node) return;
    let y0 = 0;
    let own: boolean | null = null;
    const start = (e: globalThis.TouchEvent) => {
      if (e.touches.length !== 1) return;
      y0 = e.touches[0].clientY;
      own = null;
    };
    const mv = (e: globalThis.TouchEvent) => {
      if (e.touches.length !== 1 || own === false) return;
      const y = e.touches[0].clientY;
      if (own === null) {
        const dy = y - y0;
        if (Math.abs(dy) < 6) return;
        const el = node.closest<HTMLElement>(".mantine-Drawer-content");
        if (!el || !e.cancelable) {
          own = false;
          return;
        }
        const { max } = sheetStops();
        const atTop = node.scrollTop <= 0;
        const h = el.getBoundingClientRect().height;
        own = (dy > 0 && atTop) || (dy < 0 && h < max - 1);
        if (!own) return;
        begin(el, y0);
      }
      e.preventDefault();
      move(y);
    };
    const up = () => {
      if (own) end();
      own = null;
    };
    node.addEventListener("touchstart", start, { passive: true });
    node.addEventListener("touchmove", mv, { passive: false });
    node.addEventListener("touchend", up);
    node.addEventListener("touchcancel", up);
    body.current.off = () => {
      node.removeEventListener("touchstart", start);
      node.removeEventListener("touchmove", mv);
      node.removeEventListener("touchend", up);
      node.removeEventListener("touchcancel", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // klawiatura: strzałki przechodzą do sąsiedniej wysokości
  const step = (dir: 1 | -1, from: HTMLElement) => {
    const el = from.closest<HTMLElement>(".mantine-Drawer-content");
    const { vh, stops } = sheetStops();
    const now = el ? el.getBoundingClientRect().height : stops[1];
    const next = dir > 0 ? (stops.find((p) => p > now + 4) ?? stops[stops.length - 1]) : ([...stops].reverse().find((p) => p < now - 4) ?? stops[0]);
    if (el) el.style.transition = `height 260ms ${EASE}`;
    cb.current.onResize(Math.round((next / vh) * 10) / 10);
  };
  return { handle, bodyRef, moved, step };
}

/** Uchwyt i nagłówek arkusza: przeciągnij w dół albo stuknij uchwyt, żeby zamknąć.
 *  Z `sheet` (useSheetResize): wysokości jak w iOS – powoli do najbliższej z trzech, machnięcie w dół zamyka,
 *  w górę – maksimum; strzałki ↑↓ na uchwycie przechodzą do sąsiedniej wysokości. */
export function SheetHandle({ onClose, sheet, children }: { onClose: () => void; sheet?: SheetResize; children?: ReactNode }) {
  const own = useRef(false);
  const close = useDragToClose(onClose, own);
  const moved = sheet ? sheet.moved : own;
  const ref = useRef<HTMLDivElement>(null);
  const g = useRef(close);
  g.current = close;
  // zwykły arkusz: pociągnięcie w dół w dowolnym miejscu treści (gdy treść jest na górze) też go zamyka
  useEffect(() => {
    if (sheet) return;
    const root = ref.current?.closest<HTMLElement>(".mantine-Drawer-content, .mantine-Menu-dropdown");
    if (!root) return;
    return attachSheetBodyGesture(root, ".ui-sheet-drag", (dy, sc) => dy > 0 && (!sc || sc.scrollTop <= 0), {
      begin: (el, y) => g.current.begin(el, y),
      move: (y) => g.current.move(y),
      end: () => g.current.end(),
    });
  }, [sheet]);
  return (
    <div ref={ref} className="ui-sheet-drag" data-resizable={sheet ? "" : undefined} {...(sheet ? sheet.handle : close.handle)}>
      {/* stuknięcie zamyka; przeciągnięcie: bez `sheet` krótkie – arkusz wraca, z `sheet` – zmienia wysokość */}
      <button
        type="button"
        className="ui-sheet-grip"
        aria-label={sheet ? "Zamknij (przeciągnij, aby zmienić wysokość)" : "Zamknij"}
        onClick={() => !moved.current && onClose()}
        onKeyDown={
          sheet
            ? (e: KeyboardEvent<HTMLButtonElement>) => {
                if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                  e.preventDefault();
                  sheet.step(e.key === "ArrowUp" ? 1 : -1, e.currentTarget);
                }
              }
            : undefined
        }
      />
      {children}
    </div>
  );
}

/* ——— arkusz akcji od dołu, każda akcja z podpisem ——— */
export interface SheetAction {
  label: string;
  description?: string;
  icon?: ReactNode;
  onClick: () => void;
  danger?: boolean;
  warn?: boolean;
  disabled?: boolean;
  /** panel zostaje otwarty (np. wybór pliku – zamyka go dopiero wybrany plik) */
  keepOpen?: boolean;
}
export function ActionSheet({
  opened,
  onClose,
  title,
  subtitle,
  actions,
}: {
  opened: boolean;
  onClose: () => void;
  title: string;
  subtitle?: ReactNode;
  actions: SheetAction[];
}) {
  const t = useT();
  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      position="bottom"
      size="auto"
      radius="lg"
      withCloseButton={false}
      classNames={{ content: "ui-sheet" }}
      aria-label={title}
    >
      <SheetHandle onClose={onClose}>
        <div className="ui-sheet-head">
          <div className="ui-sheet-title">{title}</div>
          {subtitle && <div className="ui-row-desc">{subtitle}</div>}
        </div>
      </SheetHandle>
      {actions.map((a) => (
        <UnstyledButton
          key={a.label}
          className="ui-sheet-action"
          data-danger={a.danger || undefined}
          data-warn={a.warn || undefined}
          disabled={a.disabled}
          onClick={() => {
            if (!a.keepOpen) onClose();
            a.onClick();
          }}
        >
          {a.icon && <span className="ui-sheet-icon">{a.icon}</span>}
          <span className="ui-row-text">
            <span className="ui-row-title">{a.label}</span>
            {a.description && <span className="ui-row-desc">{a.description}</span>}
          </span>
        </UnstyledButton>
      ))}
      <UnstyledButton className="ui-sheet-close" onClick={onClose}>
        {t("Zamknij")}
      </UnstyledButton>
    </Drawer>
  );
}

/* ——— akcje nieodwracalne ——— */
export function DangerZone({ title = "Działania wymagające ostrożności", children }: { title?: string; children: ReactNode }) {
  return (
    <section className="ui-danger">
      <h2 className="ui-danger-title">{title}</h2>
      {children}
    </section>
  );
}
export function DangerAction({ label, description, onClick, loading }: { label: string; description: string; onClick: () => void; loading?: boolean }) {
  return (
    <UnstyledButton className="ui-danger-action" onClick={onClick} disabled={loading}>
      <span className="ui-row-title">{loading ? `${label}…` : label}</span>
      <span className="ui-row-desc">{description}</span>
    </UnstyledButton>
  );
}

/* ——— stan z ikoną i słowem (nigdy sam kolor) ——— */
type Tone = "ok" | "warn" | "error" | "neutral" | "wait";
const TONE_ICON: Record<Tone, typeof IconCheck> = { ok: IconCheck, warn: IconAlertTriangle, error: IconX, neutral: IconArchive, wait: IconClock };
export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  const Icon = TONE_ICON[tone];
  return (
    <span className="ui-status" data-tone={tone}>
      <Icon size={12} stroke={3} aria-hidden />
      <span className="ui-cap">{children}</span>
    </span>
  );
}

/** Pierwsza litera wielka (etykiety z serwera bywają pisane małą literą). */
export const cap = (s: string | null | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");

/* ——— nagłówek strony (komputer): tytuł z licznikiem po lewej, akcje po prawej, opis pod spodem.
   Ten sam układ na każdej stronie – wzorem jest lista Pracownicy. ——— */
/**
 * Wiersz, który może się zawinąć (np. tytuł + akcje): po zawinięciu dostaje data-wrapped – wtedy zawinięta część
 * rozciąga się na całą szerokość (zasada „zawinięty nagłówek na całą szerokość”, jak filtry na liście Pracownicy).
 * Sprawdzane przy zmianie szerokości i przy każdym renderze (np. gdy pojawi się nowy przycisk).
 */
export function useWrapFlag<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const check = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.removeAttribute("data-wrapped");
    const kids = [...el.children].filter((k) => (k as HTMLElement).offsetParent !== null) as HTMLElement[];
    if (kids.length < 2) return;
    const first = kids[0].getBoundingClientRect();
    const last = kids[kids.length - 1].getBoundingClientRect();
    el.toggleAttribute("data-wrapped", last.top >= first.bottom - 1);
  }, []);
  useLayoutEffect(() => check());
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let w = -1;
    const ro = new ResizeObserver(([e]) => {
      if (Math.abs(e.contentRect.width - w) < 1) return;
      w = e.contentRect.width;
      check();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [check]);
  return ref;
}
export function WrapRow({ className, children }: { className: string; children: ReactNode }) {
  const ref = useWrapFlag<HTMLDivElement>();
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

export function PageTitle({ title, meta, description, actions }: { title: ReactNode; meta?: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  const head = useWrapFlag<HTMLDivElement>();
  return (
    <div className="ui-page-title">
      <div className="ui-inbox-head" ref={head}>
        <Group gap={12} align="baseline">
          <Title order={1}>{title}</Title>
          {meta && (
            <Text c="dimmed" role="status" aria-live="polite">
              {/* każdy fragment („Wersja 0.1.0 · Migracja 0047”) od wielkiej litery – jak na telefonie */}
              {typeof meta === "string" ? meta.split(" · ").map(cap).join(" · ") : meta}
            </Text>
          )}
          {/* po zawinięciu nagłówka „?” przechodzi do linii tytułu (akcje zajmują wtedy całą szerokość pod spodem) */}
          <span className="ui-desktop-only ui-page-help-top">
            <PageHelpButton square />
          </span>
        </Group>
        {/* „?” – instruktaż tego ekranu: na końcu akcji, kwadratowy jak „⋯” (komputer; na telefonie jest w górnym pasku) */}
        <Group gap={8}>
          {actions}
          <span className="ui-desktop-only ui-page-help-wrap">
            <PageHelpButton square />
          </span>
        </Group>
      </div>
      {description && (
        <Text c="dimmed" size="sm" className="ui-page-desc">
          {description}
        </Text>
      )}
    </div>
  );
}

/** Ekran w trakcie ładowania: nagłówek od razu, pod nim szkielet – strona nie „wyskakuje” po załadowaniu. */
export function PageLoading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--s-4)" }}>
      <PageTitle title={title} />
      {children ?? <RowsSkeleton rows={4} />}
    </div>
  );
}

/* ——— nagłówek ekranu listy (telefon): duży tytuł, opis, jedna akcja obok ——— */
export function PageHead({
  title,
  subtitle,
  action,
  extra,
}: {
  title: string;
  subtitle?: ReactNode;
  action?: { label: string; icon: ReactNode; onClick?: () => void; to?: string; variant?: "primary" | "outline"; showLabel?: boolean };
  extra?: { label: string; icon: ReactNode; onClick: () => void };
}) {
  const cls = action?.variant === "outline" ? "ui-head-action ui-head-action-outline" : "ui-head-action";
  return (
    <div className="ui-head">
      <div className="ui-head-text">
        <h1 className="ui-head-title">{title}</h1>
        {subtitle && <span className="ui-head-sub">{subtitle}</span>}
      </div>
      <div style={{ display: "flex", gap: 8, flex: "none" }}>
      {extra && (
        <UnstyledButton className="ui-head-action ui-head-action-outline" aria-label={extra.label} onClick={extra.onClick}>
          {extra.icon}
        </UnstyledButton>
      )}
      {action &&
        (action.to ? (
          <Link to={action.to} className={cls} aria-label={action.label}>
            {action.icon}
          </Link>
        ) : (
          <UnstyledButton className={cls} data-text={action.showLabel || undefined} aria-label={action.showLabel ? undefined : action.label} onClick={action.onClick}>
            {action.icon}
            {action.showLabel && action.label}
          </UnstyledButton>
        ))}
      </div>
    </div>
  );
}

/* ——— pigułki filtrów przewijane w bok ——— */
export interface Chip {
  label: string;
  active?: boolean;
  warn?: boolean;
  count?: number;
  onClick: () => void;
  menu?: boolean;
  icon?: ReactNode;
}
export function Chips({ items }: { items: Chip[] }) {
  return (
    <div className="ui-chips" data-no-swipe>
      {items.map((c) => (
        <UnstyledButton key={c.label} className="ui-chip" data-active={c.active || undefined} data-warn={c.warn || undefined} aria-pressed={!!c.active} onClick={c.onClick}>
          {c.icon}
          {c.label}
          {c.count !== undefined && <span className="ui-chip-count">{c.count}</span>}
          {c.menu && <IconChevronDown size={13} stroke={2.6} aria-hidden />}
        </UnstyledButton>
      ))}
    </div>
  );
}

/* ——— przełącznik 2–3 widoków (pełna szerokość) ——— */
export function Segments({ value, onChange, items, swipe }: { value: string; onChange: (v: string) => void; items: { value: string; label: string }[]; swipe?: boolean }) {
  // przesunięcie palcem w bok na ekranie przełącza na sąsiednią zakładkę
  const cur = useRef({ value, items, onChange });
  cur.current = { value, items, onChange };
  useEffect(() => {
    if (!swipe) return;
    const st = { x: 0, y: 0, skip: false, t: null as EventTarget | null };
    const start = (e: globalThis.TouchEvent) => {
      const t = e.target as HTMLElement;
      st.t = e.target;
      st.skip = typeof t?.closest === "function" && !!t.closest("input, textarea, select, [data-no-swipe], .mantine-Drawer-root, .mantine-Modal-root, .mantine-ScrollArea-root, .mantine-TableScrollContainer-scrollContainer, .ui-chat, nav, .tabbar");
      st.x = e.touches[0].clientX;
      st.y = e.touches[0].clientY;
    };
    const end = (e: globalThis.TouchEvent) => {
      if (st.skip) return;
      const dx = e.changedTouches[0].clientX - st.x;
      const dy = e.changedTouches[0].clientY - st.y;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (rowOwnsSwipe(st.t, dx)) return;
      const { value: v, items: its, onChange: go } = cur.current;
      const i = its.findIndex((x) => x.value === v) + (dx < 0 ? 1 : -1);
      if (i < 0 || i >= its.length) return;
      document.body.dataset.slide = dx < 0 ? "l" : "r";
      window.setTimeout(() => delete document.body.dataset.slide, 260);
      go(its[i].value);
    };
    window.addEventListener("touchstart", start, { passive: true });
    window.addEventListener("touchend", end, { passive: true });
    return () => {
      window.removeEventListener("touchstart", start);
      window.removeEventListener("touchend", end);
    };
  }, [swipe]);
  // klawiatura: strzałki przełączają zakładki, Tab wchodzi tylko na wybraną (wzorzec ARIA „tabs”)
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = items.findIndex((x) => x.value === value);
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const n = (next + items.length) % items.length;
    onChange(items[n].value);
    (e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[n])?.focus();
  };
  // kolumny nie węższe niż najdłuższe słowo (słowa się nie łamią) – wskaźnik mierzy faktyczną pozycję zakładki
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const place = () => {
      // bardzo wąski ekran: całe słowa się nie mieszczą – równe kolumny i dzielenie wyrazów z dywizem
      delete el.dataset.tight;
      const over = () => el.scrollWidth > el.clientWidth + 1;
      if (over()) el.dataset.tight = "1"; // mniejszy stopień tekstu (opis 13 px), całe słowa
      if (over()) el.dataset.tight = "2"; // ostatnia deska: równe kolumny i łamanie
      const a = el.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (!a) return;
      el.style.setProperty("--x", `${a.offsetLeft}px`);
      el.style.setProperty("--w", `${a.offsetWidth}px`);
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, items.length]);
  return (
    <div
      ref={box}
      className="ui-seg"
      role="tablist"
      onKeyDown={onKey}
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(min-content, 1fr))` }}
    >
      {/* wskaźnik wybranej zakładki przesuwa się z lekkim odbiciem */}
      <span className="ui-seg-ind" aria-hidden />
      {items.map((i) => (
        <UnstyledButton
          key={i.value}
          role="tab"
          aria-selected={i.value === value}
          tabIndex={i.value === value ? 0 : -1}
          className="ui-seg-item"
          data-active={i.value === value || undefined}
          onClick={() => onChange(i.value)}
        >
          {i.label}
        </UnstyledButton>
      ))}
    </div>
  );
}

/* ——— nagłówek grupy w liście (np. „Po terminie · 3”) ——— */
export function GroupLabel({ children, warn }: { children: ReactNode; warn?: boolean }) {
  return (
    <h2 className="ui-section-title" data-warn={warn || undefined} style={{ display: "flex", alignItems: "center", gap: 8, margin: "8px 0 0" }}>
      {warn && <IconAlertTriangle size={14} stroke={2.6} aria-hidden />}
      {children}
    </h2>
  );
}

/* ——— wybór z listy w arkuszu od dołu (jeden lub kilka) ——— */
export function PickSheet({
  opened,
  onClose,
  title,
  options,
  value,
  onChange,
  multiple,
  clearLabel,
}: {
  opened: boolean;
  onClose: () => void;
  title: string;
  options: { value: string; label: string }[];
  value: string[];
  onChange: (v: string[]) => void;
  multiple?: boolean;
  clearLabel?: string;
}) {
  return (
    <Drawer opened={opened} onClose={onClose} position="bottom" size="auto" radius="lg" withCloseButton={false} classNames={{ content: "ui-sheet" }} aria-label={title}>
      <SheetHandle onClose={onClose}>
        <div className="ui-sheet-head">
          <div className="ui-sheet-title">{title}</div>
        </div>
      </SheetHandle>
      <div style={{ overflowY: "auto", maxHeight: "60dvh" }}>
        {clearLabel && (
          <UnstyledButton
            className="ui-sheet-action"
            onClick={() => {
              onChange([]);
              onClose();
            }}
          >
            <span className="ui-row-text">
              <span className="ui-row-title">{clearLabel}</span>
            </span>
            {value.length === 0 && <IconCheck size={20} className="ui-sheet-icon" aria-hidden />}
          </UnstyledButton>
        )}
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <UnstyledButton
              key={o.value}
              className="ui-sheet-action"
              aria-pressed={on}
              onClick={() => {
                if (multiple) onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value]);
                else {
                  onChange([o.value]);
                  onClose();
                }
              }}
            >
              <span className="ui-row-text">
                <span className="ui-row-title">{o.label}</span>
              </span>
              {on && <IconCheck size={20} className="ui-sheet-icon" aria-hidden />}
            </UnstyledButton>
          );
        })}
      </div>
      {multiple && (
        <UnstyledButton className="ui-sheet-close" onClick={onClose}>
          Gotowe
        </UnstyledButton>
      )}
    </Drawer>
  );
}

/* Wysokość dolnego menu (razem z paskiem iPhone'a) jako --apt-nav-h – formularze na telefonie kończą się tuż nad menu. */
export function useNavHeightVar(dep?: unknown) {
  useLayoutEffect(() => {
    const nav = document.querySelector<HTMLElement>(".mantine-AppShell-footer");
    if (!nav) return;
    const set = () => document.documentElement.style.setProperty("--apt-nav-h", `${nav.getBoundingClientRect().height}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [dep]);
}

/* ——— panel filtrów od dołu: „Filtry”, pola, Wyczyść + Pokaż N (wzorzec listy pracowników) ——— */
export function FilterSheet({
  opened,
  onClose,
  onClear,
  showLabel = "Pokaż",
  title = "Filtry",
  children,
}: {
  opened: boolean;
  onClose: () => void;
  onClear: () => void;
  showLabel?: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <Drawer opened={opened} onClose={onClose} position="bottom" size="auto" radius="lg" withCloseButton={false} classNames={{ content: "ui-sheet" }} aria-label={title}>
      <SheetHandle onClose={onClose}>
        <div className="ui-sheet-head">
          <div className="ui-sheet-title">{title}</div>
        </div>
      </SheetHandle>
      <div className="ui-filter-fields">{children}</div>
      <div className="ui-filter-foot">
        <Button size="lg" variant="default" radius="md" style={{ flex: 1 }} onClick={onClear}>
          Wyczyść
        </Button>
        <Button size="lg" radius="md" style={{ flex: 2 }} onClick={onClose}>
          {showLabel}
        </Button>
      </div>
    </Drawer>
  );
}

/* ——— przyciski stron listy: wcześniejsze / następne ——— */
export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="ui-pager-btns">
      <Button variant="default" size="md" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Poprzednie
      </Button>
      <span className="ui-row-desc">
        {page} z {pages}
      </span>
      <Button variant="default" size="md" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Następne
      </Button>
    </div>
  );
}

/*
 * Formularz na pełnym ekranie (telefon): tytuł i podtytuł w górnym pasku (strzałka = Anuluj), treść przewijana,
 * pasek akcji tuż nad dolnym menu – Anuluj po lewej, główny przycisk po prawej. Po zamknięciu pasek górny wraca
 * do stanu sprzed otwarcia formularza.
 */
/**
 * Wyjście z formularza z wpisanymi danymi pyta „Odrzucić zmiany?” (strzałka, „Anuluj”, zamknięcie okna);
 * zamknięcie karty lub odświeżenie strony – ostrzeżenie przeglądarki.
 */
export function useLeaveGuard(dirty: boolean | undefined) {
  const confirm = useConfirm();
  const t = useT();
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  return (fn: () => void) => () => {
    if (!dirty) return fn();
    void confirm({ title: t("Odrzucić zmiany?"), message: t("Wpisane dane nie zostaną zapisane."), confirmLabel: t("Odrzuć"), cancelLabel: t("Wróć do edycji"), danger: true }).then((ok) => ok && fn());
  };
}

export function FormScreen({
  title,
  subtitle,
  onClose,
  children,
  primary,
  cancel = "Anuluj",
  onCancel,
  dirty,
  bar,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** lewy przycisk i strzałka w pasku (np. cofnięcie kroku); domyślnie onClose */
  onCancel?: () => void;
  children: ReactNode;
  primary: { label: string; onClick?: () => void; disabled?: boolean; loading?: boolean; color?: string; formId?: string };
  /** etykieta przycisku po lewej; false = bez niego (np. ekran „Gotowe”) */
  cancel?: string | false;
  /** są wpisane, niezapisane dane – wyjście pyta o potwierdzenie; bez podania: od pierwszego wpisania czegokolwiek */
  dirty?: boolean;
  /** zwarty pasek „Niezapisane zmiany · Zapisz” (edytory) zamiast „Anuluj / główny”; null = bez paska */
  bar?: ReactNode | null;
}) {
  const { header, set } = useContext(HeaderCtx);
  const prev = useRef(header);
  // bez jawnego `dirty`: formularz jest „brudny” od pierwszego wpisania czegokolwiek (zdarzenie input)
  const [typed, setTyped] = useState(false);
  // ekran „Gotowe” (bez przycisku Anuluj) niczego już nie traci
  const guard = useLeaveGuard(dirty ?? (cancel !== false && typed));
  const leave = guard(onCancel ?? onClose);
  const cb = useRef(leave);
  cb.current = leave;
  useNavHeightVar();
  useEffect(() => {
    set({ title, subtitle, onBack: () => cb.current() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, subtitle]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => set(prev.current), []);
  return createPortal(
    <div className="ui-inpage" role="dialog" aria-label={title} onInput={() => setTyped(true)}>
      <div className="ui-chat-body ui-form-body">{children}</div>
      {bar !== undefined ? (
        bar && <div className="ui-savebar-ph">{bar}</div>
      ) : (
      <div className="ui-chat-compose">
        {cancel !== false && (
          <Button size="lg" radius="md" variant="default" onClick={leave} style={{ flex: "none", minWidth: 110 }}>
            {cancel}
          </Button>
        )}
        <Button size="lg" radius="md" fullWidth color={primary.color} disabled={primary.disabled} loading={primary.loading} onClick={primary.onClick} {...(primary.formId ? { type: "submit" as const, form: primary.formId } : {})}>
          {primary.label}
        </Button>
      </div>
      )}
    </div>,
    document.body,
  );
}

/**
 * Ekran podglądu na telefonie (dokument, załącznik): tytuł i strzałka „Wróć” w górnym pasku aplikacji
 * (pod paskiem stanu iPhone'a), treść przewijana, opcjonalny pasek akcji nad dolnym menu.
 */
export function ViewScreen({
  title,
  subtitle,
  onClose,
  children,
  bar,
  label,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  bar?: ReactNode;
  label?: string;
}) {
  const { header, set } = useContext(HeaderCtx);
  const prev = useRef(header);
  const cb = useRef(onClose);
  cb.current = onClose;
  useNavHeightVar();
  useEffect(() => {
    set({ title, subtitle, onBack: () => cb.current(), close: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, subtitle]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => set(prev.current), []);
  return createPortal(
    <div className="ui-inpage ui-view" role="dialog" aria-label={label ?? title}>
      <div className="ui-chat-body">{children}</div>
      {bar && <div className="ui-chat-compose">{bar}</div>}
    </div>,
    document.body,
  );
}

/**
 * Formularz w oknie: na komputerze okno na środku z przyciskami Anuluj / główny, na telefonie formularz na pełnym
 * ekranie (FormScreen) – tytuł w górnym pasku, pasek akcji nad dolnym menu. Treść (pola) jest ta sama.
 */
export function FormDialog({
  opened,
  onClose,
  title,
  subtitle,
  primary,
  size,
  children,
  cancel = "Anuluj",
  onCancel,
  dirty,
}: {
  opened: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  primary: { label: string; onClick?: () => void; disabled?: boolean; loading?: boolean; color?: string; formId?: string };
  size?: string;
  children: ReactNode;
  cancel?: string | false;
  onCancel?: () => void;
  /** są wpisane, niezapisane dane – zamknięcie pyta o potwierdzenie; bez podania: od pierwszego wpisania czegokolwiek */
  dirty?: boolean;
}) {
  const mobile = useIsPhone();
  const [typed, setTyped] = useState(false);
  useEffect(() => {
    if (!opened) setTyped(false);
  }, [opened]);
  const guard = useLeaveGuard(!mobile && opened && (dirty ?? (cancel !== false && typed)));
  if (mobile)
    return opened ? (
      <FormScreen title={title} subtitle={subtitle} onClose={onClose} primary={primary} cancel={cancel} onCancel={onCancel} dirty={dirty}>
        {children}
      </FormScreen>
    ) : null;
  return (
    <Modal
      opened={opened}
      onClose={guard(onClose)}
      size={size}
      classNames={{ title: "ui-modal-title" }}
      title={
        <>
          {title}
          {subtitle && <span className="ui-modal-sub">{subtitle}</span>}
        </>
      }
    >
      <div onInput={() => setTyped(true)}>{children}</div>
      {/* przyciski zawsze widoczne – także przy długim formularzu */}
      <Group justify="flex-end" className="ui-modal-foot">
        {cancel !== false && (
          <Button variant="default" onClick={guard(onCancel ?? onClose)}>
            {cancel}
          </Button>
        )}
        <Button color={primary.color} onClick={primary.onClick} loading={primary.loading} disabled={primary.disabled} {...(primary.formId ? { type: "submit" as const, form: primary.formId } : {})}>
          {primary.label}
        </Button>
      </Group>
    </Modal>
  );
}

/**
 * Przesunięcie palcem w bok w dowolnym miejscu ekranu (jak przy zakładkach Segments swipe) – np. przełącznik
 * dwóch opcji w formularzu. Pomija pola tekstowe, panele i elementy przewijane w bok.
 */
export function useSwipeAnywhere(enabled: boolean, onLeft: () => void, onRight: () => void) {
  const cb = useRef({ onLeft, onRight });
  cb.current = { onLeft, onRight };
  useEffect(() => {
    if (!enabled) return;
    const st = { x: 0, y: 0, skip: false, t: null as EventTarget | null };
    const start = (e: globalThis.TouchEvent) => {
      const t = e.target as HTMLElement;
      st.t = e.target;
      st.skip = atBackEdge(e.touches[0].clientX) || (typeof t?.closest === "function" && !!t.closest("input:not([type=file]), textarea, select, [data-no-swipe], .mantine-Drawer-root, .mantine-Modal-root, .mantine-ScrollArea-root, .tabbar, nav"));
      st.x = e.touches[0].clientX;
      st.y = e.touches[0].clientY;
    };
    const end = (e: globalThis.TouchEvent) => {
      if (st.skip) return;
      const dx = e.changedTouches[0].clientX - st.x;
      const dy = e.changedTouches[0].clientY - st.y;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (rowOwnsSwipe(st.t, dx)) return;
      if (dx < 0) cb.current.onLeft();
      else cb.current.onRight();
    };
    window.addEventListener("touchstart", start, { passive: true });
    window.addEventListener("touchend", end, { passive: true });
    return () => {
      window.removeEventListener("touchstart", start);
      window.removeEventListener("touchend", end);
    };
  }, [enabled]);
}

/**
 * Nagłówek sekcji na komputerze (wzorzec „szczegóły”): tytuł 18/24 bez ikony, opcjonalny stan obok,
 * akcja jako tekstowy link po prawej.
 */
export function SectionHead({
  title,
  extra,
  action,
}: {
  title: ReactNode;
  extra?: ReactNode;
  action?: { label: string; onClick: () => void; loading?: boolean; id?: string; disabled?: boolean };
}) {
  return (
    <div className="ui-dsec-head">
      <Group gap="sm" align="baseline" wrap="wrap" style={{ minWidth: 0 }}>
        <Title order={2} className="ui-dsec-title">
          {title}
        </Title>
        {extra}
      </Group>
      {action && (
        <Anchor component="button" type="button" id={action.id} fw={600} size="sm" onClick={action.onClick} disabled={action.disabled || action.loading} style={{ flex: "none" }}>
          {action.label}
        </Anchor>
      )}
    </div>
  );
}

/**
 * Menu „⋯” wiersza listy na komputerze (wzorzec karty): zwykłe akcje, kreska, na końcu czerwone „Usuń …”
 * (zawsze z potwierdzeniem po stronie wywołującego). Ten sam klocek dla dokumentów, badań, szkoleń…
 */
export function RowMenu({
  label,
  items,
  danger,
}: {
  label: string;
  items: { label: string; icon?: ReactNode; onClick: () => void; hidden?: boolean }[];
  danger?: { label: string; icon?: ReactNode; onClick: () => void };
}) {
  const shown = items.filter((i) => !i.hidden);
  if (!shown.length && !danger) return null;
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon variant="default" size={30} className="ui-rowmenu" aria-label={`Więcej: ${label}`} style={{ flex: "none" }}>
          <IconDots size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {shown.map((i) => (
          <Menu.Item key={i.label} leftSection={i.icon} onClick={i.onClick}>
            {i.label}
          </Menu.Item>
        ))}
        {danger && (
          <>
            {shown.length > 0 && <Menu.Divider />}
            <Menu.Item color="red" leftSection={danger.icon} onClick={danger.onClick}>
              {danger.label}
            </Menu.Item>
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}

/** Kolor z dawnych map stanu (Mantine) → ton znacznika z palety APT (StatusBadge). */
export function badgeTone(color: string | undefined): Tone {
  return ({ teal: "ok", green: "ok", orange: "warn", yellow: "warn", red: "error", blue: "wait" } as Record<string, Tone>)[color ?? ""] ?? "neutral";
}
