import {
  AsYouType,
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js";
import { dateTimeText, shortTimeText } from "./lib/time";
// Cienka warstwa nad fetch: ciasteczko sesji idzie automatycznie,
// token CSRF dodajemy do każdego żądania zmieniającego dane.

export type Role =
  | "admin"
  | "hr"
  | "manager"
  | "viewer"
  | "agency"
  | "employee";

export interface Scope {
  agency_id: number | null;
  department_id: number | null;
}

export interface User {
  id: number;
  username: string;
  full_name: string;
  email: string | null;
  role: Role;
  is_active: boolean;
  must_change_password: boolean;
  locked_until: string | null;
  last_login_at: string | null;
  created_at: string;
  scopes: Scope[];
  agency_id?: number | null;
  mfa_enabled: boolean;
  mfa_required: boolean;
  /** konto testowe – administrator może je trwale usunąć */
  is_test?: boolean;
  language?: string | null;
  timezone?: string | null;
  timezone_manual?: boolean;
}

export interface Me {
  user: User;
  csrf_token: string;
  session_idle_minutes: number;
  mfa_pending: boolean;
  mfa_setup_required: boolean;
  recovery_codes_left: number;
  real_role?: Role | null;
  sim_role?: Role | null;
  sim_agency_id?: number | null;
  sim_department_id?: number | null;
  /** piaskownica demo (pasek, generator) / adres piaskownicy dla administratora / powrót do aplikacji */
  demo?: boolean;
  demo_url?: string | null;
  demo_home_url?: string | null;
  tour_pending?: boolean;
  /** „Pierwszy raz tutaj?” zamknięte – „phone:/ekran” / „desktop:/ekran” */
  seen_hints?: string[];
  nav_side?: "left" | "right" | "dock";
  prefs?: { start?: string; emp_cols?: string[]; emp_phones?: string[]; dock_size?: number; dock_mag?: number; dock_alpha?: number; dock_labels?: boolean; dock_items?: string[]; density?: "comfortable" | "compact"; msg_tab?: "new" | "in_progress" | "done"; motion?: "reduce"; sound_ring?: number; sound_msg?: boolean; quiet?: { start: string; end: string; weekend: boolean }; pins?: string[]; call_note?: boolean; call_note_missed?: boolean; pilot?: { agency_id: number; department_id?: number | null; start: string } };
}

export interface DictionaryItem {
  id: number;
  code: string | null;
  name: string;
  is_active: boolean;
  email?: string | null;
}

export interface PositionItem {
  id: number;
  name: string;
  department_id: number | null;
  is_active: boolean;
}

export interface CountryItem {
  id: number;
  name: string;
  iso_code: string | null;
  is_active: boolean;
}

export interface Ref {
  id: number;
  name: string;
}

export type Sex = "K" | "M";
export type EmployeeStatus = "active" | "terminated";

export interface Employee {
  id: number;
  /** czasowa blokada karty w aplikacji (kadry) */
  card_blocked?: boolean;
  contact_phone?: string | null;
  contact_email?: string | null;
  contact_phone_verified?: boolean;
  contact_email_verified?: boolean;
  contact_phone_abroad?: string | null;
  contact_phone_abroad_verified?: boolean;
  number: number;
  number_display: string;
  first_name: string;
  last_name: string;
  sex: Sex | null;
  birth_date: string | null;
  age: number | null;
  has_pesel: boolean;
  pesel_masked: string | null;
  country: Ref | null;
  agency: Ref | null;
  department: Ref | null;
  position: Ref | null;
  hire_date: string | null;
  termination_date: string | null;
  status: EmployeeStatus;
  notes: string | null;
  has_photo: boolean;
  photo_version: string | null;
  personal_data_visible: boolean;
  retention_until: string | null;
  retention_hold_until: string | null;
}

export interface DuplicateRef {
  id: number;
  number: string;
  name: string;
  archived?: boolean;
  termination_date?: string | null;
}

export type FieldType =
  | "text"
  | "textarea"
  | "date"
  | "select"
  | "checkbox"
  | "number";

export interface TemplateField {
  key: string;
  label: string;
  /** grupa w formularzu („Adres zamieszkania”) – wspólny nagłówek dla kolejnych pól */
  group?: string | null;
  type: FieldType;
  required: boolean;
  options: { value: string; label: string }[];
  help: string | null;
  format?: string | null;
  pattern?: string | null;
  collapsed?: boolean;
}

export interface DocTemplate {
  id: number;
  name: string;
  description: string | null;
  language: string;
  version: number;
  original_filename: string;
  variables: string[];
  builtins: string[];
  fields: TemplateField[];
  sensitive: boolean;
  allow_manager: boolean;
  strict_pdf: boolean;
  download_formats: DownloadFormats;
  is_active: boolean;
  updated_at: string;
}

export type DownloadFormats = "pdf" | "docx" | "both";

export const DOWNLOAD_FORMAT_LABELS: Record<DownloadFormats, string> = {
  pdf: "PDF",
  docx: "Word",
  both: "PDF i Word",
};

export interface GeneratedDoc {
  id: string;
  template_id: number | null;
  template_name: string;
  template_version: number;
  has_pdf: boolean;
  created_by_name: string | null;
  created_at: string;
  contains_sensitive: boolean;
  accessible: boolean;
  can_view: boolean;
  can_delete?: boolean;
  download: ("pdf" | "docx")[];
  masked: boolean;
  pdf_error: string | null;
  signature_roles: string[];
  signed_at: string | null;
  has_signed_pdf: boolean;
  signature_pending: boolean;
}

export interface Dashboard {
  active: number;
  terminated: number;
  added_30_days: number;
  without_photo: number;
  without_pesel: number | null;
  cards_printed_30_days: number;
  recent: Employee[];
  retention_due: number | null;
  backup: BackupStatus | null;
}

export interface BackupRun {
  at: string;
  ok: boolean;
  info: string;
}

export interface BackupStatus {
  local: BackupRun | null;
  offsite: BackupRun | null;
}

export interface RetentionItem {
  id: number;
  number: string;
  name: string;
  agency: string | null;
  termination_date: string | null;
  retention_end: string | null;
  delete_after: string | null;
  hold_until: string | null;
  hold_reason: string | null;
}

export interface RetentionOverview {
  years: number;
  today: string;
  due: RetentionItem[];
  upcoming: RetentionItem[];
  held: RetentionItem[];
  missing_date: RetentionItem[];
}

export const LANGUAGES: Record<string, string> = {
  pl: "polski",
  en: "angielski",
  uk: "ukraiński",
  ru: "rosyjski",
  de: "niemiecki",
  es: "hiszpański",
  ro: "rumuński",
  hi: "hindi",
  ne: "nepalski",
};

export interface AuditEntry {
  id: number;
  ts: string;
  user_id: number | null;
  username: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  ip: string | null;
  details: Record<string, unknown> | null;
}

export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: Record<string, unknown>;

  constructor(
    status: number,
    message: string,
    code?: string,
    data?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export const MFA_PATH = "/logowanie-dwuetapowe";

// Konto obsługiwane przez tę kartę przeglądarki (kilka kont może być zalogowanych naraz).
const ACCOUNT_KEY = "apt-account";
let accountId: number | null = (() => {
  try {
    const v = Number(sessionStorage.getItem(ACCOUNT_KEY));
    return v > 0 ? v : null;
  } catch {
    return null;
  }
})();

export function setAccountId(id: number | null) {
  accountId = id;
  try {
    if (id === null) sessionStorage.removeItem(ACCOUNT_KEY);
    else sessionStorage.setItem(ACCOUNT_KEY, String(id));
  } catch {
    /* tryb prywatny */
  }
}

export function getAccountId(): number | null {
  return accountId;
}

/** Adres pliku / obrazu (bez nagłówków): dopisuje, które konto ma go pobrać. */
export function withAcct(url: string): string {
  if (accountId === null) return url;
  return url + (url.includes("?") ? "&" : "?") + `acct=${accountId}`;
}

let csrfToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

function errorMessage(
  detail: unknown,
  status: number,
): { message: string; code?: string; data?: Record<string, unknown> } {
  if (typeof detail === "string") return { message: detail };
  if (detail && typeof detail === "object" && "message" in detail) {
    const d = detail as { message: string; code?: string };
    return {
      message: d.message,
      code: d.code,
      data: detail as Record<string, unknown>,
    };
  }
  if (Array.isArray(detail)) {
    const items = detail as { msg?: string; loc?: unknown[] }[];
    const first = items[0];
    const msg = first?.msg?.replace(/^Value error, /, "");
    // błędy przy konkretnych polach (nazwa pola = ostatni element lokalizacji)
    const fields: Record<string, string> = {};
    for (const it of items) {
      const key = it.loc?.[it.loc.length - 1];
      if (typeof key === "string" && it.msg && !(key in fields))
        fields[key] = it.msg.replace(/^Value error, /, "");
    }
    return {
      message: msg
        ? `Niepoprawne dane: ${msg}`
        : "Niepoprawne dane w formularzu.",
      data: { fields },
    };
  }
  if (status === 413) return { message: "Plik jest za duży." };
  return { message: `Błąd serwera (${status}).` };
}

let linkAccess: string | null = null;

/** Klucz dostępu strony „aktualizacja danych” (po potwierdzeniu daty urodzenia) – tylko w pamięci. */
export function setLinkAccess(key: string | null): void {
  linkAccess = key;
}
export function getLinkAccess(): string | null {
  return linkAccess;
}

// Licznik żądań trwających dłużej niż 4 s – pokazuje komunikat o wolnym łączu.
let slowCount = 0;
const slowListeners = new Set<() => void>();
export const slowStore = {
  subscribe(fn: () => void) {
    slowListeners.add(fn);
    return () => slowListeners.delete(fn);
  },
  get: () => slowCount > 0,
};
function trackSlow(): () => void {
  let counted = false;
  const timer = window.setTimeout(() => {
    counted = true;
    slowCount++;
    slowListeners.forEach((f) => f());
  }, 4000);
  return () => {
    window.clearTimeout(timer);
    if (counted) {
      slowCount--;
      slowListeners.forEach((f) => f());
    }
  };
}

// Serwer niedostępny (przerwa techniczna, aktualizacja, awaria): odpowiedź 502/503/504 z serwera WWW albo brak
// odpowiedzi przy działającym internecie. Aplikacja pokazuje wtedy ekran przerwy i sama sprawdza, kiedy wróci.
let serverDown = false;
const downListeners = new Set<() => void>();
export const serverDownStore = {
  subscribe(f: () => void) {
    downListeners.add(f);
    return () => {
      downListeners.delete(f);
    };
  },
  get: () => serverDown,
};
export function setServerDown(v: boolean): void {
  if (serverDown === v) return;
  serverDown = v;
  downListeners.forEach((f) => f());
}
const DOWN_STATUSES = new Set([502, 503, 504]);
/** Czy serwer odpowiada (bez logowania, bez CSRF). */
export async function probeServer(): Promise<boolean> {
  try {
    const res = await fetch("/api/health", {
      cache: "no-store",
      credentials: "same-origin",
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function request(input: string, init: RequestInit): Promise<Response> {
  const done = trackSlow();
  try {
    const res = await fetch(input, init);
    setServerDown(DOWN_STATUSES.has(res.status));
    return res;
  } catch {
    // przy działającym internecie sprawdzamy, czy to serwer – a nie chwilowa utrata zasięgu
    if (navigator.onLine && !(await probeServer())) setServerDown(true);
    throw new ApiError(
      0,
      "Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie – nic nie zostało zmienione.",
    );
  } finally {
    done();
  }
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; form?: FormData } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (accountId !== null) headers["X-APT-Account"] = String(accountId);
  if (linkAccess && path.startsWith("/data-link/"))
    headers["X-Link-Access"] = linkAccess;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET" && csrfToken) headers["X-CSRF-Token"] = csrfToken;

  const res = await request(`/api${path}`, {
    method,
    headers,
    credentials: "same-origin",
    body:
      options.form ??
      (options.body !== undefined ? JSON.stringify(options.body) : undefined),
  });

  if (res.status === 204) return undefined as T;

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const {
      message,
      code,
      data: extra,
    } = errorMessage(data?.detail, res.status);
    if (res.status === 401 && path !== "/auth/login" && onUnauthorized)
      onUnauthorized();
    if (
      res.status === 403 &&
      code === "mfa_setup_required" &&
      window.location.pathname !== MFA_PATH
    ) {
      window.location.assign(MFA_PATH);
    }
    throw new ApiError(res.status, message, code, extra);
  }
  return data as T;
}

/** POST zwracający plik (np. PDF) – zapisuje go na dysku użytkownika. */
/** Zgłoszenie błędu przeglądarki do „Stan systemu → Błędy” – po cichu: bez wylogowania przy 401 i bez powiadomień. */
export function reportClientError(body: {
  kind: string;
  message: string;
  path: string;
}): void {
  if (!csrfToken) return; // niezalogowany – serwer i tak by odrzucił
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-CSRF-Token": csrfToken,
  };
  if (accountId !== null) headers["X-APT-Account"] = String(accountId);
  fetch("/api/client-errors", {
    method: "POST",
    headers,
    credentials: "same-origin",
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => undefined);
}

export async function apiDownload(
  path: string,
  body: unknown,
  fallbackName: string,
): Promise<void> {
  const headers: Record<string, string> = {};
  if (accountId !== null) headers["X-APT-Account"] = String(accountId);
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
  const res = await request(`/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers,
    credentials: "same-origin",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    const {
      message,
      code,
      data: extra,
    } = errorMessage(data?.detail, res.status);
    if (res.status === 401 && onUnauthorized) onUnauthorized();
    throw new ApiError(res.status, message, code, extra);
  }
  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function errorText(err: unknown): string {
  return err instanceof ApiError ? err.message : "Wystąpił nieoczekiwany błąd.";
}

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrator",
  hr: "Kadry",
  manager: "Kierownik",
  viewer: "Podgląd",
  agency: "Agencja pracy",
  employee: "Pracownik",
};

export const ACTION_LABELS: Record<string, string> = {
  login: "Logowanie",
  logout: "Wylogowanie",
  session_expired: "Automatyczne wylogowanie (wygaśnięcie sesji)",
  login_failed: "Nieudane logowanie",
  login_blocked: "Próba logowania na zablokowane konto",
  password_changed: "Zmiana hasła",
  password_change_failed: "Nieudana zmiana hasła",
  password_reset: "Reset hasła",
  user_created: "Utworzenie użytkownika",
  user_deleted: "Usunięcie konta testowego",
  user_updated: "Zmiana użytkownika",
  user_unlocked: "Odblokowanie konta",
  employee_created: "Dodanie pracownika",
  agency_report_sent: "Wysłanie zestawienia do agencji",
  agency_report_downloaded: "Pobranie zestawienia dla agencji",
  medical_exam_added: "Dodanie badania lekarskiego",
  broadcast_sent: "Wysłanie komunikatu do grupy",
  broadcast_read: "Potwierdzenie przeczytania komunikatu",
  permit_added: "Dodanie dokumentu pobytowego",
  permit_deleted: "Usunięcie dokumentu pobytowego",
  permit_updated: "Poprawka dokumentu pobytowego",
  medical_exam_viewed: "Podgląd badania lekarskiego",
  medical_exam_deleted: "Usunięcie badania lekarskiego",
  medical_exam_updated: "Poprawka badania lekarskiego",
  employee_request_created: "Zgłoszenie nowej osoby (agencja)",
  employee_request_approved: "Zatwierdzenie zgłoszenia agencji",
  employee_request_rejected: "Odrzucenie zgłoszenia agencji",
  role_simulation: "Symulacja uprawnień",
  demo_opened: "Otwarcie trybu demo",
  employee_updated: "Zmiana danych pracownika",
  employee_terminated: "Przeniesienie do archiwum",
  employee_restored: "Przywrócenie z archiwum",
  pesel_viewed: "Odczyt PESEL",
  pesel_report_viewed: "Podgląd raportu dostępu do PESEL",
  photo_uploaded: "Zmiana zdjęcia",
  signature_link_despite_account: "Link do podpisu mimo konta pracownika",
  data_link_created: "Wysłano link do aktualizacji danych",
  data_link_cancelled: "Unieważniono link do aktualizacji danych",
  data_link_locked: "Zablokowano link do aktualizacji danych",
  data_link_finished: "Pracownik zakończył aktualizację danych przez link",
  contact_code_sent: "Wysłano kod potwierdzający kontakt",
  contact_changed: "Zmiana danych kontaktowych",
  hr_thread_created: "Nowa wiadomość do kadr",
  hr_message_sent: "Wiadomość pracownika do kadr",
  hr_message_replied: "Odpowiedź kadr",
  hr_thread_status: "Zmiana statusu wiadomości",
  hr_thread_name: "Zmiana nazwy rozmowy grupowej",
  hr_thread_icon: "Zmiana ikony rozmowy grupowej",
  contact_removed: "Usunięcie danych kontaktowych",
  contact_set: "Wpisanie danych kontaktowych przez kadry",
  photo_deleted: "Usunięcie zdjęcia",
  agency_created: "Dodanie APT",
  agency_updated: "Zmiana APT",
  department_created: "Dodanie wydziału",
  department_updated: "Zmiana wydziału",
  position_created: "Dodanie stanowiska",
  position_updated: "Zmiana stanowiska",
  country_created: "Dodanie kraju",
  country_updated: "Zmiana kraju",
  import_completed: "Import z pliku",
  cards_printed: "Druk kart",
  card_printed: "Druk karty",
  card_scanned: "Skanowanie karty",
  card_blocked: "Blokada karty",
  card_unblocked: "Odblokowanie karty",
  app_release_uploaded: "Nowa wersja aplikacji APT Karta",
  app_release_stable: "Wersja stabilna aplikacji APT Karta",
  password_reset_requested: "Prośba o reset hasła e-mailem",
  password_set_by_link: "Ustawienie hasła przez link z e-maila",
  password_link_sent: "Wysłanie linku do ustawienia hasła",
  employees_exported: "Eksport listy pracowników",
  report_exported: "Eksport zestawienia",
  template_created: "Dodanie szablonu",
  template_updated: "Zmiana szablonu",
  template_file_replaced: "Nowa wersja pliku szablonu",
  document_generated: "Wygenerowanie dokumentu",
  document_downloaded: "Pobranie dokumentu",
  document_viewed: "Podgląd dokumentu",
  document_deleted: "Trwałe usunięcie dokumentu",
  document_trashed: "Usunięcie dokumentu (do kosza)",
  document_restored: "Przywrócenie dokumentu z kosza",
  document_emailed: "Wysłanie dokumentu e-mailem",
  hr_thread_auto_closed: "Automatyczne zamknięcie rozmowy",
  message_translated: "Przetłumaczono wiadomość",
  ui_translated: "Przetłumaczono teksty aplikacji",
  language_changed: "Zmieniono język konta",
  hr_thread_archived: "Zarchiwizowano rozmowę",
  hr_thread_unarchived: "Przywrócono rozmowę z archiwum",
  hr_thread_auto_archived: "Automatyczna archiwizacja rozmowy",
  hr_thread_started_by_staff: "Rozmowa rozpoczęta przez kadry",
  signature_removed: "Usunięcie podpisu",
  employee_purged: "Trwałe usunięcie danych pracownika (retencja)",
  voice_call: "Rozmowa głosowa w aplikacji",
  retention_purge: "Usunięcie danych po okresie przechowywania",
  retention_hold_set: "Wstrzymanie usunięcia danych",
  retention_hold_cleared: "Zniesienie wstrzymania usunięcia",
  mfa_enabled: "Włączenie logowania dwuetapowego",
  passkey_added: "Dodanie klucza dostępu",
  passkey_removed: "Usunięcie klucza dostępu",
  passkey_renamed: "Zmiana nazwy klucza dostępu",
  passkey_reauth_failed: "Nieudane potwierdzenie przed dodaniem klucza",
  employee_account_invited: "Zaproszenie do konta pracownika",
  employee_account_invite_cancelled:
    "Anulowanie zaproszenia do konta pracownika",
  employee_device_link: "Link „dodaj urządzenie” dla pracownika",
  employee_device_added: "Pracownik dodał klucz na nowym urządzeniu",
  employee_account_activated: "Aktywacja konta pracownika",
  employee_account_disabled: "Wyłączenie konta pracownika",
  employee_account_enabled: "Włączenie konta pracownika",
  employee_account_reset: "Reset dostępu konta pracownika",
  mfa_disabled: "Wyłączenie logowania dwuetapowego",
  mfa_reset: "Reset logowania dwuetapowego",
  mfa_failed: "Błędny kod logowania dwuetapowego",
  mfa_recovery_used: "Logowanie kodem zapasowym",
  mfa_recovery_regenerated: "Nowe kody zapasowe",
  training_created: "Dodanie szkolenia",
  employee_rehired: "Ponowne zatrudnienie",
  signature_requested: "Wysłanie dokumentu do podpisu",
  signature_reminded: "Przypomnienie o podpisie",
  signature_cancelled: "Anulowanie prośby o podpis",
  signature_scan_uploaded: "Dołączenie skanu podpisanego dokumentu",
  document_signed: "Podpisanie dokumentu",
  recipient_list_created: "Utworzenie listy odbiorców",
  recipient_list_updated: "Zmiana listy odbiorców",
  recipient_list_deleted: "Usunięcie listy odbiorców",
  document_sealed: "Zabezpieczenie podpisanego dokumentu (odcisk pliku)",
  documents_batch_generated: "Wygenerowanie dokumentów dla kilku osób",
  broadcast_reminded: "Przypomnienie o komunikacie",
  checklist_template_applied: "Zastosowanie szablonu checklisty",
  device_added: "Dodanie klucza na nowym urządzeniu",
  device_link_created: "Link „dodaj urządzenie”",
  push_subscribed: "Włączenie powiadomień na urządzeniu",
  push_unsubscribed: "Wyłączenie powiadomień na urządzeniu",
  service_notice_created: "Dodanie komunikatu technicznego",
  service_notice_updated: "Zmiana komunikatu technicznego",
  service_notice_ended: "Zakończenie komunikatu technicznego",
  service_notice_deleted: "Usunięcie komunikatu technicznego",
  site_info_updated: "Zmiana strony „Pomoc i prywatność”",
  timezone_changed: "Zmiana strefy czasowej",
  training_type_deleted: "Usunięcie rodzaju szkolenia",
  ui_translation_fixed: "Poprawka tłumaczenia",
  ui_translation_reset: "Przywrócenie tłumaczenia automatycznego",
  planned_change_created: "Zaplanowanie zmiany przydziału",
  planned_change_applied: "Wprowadzenie zaplanowanej zmiany",
  planned_change_cancelled: "Anulowanie zaplanowanej zmiany",
  checklist_created: "Utworzenie checklisty",
  checklist_item_updated: "Zmiana pozycji checklisty",
  checklist_template_updated: "Zmiana szablonu checklisty",
  position_requirements_set: "Zmiana wymaganych szkoleń stanowiska",
  trainings_imported: "Import szkoleń",
  training_updated: "Zmiana szkolenia",
  training_deleted: "Usunięcie szkolenia",
  training_scan_uploaded: "Dodanie skanu zaświadczenia",
  training_scan_deleted: "Usunięcie skanu zaświadczenia",
  training_type_created: "Dodanie rodzaju szkolenia",
  training_type_updated: "Zmiana rodzaju szkolenia",
  training_program_saved: "Zmiana katalogu szkoleń stanowiskowych",
  training_program_deleted: "Usunięcie pozycji z katalogu szkoleń",
  training_mentors_set: "Zmiana uprawnień opiekunów szkoleń",
};

export const FIELD_LABELS: Record<string, string> = {
  first_name: "imię",
  last_name: "nazwisko",
  sex: "płeć",
  birth_date: "data urodzenia",
  pesel: "PESEL",
  country_id: "obywatelstwo",
  agency_id: "APT",
  department_id: "wydział",
  position_id: "stanowisko",
  hire_date: "data zatrudnienia",
  notes: "uwagi",
};

const MAIN_COUNTRY: Record<string, CountryCode> = {
  "1": "US",
  "7": "RU",
  "44": "GB",
  "47": "NO",
  "61": "AU",
  "212": "MA",
  "262": "RE",
  "290": "SH",
  "358": "FI",
  "590": "GP",
  "599": "CW",
};

/** Numer jak na serwerze: „+…”/„00…” → kierunkowy z numeru, bez kierunkowego → Polska. */
function phoneE164(value: string): string {
  const t = value.trim();
  let d = t.replace(/\D/g, "");
  if (t.startsWith("00")) d = d.slice(2);
  // Bez „+” i „00” serwer przyjmuje numer polski (9 cyfr) – tak samo flaga w trakcie wpisywania.
  else if (!t.startsWith("+") && d.length <= 9) d = `48${d}`;
  return `+${d}`;
}

/** Numer z kartoteki (dowolny kraj) → zapis międzynarodowy według zwyczaju kraju: „+48 600 100 202”, „+380 67 123 4567”. */
export function formatPhone(value: string | null | undefined): string {
  if (!value) return "";
  const n = parsePhoneNumberFromString(phoneE164(value));
  return n ? n.formatInternational() : value;
}

/** Numer w zapisie krajowym („0151 …”) – bez kierunkowego nie wiadomo, z jakiego kraju jest (serwer go nie przyjmie). */
export function phoneNeedsCountry(value: string | null | undefined): boolean {
  return /^\s*0(?!0)/.test(value ?? "");
}

/** Kraj numeru (kod ISO, np. „PL”) – także w trakcie wpisywania; null, gdy nie da się rozpoznać. */
export function phoneCountry(value: string | null | undefined): string | null {
  if (!value || !/\d/.test(value) || phoneNeedsCountry(value)) return null;
  const e164 = phoneE164(value);
  // +44 zawsze Wielka Brytania (także Guernsey, Jersey, Wyspa Man); samo „+1” – od razu USA.
  if (e164.startsWith("+44")) return "GB";
  if (e164 === "+1") return "US";
  const t = new AsYouType();
  t.input(e164);
  const country = t.getCountry();
  if (country) return country;
  // Kierunkowy wspólny dla kilku krajów, a numer jeszcze niepełny – flaga głównego kraju.
  const cc = t.getCallingCode();
  if (!cc) return null;
  return (
    MAIN_COUNTRY[cc] ??
    getCountries().find((c) => getCountryCallingCode(c) === cc) ??
    null
  );
}

export function formatDate(value: string | null): string {
  if (!value) return "—";
  const [y, m, d] = value.split("-");
  return `${d}.${m}.${y}`;
}

/** Godzina dla dzisiejszej daty, w innym dniu dzień i miesiąc (listy wiadomości) – w strefie użytkownika. */
export function shortTime(iso: string): string {
  return shortTimeText(iso);
}

/** Data i godzina w strefie użytkownika (poza strefą polską z miastem strefy). */
export function formatDateTime(value: string | null): string {
  if (!value) return "—";
  return dateTimeText(value);
}

export interface ReportRow {
  name: string;
  count: number;
}

export interface ReportSummary {
  generated_at: string;
  active: number;
  terminated: number;
  by_agency: ReportRow[];
  by_department: ReportRow[];
  by_position: ReportRow[];
  by_country: ReportRow[];
  by_sex: ReportRow[];
  agency_department: { agency: string; department: string; count: number }[];
  months: { month: string; label: string; hired: number; terminated: number }[];
  missing_photo: number;
  missing_pesel: number | null;
}

// ---------- szkolenia ----------

export type TrainingKind = "general" | "position";

export interface TrainingProgram {
  id: number;
  type_id: number;
  name: string;
  department_id: number | null;
  department: string | null;
  standard_days: number | null;
  is_active: boolean;
  mentors: { id: number; name: string; active: boolean }[];
}

export interface MentorProgram {
  id: number;
  type_name: string;
  name: string;
  department: string | null;
}

export interface TrainingType {
  id: number;
  name: string;
  kind: TrainingKind;
  validity_months: number | null;
  fields: TemplateField[]; // z szablonu dokumentu
  programs: TrainingProgram[];
  template_id: number | null;
  template_name: string | null;
  is_active: boolean;
  in_use: number;
}

export type TrainingStatus =
  | "valid"
  | "expiring"
  | "expired"
  | "none"
  | "completed"
  | "planned"
  | "in_progress"
  | "overdue";

export interface Training {
  id: number;
  employee_id: number;
  type_id: number;
  type_name: string;
  kind: TrainingKind;
  program_id: number | null;
  name: string | null;
  department_id: number | null;
  department: string | null;
  start_date: string | null;
  exam_date: string | null;
  end_date: string | null;
  completed_on: string | null;
  valid_until: string | null;
  mentor_id: number | null;
  mentor_name: string | null;
  standard_days: number | null;
  values: Record<string, string | boolean | number | null>;
  notes: string | null;
  has_scan: boolean;
  scan_name: string | null;
  status: TrainingStatus;
  days: number | null;
  can_generate: boolean;
  created_by_name: string | null;
}

export interface ExpiringTraining {
  training_id: number;
  employee_id: number;
  number: string;
  last_name: string;
  first_name: string;
  department: string | null;
  type_name: string;
  name: string | null;
  valid_until: string;
  status: TrainingStatus;
}

export const TRAINING_STATUS: Record<
  TrainingStatus,
  { label: string; color: string }
> = {
  valid: { label: "Ważne", color: "teal" },
  expiring: { label: "Kończy się", color: "orange" },
  expired: { label: "Wygasło", color: "red" },
  none: { label: "Bez daty", color: "gray" },
  completed: { label: "Ukończone", color: "teal" },
  planned: { label: "Zaplanowane", color: "gray" },
  in_progress: { label: "W trakcie", color: "blue" },
  overdue: { label: "Ponad standard", color: "red" },
};

export interface InProgressTraining {
  training_id: number;
  employee_id: number;
  number: string;
  last_name: string;
  first_name: string;
  name: string | null;
  type_name: string;
  department: string | null;
  mentor_name: string | null;
  start_date: string;
  exam_date: string | null;
  standard_days: number | null;
  days: number;
  status: TrainingStatus;
}

export interface MedicalExam {
  id: number;
  kind: "wstepne" | "okresowe" | "kontrolne";
  kind_label: string;
  exam_date: string;
  valid_until: string | null;
  state: "valid" | "expiring" | "expired" | "none";
  has_file: boolean;
  original_name: string | null;
  notes: string | null;
  created_by_name: string | null;
  created_at: string;
  can_delete: boolean;
}

export interface Permit {
  id: number;
  kind: string;
  kind_label: string;
  valid_from: string | null;
  valid_until: string;
  state: "valid" | "expiring" | "expired";
  days_left: number;
  notes: string | null;
  created_by_name: string | null;
  created_at: string;
}

export interface PermitRow {
  employee_id: number;
  number: string;
  employee: string;
  kind_label: string;
  valid_until: string;
  days_left: number;
  state: "valid" | "expiring" | "expired";
}

export interface EmployeeRequest {
  id: number;
  agency: { id: number; name: string };
  first_name: string;
  last_name: string;
  pesel: string | null;
  birth_date: string | null;
  country_id: number | null;
  department_id: number | null;
  position_id: number | null;
  hire_date: string | null;
  notes: string | null;
  status: "pending" | "approved" | "rejected";
  created_by_name: string | null;
  created_at: string;
  decided_by_name: string | null;
  decided_at: string | null;
  reject_reason: string | null;
  employee_id: number | null;
}
