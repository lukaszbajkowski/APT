export interface CardKey {
  prefix: string;
  number: number;
  key: string; // base64(32 bytes)
  window: number; // seconds (default 60)
  offset?: number; // serverNowMs - localNowMs
  mode?: "hmac" | "static";
  staticCode?: string;
}

export interface CardProfile {
  number: string; // display number, e.g. "004217"
  first_name: string;
  last_name: string;
  agency: string;
  department: string;
  position: string;
  photoDataUrl: string | null;
}

// Przykładowy klucz testowy (32 bajty w Base64) — do działania prototypu offline
export const DEFAULT_CARD_KEY: CardKey = {
  prefix: "APT2",
  number: 4217,
  key: "cHJvdG90eXBlLWFwdC1rYXJ0YS1uZmMtaG1hYy1rZXkx",
  window: 60,
  offset: 0,
};

export const DEFAULT_PROFILE: CardProfile = {
  number: "004217",
  first_name: "Aleksandra",
  last_name: "Konstantynowicz-Wiśniewska",
  agency: "Agencja Pracy Tymczasowej Personel Service",
  department: "Magazyn centralny",
  position: "Operator wózka widłowego",
  photoDataUrl: null,
};

export function base32(bytes: Uint8Array): string {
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

export async function codeFor(k: CardKey, win: number): Promise<string> {
  const raw = Uint8Array.from(atob(k.key), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(win))));
  return `${k.prefix}.${k.number}.${base32(mac.slice(0, 5))}`;
}

/** Weryfikacja kodu APT2 (analogicznie do backend/app/vcard.py: SKEW = 1 okno). */
export async function verifyCardCode(k: CardKey, rawCode: string, nowSec = Date.now() / 1000): Promise<{ valid: boolean; reason: string }> {
  const parts = rawCode.trim().toUpperCase().split(".");
  if (parts.length !== 3 || parts[0] !== k.prefix.toUpperCase() || !/^\d+$/.test(parts[1])) {
    return { valid: false, reason: "Nieznany format (oczekiwano APT2.numer.kod)" };
  }
  const num = Number(parts[1]);
  if (num !== k.number) {
    return { valid: false, reason: `Inny numer karty (${num} ≠ ${k.number})` };
  }
  const win = Math.floor(nowSec / k.window);
  for (const delta of [-1, 0, 1]) {
    const expected = await codeFor(k, win + delta);
    if (expected === rawCode.trim().toUpperCase()) {
      return { valid: true, reason: delta === 0 ? "Kod aktualny (okno bieżące)" : `Kod zaakceptowany (tolerancja okna ${delta > 0 ? "+1" : "-1"})` };
    }
  }
  return { valid: false, reason: "Kod wygasł lub inny klucz HMAC" };
}

export function randomCardKeyBase64(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function looksLikeAptCode(value: string): boolean {
  return /^APT2\.\d+\.[A-Z2-7]+$/i.test(value.trim());
}

export function isValidBase64Key(value: string): boolean {
  try {
    const raw = atob(value.trim());
    return raw.length >= 16;
  } catch {
    return false;
  }
}

export function parseAptImportJson(rawText: string): { cardKey?: Partial<CardKey>; profile?: Partial<CardProfile> } {
  let text = rawText.trim().replace(/\s*=\s*\$\d+\s*$/, "").trim();
  let parsed: unknown = JSON.parse(text);
  if (typeof parsed === "string") {
    parsed = JSON.parse(parsed);
  }
  const obj = parsed as Record<string, unknown> | null;
  const ck =
    obj?.key && typeof obj.key === "object"
      ? (obj.key as Record<string, unknown>)
      : obj?.prefix && obj?.key
        ? obj
        : null;
  const who =
    obj?.who && typeof obj.who === "object"
      ? (obj.who as Record<string, unknown>)
      : obj?.first_name
        ? obj
        : null;
  if (!ck && !who) {
    throw new Error("Nie rozpoznano formatu apt-card-key ani apt-card-key-who.");
  }
  return {
    cardKey: ck
      ? {
          prefix: String(ck.prefix ?? "APT2"),
          number: Number(ck.number ?? 1),
          key: String(ck.key ?? ""),
          window: Number(ck.window ?? 60),
          offset: typeof ck.offset === "number" ? ck.offset : typeof ck.now === "number" ? ck.now * 1000 - Date.now() : 0,
          mode: "hmac",
        }
      : undefined,
    profile: who
      ? {
          number: String(who.number ?? ck?.number ?? ""),
          first_name: String(who.first_name ?? ""),
          last_name: String(who.last_name ?? ""),
          agency: String(who.agency ?? ""),
          department: String(who.department ?? ""),
          position: String(who.position ?? ""),
        }
      : undefined,
  };
}
