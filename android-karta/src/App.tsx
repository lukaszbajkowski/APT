import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Modal, useMantineColorScheme } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconBan, IconLock, IconMoon, IconNfc, IconQrcode, IconSettings, IconSun } from "@tabler/icons-react";
import qrcode from "qrcode-generator";
import { App as CapApp } from "@capacitor/app";
import {
  codeFor,
  DEFAULT_CARD_KEY,
  DEFAULT_PROFILE,
  parseAptImportJson,
  type CardKey,
  type CardProfile,
} from "./cardCrypto";
import { AptNfc, isNativeAndroid, type NfcStatus, type NfcTagReadEvent } from "./nfcBridge";
import { AptMotion } from "./motionBridge";
import { PrototypeDrawer, type CardAccessStatus } from "./PrototypeDrawer";

const PROFILE_STORE = "apt-proto-profile";
const KEY_STORE = "apt-proto-card-key";
const HCE_STORE = "apt-proto-hce-enabled";
const STATUS_STORE = "apt-proto-card-status";
const OFFLINE_STORE = "apt-proto-force-offline";

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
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

const BURST_DOTS = Array.from({ length: 12 }, (_, i) => {
  const angle = (Math.PI * 2 * i) / 12;
  const dist = 70 + (i % 3) * 18;
  return {
    id: i,
    tx: `${Math.round(Math.cos(angle) * dist)}px`,
    ty: `${Math.round(Math.sin(angle) * dist)}px`,
  };
});

