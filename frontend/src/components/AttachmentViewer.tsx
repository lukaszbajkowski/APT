import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { ActionIcon, Button, Skeleton, Tabs, Text, Tooltip, UnstyledButton } from "@mantine/core";
import { Modal } from "./AptDrawer";
import { IconChevronLeft, IconChevronRight, IconCopy, IconDownload, IconX, IconZoomIn, IconZoomOut } from "@tabler/icons-react";

import { notifications } from "@mantine/notifications";

import { api, withAcct } from "../api";
import { useT } from "../lib/i18n";
import { useIsPhone } from "../lib/device";
import { loadPage, usePageSrc } from "../lib/pageCache";
import { ErrorState } from "./States";
import { reducedMotion } from "../lib/motion";

/** Co pokazać w podglądzie załącznika. */
// te same zapytania w podglądzie i we wczytywaniu z wyprzedzeniem – otwarcie bierze gotowe dane z pamięci
const KEEP = 10 * 60_000;
export const infoQuery = (url: string) => ({
  queryKey: ["att-info", url],
  queryFn: () => api<{ pages: number; title: string }>(url),
  staleTime: KEEP,
  gcTime: KEEP,
});
const textQuery = (url: string) => ({
  queryKey: ["att-text", url],
  queryFn: () => api<{ text: string; truncated: boolean }>(url),
  staleTime: KEEP,
  gcTime: KEEP,
});
const tableQuery = (url: string) => ({
  queryKey: ["att-table", url],
  queryFn: () => api<{ sheets: { name: string; rows: string[][]; more: boolean }[] }>(url),
  staleTime: KEEP,
  gcTime: KEEP,
});

const warmed = new Set<string>();
/** Obraz do pamięci przeglądarki (serwer pozwala go zapamiętać) – potem <img> pokazuje go od razu. */
function warmImage(url: string) {
  const u = withAcct(`/api${url}`);
  if (warmed.has(u)) return;
  warmed.add(u);
  const im = new Image();
  im.decoding = "async";
  im.src = u;
}

/** Wczytanie podglądu z wyprzedzeniem: liczba stron i pierwsza strona (albo tekst / tabela). Błędy – po cichu, podgląd spróbuje sam. */
export function prefetchAttachment(qc: QueryClient, mode: AttachmentMode) {
  if (mode.kind === "text") return void qc.prefetchQuery(textQuery(mode.url));
  if (mode.kind === "table") return void qc.prefetchQuery(tableQuery(mode.url));
  if (mode.pages !== undefined) return warmImage(mode.pageUrl(0));
  qc.fetchQuery(infoQuery(mode.infoUrl)).then(
    (d) => {
      if (d.pages < 1) return;
      if (mode.keep) loadPage(`/api${mode.pageUrl(0)}`).catch(() => undefined);
      else warmImage(mode.pageUrl(0));
    },
    () => undefined,
  );
}

export type AttachmentMode =
  | {
      kind: "pages";
      infoUrl: string;
      pageUrl: (i: number) => string;
      slides?: boolean;
      /** zdjęcie – bez szkieletu strony (przylatuje z miniatury) */
      image?: boolean;
      /** liczba stron znana z góry (zdjęcie = 1) – bez pytania serwera */
      pages?: number;
      /** strony ze znakiem wodnym (serwer zabrania zapamiętania) – z wyprzedzeniem do pamięci aplikacji */
      keep?: boolean;
    }
  | { kind: "text"; url: string }
  | { kind: "table"; url: string };

/**
 * Podgląd załącznika (Wiadomości, Komunikaty) na cały ekran – jeden pasek dla wszystkich typów:
 * komputer – nazwa i opis po lewej, przybliżanie na środku, „Pobierz” i „✕” po prawej, strzałki po bokach;
 * telefon – „✕” | nazwa i „2 z 5” | pobieranie, kropki na dole, przybliżanie dwoma palcami.
 * Kliknięcie w tło zamyka, Esc zamyka, ← / → i przesunięcie palcem zmieniają zdjęcie lub slajd.
 */
