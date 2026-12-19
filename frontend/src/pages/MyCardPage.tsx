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
    try {
      localStorage.setItem(STORE + "-who", JSON.stringify({ number, first_name, last_name, agency, department, position, has_photo, photo_version }));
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
          hint: t("Dotknij kodu, żeby go powiększyć"),
          offline: t("Bez internetu – karta działa, kod jest ważny."),
          retry: t("Sprawdź połączenie"),
          close: t("Zamknij"),
          zoomCode: t("Powiększ kod"),
          zoomCard: t("Powiększ kartę"),
          title: t("Moja karta"),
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
  const [cardZoom, setCardZoom] = useState(1);
  const fitRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!phone) {
      setFit(null);
      setCardZoom(1);
      return;
    }
    const on = () => {
      const el = fitRef.current;
      const cardEl = cardRef.current;
      if (!el) return;
      const root = document.getElementById("root");
      const locked = !!document.documentElement.dataset.lock;
      const tab = (document.querySelector(".tabbar") as HTMLElement | null)?.offsetHeight ?? 0;
      const pad = parseFloat(getComputedStyle(el.parentElement ?? el).paddingBottom) || 0;
      let top = 0;
      for (let n: HTMLElement | null = el; n && n !== root; n = n.offsetParent as HTMLElement | null) top += n.offsetTop;
      const viewH = locked ? window.innerWidth : window.innerHeight;
      const h = Math.floor(viewH - top - tab - pad - 12);
      setFit(h);
      // to, co zostało pod spodem (marginesy układu, bezpieczny obszar) – odejmij, żeby strona się nie przewijała
      requestAnimationFrame(() => {
        const over = locked && root ? root.scrollHeight - root.clientHeight : document.documentElement.scrollHeight - window.innerHeight;
        if (over > 1) setFit((f) => (f === h ? h - over : f));
      });
      // karta mniejsza, gdy razem z kodem (min. 180 px) nie mieści się na ekranie – w poziomie obok kodu
      if (cardEl) {
        // wysokość bez pomniejszenia – mierzona wprost (Safari inaczej liczy element z „zoom”, a dzielenie wpadało w pętlę)
        const prev = cardEl.style.zoom;
        cardEl.style.zoom = "";
        const natural = cardEl.offsetHeight || 1;
        cardEl.style.zoom = prev;
        // zawsze układ pionowy (karta nad kodem), także gdy telefon leży w poziomie
        const room = h - Math.max(Math.min(180, h * 0.45), h * 0.55) - 12;
        const next = Math.round(Math.min(1, Math.max(0.35, room / natural)) * 50) / 50;
        setCardZoom((z) => (Math.abs(z - next) < 0.03 ? z : next));
      }
    };
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, [phone, mine.data, keyQ.data]);
  // powiększona karta: na pionowym telefonie obrócona, żeby zajęła cały ekran
  const bigRef = useRef<HTMLSpanElement>(null);
  const [big, setBig] = useState({ rotate: false, scale: 1 });
  useLayoutEffect(() => {
    if (zoom !== "card") return;
    const el = bigRef.current;
    if (!el) return;
    const locked = !!document.documentElement.dataset.lock;
    const w = el.offsetWidth, h = el.offsetHeight;
    const vw = (locked ? window.innerHeight : window.innerWidth) * 0.92, vh = (locked ? window.innerWidth : window.innerHeight) * 0.8;
    const rotate = vh > vw && w > h;
    const scale = rotate ? Math.min(vh / w, vw / h) : Math.min(vw / w, vh / h);
    if (rotate !== big.rotate || Math.abs(scale - big.scale) > 0.01) setBig({ rotate, scale });
  });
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
      <Stack gap="md" className="ui-vcard-page">
        {head}
        <Skeleton className="ui-vcard" h={184} radius="md" />
        <Skeleton className="ui-vcard-code" h={268} radius="md" />
      </Stack>
    );

  const field = (label: string, value: string | null, mono = false) => (
    <div className="ui-vcard-f">
      <span className="ui-vcard-k">{label}</span>
      <span className={mono ? "ui-vcard-v ui-mono" : "ui-vcard-v"}>{value || "—"}</span>
    </div>
  );
  const card = (
    <>
      <span className="ui-vcard-head">
        <span className="ui-vcard-kind">{t("Karta pracownika")}</span>
        <span className="ui-vcard-agency">{d.agency ?? ""}</span>
      </span>
      <span className="ui-vcard-body">
        <span className="ui-vcard-photo">
          {d.has_photo ? <img src={withAcct(`/api/me/photo?v=${d.photo_version}`)} alt="" /> : <span aria-hidden>{d.first_name[0]}{d.last_name[0]}</span>}
        </span>
        <span className="ui-vcard-fields">
          {field(t("Nazwisko"), d.last_name)}
          {field(t("Imię"), d.first_name)}
          {field(t("Stanowisko"), d.position)}
          {field(t("Wydział"), d.department)}
          {field(t("Nr karty"), d.number, true)}
        </span>
      </span>
    </>
  );
  const countdown = key && (
    <>
      <div className="ui-vcard-bar" aria-hidden>
        <i style={{ width: `${(left / key.window) * 100}%` }} />
      </div>
      <span className="ui-vcard-left" aria-live="off">
        {t("Nowy kod za {s} s", { s: left })}
      </span>
    </>
  );

  return (
    <div className="ui-vcard-page" ref={fitRef} style={fit ? { height: fit } : undefined}>
      {phone ? <h1 className="ui-sr-only">{t("Moja karta")}</h1> : head}
      <button type="button" ref={cardRef} className="ui-vcard" style={cardZoom < 1 ? { zoom: cardZoom } : undefined} aria-label={t("Powiększ kartę")} onClick={() => setZoom("card")}>
        {card}
      </button>
      <section className="ui-vcard-code" aria-label={t("Kod do skanera")}>
        {key && code ? (
          <>
            <button type="button" className="ui-vcard-qrbox" aria-label={t("Powiększ kod")} onClick={() => setZoom("code")}>
              <QrSvg value={code} />
            </button>
            {countdown}
            <span className="ui-vcard-left ui-vcard-hint">{t("Dotknij kodu, żeby go powiększyć")}</span>
          </>
        ) : (
          <span className="ui-vcard-left">{t("Nie udało się wczytać kodu. Połącz się z internetem i otwórz kartę jeszcze raz.")}</span>
        )}
      </section>
      {!phone && <p className="ui-vcard-note">{t("Kod zmienia się co minutę, więc stare zrzuty ekranu nie zadziałają. Karta działa także bez zasięgu.")}</p>}
      <Modal
        opened={zoom !== null}
        onClose={() => setZoom(null)}
        fullScreen
        portalProps={{ target: "#root" }}
        aria-label={zoom === "code" ? t("Kod do skanera") : t("Karta pracownika")}
        withCloseButton={false}
        transitionProps={{ duration: 0 }}
        classNames={{ content: zoom === "code" ? "ui-vcard-zoom ui-vcard-zoom-code" : "ui-vcard-zoom", body: "ui-vcard-zoom-body" }}
      >
        {zoom === "code" && code && (
          <button type="button" className="ui-vcard-zoom-tap" aria-label={t("Zamknij")} onClick={() => setZoom(null)}>
            <QrSvg value={code} />
            {countdown}
          </button>
        )}
        {zoom === "card" && (
          <button type="button" className="ui-vcard-zoom-tap" aria-label={t("Zamknij")} onClick={() => setZoom(null)}>
            <span className="ui-vcard ui-vcard-big" style={{ transform: `rotate(${big.rotate ? 90 : 0}deg) scale(${big.scale})` }} ref={bigRef}>
              {card}
            </span>
          </button>
        )}
        <Button variant="default" className="ui-vcard-zoom-close" onClick={() => setZoom(null)}>
          {t("Zamknij")}
        </Button>
      </Modal>
    </div>
  );
}
