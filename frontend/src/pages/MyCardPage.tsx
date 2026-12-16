import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Skeleton, Stack } from "@mantine/core";
import qrcode from "qrcode-generator";
import { api, withAcct } from "../api";
import { PageHead, PageTitle } from "../components/Mobile";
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

  const d = mine.data ?? (mine.isError ? stored : null);
  const loading = (mine.isLoading && !d) || (keyQ.isLoading && !key);
  const head = phone ? <PageHead title={t("Moja karta")} /> : <PageTitle title={t("Moja karta")} description={t("Pokaż kod przy skanerze kart.")} />;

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
        <Skeleton className="ui-vcard" h={220} radius="md" />
        <Skeleton className="ui-vcard-code" h={300} radius="md" />
      </Stack>
    );

  const field = (label: string, value: string | null, mono = false) => (
    <div className="ui-vcard-f">
      <span className="ui-vcard-k">{label}</span>
      <span className={mono ? "ui-vcard-v ui-mono" : "ui-vcard-v"}>{value || "—"}</span>
    </div>
  );

  return (
    <Stack gap="md" className="ui-vcard-page">
      {head}
      <section className="ui-vcard" aria-label={t("Karta pracownika")}>
        <div className="ui-vcard-head">
          <span className="ui-vcard-kind">{t("Karta pracownika")}</span>
          <span className="ui-vcard-agency">{d.agency ?? ""}</span>
        </div>
        <div className="ui-vcard-body">
          <div className="ui-vcard-photo">
            {d.has_photo ? <img src={withAcct(`/api/me/photo?v=${d.photo_version}`)} alt="" /> : <span aria-hidden>{d.first_name[0]}{d.last_name[0]}</span>}
          </div>
          <div className="ui-vcard-fields">
            {field(t("Nazwisko"), d.last_name)}
            {field(t("Imię"), d.first_name)}
            {field(t("Stanowisko"), d.position)}
            {field(t("Wydział"), d.department)}
            {field(t("Nr karty"), d.number, true)}
          </div>
        </div>
      </section>
      <section className="ui-vcard-code" aria-label={t("Kod do skanera")}>
        {key && code ? (
          <>
            <QrSvg value={code} />
            <div className="ui-vcard-bar" aria-hidden>
              <i style={{ width: `${(left / key.window) * 100}%` }} />
            </div>
            <span className="ui-vcard-left" aria-live="off">
              {t("Nowy kod za {s} s · pokaż go przy skanerze", { s: left })}
            </span>
          </>
        ) : (
          <span className="ui-vcard-left">{t("Nie udało się wczytać kodu. Połącz się z internetem i otwórz kartę jeszcze raz.")}</span>
        )}
      </section>
      <p className="ui-vcard-note">{t("Kod zmienia się co minutę, więc stare zrzuty ekranu nie zadziałają. Karta działa także bez zasięgu.")}</p>
    </Stack>
  );
}
