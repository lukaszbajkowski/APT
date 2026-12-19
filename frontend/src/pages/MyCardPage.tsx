import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Skeleton, Stack } from "@mantine/core";
import { Modal } from "../components/AptDrawer";
import qrcode from "qrcode-generator";
import { api, withAcct } from "../api";
import { PageTitle } from "../components/Mobile";
import type { MyEmployee } from "../components/MyDataCards";
import { useT } from "../lib/i18n";
import { useIsPhone } from "../lib/device";
import { reducedMotion } from "../lib/motion";
import { playChime } from "../lib/sound";
import { useLive } from "../lib/live";
import { IconBan, IconLock, IconNfc, IconQrcode } from "@tabler/icons-react";

/** Klucz karty w aplikacji – telefon liczy kod sam, więc karta działa też bez zasięgu. */
interface CardKey {
  prefix: string;
  number: number;
  key: string;
  window: number;
  now: number;
}

const STORE = "apt-card-key";

function readStored(): (CardKey & { offset: number }) | null {
  try {
    const v = localStorage.getItem(STORE);
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
}

function base32(bytes: Uint8Array): string {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += abc[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += abc[(value << (5 - bits)) & 31];
  return out;
}

async function codeFor(k: CardKey, win: number): Promise<string> {
  const raw = Uint8Array.from(atob(k.key), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(win))));
  return `${k.prefix}.${k.number}.${base32(mac.slice(0, 5))}`;
}