// miniatura zdjęcia, w którą właśnie stuknięto – z niej „przylatuje” zdjęcie w podglądzie (jak w iPhonie)
let lastThumb: { el: HTMLImageElement; rect: DOMRect; src: string; at: number } | null = null;
if (typeof document !== "undefined")
  document.addEventListener(
    "pointerdown",
    (e) => {
      // miniatura w wiadomości albo podgląd zdjęcia w treści komunikatu
      const img = (e.target as Element | null)?.closest?.(".ui-mf-one, .ui-mf-cell, .ui-doc-pages, .ui-doc-head")?.closest(".ui-mf-one, .ui-mf-cell, .ui-doc")?.querySelector("img");
      lastThumb = img ? { el: img, rect: img.getBoundingClientRect(), src: img.currentSrc || img.src, at: Date.now() } : null;
    },
    true,
  );

const FLY_MS = 300;
const BACK_MS = 240;
const reduced = () => reducedMotion();
type Box = { left: number; top: number; width: number; height: number };
const boxStyle = (x: Box, radius: string) => ({ left: `${x.left}px`, top: `${x.top}px`, width: `${x.width}px`, height: `${x.height}px`, borderRadius: radius });

/** Zdjęcie w podglądzie, gdy ma już ostateczny rozmiar (proporcje jak plik) – wcześniej kartka ma wymiar zastępczy. */
function settledImage() {
  const im = document.querySelector<HTMLImageElement>(".ui-av .ui-av-page img");
  const r = im?.getBoundingClientRect();
  if (!im || !im.complete || !im.naturalWidth || !r || r.width < 2 || r.height < 2) return null;
  return Math.abs(r.width / r.height - im.naturalWidth / im.naturalHeight) < 0.02 ? { im, r } : null;
}

/** Lecące zdjęcie (miniatura) z jednego prostokąta do drugiego; kartka podglądu i miniatura schowane na czas lotu.
 *  Cel czytany co klatkę – gdy podgląd jeszcze dopasowuje rozmiar, zdjęcie leci tam, gdzie kartka faktycznie stanie. */
function fly(src: string, from: Box, to: () => Box | null, fromR: number, toR: number, ms: number, thumb: HTMLElement | null, ready?: () => boolean) {
  const root = document.querySelector<HTMLElement>(".ui-av");
  const ghost = document.createElement("img");
  ghost.src = src;
  ghost.className = "ui-av-fly";
  document.body.appendChild(ghost);
  // atrybut na oknie (nie styl na kartce) – przetrwa ponowne rysowanie kartki
  root?.setAttribute("data-fly", "");
  if (thumb) thumb.style.visibility = "hidden";
  let last = to() ?? from;
  const t0 = performance.now();
  let raf = 0;
  let over = false;
  const end = () => {
    if (over) return;
    over = true;
    cancelAnimationFrame(raf);
    root?.removeAttribute("data-fly");
    if (thumb) thumb.style.visibility = "";
    // otwieranie: ostre zdjęcie przenika spod lecącej miniatury (bez przeskoku ostrości)
    if (ready) ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: "ease-out", fill: "forwards" }).onfinish = () => ghost.remove();
    else ghost.remove();
  };
  const frame = () => {
    const k = Math.min(1, (performance.now() - t0) / ms);
    const e = 1 - Math.pow(1 - k, 3); // jak cubic-bezier(.2,.8,.2,1) – szybki start, miękkie lądowanie
    last = to() ?? last;
    const m = (x: number, y: number) => x + (y - x) * e;
    Object.assign(ghost.style, boxStyle({ left: m(from.left, last.left), top: m(from.top, last.top), width: m(from.width, last.width), height: m(from.height, last.height) }, `${m(fromR, toR)}px`));
    // po locie zdjęcie czeka na miejscu, aż pełny plik się wczyta (najwyżej 2 s), i dopiero wtedy kartka je zastępuje
    if (k < 1 || (ready && !ready() && performance.now() - t0 < ms + 2000)) raf = requestAnimationFrame(frame);
    else end();
  };
  frame();
  return end;
}