export function App() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const [profile, setProfile] = useState<CardProfile>(() => readJson(PROFILE_STORE, DEFAULT_PROFILE));
  const [cardKey, setCardKey] = useState<CardKey>(() => readJson(KEY_STORE, DEFAULT_CARD_KEY));
  // karta połączona z APT iD (albo karta testowa z panelu) – bez niej ekran startowy z instrukcją
  const [paired, setPaired] = useState<boolean>(() => !!localStorage.getItem(KEY_STORE));
  const [hceEnabled, setHceEnabled] = useState<boolean>(() => readJson(HCE_STORE, true));
  const [cardStatus, setCardStatus] = useState<CardAccessStatus>(() => readJson(STATUS_STORE, "valid"));
  const [forceOffline, setForceOffline] = useState<boolean>(() => readJson(OFFLINE_STORE, false));
  const cardValid = cardStatus === "valid";
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [nativeOnline, setNativeOnline] = useState<boolean>(() => (typeof navigator !== "undefined" ? navigator.onLine : true));
  // serwer odpowiedział w ostatnich 30 s – to pewniejsze niż stan sieci z Androida
  const [serverAt, setServerAt] = useState(0);
  // Android mówi „offline” → od razu offline; serwer odpowiedział w ostatnich 10 s → online mimo fałszywego „offline”
  const isOnline = !forceOffline && (nativeOnline || Date.now() - serverAt < 10_000);
  const [now, setNow] = useState(() => Date.now());
  const [code, setCode] = useState<string | null>(null);
  const [qrRefreshing, setQrRefreshing] = useState(false);
  const [zoomQr, setZoomQr] = useState(false);

  const [scanSuccess, setScanSuccess] = useState<{
    channel: "nfc" | "qr";
    code: string;
    time: string;
  } | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const checkUpdateRef = useRef<((force?: boolean) => Promise<void>) | null>(null);
  const profileRef = useRef<CardProfile>(DEFAULT_PROFILE);
  const saveProfileRef = useRef<((p: CardProfile) => void) | null>(null);
  const seenScan = useRef<number | null | undefined>(undefined);

  // Referencje do płynnego 60fps efektu 3D żyroskopu bez re-renderów Reacta
  const heroZoneRef = useRef<HTMLDivElement>(null);
  const heroTiltRef = useRef<HTMLDivElement>(null);
  const holoGlareRef = useRef<HTMLDivElement>(null);

  const [nfcStatus, setNfcStatus] = useState<NfcStatus>({
    supported: false,
    enabled: false,
    hceSupported: false,
    hceEnabled: true,
    readerActive: false,
    currentCode: "",
    tapCount: 0,
    lastTapAt: 0,
    lastCommand: "",
    online: true,
  });
  const [lastTag, setLastTag] = useState<NfcTagReadEvent | null>(null);

  const saveProfile = useCallback((next: CardProfile) => {
    setProfile(next);
    try {
      localStorage.setItem(PROFILE_STORE, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  const saveCardKey = useCallback((next: CardKey) => {
    setCardKey(next);
    setPaired(true);
    try {
      localStorage.setItem(KEY_STORE, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  // parowanie z „Moja karta” (aptid.pl): aptkarta://pair?d=<base64url JSON {key, who, photo}>
  useEffect(() => {
    const apply = (url?: string | null) => {
      if (!url || !url.startsWith("aptkarta://pair")) return;
      try {
        const d = new URL(url.replace("aptkarta://", "https://x/")).searchParams.get("d") || "";
        const b = atob(d.replace(/-/g, "+").replace(/_/g, "/"));
        const json = new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0)));
        const obj = JSON.parse(json) as { photo?: string | null; base?: string };
        if (obj.base) localStorage.setItem("apt-proto-base", obj.base);
        window.setTimeout(() => void checkUpdateRef.current?.(true), 500);
        const parsed = parseAptImportJson(json);
        if (parsed.cardKey) saveCardKey({ ...DEFAULT_CARD_KEY, ...parsed.cardKey } as CardKey);
        if (parsed.profile) saveProfile({ ...DEFAULT_PROFILE, ...parsed.profile, photoDataUrl: obj.photo || null } as CardProfile);
        const st = (JSON.parse(json).who?.card_status as CardAccessStatus | undefined) ?? "valid";
        changeCardStatusRef.current?.(st);
      } catch {
        /* zły link – zostaje poprzednia karta */
      }
    };
    CapApp.getLaunchUrl().then((r) => apply(r?.url)).catch(() => undefined);
    const h = CapApp.addListener("appUrlOpen", (e) => apply(e.url));
    return () => {
      h.then((x) => x.remove()).catch(() => undefined);
    };
  }, [saveCardKey, saveProfile]);

  const toggleHce = useCallback((enabled: boolean) => {
    setHceEnabled(enabled);
    try {
      localStorage.setItem(HCE_STORE, JSON.stringify(enabled));
    } catch {
      /* ignore */
    }
  }, []);

  const changeCardStatusRef = useRef<((s: CardAccessStatus) => void) | null>(null);
  const changeCardStatus = useCallback((status: CardAccessStatus) => {
    setCardStatus(status);
    try {
      localStorage.setItem(STATUS_STORE, JSON.stringify(status));
    } catch {
      /* ignore */
    }
  }, []);

  changeCardStatusRef.current = changeCardStatus;
  profileRef.current = profile;
  saveProfileRef.current = saveProfile;
  const toggleForceOffline = useCallback((offline: boolean) => {
    setForceOffline(offline);
    try {
      localStorage.setItem(OFFLINE_STORE, JSON.stringify(offline));
    } catch {
      /* ignore */
    }
  }, []);

  const resetDemo = useCallback(() => {
    localStorage.removeItem(PROFILE_STORE);
    localStorage.removeItem(KEY_STORE);
    localStorage.removeItem(HCE_STORE);
    localStorage.removeItem(STATUS_STORE);
    localStorage.removeItem(OFFLINE_STORE);
    setProfile(DEFAULT_PROFILE);
    setCardKey(DEFAULT_CARD_KEY);
    setHceEnabled(true);
    setCardStatus("valid");
    setForceOffline(false);
    setPaired(false);
    notifications.show({ message: "Zresetowano pamięć prototypu." });
  }, []);

  // rozłączenie: karta znika z telefonu (np. przy oddaniu służbowego telefonu); NFC przestaje nadawać
  const disconnect = useCallback(() => {
    if (!window.confirm("Rozłączyć kartę? Zniknie z tego telefonu. Połączysz ją ponownie z „Moja karta” w APT iD.")) return;
    for (const k of [PROFILE_STORE, KEY_STORE, STATUS_STORE, "apt-proto-photo-v"]) localStorage.removeItem(k);
    void AptNfc.setPayload({ code: "", enabled: false, key: "" }).catch(() => undefined);
    setProfile(DEFAULT_PROFILE);
    setCardKey(DEFAULT_CARD_KEY);
    setCardStatus("valid");
    setPaired(false);
    setDrawerOpen(false);
    notifications.show({ message: "Karta rozłączona." });
  }, []);

  const refreshNfc = useCallback(async () => {
    try {
      const s = await AptNfc.getStatus();
      setNfcStatus(s);
      if (isNativeAndroid) {
        setNativeOnline(s.online);
      }
    } catch {
      /* ignore */
    }
  }, []);

  const playSuccessChime = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const nowAt = ctx.currentTime;
      const tone = (freq: number, start: number, dur: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + dur);
      };
      tone(880, nowAt, 0.11);
      tone(1318.5, nowAt + 0.09, 0.22);
      window.setTimeout(() => void ctx.close().catch(() => undefined), 500);
    } catch {
      /* ignore */
    }
  }, []);

  const triggerScanSuccess = useCallback(
    (channel: "nfc" | "qr", scannedCode: string) => {
      if (scanTimerRef.current) window.clearTimeout(scanTimerRef.current);
      setZoomQr(false);
      setScanSuccess({
        channel,
        code: scannedCode,
        time: new Date().toLocaleTimeString("pl-PL"),
      });
      navigator.vibrate?.([70, 50, 130]);
      playSuccessChime();
      scanTimerRef.current = window.setTimeout(() => {
        setScanSuccess(null);
      }, 3000);
    },
    [playSuccessChime],
  );

  // potwierdzenie odczytu z serwera APT iD (skan kodu QR albo NFC innym telefonem): pytamy co 3 s, gdy aplikacja jest na ekranie
  useEffect(() => {
    const base = localStorage.getItem("apt-proto-base");
    if (!base || !code || forceOffline || !paired) return;
    let stop = false;
    const tick = async () => {
      if (stop || document.visibilityState !== "visible") return;
      try {
        const r = await fetch(`${base}/api/employees/card-scan?code=${encodeURIComponent(code)}`);
        setServerAt(Date.now());
        if (!r.ok) return;
        const d = (await r.json()) as {
          at: number | null;
          channel: "nfc" | "qr" | null;
          card_status?: CardAccessStatus;
          first_name?: string | null;
          last_name?: string | null;
          number?: string | null;
          agency?: string | null;
          department?: string | null;
          position?: string | null;
          photo_version?: string | null;
        };
        // stan i dane karty z serwera: blokada przez kadry, zwolnienie, nowe nazwisko, stanowisko, zdjęcie
        if (d.card_status) changeCardStatusRef.current?.(d.card_status);
        if (d.first_name !== undefined) {
          const prev = profileRef.current;
          const next = {
            ...prev,
            first_name: d.first_name ?? "",
            last_name: d.last_name ?? "",
            number: d.number ?? prev.number,
            agency: d.agency ?? "",
            department: d.department ?? "",
            position: d.position ?? "",
          };
          if (JSON.stringify(next) !== JSON.stringify(prev)) saveProfileRef.current?.(next);
          const pv = d.photo_version ?? "";
          if (pv !== (localStorage.getItem("apt-proto-photo-v") ?? "")) {
            localStorage.setItem("apt-proto-photo-v", pv);
            let photo: string | null = null;
            if (pv) {
              const ph = await fetch(`${base}/api/employees/card-photo?code=${encodeURIComponent(code)}`);
              if (ph.ok) {
                const blob = await ph.blob();
                photo = await new Promise<string>((res) => {
                  const fr = new FileReader();
                  fr.onload = () => res(String(fr.result));
                  fr.readAsDataURL(blob);
                });
              }
            }
            saveProfileRef.current?.({ ...profileRef.current, photoDataUrl: photo });
          }
        }
        if (seenScan.current === undefined) seenScan.current = d.at;
        else if (d.at && d.at !== seenScan.current) {
          seenScan.current = d.at;
          triggerScanSuccess(d.channel === "nfc" ? "nfc" : "qr", code);
        }
      } catch {
        setServerAt(0); // bez odpowiedzi serwera – stan sieci tylko z Androida
      }
    };
    void tick();
    const h = window.setInterval(tick, 3000);
    return () => {
      stop = true;
      window.clearInterval(h);
    };
  }, [code, forceOffline, paired, triggerScanSuccess]);

  // aktualizacja z serwera APT iD: przy starcie, po powrocie na ekran i co 6 godzin
  const [update, setUpdate] = useState<{ name: string; url: string } | null>(null);
  const [updating, setUpdating] = useState(false);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  useEffect(() => {
    if (!isNativeAndroid) return;
    CapApp.getInfo()
      .then((i) => setAppVersion(i.version))
      .catch(() => undefined);
  }, []);
  // adres serwera z parowania; bez niego – serwer produkcyjny (aktualizacja działa także przed połączeniem karty)
  const [updState, setUpdState] = useState<string>("");
  const lastCheck = useRef(0);
  const checkUpdate = useCallback(async (force = false) => {
    if (!isNativeAndroid || (!force && Date.now() - lastCheck.current < 60_000)) return;
    lastCheck.current = Date.now();
    const base = localStorage.getItem("apt-proto-base") || "https://aptid.pl";
    setUpdState("Sprawdzanie…");
    try {
      const [info, res] = await Promise.all([CapApp.getInfo(), fetch(`${base}/api/app-updates/android`)]);
      setServerAt(Date.now());
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const r = (await res.json()) as { version_code: number | null; version_name: string | null; url: string | null };
      if (r.version_code && r.url && r.version_code > Number(info.build)) {
        setUpdate({ name: r.version_name ?? String(r.version_code), url: base + r.url });
        setUpdState(`Dostępna wersja ${r.version_name ?? r.version_code}`);
      } else {
        setUpdate(null);
        setUpdState(`Masz najnowszą wersję (serwer: ${r.version_name ?? "brak"})`);
      }
    } catch (e) {
      setUpdState(`Nie udało się sprawdzić (${base}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }, []);
  checkUpdateRef.current = checkUpdate;
  useEffect(() => {
    void checkUpdate();
    const onVis = () => document.visibilityState === "visible" && void checkUpdate();
    document.addEventListener("visibilitychange", onVis);
    const h = window.setInterval(() => void checkUpdate(), 6 * 3600_000);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.clearInterval(h);
    };
  }, [checkUpdate]);
  const runUpdate = async () => {
    if (!update) return;
    setUpdating(true);
    try {
      await AptNfc.installUpdate({ url: update.url });
    } catch (e) {
      notifications.show({ color: "orange", message: e instanceof Error ? e.message : String(e) });
    } finally {
      setUpdating(false);
    }
  };

  // Wykrywanie stanu sieci online / offline (natywny Android ConnectivityManager + fallback Web)
  useEffect(() => {
    const onOnline = () => {
      if (!isNativeAndroid) setNativeOnline(true);
    };
    const onOffline = () => {
      if (!isNativeAndroid) setNativeOnline(false);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    const netSub = AptNfc.addListener("networkChange", (ev) => {
      setNativeOnline(ev.online);
      if (!ev.online) setServerAt(0);
    });
    const nfcSub = AptNfc.addListener("nfcState", (st) => {
      setNfcStatus(st);
      setNativeOnline(st.online);
    });
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      void netSub.then((h) => h.remove());
      void nfcSub.then((h) => h.remove());
    };
  }, []);

  // Podpięcie pod żyroskop (natywny AptMotion na Androidzie + fallback podglądu na komputerze)
  useEffect(() => {
    const applyTilt = (nx: number, ny: number) => {
      const tiltEl = heroTiltRef.current;
      const glareEl = holoGlareRef.current;
      if (!tiltEl || !glareEl) return;
      const rx = (-ny * 7).toFixed(2);
      const ry = (nx * 9).toFixed(2);
      tiltEl.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg) scale(1.03)`;
      const gx = Math.round((nx * 0.5 + 0.5) * 100);
      const gy = Math.round((ny * 0.5 + 0.5) * 100);
      glareEl.style.opacity = "1";
      glareEl.style.background = `radial-gradient(circle 160px at ${gx}% ${gy}%, rgba(255,255,255,0.28), transparent 70%)`;
    };

    let motionHandle: { remove: () => Promise<void> } | null = null;
    if (isNativeAndroid) {
      AptMotion.addListener("tilt", (ev) => applyTilt(ev.x, ev.y)).then((h) => {
        motionHandle = h;
      });
      AptMotion.start().catch(() => undefined);
    }

    const onPointerMove = (e: PointerEvent) => {
      const zone = heroZoneRef.current;
      if (!zone) return;
      const rect = zone.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      applyTilt(Math.max(-1, Math.min(1, nx)), Math.max(-1, Math.min(1, ny)));
    };
    const onPointerLeave = () => {
      if (heroTiltRef.current) heroTiltRef.current.style.transform = "rotateX(0deg) rotateY(0deg) scale(1)";
      if (holoGlareRef.current) holoGlareRef.current.style.opacity = "0";
    };

    const zone = heroZoneRef.current;
    if (!isNativeAndroid && zone) {
      zone.addEventListener("pointermove", onPointerMove);
      zone.addEventListener("pointerleave", onPointerLeave);
    }

    return () => {
      if (motionHandle) void motionHandle.remove();
      if (isNativeAndroid) void AptMotion.stop().catch(() => undefined);
      if (!isNativeAndroid && zone) {
        zone.removeEventListener("pointermove", onPointerMove);
        zone.removeEventListener("pointerleave", onPointerLeave);
      }
    };
  }, []);

  // Odliczanie co sekundę
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const at = (now + (cardKey.offset ?? 0)) / 1000;
  const win = Math.floor(at / cardKey.window);
  const left = Math.ceil(cardKey.window - (at % cardKey.window));

  useEffect(() => {
    if (cardKey.mode === "static") {
      setCode(cardKey.staticCode?.trim() || null);
      return;
    }
    let live = true;
    codeFor(cardKey, win)
      .then((c) => {
        if (!live) return;
        setCode((prev) => {
          if (prev && prev !== c) {
            setQrRefreshing(true);
            window.setTimeout(() => setQrRefreshing(false), 450);
          }
          return c;
        });
      })
      .catch(() => {
        if (live) setCode(null);
      });
    return () => {
      live = false;
    };
  }, [cardKey, win]);

  useEffect(() => {
    if (!code) return;
    AptNfc.setPayload({
      code,
      enabled: paired && hceEnabled && cardValid,
      ...(paired && cardKey.mode !== "static" && cardKey.key
        ? { key: cardKey.key, prefix: cardKey.prefix, number: cardKey.number, window: cardKey.window, offset: cardKey.offset ?? 0 }
        : {}),
    })
      .then((s) => {
        setNfcStatus(s);
        if (isNativeAndroid) setNativeOnline(s.online);
      })
      .catch(() => undefined);
  }, [code, hceEnabled, cardValid]);

  useEffect(() => {
    try {
      const lockFn = (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock;
      lockFn?.call(screen.orientation, "portrait").catch(() => undefined);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    refreshNfc();
    const subPromise = AptNfc.addListener("nfcTap", (ev) => {
      setNfcStatus((prev) => ({
        ...prev,
        tapCount: ev.tapCount,
        lastTapAt: ev.timestamp,
        lastCommand: ev.command,
      }));
      triggerScanSuccess("nfc", ev.code);
    });
    const readPromise = AptNfc.addListener("nfcTagRead", (ev) => {
      setLastTag(ev);
      if (!ev.error && (ev.apduCode || ev.ndefText)) {
        triggerScanSuccess("nfc", ev.apduCode ?? ev.ndefText ?? "");
      } else {
        navigator.vibrate?.(60);
        notifications.show({
          color: ev.error ? "orange" : "blue",
          title: "Odczytano tag NFC",
          message: ev.apduCode ?? ev.ndefText ?? `UID: ${ev.uid}`,
        });
      }
    });
    const onFocus = () => refreshNfc();
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      subPromise.then((h) => h.remove());
      readPromise.then((h) => h.remove());
    };
  }, [refreshNfc, triggerScanSuccess]);

  // Wake Lock + auto-jasność 100% przy powiększonym kodzie QR
  useEffect(() => {
    void AptNfc.setMaxBrightness({ max: zoomQr }).catch(() => undefined);
    if (!zoomQr || !("wakeLock" in navigator)) {
      return () => {
        if (zoomQr) void AptNfc.setMaxBrightness({ max: false }).catch(() => undefined);
      };
    }
    let lock: { release: () => Promise<void> } | null = null;
    (navigator as unknown as { wakeLock: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock
      .request("screen")
      .then((l) => (lock = l))
      .catch(() => undefined);
    return () => {
      void AptNfc.setMaxBrightness({ max: false }).catch(() => undefined);
      void lock?.release().catch(() => undefined);
    };
  }, [zoomQr]);

  const initials = `${profile.first_name[0] ?? ""}${profile.last_name[0] ?? ""}`.toUpperCase() || "AP";
  const fullName = `${profile.first_name} ${profile.last_name}`.trim() || "Pracownik";

  const nfcReady = cardValid && hceEnabled && (!isNativeAndroid || (nfcStatus.supported && nfcStatus.enabled));
  const nfcDisabledInAndroid = cardValid && hceEnabled && isNativeAndroid && nfcStatus.supported && !nfcStatus.enabled;
  const nfcUnsupported = isNativeAndroid && !nfcStatus.supported;

  const nfcZoneClass =
    cardStatus === "blocked"
      ? "nfc-zone is-blocked"
      : cardStatus === "invalid"
        ? "nfc-zone is-invalid"
        : nfcReady
          ? "nfc-zone is-ready"
          : "nfc-zone is-warn";

  const nfcTitle =
    cardStatus === "blocked"
      ? "Karta czasowo zablokowana"
      : cardStatus === "invalid"
        ? "Karta nieważna — brak dostępu"
        : !hceEnabled
          ? "NFC jest wstrzymane"
          : nfcUnsupported
            ? "Brak modułu NFC"
            : nfcDisabledInAndroid
              ? "NFC jest wyłączone"
              : "Zbliż do czytnika NFC";

  const nfcSub =
    cardStatus === "blocked"
      ? "Wstrzymana przez kadry lub urlop"
      : cardStatus === "invalid"
        ? "Zakończenie zatrudnienia"
        : !hceEnabled
          ? "Włącz nadawanie w ustawieniach"
          : nfcUnsupported
            ? "Użyj kodu QR poniżej"
            : nfcDisabledInAndroid
              ? "Włącz NFC lub pokaż kod QR"
              : nfcStatus.tapCount > 0
                ? `Odczyty: ${nfcStatus.tapCount} · działa bez internetu`
                : "Działa także bez internetu";

  return (
    <main className="pass-root">
      {update && (
        <div className="upd-bar" role="status">
          <span>Dostępna aktualizacja aplikacji ({update.name})</span>
          <button type="button" className="upd-btn" onClick={runUpdate} disabled={updating}>
            {updating ? "Pobieranie…" : "Zaktualizuj"}
          </button>
        </div>
      )}
      {!paired ? (
        <section className="onb" aria-label="Połącz kartę">
          <button type="button" className="hero-icon-btn onb-gear" aria-label="Ustawienia" onClick={() => setDrawerOpen(true)}>
            <IconSettings size={16} />
          </button>
          <div className="onb-icon" aria-hidden>
            <IconNfc size={40} />
          </div>
          <h1 className="onb-title">Połącz kartę z APT iD</h1>
          <p className="onb-text">Aplikacja pokaże Twoją kartę pracownika i nada kod przez NFC – także bez internetu.</p>
          <ol className="onb-steps">
            <li>Otwórz APT iD w Chrome na tym telefonie i zaloguj się.</li>
            <li>Wejdź w „Moja karta”.</li>
            <li>Dotknij „Połącz z aplikacją NFC”.</li>
          </ol>
          <button type="button" className="onb-btn" onClick={() => void AptNfc.openUrl({ url: `${localStorage.getItem("apt-proto-base") || "https://aptid.pl"}/moje-konto/karta` })}>
            Otwórz APT iD
          </button>
        </section>
      ) : (
        <>
      {/* GÓRA: FULL-BLEED PORTRET + ŻYROSKOP 3D (STAŁA WYSOKOŚĆ) */}
      <section className="hero-zone" ref={heroZoneRef} aria-label="Dane pracownika">
        <div className="hero-tilt" ref={heroTiltRef}>
          {profile.photoDataUrl ? (
            <img src={profile.photoDataUrl} alt="" className="hero-photo" />
          ) : (
            <div className="hero-initials-bg" aria-hidden>
              {initials}
            </div>
          )}
          <div className="hero-glare" ref={holoGlareRef} />
          <div className="hero-shimmer" />
          <div className="hero-scrim" />
        </div>

        <div className="hero-top">
          <span className={isOnline ? "net-pill" : "net-pill is-offline"}>
            <span className="net-dot" aria-hidden />
            <span>{isOnline ? "Online" : "Brak internetu"}</span>
          </span>

          <div className="hero-pill-row">
            <span
              className={
                cardStatus === "valid"
                  ? "valid-pill"
                  : cardStatus === "blocked"
                    ? "valid-pill is-blocked"
                    : "valid-pill is-invalid"
              }
            >
              <span className="valid-dot" aria-hidden />
              {cardStatus === "valid" ? "Karta ważna" : cardStatus === "blocked" ? "Karta zablokowana" : "Karta nieważna"}
            </span>
            <button
              type="button"
              className="hero-icon-btn"
              aria-label="Zmień motyw"
              onClick={() => setColorScheme(colorScheme === "dark" ? "light" : "dark")}
            >
              {colorScheme === "dark" ? <IconSun size={16} /> : <IconMoon size={16} />}
            </button>
            <button
              type="button"
              className="hero-icon-btn"
              aria-label="Ustawienia i NFC"
              onClick={() => setDrawerOpen(true)}
            >
              <IconSettings size={16} />
            </button>
          </div>
        </div>

        <div className="hero-identity">
          <div className="hero-org">
            {profile.agency || "Agencja"}
            {profile.department ? ` · ${profile.department}` : ""}
          </div>
          <div className="hero-name">{fullName}</div>
          <div className="hero-subrow">
            <span>{profile.position || "Stanowisko"}</span>
            <span className="hero-num">Nr {profile.number || "—"}</span>
          </div>
        </div>
      </section>

      {/* DÓŁ: WYSUWANY ARKUSZ (STAŁA POZYCJA PODZIAŁU) */}
      <section className="pass-sheet" aria-label="Strefa dostępu NFC i QR">
        <div className="sheet-handle" aria-hidden />

        {/* STREFA NFC (STAŁA WYSOKOŚĆ 76px) */}
        <div className={nfcZoneClass}>
          {nfcReady && <div className="nfc-sweep" aria-hidden />}
          <div className="nfc-left">
            <div className="nfc-sonar" aria-hidden>
              {nfcReady && <span className="nfc-orbit-ring" />}
              <span className="nfc-orbit-inner">
                {cardStatus === "blocked" ? (
                  <IconLock size={21} />
                ) : cardStatus === "invalid" ? (
                  <IconBan size={21} />
                ) : (
                  <IconNfc size={21} />
                )}
              </span>
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="nfc-title">{nfcTitle}</div>
              <div className="nfc-sub">{nfcSub}</div>
            </div>
          </div>

          {!cardValid ? (
            <button type="button" className="nfc-action-pill" onClick={() => setDrawerOpen(true)}>
              {cardStatus === "blocked" ? "Wstrzymana" : "Nieaktywna"}
            </button>
          ) : nfcDisabledInAndroid ? (
            <button type="button" className="nfc-action-pill" onClick={() => AptNfc.openNfcSettings()}>
              Włącz
            </button>
          ) : (
            <button type="button" className="nfc-action-pill" onClick={() => setDrawerOpen(true)}>
              {nfcReady ? "Gotowe" : "Ustaw"}
            </button>
          )}
        </div>

        {/* STREFA QR */}
        <div className="qr-panel">
          <div className="qr-top">
            <span className="qr-label">
              <IconQrcode size={15} />
              Kod QR do skanera
            </span>
            <span className="qr-token">{cardValid ? (code ?? "—") : cardStatus === "blocked" ? "ZABLOKOWANA" : "NIEWAŻNA"}</span>
          </div>

          {!cardValid ? (
            <>
              <div className={cardStatus === "blocked" ? "qr-invalid-box is-blocked" : "qr-invalid-box"}>
                {cardStatus === "blocked" ? <IconLock size={32} color="var(--nfc-warn-border)" /> : <IconBan size={32} color="#A3322A" />}
                <div style={{ fontSize: 15, fontWeight: 800 }}>
                  {cardStatus === "blocked" ? "Karta jest czasowo zablokowana" : "Karta jest nieważna"}
                </div>
                <div style={{ fontSize: 12, opacity: 0.85 }}>
                  {cardStatus === "blocked"
                    ? "Wejście wstrzymane (np. urlop lub decyzja kadr). Skontaktuj się z kadrami."
                    : "Konto nieaktywne po zakończeniu zatrudnienia. Kod QR i NFC są wyłączone."}
                </div>
              </div>
              <div className={isOnline ? "conn-strip" : "conn-strip is-offline"}>
                <span className="conn-left">
                  <span className="conn-dot" aria-hidden />
                  <span>{isOnline ? "Czas zsynchronizowany" : "Brak internetu — tryb offline"}</span>
                </span>
                <span className="conn-chip">
                  {isOnline ? new Date(now + (cardKey.offset ?? 0)).toLocaleTimeString("pl-PL") : "Offline"}
                </span>
              </div>
            </>
          ) : code ? (
            <>
              <button type="button" className="qr-tap-btn" aria-label="Powiększ kod QR" onClick={() => setZoomQr(true)}>
                <div className={qrRefreshing ? "qr-white-frame is-refreshing" : "qr-white-frame"}>
                  <QrSvg value={code} />
                </div>
              </button>

              <div className="qr-bottom-wrap">
                {cardKey.mode !== "static" && (
                  <div className="qr-ring-pill">
                    <span>Dotknij kodu, aby powiększyć</span>
                    <span className={left <= 10 ? "qr-ring-right is-urgent" : "qr-ring-right"}>
                      <svg viewBox="0 0 24 24" className="qr-ring-svg" aria-hidden>
                        <circle cx="12" cy="12" r="9" fill="none" stroke="rgba(148,163,184,0.3)" strokeWidth="3" />
                        <circle
                          className="qr-ring-arc"
                          cx="12"
                          cy="12"
                          r="9"
                          fill="none"
                          style={{ stroke: left <= 10 ? "var(--ring-urgent)" : "var(--ring)" }}
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeDasharray="56.55"
                          strokeDashoffset={56.55 * (1 - left / cardKey.window)}
                        />
                      </svg>
                      <span key={left} className="sec-tick">
                        {left} s
                      </span>
                    </span>
                  </div>
                )}

                <div className={isOnline ? "conn-strip" : "conn-strip is-offline"}>
                  <span className="conn-left">
                    <span className="conn-dot" aria-hidden />
                    <span>{isOnline ? "Czas zsynchronizowany" : "Brak internetu — karta i NFC działają"}</span>
                  </span>
                  <span className="conn-chip">
                    {isOnline ? new Date(now + (cardKey.offset ?? 0)).toLocaleTimeString("pl-PL") : "Offline"}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div style={{ margin: "auto", textAlign: "center", fontSize: 13 }}>
              Nieprawidłowy klucz Base64 — popraw w ustawieniach.
            </div>
          )}
        </div>
      </section>

      {/* POWIĘKSZONY KOD QR */}
      <Modal
        opened={zoomQr}
        onClose={() => setZoomQr(false)}
        fullScreen
        aria-label="Kod QR do skanera"
        withCloseButton={false}
        transitionProps={{ duration: 0 }}
        classNames={{ content: "ui-vcard-zoom-code", body: "ui-vcard-zoom-body" }}
      >
        <div className="zoom-top-row">
          <span>Pełna jasność ekranu</span>
          <span className="ui-mono">Nr {profile.number || "—"}</span>
        </div>
        {code && (
          <button type="button" className="zoom-center-tap" aria-label="Zamknij" onClick={() => setZoomQr(false)}>
            <div className="zoom-qr-box">
              <QrSvg value={code} />
            </div>
            {cardKey.mode !== "static" && (
              <div className="qr-ring-pill" style={{ maxWidth: 260, background: "var(--qr-box-bg)", borderColor: "var(--qr-box-border)", color: "var(--sheet-muted)" }}>
                <span className="ui-mono" style={{ fontWeight: 700, color: "var(--sheet-fg)" }}>
                  {code}
                </span>
                <span className={left <= 10 ? "qr-ring-right is-urgent" : "qr-ring-right"} style={{ color: left <= 10 ? "var(--ring-urgent)" : "var(--sheet-fg)" }}>
                  <svg viewBox="0 0 24 24" className="qr-ring-svg" aria-hidden>
                    <circle cx="12" cy="12" r="9" fill="none" stroke="rgba(148,163,184,0.35)" strokeWidth="3" />
                    <circle
                      className="qr-ring-arc"
                      cx="12"
                      cy="12"
                      r="9"
                      fill="none"
                      style={{ stroke: left <= 10 ? "var(--ring-urgent)" : "var(--ring)" }}
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeDasharray="56.55"
                      strokeDashoffset={56.55 * (1 - left / cardKey.window)}
                    />
                  </svg>
                  <span>{left} s</span>
                </span>
              </div>
            )}
          </button>
        )}
        <Button fullWidth radius="lg" size="md" variant="default" onClick={() => setZoomQr(false)}>
          Zamknij
        </Button>
      </Modal>

      {/* PRZEPROJEKTOWANY EKRAN SUKCESU SKANOWANIA */}
      {scanSuccess && (
        <div
          className="scan-success-overlay"
          role="status"
          aria-live="assertive"
          onClick={() => {
            if (scanTimerRef.current) window.clearTimeout(scanTimerRef.current);
            setScanSuccess(null);
          }}
        >
          <div className="success-top">
            <span className="success-channel-pill">
              {scanSuccess.channel === "nfc" ? "Odczyt przez NFC" : "Odczyt kodu QR"}
            </span>
            <span className="ui-mono">{scanSuccess.time}</span>
          </div>

          <div className="success-center">
            <div className="success-circle">
              <span className="success-ring-1" aria-hidden />
              <span className="success-ring-2" aria-hidden />
              {BURST_DOTS.map((d) => (
                <span
                  key={d.id}
                  className="burst-dot"
                  style={{ "--tx": d.tx, "--ty": d.ty } as React.CSSProperties}
                  aria-hidden
                />
              ))}
              <svg viewBox="0 0 36 36" width="52" height="52" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                <path className="check-draw" d="M8 19l7 7 13-14" />
              </svg>
            </div>

            <div className="success-card-up">
              <div className="success-title">Karta zeskanowana poprawnie</div>
              <div className="success-desc">
                {scanSuccess.channel === "nfc"
                  ? "Czytnik zbliżeniowy odebrał ważny kod karty"
                  : "Skaner przy bramce potwierdził Twój kod QR"}
              </div>
            </div>

            <div className="success-person-box success-card-up">
              <div className="success-avatar">
                {profile.photoDataUrl ? <img src={profile.photoDataUrl} alt="" /> : initials}
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 16, fontWeight: 800, lineHeight: "20px" }}>{fullName}</div>
                <div style={{ fontSize: 12, color: "#D5E5D4", marginTop: 2 }}>
                  {profile.agency || "Agencja"}
                  {profile.department ? ` · ${profile.department}` : ""}
                </div>
                <div className="ui-mono" style={{ fontSize: 12, color: "#AFCFB0", marginTop: 3 }}>
                  Nr {profile.number || "—"} · {scanSuccess.code}
                </div>
              </div>
            </div>
          </div>

          <button type="button" className="success-back-btn success-card-up">
            Wróć do karty
          </button>
        </div>
      )}

        </>
      )}
      <PrototypeDrawer
        appVersion={appVersion}
        paired={paired}
        onDisconnect={disconnect}
        updateState={updState}
        onCheckUpdate={() => void checkUpdate(true)}
        opened={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        profile={profile}
        cardKey={cardKey}
        currentCode={code}
        hceEnabled={hceEnabled}
        cardStatus={cardStatus}
        forceOffline={forceOffline}
        nfcStatus={nfcStatus}
        lastTag={lastTag}
        onSaveProfile={saveProfile}
        onSaveCardKey={saveCardKey}
        onToggleHce={toggleHce}
        onChangeCardStatus={changeCardStatus}
        onToggleForceOffline={toggleForceOffline}
        onRefreshNfc={refreshNfc}
        onResetDemo={resetDemo}
        onSimulateScan={(channel) => {
          setDrawerOpen(false);
          triggerScanSuccess(channel, code ?? "APT2.DEMO");
        }}
      />
    </main>
  );
}