function QrSvg({ value }: { value: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(value, "Alphanumeric");
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
  }, [value]);
  return <div className="ui-vcard-qr" role="img" aria-label="Kod QR karty" dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function MyCardPage() {
  const t = useT();
  const phone = useIsPhone();
  const mine = useQuery({ queryKey: ["my-employee"], queryFn: () => api<MyEmployee>("/me/employee") });
  // bez zasięgu: dane z ostatniego otwarcia karty
  const [stored] = useState<MyEmployee | null>(() => {
    try {
      const v = localStorage.getItem(STORE + "-who");
      return v ? JSON.parse(v) : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (!mine.data) return;
    const { number, first_name, last_name, agency, department, position, has_photo, photo_version } = mine.data;
    const card_status = (mine.data as MyEmployee & { card_status?: string }).card_status ?? "valid";
    try {
      localStorage.setItem(STORE + "-who", JSON.stringify({ number, first_name, last_name, agency, department, position, has_photo, photo_version, card_status }));
    } catch {
      /* bez zapisu */
    }
  }, [mine.data]);
  // kopia strony karty bez internetu w pamięci telefonu (service worker odświeża ją przy każdym pobraniu)
  useEffect(() => {
    if (!navigator.onLine) return;
    for (const f of ["/karta.html", "/karta.js", "/qrcode.js", "/offline.html"])
      fetch(f).catch(() => undefined);
  }, []);
  // karta bez internetu (public/karta.html): małe zdjęcie i napisy w języku pracownika zapisane w telefonie
  useEffect(() => {
    try {
      localStorage.setItem(
        STORE + "-labels",
        JSON.stringify({
          kind: t("Karta pracownika"),
          last: t("Nazwisko"),
          first: t("Imię"),
          position: t("Stanowisko"),
          department: t("Wydział"),
          number: t("Nr karty"),
          left: t("Nowy kod za {s} s"),
          hint: t("Dotknij kodu, aby powiększyć"),
          offline: t("Brak internetu – karta działa"),
          retry: t("Sprawdź połączenie"),
          close: t("Zamknij"),
          zoomCode: t("Powiększ kod"),
          zoomCard: t("Powiększ kartę"),
          title: t("Moja karta"),
          valid: t("Karta ważna"),
          blocked: t("Karta zablokowana"),
          invalid: t("Karta nieważna"),
          blockedText: t("Wejście wstrzymane przez kadry, np. na czas urlopu. W razie pytań napisz do kadr."),
          invalidText: t("Zatrudnienie zakończone – kod do skanera jest wyłączony."),
          noNet: t("Brak internetu"),
        }),
      );
    } catch {
      /* bez zapisu */
    }
  }, [t]);
  useEffect(() => {
    const d = mine.data;
    if (!d) return;
    const tag = d.has_photo ? String(d.photo_version) : "";
    let cur: string | null = null;
    try {
      cur = localStorage.getItem(STORE + "-photo-v");
    } catch {
      return;
    }
    if (cur === tag) return;
    if (!d.has_photo) {
      try {
        localStorage.removeItem(STORE + "-photo");
        localStorage.setItem(STORE + "-photo-v", "");
      } catch {
        /* bez zapisu */
      }
      return;
    }
    const img = new Image();
    img.onload = () => {
      const w = 192;
      const h = 240;
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d");
      if (!g) return;
      const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);
      g.drawImage(
        img,
        (w - img.naturalWidth * s) / 2,
        (h - img.naturalHeight * s) / 2,
        img.naturalWidth * s,
        img.naturalHeight * s,
      );
      try {
        localStorage.setItem(STORE + "-photo", c.toDataURL("image/jpeg", 0.8));
        localStorage.setItem(STORE + "-photo-v", tag);
      } catch {
        /* bez zapisu */
      }
    };
    img.src = withAcct(`/api/me/photo?v=${d.photo_version}`);
  }, [mine.data]);
  const keyQ = useQuery({
    queryKey: ["my-card-key"],
    queryFn: async () => {
      const k = await api<CardKey>("/me/card-key");
      const v = { ...k, offset: k.now * 1000 - Date.now() };
      try {
        localStorage.setItem(STORE, JSON.stringify(v));
      } catch {
        /* bez zapisu: karta działa, dopóki strona jest otwarta */
      }
      return v;
    },
    retry: 1,
  });
  const key = keyQ.data ?? (keyQ.isError ? readStored() : null);
  const [now, setNow] = useState(() => Date.now());
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const at = (now + (key?.offset ?? 0)) / 1000;
  const win = key ? Math.floor(at / key.window) : 0;
  const left = key ? Math.ceil(key.window - (at % key.window)) : 0;
  useEffect(() => {
    if (!key) return;
    let live = true;
    codeFor(key, win).then((c) => live && setCode(c));
    return () => {
      live = false;
    };
  }, [key, win]);

  const [zoom, setZoom] = useState<"code" | "card" | null>(null);
  // telefon: cała karta i kod na jednym ekranie – wysokość od miejsca pod paskiem górnym do dolnego menu
  const [fit, setFit] = useState<number | null>(null);
  const fitRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!phone) {
      if (fitRef.current) fitRef.current.style.margin = "";
      setFit(null);
      return;
    }
    const on = () => {
      const el = fitRef.current;
      if (!el) return;
      const root = document.getElementById("root");
      const locked = !!document.documentElement.dataset.lock;
      const tab = (document.querySelector(".tabbar") as HTMLElement | null)?.offsetHeight ?? 0;
      // karta na całą szerokość i wysokość między paskami (jak w prototypie): bez marginesów strony
      const main = el.closest(".mantine-AppShell-main") as HTMLElement | null;
      const cs = main ? getComputedStyle(main) : null;
      el.style.margin = "0";
      const head = document.querySelector(".mantine-AppShell-header") as HTMLElement | null;
      const gapTop = Math.max(0, el.getBoundingClientRect().top - (head?.getBoundingClientRect().bottom ?? 0));
      const pb = cs ? parseFloat(cs.paddingBottom) || 0 : 0;
      el.style.margin = `${-gapTop}px -${cs?.paddingRight ?? "0px"} ${-Math.max(0, pb - tab)}px -${cs?.paddingLeft ?? "0px"}`;
      let top = 0;
      for (let n: HTMLElement | null = el; n && n !== root; n = n.offsetParent as HTMLElement | null) top += n.offsetTop;
      const viewH = locked ? window.innerWidth : window.innerHeight;
      const h = Math.floor(viewH - top - tab);
      setFit(h);
      // zdjęcie i kod dzielą miejsce w stałej proporcji (ok. 2 : 3) – na każdym telefonie ten sam układ, bez przewijania
      el.style.setProperty("--pv-hero", `${Math.round(h * 0.4)}px`);
      // to, co zostało pod spodem (marginesy układu, bezpieczny obszar) – odejmij, żeby strona się nie przewijała
      requestAnimationFrame(() => {
        const over = locked && root ? root.scrollHeight - root.clientHeight : document.documentElement.scrollHeight - window.innerHeight;
        if (over > 1) setFit((f) => (f === h ? h - over : f));
      });
    };
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, [phone, mine.data, keyQ.data]);
  // Android: aplikacja „APT Karta” (NFC) dostaje klucz karty i dane z tego ekranu – potem nadaje kod przez NFC także bez internetu
  const android = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
  // aplikacja APT Karta (Android) do pobrania – wtedy pobranie i połączenie karty na pierwszym planie
  const appQ = useQuery({
    queryKey: ["app-android-latest"],
    queryFn: () => api<{ version_code: number | null; url: string | null }>("/app-updates/android"),
    enabled: android,
    staleTime: 3600_000,
  });
  const appUrl = appQ.data?.version_code ? (appQ.data.url ?? "/api/app-updates/android/apt-karta.apk") : null;
  const pairLink = () => {
    let who: unknown = null;
    let photo: string | null = null;
    try {
      who = JSON.parse(localStorage.getItem(STORE + "-who") || "null");
      photo = localStorage.getItem(STORE + "-photo");
    } catch {
      /* bez zapisu */
    }
    const json = JSON.stringify({ key: keyQ.data, who, photo, base: location.origin });
    const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(json))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return `aptkarta://pair?d=${b64}`;
  };
  // otwarcie aplikacji APT Karta (z danymi karty – łączy ją albo odświeża); bez aplikacji Chrome wraca tu z ?bez-aplikacji=1
  const appLink = () =>
    pairLink().replace("aptkarta://", "intent://") +
    `#Intent;scheme=aptkarta;package=pl.apt.karta.proto;S.browser_fallback_url=${encodeURIComponent(
      `${location.origin}/moje-konto/karta?bez-aplikacji=1`,
    )};end`;
  const [noApp, setNoApp] = useState(() => {
    try {
      if (new URLSearchParams(location.search).has("bez-aplikacji")) {
        localStorage.setItem("apt-app-missing", "1");
        return true;
      }
      return localStorage.getItem("apt-app-missing") === "1";
    } catch {
      return false;
    }
  });
  const openApp = () => {
    // telefon przeszedł do aplikacji – jest zainstalowana
    const onHide = () => {
      if (document.hidden) {
        try {
          localStorage.removeItem("apt-app-missing");
        } catch {
          /* bez zapisu */
        }
        setNoApp(false);
      }
    };
    document.addEventListener("visibilitychange", onHide);
    window.setTimeout(() => document.removeEventListener("visibilitychange", onHide), 3000);
    location.href = appLink();
  };
  // wejście w „Moja karta” na Androidzie z aplikacją do pobrania: zawsze przejście do aplikacji
  const sentRef = useRef(false);
  useEffect(() => {
    if (!android || !appUrl || !keyQ.data || sentRef.current) return;
    sentRef.current = true;
    if (new URLSearchParams(location.search).has("bez-aplikacji")) {
      history.replaceState(history.state, "", location.pathname);
      return;
    }
    openApp();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [android, appUrl, keyQ.data]);
  // powiększony kod: ekran nie gaśnie (Wake Lock), tło białe na całym ekranie
  useEffect(() => {
    if (zoom !== "code" || !("wakeLock" in navigator)) return;
    let lock: { release: () => Promise<void> } | null = null;
    (navigator as unknown as { wakeLock: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock
      .request("screen")
      .then((l) => (lock = l))
      .catch(() => undefined);
    return () => void lock?.release().catch(() => undefined);
  }, [zoom]);
  // telefon: ekran nie reaguje na obrót – w poziomie aplikacja obraca się z powrotem o kąt ekranu
  const [lock, setLock] = useState(0);
  useEffect(() => {
    if (!phone) return;
    const on = () => {
      const legacy = (window as unknown as { orientation?: number }).orientation;
      const angle = screen.orientation?.angle ?? (typeof legacy === "number" ? (legacy + 360) % 360 : 0);
      setLock(angle === 90 ? -90 : angle === 270 ? 90 : 0);
    };
    on();
    screen.orientation?.addEventListener?.("change", on);
    window.addEventListener("orientationchange", on);
    window.addEventListener("resize", on);
    return () => {
      screen.orientation?.removeEventListener?.("change", on);
      window.removeEventListener("orientationchange", on);
      window.removeEventListener("resize", on);
    };
  }, [phone]);
  useLayoutEffect(() => {
    const r = document.documentElement;
    // powiększona karta idzie za obrotem telefonu (w poziomie – karta na całą szerokość), reszta ekranu stoi w pionie
    const active = zoom === "card" ? 0 : lock;
    if (active) r.dataset.lock = String(active);
    else delete r.dataset.lock;
    window.dispatchEvent(new Event("resize"));
    return () => {
      delete r.dataset.lock;
    };
  }, [lock, zoom]);
  const live = useLive();
  // skan przy wejściu: serwer daje znać przez połączenie na żywo – potwierdzenie na cały ekran
  const [scan, setScan] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const ev = (e as CustomEvent<{ scan?: string }>).detail;
      if (!ev?.scan) return;
      setZoom(null);
      setScan(new Date().toLocaleTimeString("pl-PL"));
      navigator.vibrate?.([70, 50, 130]);
      playChime(0.7);
    };
    window.addEventListener("apt-card", on);
    return () => window.removeEventListener("apt-card", on);
  }, []);
  useEffect(() => {
    if (!scan) return;
    const h = window.setTimeout(() => setScan(null), 3000);
    return () => window.clearTimeout(h);
  }, [scan]);
  // hologram: odblask na zdjęciu idzie za przechyleniem telefonu (iPhone pyta raz o zgodę – przy pierwszym dotknięciu karty)
  const [motionAsked, setMotionAsked] = useState(false);
  const askMotion = () => {
    if (motionAsked) return;
    setMotionAsked(true);
    const D = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
    D?.requestPermission?.().catch(() => undefined);
  };
  const heroRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const glareRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reducedMotion()) return;
    const apply = (nx: number, ny: number) => {
      const tilt = tiltRef.current;
      const glare = glareRef.current;
      if (!tilt || !glare) return;
      tilt.style.transform = `rotateX(${(-ny * 7).toFixed(2)}deg) rotateY(${(nx * 9).toFixed(2)}deg) scale(1.03)`;
      glare.style.opacity = "1";
      glare.style.background = `radial-gradient(circle 160px at ${Math.round((nx * 0.5 + 0.5) * 100)}% ${Math.round((ny * 0.5 + 0.5) * 100)}%, rgba(255,255,255,0.28), transparent 70%)`;
    };
    let base: [number, number] | null = null;
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return;
      if (!base) base = [e.beta, e.gamma];
      apply(Math.max(-1, Math.min(1, (e.gamma - base[1]) / 25)), Math.max(-1, Math.min(1, (e.beta - base[0]) / 25)));
    };
    const zone = heroRef.current;
    const onMove = (e: PointerEvent) => {
      if (!zone || e.pointerType === "touch") return;
      const r = zone.getBoundingClientRect();
      apply(Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1)), Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1)));
    };
    const onLeave = () => {
      if (tiltRef.current) tiltRef.current.style.transform = "rotateX(0deg) rotateY(0deg) scale(1)";
      if (glareRef.current) glareRef.current.style.opacity = "0";
    };
    if (phone) window.addEventListener("deviceorientation", onTilt);
    zone?.addEventListener("pointermove", onMove);
    zone?.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("deviceorientation", onTilt);
      zone?.removeEventListener("pointermove", onMove);
      zone?.removeEventListener("pointerleave", onLeave);
    };
  }, [phone, motionAsked, mine.data]);
  // nowy kod co minutę: krótkie „odświeżenie” ramki kodu
  const [refreshing, setRefreshing] = useState(false);
  const prevCode = useRef<string | null>(null);
  useEffect(() => {
    if (prevCode.current && code && prevCode.current !== code) {
      setRefreshing(true);
      const h = window.setTimeout(() => setRefreshing(false), 450);
      prevCode.current = code;
      return () => window.clearTimeout(h);
    }
    prevCode.current = code;
  }, [code]);
  const d = mine.data ?? (mine.isError ? stored : null);
  const loading = (mine.isLoading && !d) || (keyQ.isLoading && !key);
  const head = phone ? null : <PageTitle title={t("Moja karta")} description={t("Pokaż kod przy skanerze kart.")} />;

  if (loading || !d)
    if (!loading && !d)
      return (
        <Stack gap="md" className="ui-vcard-page">
          {head}
          <p className="ui-vcard-note">{t("Nie udało się wczytać karty. Połącz się z internetem i spróbuj jeszcze raz.")}</p>
        </Stack>
      );
    else
    return (
      <Stack gap="md" className="ui-vcard-page pv-page">
        {head}
        <div className="pv-root pv-skel">
          <Skeleton className="pv-hero" radius={0} />
          <div className="pv-sheet">
            <Skeleton h={4} w={40} mx="auto" radius="xl" />
            <Skeleton className="pv-qr" radius={20} />
          </div>
        </div>
      </Stack>
    );

  const status = (d as MyEmployee & { card_status?: string }).card_status ?? "valid";
  const valid = status === "valid";
  const online = live.connected || (navigator.onLine && !mine.isError);
  const clock = new Date(now + (key?.offset ?? 0)).toLocaleTimeString("pl-PL");
  const initials = `${d.first_name[0] ?? ""}${d.last_name[0] ?? ""}`.toUpperCase();
  const photo = d.has_photo ? withAcct(`/api/me/photo?v=${d.photo_version}`) : null;
  const urgent = left <= 10;
  const C = 56.55;
  const ring = (zoomed = false) =>
    key && (
      <span className={urgent ? "pv-ring-right is-urgent" : "pv-ring-right"}>
        <svg viewBox="0 0 24 24" className="pv-ring-svg" aria-hidden>
          <circle cx="12" cy="12" r="9" fill="none" className="pv-ring-bg" strokeWidth="3" />
          <circle className="pv-ring-arc" cx="12" cy="12" r="9" fill="none" strokeWidth="3" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - left / key.window)} />
        </svg>
        <span key={zoomed ? undefined : left} className={zoomed ? undefined : "pv-sec-tick"}>
          {left} s
        </span>
      </span>
    );
  const conn = (
    <div className={online ? "pv-conn" : "pv-conn is-offline"}>
      <span className="pv-conn-left">
        <span className="pv-conn-dot" aria-hidden />
        <span>{online ? t("Czas zsynchronizowany") : t("Brak internetu – karta działa")}</span>
      </span>
      <span className="pv-conn-chip">{online ? clock : t("Offline")}</span>
    </div>
  );

  return (
    <div className="ui-vcard-page pv-page" ref={fitRef} style={fit ? { height: fit } : undefined}>
      {phone ? <h1 className="ui-sr-only">{t("Moja karta")}</h1> : head}
      <div className="pv-root">
        <section className="pv-hero" ref={heroRef} aria-label={t("Dane pracownika")} onPointerDown={askMotion}>
          <div className="pv-tilt" ref={tiltRef}>
            {photo ? (
              <img src={photo} alt="" className="pv-photo" />
            ) : (
              <div className="pv-initials" aria-hidden>
                {initials}
              </div>
            )}
            <div className="pv-glare" ref={glareRef} />
            <div className="pv-shimmer" />
            <div className="pv-scrim" />
          </div>
          <div className="pv-top">
            <span className={online ? "pv-net" : "pv-net is-offline"}>
              <span className="pv-net-dot" aria-hidden />
              <span>{online ? t("Online") : t("Brak internetu")}</span>
            </span>
            <span className={valid ? "pv-valid" : status === "blocked" ? "pv-valid is-blocked" : "pv-valid is-invalid"}>
              <span className="pv-valid-dot" aria-hidden />
              {valid ? t("Karta ważna") : status === "blocked" ? t("Karta zablokowana") : t("Karta nieważna")}
            </span>
          </div>
          <div className="pv-identity">
            <div className="pv-org">
              {d.agency || t("Karta pracownika")}
              {d.department ? ` · ${d.department}` : ""}
            </div>
            <div className="pv-name">
              {d.first_name} {d.last_name}
            </div>
            <div className="pv-subrow">
              <span>{d.position ?? ""}</span>
              <span className="pv-num">
                {t("Nr")} {d.number}
              </span>
            </div>
          </div>
        </section>

        <section className="pv-sheet" aria-label={t("Kod do skanera")}>
          <div className="pv-handle" aria-hidden />
          {android && keyQ.data && appUrl && noApp && (
            <div className="pv-app">
              {/* mały telefon: bez opisu, żeby kod do skanera został czytelny */}
              {(fit === null || fit >= 600) && (
              <div className="pv-app-head">
                <span className="pv-app-icon" aria-hidden>
                  <IconNfc size={20} />
                </span>
                <span className="pv-app-text">
                  <span className="pv-app-title">{t("Zainstaluj aplikację APT Karta")}</span>
                  <span className="pv-app-desc">{t("Karta przez NFC, także bez internetu")}</span>
                </span>
              </div>
              )}
              <div className="pv-app-btns">
                <a className="pv-app-btn is-main" href={appUrl} download>
                  {t("1. Pobierz aplikację")}
                </a>
                <button type="button" className="pv-app-btn" onClick={openApp}>
                  {t("2. Otwórz aplikację")}
                </button>
              </div>
            </div>
          )}
          <div className="pv-qr">
            <div className="pv-qr-top">
              <span className="pv-qr-label">
                <IconQrcode size={15} aria-hidden />
                {t("Kod QR do skanera")}
              </span>
              {android && keyQ.data && appUrl && !noApp && (
                <button type="button" className="pv-qr-token pv-qr-pair" onClick={openApp}>
                  {t("Otwórz w aplikacji")}
                </button>
              )}
              <span className="pv-qr-token">{valid ? (code ?? "—") : status === "blocked" ? t("ZABLOKOWANA") : t("NIEWAŻNA")}</span>
            </div>
            {!valid ? (
              <>
                <div className={status === "blocked" ? "pv-qr-invalid is-blocked" : "pv-qr-invalid"}>
                  {status === "blocked" ? <IconLock size={32} aria-hidden /> : <IconBan size={32} aria-hidden />}
                  <div className="pv-qr-invalid-title">{status === "blocked" ? t("Karta jest czasowo zablokowana") : t("Karta jest nieważna")}</div>
                  <div className="pv-qr-invalid-desc">
                    {status === "blocked"
                      ? t("Wejście wstrzymane przez kadry, np. na czas urlopu. W razie pytań napisz do kadr.")
                      : t("Zatrudnienie zakończone – kod do skanera jest wyłączony.")}
                  </div>
                </div>
                {conn}
              </>
            ) : key && code ? (
              <>
                <button type="button" className="pv-qr-tap" aria-label={t("Powiększ kod")} onClick={() => setZoom("code")}>
                  <div className={refreshing ? "pv-qr-frame is-refreshing" : "pv-qr-frame"}>
                    <QrSvg value={code} />
                  </div>
                </button>
                <div className="pv-qr-bottom">
                  <div className="pv-ring-pill">
                    <span>{t("Dotknij kodu, aby powiększyć")}</span>
                    {ring()}
                  </div>
                  {conn}
                </div>
              </>
            ) : (
              <div className="pv-qr-missing">{t("Nie udało się wczytać kodu. Połącz się z internetem i otwórz kartę jeszcze raz.")}</div>
            )}
          </div>
        </section>
      </div>

      <Modal
        opened={zoom === "code"}
        onClose={() => setZoom(null)}
        fullScreen
        portalProps={{ target: "#root" }}
        aria-label={t("Kod QR do skanera")}
        withCloseButton={false}
        transitionProps={{ duration: 0 }}
        classNames={{ content: "pv-zoom", body: "pv-zoom-body" }}
      >
        <div className="pv-zoom-top">
          <span>{t("Pokaż przy skanerze")}</span>
          <span className="ui-mono">
            {t("Nr")} {d.number}
          </span>
        </div>
        {code && (
          <button type="button" className="pv-zoom-tap" aria-label={t("Zamknij")} onClick={() => setZoom(null)}>
            <div className="pv-zoom-qr">
              <QrSvg value={code} />
            </div>
            <div className="pv-ring-pill pv-zoom-pill">
              <span className="ui-mono pv-zoom-code">{code}</span>
              {ring(true)}
            </div>
          </button>
        )}
        <Button fullWidth radius="lg" size="md" variant="default" onClick={() => setZoom(null)}>
          {t("Zamknij")}
        </Button>
      </Modal>

      {scan && (
        <div className="pv-ok" role="status" aria-live="assertive" onClick={() => setScan(null)}>
          <div className="pv-ok-top">
            <span className="pv-ok-pill">{t("Odczyt kodu QR")}</span>
            <span className="ui-mono">{scan}</span>
          </div>
          <div className="pv-ok-center">
            <div className="pv-ok-circle">
              <span className="pv-ok-ring1" aria-hidden />
              <span className="pv-ok-ring2" aria-hidden />
              {BURST.map((b) => (
                <span key={b.id} className="pv-burst" style={{ "--tx": b.tx, "--ty": b.ty } as React.CSSProperties} aria-hidden />
              ))}
              <svg viewBox="0 0 36 36" width="52" height="52" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path className="pv-check" d="M8 19l7 7 13-14" />
              </svg>
            </div>
            <div className="pv-up">
              <div className="pv-ok-title">{t("Karta zeskanowana poprawnie")}</div>
              <div className="pv-ok-desc">{t("Skaner przy bramce potwierdził Twój kod QR")}</div>
            </div>
            <div className="pv-ok-person pv-up">
              <div className="pv-ok-avatar">{photo ? <img src={photo} alt="" /> : initials}</div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="pv-ok-name">
                  {d.first_name} {d.last_name}
                </div>
                <div className="pv-ok-org">
                  {d.agency ?? ""}
                  {d.department ? ` · ${d.department}` : ""}
                </div>
                <div className="ui-mono pv-ok-nr">
                  {t("Nr")} {d.number}
                </div>
              </div>
            </div>
          </div>
          <button type="button" className="pv-ok-back pv-up" onClick={() => setScan(null)}>
            {t("Wróć do karty")}
          </button>
        </div>
      )}
    </div>
  );
}

const BURST = Array.from({ length: 12 }, (_, i) => {
  const a = (Math.PI * 2 * i) / 12;
  const r = 70 + (i % 3) * 18;
  return { id: i, tx: `${Math.round(Math.cos(a) * r)}px`, ty: `${Math.round(Math.sin(a) * r)}px` };
});