/** Gdzie stanie zdjęcie, zanim pełny plik się wczyta: proporcje miniatury wpisane w obszar podglądu. */
function predicted(thumb: HTMLImageElement): Box | null {
  const fit = document.querySelector<HTMLElement>(".ui-av .ui-av-fit");
  if (!fit || !thumb.naturalWidth) return null;
  const f = fit.getBoundingClientRect();
  const cs = getComputedStyle(fit);
  const pw = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  const ph = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const aw = f.width - pw;
  const ah = f.height - ph;
  const ratio = thumb.naturalWidth / thumb.naturalHeight;
  const w = Math.min(aw, ah * ratio);
  const h = w / ratio;
  return { left: f.left + (f.width - w) / 2, top: f.top + (f.height - h) / 2, width: w, height: h };
}

/** Otwieranie: zdjęcie przylatuje z miniatury na swoje miejsce w podglądzie (okno tylko przenika).
 *  Zwraca miniaturę, z której przyleciało – do lotu z powrotem przy zamykaniu. */
function useFlyIn(on: boolean) {
  const origin = useRef<{ el: HTMLImageElement; src: string } | null>(null);
  useEffect(() => {
    const from = lastThumb;
    if (!on || !from || Date.now() - from.at > 1500) return;
    origin.current = { el: from.el, src: from.src };
    if (reduced()) return;
    // do czasu lotu kartka schowana (bez mignięcia pełnego zdjęcia pod spodem)
    document.querySelector(".ui-av")?.setAttribute("data-fly", "");
    let stop = false;
    let raf = 0;
    let end: (() => void) | null = null;
    const t0 = performance.now();
    const tick = () => {
      if (stop) return;
      // start od razu, gdy jest okno (cel: zdjęcie, a do jego wczytania – miejsce przewidziane z miniatury)
      const target = () => settledImage()?.r ?? predicted(from.el);
      if (!target()) {
        if (performance.now() - t0 < 1500) raf = requestAnimationFrame(tick);
        else document.querySelector(".ui-av")?.removeAttribute("data-fly");
        return;
      }
      if (lastThumb !== from) return; // już użyta (drugi przebieg efektu)
      lastThumb = null;
      end = fly(from.src, from.rect, target, 16, 0, FLY_MS, from.el, () => !!settledImage());
    };
    raf = requestAnimationFrame(tick);
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
      document.querySelector(".ui-av")?.removeAttribute("data-fly");
      end?.();
    };
  }, []);
  return origin;
}

/** Zamykanie: zdjęcie wraca do swojej miniatury (gdy jest na ekranie), okno w tym czasie przenika. */
function flyBack(origin: { el: HTMLImageElement; src: string } | null) {
  if (!origin || !origin.el.isConnected || reduced()) return false;
  const ok = settledImage();
  const to = origin.el.getBoundingClientRect();
  if (!ok || to.bottom < 0 || to.top > innerHeight || to.width < 2) return false;
  fly(origin.src, ok.r, () => origin.el.getBoundingClientRect(), 0, 16, BACK_MS, origin.el);
  return true;
}

export function AttachmentViewer({
  title,
  meta,
  downloadUrl,
  downloadLabel,
  onClose: closeNow,
  nav,
  mode,
}: {
  /** nazwa pliku (bez niej – z serwera) */
  title?: string;
  /** typ i rozmiar, np. „Zdjęcie · 412 KB” */
  meta?: string;
  downloadUrl?: string;
  downloadLabel?: string;
  onClose: () => void;
  /** kilka plików w wiadomości (zdjęcia): przechodzenie między nimi */
  nav?: { index: number; total: number; go: (delta: number) => void };
  mode: AttachmentMode;
}) {
  const T = useT();
  const phone = useIsPhone();
  const origin = useFlyIn(mode.kind === "pages" && !!mode.image);
  const startIndex = useRef(nav?.index ?? 0);
  // po zamknięciu fokus wraca tam, skąd podgląd otwarto (kafelek pliku) – klawiatura i czytnik nie gubią miejsca
  const opener = useRef(typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null);
  useEffect(
    () => () => {
      const el = opener.current;
      if (el && el !== document.body) setTimeout(() => el.isConnected && el.focus({ preventScroll: true }), 0);
    },
    [],
  );
  const [closing, setClosing] = useState(false);
  const onClose = () => {
    if (closing) return;
    if (reduced()) return closeNow();
    setClosing(true);
    // to samo zdjęcie co na początku i bez przybliżenia – wraca do miniatury; inaczej okno tylko przenika
    const back = zoom === 1 && (nav?.index ?? 0) === startIndex.current && !slide && flyBack(origin.current);
    setTimeout(closeNow, back ? BACK_MS : 160);
  };
  const [zoom, setZoomRaw] = useState(1);
  const setZoom = (z: number) => setZoomRaw(Math.min(5, Math.max(1, Math.round(z * 100) / 100)));
  const [slide, setSlide] = useState(0);
  const known = mode.kind === "pages" ? mode.pages : undefined;
  const info = useQuery({
    ...infoQuery(mode.kind === "pages" ? mode.infoUrl : ""),
    enabled: mode.kind === "pages" && known === undefined,
  });
  const pages = known ?? info.data?.pages ?? 0;
  const name = title ?? info.data?.title ?? T("Podgląd");
  const slides = mode.kind === "pages" && !!mode.slides && pages > 1;
  // jedna oś przechodzenia: slajdy prezentacji albo pliki (zdjęcia) w wiadomości
  const step = slides
    ? { index: slide, total: pages, go: (d: number) => setSlide((s) => (s + d + pages) % pages), label: (i: number, n: number) => T("Slajd {i} z {n}", { i, n }) }
    : nav && nav.total > 1
      ? { ...nav, label: (i: number, n: number) => `${i} ${T("z")} ${n}` }
      : null;
  const resetKey = `${nav?.index ?? 0}-${slide}`;
  useEffect(() => setZoomRaw(1), [resetKey]);
  useEffect(() => {
    if (!step) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") step.go(1);
      if (e.key === "ArrowLeft") step.go(-1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  // przesunięcie palcem: szybki ruch (≥ 0,5 px/ms w chwili puszczenia, próbki z 100 ms) albo ⅓ szerokości
  const touch = useRef<{ x: number; y: number; samples: { x: number; t: number }[] } | null>(null);
  const swipe = step && zoom === 1
    ? {
        onTouchStart: (e: React.TouchEvent) => {
          const t0 = e.touches[0];
          touch.current = e.touches.length === 1 ? { x: t0.clientX, y: t0.clientY, samples: [{ x: t0.clientX, t: e.timeStamp }] } : null;
        },
        onTouchMove: (e: React.TouchEvent) => {
          const s0 = touch.current;
          if (!s0 || e.touches.length !== 1) return;
          s0.samples.push({ x: e.touches[0].clientX, t: e.timeStamp });
          while (s0.samples.length > 2 && e.timeStamp - s0.samples[0].t > 100) s0.samples.shift();
        },
        onTouchEnd: (e: React.TouchEvent) => {
          const s0 = touch.current;
          touch.current = null;
          if (!s0) return;
          const end = e.changedTouches[0];
          const dx = end.clientX - s0.x;
          const dy = end.clientY - s0.y;
          if (Math.abs(dx) < 24 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
          const first = s0.samples[0];
          const v = (end.clientX - first.x) / Math.max(1, e.timeStamp - first.t);
          if ((Math.abs(v) >= 0.5 && Math.sign(v) === Math.sign(dx)) || Math.abs(dx) > window.innerWidth / 3) step.go(dx < 0 ? 1 : -1);
        },
      }
    : {};
  const zoomable = mode.kind === "pages";
  const where = step ? step.label(step.index + 1, step.total) : null;
  const sub = [meta, where].filter(Boolean).join(" · ");
  const dl = downloadUrl ? withAcct(`/api${downloadUrl}`) : undefined;
  const dlLabel = downloadLabel ?? T("Pobierz");

  const head = phone ? (
    <div className="ui-av-bar" data-phone>
      <ActionIcon variant="subtle" color="gray" size={44} onClick={onClose} aria-label={T("Zamknij")} data-autofocus>
        <IconX size={22} />
      </ActionIcon>
      <div className="ui-av-title" data-center>
        <span className="ui-av-name">{name}</span>
        {where && <span className="ui-av-meta">{where}</span>}
      </div>
      {dl ? (
        <ActionIcon component="a" href={dl} variant="subtle" color="gray" size={44} aria-label={dlLabel}>
          <IconDownload size={22} />
        </ActionIcon>
      ) : (
        <span />
      )}
    </div>
  ) : (
    <div className="ui-av-bar">
      <div className="ui-av-title">
        <Tooltip label={name} openDelay={500}>
          <span className="ui-av-name">{name}</span>
        </Tooltip>
        {sub && <span className="ui-av-meta">{sub}</span>}
      </div>
      {zoomable && (
        <div className="ui-av-zoom" role="group" aria-label={T("Przybliżenie")}>
          <UnstyledButton onClick={() => setZoom(zoom / 1.25)} disabled={zoom <= 1} aria-label={T("Oddal")}>
            <IconZoomOut size={18} />
          </UnstyledButton>
          <UnstyledButton className="ui-av-zoomval" onClick={() => setZoomRaw(1)} aria-label={T("Dopasuj do okna")} title={T("Dopasuj do okna")}>
            {Math.round(zoom * 100)}%
          </UnstyledButton>
          <UnstyledButton onClick={() => setZoom(zoom * 1.25)} disabled={zoom >= 5} aria-label={T("Przybliż")}>
            <IconZoomIn size={18} />
          </UnstyledButton>
        </div>
      )}
      <div className="ui-av-actions">
        {dl && (
          <Button component="a" href={dl} variant="default" size="sm" leftSection={<IconDownload size={16} />}>
            {dlLabel}
          </Button>
        )}
        <ActionIcon variant="subtle" color="gray" size="lg" onClick={onClose} aria-label={T("Zamknij")} data-autofocus>
          <IconX size={20} />
        </ActionIcon>
      </div>
    </div>
  );

  let body: ReactNode;
  if (mode.kind === "pages") {
    if (info.isLoading)
      body = mode.image ? null : (
        <div className="ui-av-load">
          <div className="ui-av-page" data-loading style={{ width: "min(60%, 480px)", aspectRatio: "210 / 297", maxHeight: "100%" }} aria-label={T("Wczytywanie")} />
        </div>
      );
    else if (info.error) body = <ErrorState error={info.error} onRetry={() => info.refetch()} />;
    else
      body = (
        <FitPages
          key={resetKey}
          pages={slides ? [slide] : Array.from({ length: pages }, (_, i) => i)}
          src={(i) => `/api${mode.pageUrl(i)}`}
          zoom={zoom}
          setZoom={setZoom}
          onClose={onClose}
          bottom={phone && step && step.total <= 12 ? 24 : 0}
          skeleton={!mode.image}
        />
      );
  } else if (mode.kind === "text") body = <TextBody url={mode.url} onClose={onClose} />;
  else body = <TableBody url={mode.url} />;

  return (
    <Modal opened onClose={onClose} fullScreen withCloseButton={false} padding={0} zIndex={500} classNames={{ content: "ui-av", body: "ui-av-body" }} aria-label={name} data-closing={closing || undefined} transitionProps={{ duration: 0 }} withOverlay={false}>
      {head}
      <div className="ui-av-stage" {...swipe}>
        {body}
        {step && !phone && (
          <>
            <ActionIcon className="ui-av-side" data-side="l" variant="default" radius="xl" size={44} onClick={() => step.go(-1)} aria-label={T("Poprzednie")}>
              <IconChevronLeft size={22} />
            </ActionIcon>
            <ActionIcon className="ui-av-side" data-side="r" variant="default" radius="xl" size={44} onClick={() => step.go(1)} aria-label={T("Następne")}>
              <IconChevronRight size={22} />
            </ActionIcon>
          </>
        )}
        {phone && zoomable && zoom > 1 ? (
          <UnstyledButton className="ui-av-chip" onClick={() => setZoomRaw(1)}>
            {Math.round(zoom * 100)}% · <b>{T("Dopasuj")}</b>
          </UnstyledButton>
        ) : phone && step && step.total <= 12 ? (
          <div className="ui-av-dots" aria-hidden>
            {Array.from({ length: step.total }, (_, i) => (
              <i key={i} data-on={i === step.index || undefined} />
            ))}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

/**
 * Strony / zdjęcie / slajd dopasowane do okna (całe widać od razu), z przybliżaniem: przyciski w pasku,
 * Ctrl + kółko, dwa palce, dwuklik; przybliżone przesuwa się palcem lub paskami. Klik w tło zamyka.
 */
function FitPages({ pages, src, zoom, setZoom, onClose, bottom = 0, skeleton }: { pages: number[]; src: (i: number) => string; zoom: number; setZoom: (z: number) => void; onClose: () => void; bottom?: number; /** dokument: przed wczytaniem szkielet strony A4; zdjęcie: nic (bez skoku rozmiaru) */ skeleton?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [nat, setNat] = useState<Record<number, { w: number; h: number }>>({});
  const pinch = useRef<{ d: number; z: number } | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const setRef = useRef(setZoom);
  setRef.current = setZoom;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setRef.current(zoomRef.current * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, []);
  const pad = 24;
  const dims = (i: number) => {
    const n = nat[i];
    if (!size || !n) return undefined;
    // „bottom” – miejsce na kropki pod slajdem / zdjęciem (telefon)
    const s = Math.min((size.w - 2 * pad) / n.w, (size.h - 2 * pad - bottom) / n.h);
    return { width: Math.round(n.w * s * zoom), height: Math.round(n.h * s * zoom) };
  };
  const dist = (t: React.TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  return (
    <div
      ref={box}
      className="ui-av-fit"
      data-zoomed={zoom > 1 || undefined}
      style={bottom ? { paddingBottom: pad + bottom } : undefined}
      onTouchStart={(e) => {
        if (e.touches.length === 2) pinch.current = { d: dist(e.touches), z: zoomRef.current };
      }}
      onTouchMove={(e) => {
        if (e.touches.length === 2 && pinch.current) setZoom(pinch.current.z * (dist(e.touches) / pinch.current.d));
      }}
      onTouchEnd={(e) => {
        if (e.touches.length < 2) pinch.current = null;
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {pages.map((i) => (
        <div
          key={i}
          className="ui-av-page"
          role="img"
          aria-label={`Strona ${i + 1}`}
          onDoubleClick={() => setZoom(zoom > 1 ? 1 : 2)}
          // do wczytania niewidoczna – bez pustej białej kartki, która potem skacze do rozmiaru zdjęcia
          data-loading={!dims(i) || undefined}
          style={dims(i) ?? { width: "min(60%, 480px)", aspectRatio: "210 / 297", maxHeight: "100%", visibility: skeleton ? undefined : "hidden" }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <PageImg
            src={src(i)}
            known={!!nat[i]}
            onSize={(w, h) => setNat((x) => ({ ...x, [i]: { w, h } }))}
          />
        </div>
      ))}
    </div>
  );
}

/** Obraz strony: z pamięci aplikacji, gdy strona została tam wczytana wcześniej (komunikaty), inaczej zwykły adres. */
function PageImg({ src, known, onSize }: { src: string; known: boolean; onSize: (w: number, h: number) => void }) {
  const url = usePageSrc(src);
  return (
    <img
      src={url}
      alt=""
      draggable={false}
      // już wczytany (z wyprzedzeniem) – wymiary od razu, przed pierwszym malowaniem
      ref={(im) => {
        if (im?.complete && im.naturalWidth && !known) onSize(im.naturalWidth, im.naturalHeight);
      }}
      onLoad={(e) => onSize(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
    />
  );
}

/** Plik tekstowy jako zwykły tekst: zawijany, do zaznaczenia i skopiowania. */
function TextBody({ url, onClose }: { url: string; onClose: () => void }) {
  const T = useT();
  const q = useQuery(textQuery(url));
  if (q.isLoading) return <div className="ui-av-load"><Skeleton height={240} width="min(72ch, 90%)" radius="sm" /></div>;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <div className="ui-av-scroll" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ui-av-text">
        {q.data!.text || <Text c="dimmed">{T("Plik jest pusty.")}</Text>}
        {q.data!.truncated && <Text size="sm" c="dimmed" mt="md">{T("Pokazano początek pliku – całość po pobraniu.")}</Text>}
      </div>
    </div>
  );
}

/** Arkusz (Excel, CSV) jako tabela w aplikacji; kilka arkuszy – zakładki. Szeroka tabela przewija się w bok. */
function TableBody({ url }: { url: string }) {
  const T = useT();
  const q = useQuery(tableQuery(url));
  const [tab, setTab] = useState<string | null>("0");
  if (q.isLoading) return <div className="ui-av-load"><Skeleton height={240} width="min(900px, 90%)" radius="sm" /></div>;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const sheets = q.data!.sheets;
  const sheet = sheets[Number(tab ?? 0)] ?? sheets[0];
  // kopiowanie jako tekst z tabulatorami – wkleja się do Excela / Arkuszy w te same komórki
  const copy = (rows: string[][], what: string) => {
    const tsv = rows.map((r) => r.map((c) => c.replace(/[\t\n]+/g, " ")).join("\t")).join("\n");
    navigator.clipboard
      .writeText(tsv)
      .then(() => notifications.show({ color: "green", message: what }))
      .catch(() => notifications.show({ color: "yellow", message: T("Nie udało się skopiować – zaznacz komórki i użyj Ctrl+C.") }));
  };
  return (
    <div className="ui-av-tablewrap">
      <div className="ui-av-tablebar">
      {sheets.length > 1 && (
        <Tabs value={tab} onChange={setTab} className="ui-av-tabs">
          <Tabs.List>
            {sheets.map((s, i) => (
              <Tabs.Tab key={i} value={String(i)}>
                {s.name}
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs>
      )}
      {sheet && sheet.rows.length > 0 && (
        <Button variant="default" size="xs" ml="auto" leftSection={<IconCopy size={14} />} onClick={() => copy(sheet.rows, T("Skopiowano tabelę – wklej w Excelu"))}>
          {T("Kopiuj tabelę")}
        </Button>
      )}
      </div>
      <div className="ui-av-tablescroll">
        {sheet && sheet.rows.length ? (
          <table className="ui-av-table">
            <tbody>
              {sheet.rows.map((r, i) => (
                <tr key={i}>
                  <th scope="row">
                    <UnstyledButton className="ui-av-rowcopy" onClick={() => copy([r], T("Skopiowano wiersz {n}", { n: i + 1 }))} title={T("Kopiuj wiersz")} aria-label={`${T("Kopiuj wiersz")} ${i + 1}`}>
                      <span>{i + 1}</span>
                      <IconCopy size={12} aria-hidden />
                    </UnstyledButton>
                  </th>
                  {r.map((c, j) => (
                    <td key={j} data-num={/^-?[\d\s]+(,\d+)?$/.test(c) || undefined}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Text c="dimmed" p="lg">{T("Arkusz jest pusty.")}</Text>
        )}
        {sheet?.more && <Text size="sm" c="dimmed" p="md">{T("Pokazano pierwsze 2000 wierszy – całość po pobraniu.")}</Text>}
      </div>
    </div>
  );
}
