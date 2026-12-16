import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { incomingChime } from "../lib/sound";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ActionIcon, Alert, Anchor, Box, Button, Group, Skeleton, Popover, ScrollArea, SegmentedControl, Stack, Text, Textarea, TextInput, Tooltip, UnstyledButton } from "@mantine/core";
import { Drawer } from "./AptDrawer";
import { Select } from "./AptSelect";
import { notifications } from "@mantine/notifications";
import { IconAddressBook, IconList, IconWifiOff, IconTrash, IconUsers, IconX, IconArchive, IconArchiveOff, IconMessage, IconMicrophone, IconPencil, IconSearch, IconPhone, IconPhoneOff, IconPhoneX, IconPhoto } from "@tabler/icons-react";

import { EmptyState, useChatOfflineBar, useOnline } from "./States";
import { enqueue, isRetryable, newKey as newMessageKey, post as postQueued, remove as removeQueued, retry as retryQueued, useOutbox, type Queued } from "../lib/outbox";
import { api, errorText, shortTime, type DictionaryItem, type Employee } from "../api";
import { useAuth } from "../auth";
import { useT } from "../lib/i18n";
import { useUrlOpen, useUrlTab } from "../lib/urlState";
import { CallButton, MyCalls } from "./VoiceCall";
import { GroupIconDialog, GroupMark } from "./GroupIcon";
import { startCall } from "../lib/call";
import { sendTyping, useLive, useLiveInterval } from "../lib/live";
import { useDraft } from "../lib/draft";
import { currentTz, differsFromHome, timeIn, tzCity } from "../lib/time";
import { canDictate, canSpeak, dictate, speak, speechLang, stopSpeaking } from "../lib/speech";
import { AsideToggle, MasterDetail, useNarrowArea } from "./MasterDetail";
import { AttachButton, MsgAttachments, PendingFiles, usePendingFiles, type MsgFile, type Pending } from "./MessageFiles";
import { EmployeeAside, GroupAside, warmEmployee } from "./EmployeeAside";
import { SaveAsList, useRecipientLists } from "./RecipientLists";
import { Link, useNavigate } from "react-router-dom";
import { useSearchParams } from "react-router-dom";
import { ActionSheet, CompactEmpty, FormDialog, PageHead, PageTitle, SheetHandle, RowMenu, Segments, SwipePager, SwipeRow, useMobileHeader, useNavHeightVar, type RowAction } from "./Mobile";
import { IconCheck, IconChecks, IconClock, IconChevronRight, IconDots, IconChevronLeft, IconArrowRight, IconCircleCheck, IconProgress, IconInbox, IconUser } from "@tabler/icons-react";
import { useIsPhone } from "../lib/device";
import { plural } from "../lib/plural";
import { MicHelp, type MicHelpState } from "./MicHelp";
import { reducedMotion } from "../lib/motion";

export interface ThreadRow {
  id: number;
  subject: string;
  status: "new" | "in_progress" | "done";
  updated_at: string;
  last_from_staff: boolean;
  preview: string;
  unread: boolean;
  archived: boolean;
  employee_id: number | null;
  employee_name: string | null;
  employee_number: string | null;
  unread_count?: number;
  is_group?: boolean;
  member_count?: number;
  batch_size?: number | null;
  group_name?: string | null;
  icon?: string | null;
  icon_nodes?: [string, Record<string, string>][] | null;
  photo_version?: string | null;
}
interface Thread {
  id: number;
  subject: string;
  status: ThreadRow["status"];
  archived: boolean;
  messages: { id: number; from_staff: boolean; mine?: boolean; files?: MsgFile[]; kind: "message" | "status" | "call"; author_name: string | null; body: string; note?: string | null; created_at: string }[];
  is_group?: boolean;
  members?: { employee_id: number | null; name: string; number: string | null; seen_at?: string | null; me?: boolean; has_photo?: boolean; photo_version?: string | null; place?: string | null }[];
  hr_seen_at?: string | null;
  group_name?: string | null;
  icon?: string | null;
  icon_nodes?: [string, Record<string, string>][] | null;
  photo_version?: string | null;
  batch_size?: number | null;
  employee_name: string | null;
  employee_number: string | null;
  employee_id?: number | null;
  other_seen_at?: string | null;
}

/** Dopisek przy rozmowie do kilku osób: wspólna rozmowa albo jedna z osobnych z tej samej wysyłki. */
function groupNote(t: { is_group?: boolean; member_count?: number; members?: unknown[]; batch_size?: number | null }, T: (s: string, v?: Record<string, string | number>) => string): string | null {
  const n = t.member_count ?? t.members?.length ?? 0;
  if (t.is_group) return T("Rozmowa grupowa · {n} os.", { n });
  if (t.batch_size) return T("Wysłano do {n} osób", { n: t.batch_size });
  return null;
}
const isMine = (m: { from_staff: boolean; mine?: boolean }, staff: boolean) => m.mine ?? m.from_staff === staff;

export const THREAD_STATUS: Record<ThreadRow["status"], { label: string; color: string }> = {
  new: { label: "Nowa", color: "blue" },
  in_progress: { label: "W toku", color: "yellow" },
  done: { label: "Zakończona", color: "green" },
};

// Odświeżanie „na żywo”: odpytywanie co kilka sekund, tylko gdy karta jest widoczna.
const LIVE = { refetchOnWindowFocus: true, refetchIntervalInBackground: false } as const;


function initials(name: string): string {
  return name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** Mikrofon: dyktowanie treści do pola (dopisuje do tego, co już wpisano). */
const HOLD_MS = 350; // przytrzymanie dłuższe niż to – nagranie głosowe (krótkie stuknięcie – dyktowanie)
const MAX_REC_S = 300;

/**
 * Mikrofon: stuknięcie – dyktowanie treści do pola (dopisuje do tego, co już wpisano);
 * przytrzymanie (gdy jest `onVoice`) – nagranie głosowe jak w komunikatorze: puść – wyślij, przesuń w lewo – anuluj.
 * Druga droga bez gestu dla nagrania: „+” / spinacz i plik z dyktafonu; klawiatura (Enter / Spacja) – dyktowanie.
 */
/**
 * Rozmowa grupowa, jak „Informacje” w WhatsAppie: pod moją ostatnią wiadomością „Przeczytało 2 z 4”,
 * kliknięcie – lista: kto przeczytał (i kiedy ostatnio otworzył rozmowę), kto jeszcze nie.
 * Komputer – okienko przy liczniku, telefon – arkusz od dołu.
 */
export function ReadInfo({ t, m, staff }: { t: Thread; m: { created_at: string }; staff: boolean }) {
  const T = useT();
  const phone = useIsPhone();
  const [open, setOpen] = useState(false);
  const people = [
    ...(!staff ? [{ name: T("Kadry"), seen: t.hr_seen_at ?? null }] : []),
    ...(t.members ?? []).filter((x) => !x.me).map((x) => ({ name: x.name, seen: x.seen_at ?? null })),
  ];
  const isRead = (x: { seen: string | null }) => !!x.seen && x.seen >= m.created_at;
  const yes = people.filter(isRead);
  const no = people.filter((x) => !isRead(x));
  const label = `${T("Przeczytało")} ${yes.length} ${T("z")} ${people.length}`;
  const list = (
    <Stack gap="sm" className="ui-readinfo">
      {yes.length > 0 && (
        <div>
          <Text size="xs" fw={600} c="dimmed">{T("Przeczytali")}</Text>
          {yes.map((x) => (
            <div key={x.name} className="ui-readinfo-row">
              <span>{x.name}</span>
              <span>{hm(x.seen!)}</span>
            </div>
          ))}
        </div>
      )}
      {no.length > 0 && (
        <div>
          <Text size="xs" fw={600} c="dimmed">{T("Jeszcze nie")}</Text>
          {no.map((x) => (
            <div key={x.name} className="ui-readinfo-row">
              <span>{x.name}</span>
            </div>
          ))}
        </div>
      )}
      <Text size="xs" c="dimmed">{T("Godzina – ostatnie otwarcie rozmowy.")}</Text>
    </Stack>
  );
  const btn = (
    <button type="button" className="ui-chat-link ui-readinfo-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="dialog">
      {label}
    </button>
  );
  if (phone)
    return (
      <>
        {btn}
        <Drawer opened={open} onClose={() => setOpen(false)} position="bottom" size="auto" radius="lg" withCloseButton={false} classNames={{ content: "ui-sheet" }} aria-label={T("Informacje o wiadomości")}>
          <SheetHandle onClose={() => setOpen(false)} />
          <div className="ui-readinfo-sheet">
            <Text fw={600} size="lg" mb="sm">{label}</Text>
            {list}
          </div>
        </Drawer>
      </>
    );
  return (
    <Popover opened={open} onChange={setOpen} position="top-end" withArrow shadow="lg" radius="md" width={280} trapFocus closeOnEscape transitionProps={{ transition: "pop", duration: 180 }}>
      <Popover.Target>{btn}</Popover.Target>
      <Popover.Dropdown p="md">
        <Text fw={600} mb="sm">{label}</Text>
        {list}
      </Popover.Dropdown>
    </Popover>
  );
}

type Ghost = { text: string; label: string };

/** Wiadomości z kolejki (bez sieci): przygaszony dymek z zegarem i „Czeka na sieć”, odrzucone – „Nie wysłano”. */
/** „pisze…”: trzy kropki w dymku drugiej strony, pod spodem kto pisze (na telefonie – w nagłówku rozmowy). */
function TypingBubble({ text, phone }: { text: string; phone?: boolean }) {
  return phone ? (
    <div className="ui-chat-msg" aria-hidden>
      <div className="ui-chat-bubble ui-typing">
        <i />
        <i />
        <i />
      </div>
    </div>
  ) : (
    <div className="ui-typing-wrap">
      <div className="ui-bub ui-typing" aria-hidden>
        <i />
        <i />
        <i />
      </div>
      <Text size="xs" c="dimmed" aria-live="polite">
        {text}
      </Text>
    </div>
  );
}

function QueuedBubbles({ items, desktop }: { items: Queued[]; desktop?: boolean }) {
  const T = useT();
  return (
    <>
      {items.map((q) => {
        const wait = q.state === "wait";
        const text = q.text || (q.voice ? T("Wiadomość głosowa") : q.files.length === 1 && q.files[0].type.startsWith("image/") ? T("Zdjęcie") : `${T("Pliki")}: ${q.files.length}`);
        const files = q.text && q.files.length ? ` · ${T("Pliki")}: ${q.files.length}` : "";
        const state = wait ? <b className="ui-warn ui-q-state">{T("Czeka na sieć")}</b> : <b className="ui-q-fail ui-q-state">{T("Nie wysłano")}</b>;
        const time = hm(new Date(q.at).toISOString());
        const acts = (
          <span className="ui-q-act">
            {!wait && (
              <button type="button" className="ui-chat-link" onClick={() => retryQueued(q.key)}>
                {T("Spróbuj ponownie")}
              </button>
            )}
            <button type="button" className="ui-chat-link" onClick={() => removeQueued(q.key)}>
              {T("Usuń")}
            </button>
          </span>
        );
        return desktop ? (
          <div key={q.key} className="ui-q" data-q={q.state}>
            <div className="ui-bub" data-mine data-ghost aria-live="polite">
              <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{text}</div>
              <div className="ui-bub-meta">
                <span>{files}</span>
                <span className="ui-bub-time">
                  {time} <Receipt state="sending" />
                </span>
              </div>
            </div>
            <span className="ui-q-line">
              {state}
              {acts}
            </span>
            {!wait && q.error && <span className="ui-q-err">{q.error}</span>}
          </div>
        ) : (
          <div key={q.key} className="ui-chat-msg" data-mine data-ghost data-q={q.state} aria-live="polite">
            <div className="ui-chat-bubble">{text}</div>
            <span className="ui-chat-meta">
              {time}
              {files}
              <Receipt state="sending" />
              {state}
            </span>
            {acts}
            {!wait && q.error && <span className="ui-q-err">{q.error}</span>}
          </div>
        );
      })}
    </>
  );
}

/** Nazwa rozmowy grupowej (tylko dla kadr); pusta – wracają nazwiska uczestników. */
function GroupNameDialog({ t, base, opened, onClose, onSaved }: { t: Thread; base: string; opened: boolean; onClose: () => void; onSaved: (t: Thread) => void }) {
  const phone = useIsPhone();
  const [name, setName] = useState(t.group_name ?? "");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (opened) {
      setName(t.group_name ?? "");
      setError(null);
    }
  }, [opened]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useMutation({
    mutationFn: () => api<Thread>(`${base}/${t.id}/name`, { method: "POST", body: { name: name.trim() } }),
    onSuccess: (nt) => {
      onSaved(nt);
      notifications.show({ color: "green", message: nt.group_name ? `Zmieniono nazwę na „${nt.group_name}”.` : "Przywrócono nazwę z nazwisk uczestników." });
      onClose();
    },
    onError: (e) => setError(errorText(e)),
  });
  const unchanged = name.trim() === (t.group_name ?? "");
  const fields = (
    <>
      {error && <Alert color="red">{error}</Alert>}
      <TextInput data-autofocus size={phone ? "md" : "sm"} label="Nazwa grupy" placeholder={(t.members ?? []).slice(0, 3).map((m) => m.name).join(", ")} maxLength={80} value={name} onChange={(e) => setName(e.currentTarget.value)} />
      <Text size="xs" c="dimmed">
        Widzą ją wszyscy w rozmowie. Puste pole – nazwiska uczestników.
      </Text>
    </>
  );
  // telefon: arkusz od dołu (nad pełnoekranową rozmową), komputer: zwykłe okno formularza
  if (phone)
    return (
      <Drawer opened={opened} onClose={onClose} position="bottom" size="auto" radius="lg" withCloseButton={false} classNames={{ content: "ui-sheet" }} aria-label="Zmień nazwę grupy">
        <SheetHandle onClose={onClose}>
          <div className="ui-sheet-head">
            <div className="ui-sheet-title">Zmień nazwę grupy</div>
          </div>
        </SheetHandle>
        <Stack gap="md" px={8} pb="md">
          {fields}
          <Button size="md" fullWidth loading={save.isPending} disabled={unchanged} onClick={() => save.mutate()}>
            Zapisz nazwę
          </Button>
        </Stack>
      </Drawer>
    );
  return (
    <FormDialog opened={opened} onClose={onClose} title="Zmień nazwę grupy" primary={{ label: "Zapisz nazwę", onClick: () => save.mutate(), loading: save.isPending, disabled: unchanged }}>
      <Stack gap="sm">{fields}</Stack>
    </FormDialog>
  );
}

/** Tytuł rozmowy u pracownika: nazwa grupy (nadana przez kadry), inaczej temat. */
const ownTitle = (t: { subject: string; group_name?: string | null }) => t.group_name || t.subject;

/** Uczestnicy w podpisie: trzy nazwiska i „+N” (jak nazwa grupy bez własnej nazwy) – przy 20 osobach bez ściany nazwisk. */
const shortNames = (m: { name: string }[]) => m.slice(0, 3).map((x) => x.name).join(", ") + (m.length > 3 ? ` +${m.length - 3}` : "");

/** Szkielet rozmowy do wczytania – dymki naprzemiennie, jak w rozmowie (bez przeskoku po wczytaniu). */
const chatSkeleton = (
  <div aria-busy="true" aria-label="Wczytywanie rozmowy" style={{ display: "flex", flexDirection: "column", gap: "var(--s-3)", paddingTop: "var(--s-4)" }}>
    {([["flex-start", "55%"], ["flex-end", "40%"], ["flex-start", "65%"], ["flex-end", "30%"]] as const).map(([side, w], i) => (
      <Skeleton key={i} height={40} width={w} radius="lg" style={{ alignSelf: side }} />
    ))}
  </div>
);

/** Pasek nad rozmową bez sieci (zamiast ogólnego komunikatu u góry strony). */
function OfflineBar() {
  const T = useT();
  const online = useOnline();
  useChatOfflineBar();
  if (online) return null;
  return (
    <div className="ui-q-net" role="status">
      <IconWifiOff size={16} aria-hidden />
      {T("Brak sieci – wiadomości wyślą się same, gdy wróci")}
    </div>
  );
}

type RcptState = "sending" | "sent" | "read";
/** Stan wiadomości jak w komunikatorach: zegar – wysyłanie, ✓ – wysłano, ✓✓ – przeczytano. Znaczek „wskakuje” przy zmianie. */
export function Receipt({ state, pop, seenAt, group }: { state: RcptState; pop?: boolean; seenAt?: string | null; group?: boolean }) {
  const T = useT();
  const first = useRef(state);
  const label = state === "sending" ? T("Wysyłanie…") : state === "sent" ? (group ? T("Wysłano – nie wszyscy jeszcze przeczytali") : T("Wysłano")) : group ? T("Przeczytali wszyscy") : seenAt ? `${T("Przeczytano")} · ${T("rozmowa otwarta")} ${hm(seenAt)}` : T("Przeczytano");
  return (
    <span className="ui-rcpt" data-s={state} data-pop={pop || state !== first.current || undefined} title={label} aria-label={label} role="img">
      {state === "sending" ? <IconClock key="c" size={14} stroke={2} /> : state === "sent" ? <IconCheck key="s" size={14} stroke={2.2} /> : <IconChecks key="r" size={14} stroke={2.2} />}
    </span>
  );
}

/** Wiadomości, które doszły po otwarciu rozmowy – tylko one wjeżdżają z animacją. */
function useFresh(key: number, ids: number[] | undefined): (id: number) => boolean {
  const st = useRef<{ key: number; known: Set<number> | null; fresh: Set<number> }>({ key, known: null, fresh: new Set() });
  if (st.current.key !== key) st.current = { key, known: null, fresh: new Set() };
  if (ids) {
    if (!st.current.known) st.current.known = new Set(ids);
    else for (const i of ids) if (!st.current.known.has(i)) (st.current.known.add(i), st.current.fresh.add(i));
  }
  return (id) => st.current.fresh.has(id);
}

// rozmowy, które właśnie dostały nową wiadomość – wiersz wjeżdża na górę i na chwilę się podświetla
const lastUpd = new Map<number, string>();
const bumps = new Map<number, { at: string; when: number }>();
function bumpOf(t: { id: number; updated_at: string; unread?: boolean }): string | undefined {
  const p = lastUpd.get(t.id);
  if ((p !== undefined && p < t.updated_at) || (p === undefined && lastUpd.size > 0 && t.unread)) bumps.set(t.id, { at: t.updated_at, when: Date.now() });
  lastUpd.set(t.id, t.updated_at);
  const b = bumps.get(t.id);
  return b && b.at === t.updated_at && Date.now() - b.when < 2000 ? b.at : undefined;
}

export type RecUi = { secs: number; cancel: boolean; locked: boolean; levels: number[]; send: () => void; discard: () => void };

function DictateButton({ lang, value, onChange, onVoice, onRecUi }: { lang: string; value: string; onChange: (v: string) => void; onVoice?: (f: File) => void; /** komputer / tablet: stan nagrywania do pokazania w wierszu pisania (zamiast paska na dole) */ onRecUi?: (s: RecUi | null) => void }) {
  const T = useT();
  const [on, setOn] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const base = useRef("");
  const hold = useRef<{ timer: number; x: number; recording: boolean; failed?: boolean } | null>(null);
  const rec = useRef<{ mr: MediaRecorder; chunks: Blob[]; stream: MediaStream; started: number; cancel: boolean } | null>(null);
  const [recState, setRecState] = useState<RecUi | null>(null);
  const [help, setHelp] = useState<MicHelpState>(null);
  const recLocked = useRef(false);
  const meter = useRef<{ ctx: AudioContext; an: AnalyserNode } | null>(null);
  useEffect(() => onRecUi?.(recState), [recState]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      stop.current?.();
      rec.current?.stream.getTracks().forEach((t) => t.stop());
    },
    [],
  );
  useEffect(() => {
    if (!recState) return;
    const id = window.setInterval(() => {
      const r = rec.current;
      if (!r) return;
      const secs = Math.floor((Date.now() - r.started) / 1000);
      // głośność do „fali” – widać, że mikrofon łapie dźwięk
      let lvl = 0;
      const m = meter.current;
      if (m) {
        const buf = new Uint8Array(m.an.fftSize);
        m.an.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += (v - 128) ** 2;
        lvl = Math.min(1, Math.sqrt(Math.sqrt(sum / buf.length) / 18)); // pierwiastek – fala reaguje też na cichy głos
      }
      setRecState((x) => (x ? { ...x, secs, levels: [...x.levels, lvl].slice(-80) } : x));
      if (secs >= MAX_REC_S) finishRec(false);
    }, 100);
    return () => window.clearInterval(id);
  }, [recState === null]); // eslint-disable-line react-hooks/exhaustive-deps
  const dictation = canDictate();
  if (!dictation && !onVoice) return null;
  function toggle() {
    if (!dictation) {
      notifications.show({ color: "gray", message: T("Tekst podyktujesz mikrofonem na klawiaturze. Przytrzymaj ten przycisk, aby nagrać wiadomość głosową.") });
      return;
    }
    if (on) {
      stop.current?.();
      return;
    }
    base.current = value ? value.replace(/\s+$/, "") + " " : "";
    setOn(true);
    let heard = false;
    let reported = false;
    // każdy błąd rozpoznawania mowy ma widoczny komunikat – inaczej „nic się nie dzieje”
    const say = (message: string) => {
      if (reported) return;
      reported = true;
      notifications.show({ color: "yellow", message, autoClose: 8000 });
    };
    try {
      stop.current = dictate(
        speechLang(lang),
        (text) => {
          heard = true;
          onChange((base.current + text).slice(0, 2000));
        },
        (err) => {
          setOn(false);
          stop.current = null;
          if (err === "not-allowed" || err === "service-not-allowed") {
            reported = true;
            void micProblem(err);
          } else if (err === "network") say(T("Dyktowanie nie łączy się z usługą rozpoznawania mowy przeglądarki. Sprawdź internet albo przytrzymaj mikrofon, aby nagrać wiadomość głosową."));
          else if (err === "audio-capture") say(T("Nie znaleziono mikrofonu – podłącz go albo wybierz w ustawieniach systemu."));
          else if (err === "language-not-supported") say(T("Przeglądarka nie dyktuje w tym języku. Przytrzymaj mikrofon, aby nagrać wiadomość głosową."));
          else if (err === "no-speech" || (!err && !heard)) say(T("Nie usłyszałem mowy – stuknij mikrofon i mów wyraźnie."));
          else if (err && err !== "aborted") say(`${T("Dyktowanie przerwane")} (${err}).`);
        },
      );
    } catch (e) {
      setOn(false);
      say(`${T("Nie udało się włączyć dyktowania")} (${(e as Error)?.name || "błąd"}).`);
    }
  }
  // okno „odblokuj mikrofon” tylko przy faktycznym braku zgody; przy zgodzie – prawdziwa przyczyna
  async function micProblem(err?: string) {
    const st = await navigator.permissions?.query({ name: "microphone" as PermissionName }).catch(() => null);
    if (st?.state === "prompt") return setHelp("ask");
    if (st?.state === "denied") return setHelp("blocked");
    const msg =
      err === "NotFoundError"
        ? T("Nie znaleziono mikrofonu – podłącz go albo wybierz w ustawieniach systemu.")
        : err === "NotReadableError"
          ? T("Mikrofon jest zajęty przez inny program (np. rozmowę wideo). Zamknij go i spróbuj ponownie.")
          : err === "service-not-allowed" || err === "not-allowed"
            ? T("Dyktowanie jest teraz niedostępne w tej przeglądarce. Wpisz tekst albo przytrzymaj mikrofon, aby nagrać wiadomość głosową.")
            : null;
    if (msg) notifications.show({ color: "yellow", message: msg, autoClose: 8000 });
    else setHelp("blocked");
  }
  async function startRec() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      notifications.show({ color: "yellow", message: T("Ta przeglądarka nie nagrywa dźwięku – wyślij nagranie z dyktafonu przez „+”.") });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!hold.current?.recording) {
        stream.getTracks().forEach((t) => t.stop()); // palec puszczony, zanim przeglądarka dała mikrofon
        return;
      }
      const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"].find((m) => MediaRecorder.isTypeSupported?.(m));
      const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const r = { mr, chunks: [] as Blob[], stream, started: Date.now(), cancel: false };
      mr.ondataavailable = (e) => e.data.size && r.chunks.push(e.data);
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const secs = (Date.now() - r.started) / 1000;
        if (r.cancel) return;
        if (secs < 1) {
          notifications.show({ color: "gray", message: T("Za krótkie nagranie – przytrzymaj mikrofon dłużej.") });
          return;
        }
        const mime = mr.mimeType || type || "audio/webm";
        const ext = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
        const now = new Date();
        const name = `Nagranie ${String(now.getHours()).padStart(2, "0")}-${String(now.getMinutes()).padStart(2, "0")}.${ext}`;
        onVoice?.(new File(r.chunks, name, { type: mime.split(";")[0] }));
      };
      mr.start(250);
      rec.current = r;
      try {
        const ctx = new AudioContext();
        const an = ctx.createAnalyser();
        an.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(an);
        meter.current = { ctx, an };
      } catch {
        meter.current = null;
      }
      setRecState({ secs: 0, cancel: false, locked: false, levels: [], send: () => finishRec(false), discard: () => finishRec(true) });
      navigator.vibrate?.(15);
    } catch (e) {
      // nieudane nagranie: puszczenie palca nie może już włączyć dyktowania
      if (hold.current) hold.current.failed = true;
      void micProblem((e as DOMException)?.name);
    }
  }
  function finishRec(cancel: boolean) {
    recLocked.current = false;
    const r = rec.current;
    rec.current = null;
    hold.current = null;
    setRecState(null);
    meter.current?.ctx.close().catch(() => undefined);
    meter.current = null;
    if (!r) return;
    r.cancel = cancel;
    if (r.mr.state !== "inactive") r.mr.stop();
  }
  const pointer = onVoice
    ? {
        onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
          if (e.button !== 0 || on || rec.current) return; // zablokowane nagranie – kończy się przyciskami
          e.currentTarget.setPointerCapture?.(e.pointerId);
          const h = { x: e.clientX, recording: false, timer: 0 };
          h.timer = window.setTimeout(() => {
            h.recording = true;
            void startRec();
          }, HOLD_MS);
          hold.current = h;
        },
        onPointerMove: (e: React.PointerEvent) => {
          const h = hold.current;
          if (!h?.recording || !rec.current || recLocked.current) return;
          const dx = e.clientX - h.x;
          if (dx > 80) {
            // przesunięcie w prawo – blokada: nagrywa dalej bez trzymania, kończy się „Wyślij” / „Usuń”
            recLocked.current = true;
            rec.current.cancel = false;
            hold.current = null;
            navigator.vibrate?.(15);
            setRecState((x) => (x ? { ...x, cancel: false, locked: true } : x));
            return;
          }
          const cancel = dx < -80;
          if (cancel !== rec.current.cancel) {
            rec.current.cancel = cancel;
            setRecState((x) => (x ? { ...x, cancel } : x));
          }
        },
        onPointerUp: () => {
          if (recLocked.current) return;
          const h = hold.current;
          if (!h) return toggle();
          window.clearTimeout(h.timer);
          if (h.failed) {
            hold.current = null;
            return;
          }
          if (!h.recording) {
            hold.current = null;
            toggle();
            return;
          }
          finishRec(!!rec.current?.cancel);
        },
        onPointerCancel: () => {
          if (recLocked.current) return;
          if (hold.current) window.clearTimeout(hold.current.timer);
          finishRec(true);
        },
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            toggle();
          }
        },
        onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
      }
    : { onClick: toggle };
  const tip = on
    ? T("Słucham… – kliknij, aby zakończyć")
    : onVoice
      ? dictation
        ? T("Stuknij – dyktuj tekst; przytrzymaj – nagraj wiadomość głosową")
        : T("Przytrzymaj, aby nagrać wiadomość głosową")
      : T("Dyktuj głosem (dźwięk może być przetwarzany przez dostawcę przeglądarki: Google lub Apple)");
  // nasłuch: fale rozchodzą się od przycisku, słupki „grają” – widać, że aplikacja słucha (tekst wpada do pola)
  return (
    <>
      <MicHelp state={help} setState={setHelp}>
      <Tooltip label={tip} multiline w={260} disabled={!!recState || !!help}>
        <button
          type="button"
          className="ui-mic"
          data-on={on || undefined}
          data-rec={recState ? true : undefined}
          aria-pressed={on}
          aria-label={on ? T("Zakończ dyktowanie") : onVoice ? T("Mikrofon: stuknij – dyktuj, przytrzymaj – nagraj") : T("Dyktuj głosem")}
          {...pointer}
        >
          {on ? (
            <span className="ui-mic-eq" aria-hidden>
              <i />
              <i />
              <i />
              <i />
            </span>
          ) : (
            <IconMicrophone size={18} aria-hidden />
          )}
        </button>
      </Tooltip>
      </MicHelp>
      {recState &&
        !onRecUi &&
        createPortal(
          <div className="ui-rec" data-locked={recState.locked || undefined}>
            <RecLine s={recState} />
          </div>,
          document.body,
        )}
    </>
  );
}

/** Wiersz nagrywania w miejscu pola pisania (komputer / tablet): kropka, czas, fala głośności, podpowiedź. */
function RecLine({ s }: { s: RecUi }) {
  const T = useT();
  const bars = [...Array(Math.max(0, 80 - s.levels.length)).fill(0), ...s.levels];
  // usunięcie: kosz drga, nagranie zwija się w lewo i znika
  const [gone, setGone] = useState(false);
  const discard = () => {
    if (reducedMotion()) return s.discard();
    setGone(true);
    setTimeout(s.discard, 240);
  };
  return (
    <div className="ui-recline" data-cancel={s.cancel || undefined} data-locked={s.locked || undefined} data-gone={gone || undefined} role="status" aria-live="polite">
      {s.locked && (
        <ActionIcon className="ui-rec-trash" variant="subtle" color="red" size="lg" radius="xl" onClick={discard} disabled={gone} aria-label={T("Usuń nagranie")}>
          <IconTrash size={18} />
        </ActionIcon>
      )}
      <span className="ui-rec-dot" aria-hidden />
      <span className="ui-rec-time">
        {Math.floor(s.secs / 60)}:{String(s.secs % 60).padStart(2, "0")}
      </span>
      <span className="ui-recline-wave" aria-hidden>
        {bars.map((v, i) => (
          <i key={i} style={{ height: `${Math.max(3, Math.round(v * 24))}px` }} />
        ))}
      </span>
      {s.locked ? (
        <Button size="sm" radius="xl" leftSection={<IconArrowRight size={16} />} onClick={s.send}>
          {T("Wyślij")}
        </Button>
      ) : (
        <span className="ui-rec-hint">
          {s.cancel ? (
            T("Puść, aby anulować")
          ) : (
            <>
              {T("‹ Anuluj")} · <span className="ui-rec-lock">{T("zablokuj ›")}</span>
            </>
          )}
        </span>
      )}
    </div>
  );
}

function Conversation({ base, id, staff, onBack, showBack, mobile }: { base: string; id: number; staff: boolean; onBack: () => void; showBack: boolean; mobile?: boolean }) {
  const T = useT();
  const qc = useQueryClient();
  // szkic odpowiedzi zostaje po wyjściu z rozmowy (np. przypadkowe „Wstecz”) aż do wysłania
  const [body, setDraft] = useDraft(`apt-draft-${base}-${id}`);
  // każda zmiana treści to sygnał „pisze…” dla drugiej strony (najwyżej raz na 3 s, tylko przy połączeniu na żywo)
  const setBody = (v: string) => {
    setDraft(v);
    if (v.trim()) sendTyping(id);
  };
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const liveState = useLive();
  const q = useQuery({ queryKey: ["thread", base, id], queryFn: () => api<Thread>(`${base}/${id}`), refetchInterval: useLiveInterval(3000), ...LIVE });
  // „pisze…” drugiej strony: pracownik widzi „Kadry”, kadry – imię pracownika
  const typ = liveState.typing[id];
  const typingText = typ && typ.staff !== staff ? (typ.staff ? T("Kadry piszą…") : `${typ.name ?? T("Pracownik")} pisze…`) : null;
  // pracownik: czy ktoś z kadr ma teraz aplikację otwartą
  const hrHere = !staff && liveState.staffOnline;
  const t = q.data;
  const count = t?.messages.length ?? 0;
  const emp = useQuery({
    queryKey: ["employee", String(t?.employee_id)],
    queryFn: () => api<Employee>(`/employees/${t!.employee_id}`),
    enabled: staff && !mobile && !!t?.employee_id,
  });
  // komputer: nagłówek i wiadomości wchodzą razem, gdy jest i rozmowa, i opis osoby (bez doskakiwania po kawałku)
  const ready = !!t && (!staff || mobile || !t.employee_id || !emp.isPending);
  // tłumaczenie na żądanie (Google Cloud Translation); funkcja ukryta, gdy serwer nie ma klucza
  const { me: account } = useAuth();
  const cfg = useQuery({ queryKey: ["translate-config"], queryFn: () => api<{ enabled: boolean; exhausted: boolean; languages: { code: string; name: string }[] }>("/translate/config"), staleTime: 3_600_000 });
  // język tłumaczenia wynika ze strony: pracownik – język jego konta, kadry – polski (bez osobnego wyboru)
  const lang = staff ? "pl" : (account?.user.language ?? "pl");
  const [tr, setTr] = useState<Record<number, { text: string; source: string | null; target: string } | "loading">>({});
  const langName = (code: string | null) => cfg.data?.languages.find((l) => l.code === code)?.name ?? code ?? "?";
  // „Odsłuchaj”: wiadomość kadr czytana w języku pracownika (przetłumaczona, gdy jest tłumacz)
  const ownLang = account?.user.language ?? null;
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const [speechNote, setSpeechNote] = useState<string | null>(null);
  const heard = useRef<Record<number, string>>({});
  useEffect(() => () => stopSpeaking(), []);
  async function listen(m: { id: number; body: string; from_staff: boolean }) {
    if (speakingId === m.id) {
      stopSpeaking();
      setSpeakingId(null);
      return;
    }
    setSpeechNote(null);
    setSpeakingId(m.id);
    let text = m.body;
    if (ownLang && m.from_staff && cfg.data?.enabled && !cfg.data.exhausted) {
      if (heard.current[m.id] === undefined) {
        try {
          const r = await api<{ text: string }>("/translate/message", { method: "POST", body: { message_id: m.id, target: ownLang } });
          heard.current[m.id] = r.text;
        } catch {
          heard.current[m.id] = m.body;
        }
      }
      text = heard.current[m.id];
    }
    const spoken = ownLang && m.from_staff && text !== m.body ? ownLang : m.from_staff ? "pl" : (ownLang ?? "pl");
    const res = speak(text, speechLang(spoken), () => setSpeakingId((x) => (x === m.id ? null : x)));
    if (res === "no-voice") {
      setSpeakingId(null);
      setSpeechNote(T("To urządzenie nie ma głosu w tym języku. Zainstaluj go w ustawieniach telefonu (Mowa / Czytanie na głos)."));
    }
  }
  async function translateMessage(id: number) {
    setTr((x) => ({ ...x, [id]: "loading" }));
    try {
      const r = await api<{ text: string; source: string | null; target: string }>("/translate/message", { method: "POST", body: { message_id: id, target: lang } });
      setTr((x) => ({ ...x, [id]: r }));
    } catch (e) {
      setTr((x) => {
        const { [id]: _drop, ...rest } = x;
        return rest;
      });
      setError(errorText(e));
    }
  }
  // przed narysowaniem: rozmowa od razu stoi na dole (bez widocznego przeskoku po wczytaniu)
  useLayoutEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [count, id]);
  // otwarcie wątku oznacza go jako przeczytany – odśwież listę i liczniki
  useEffect(() => {
    if (t) {
      qc.invalidateQueries({ queryKey: ["threads", base] });
      qc.invalidateQueries({ queryKey: ["hr-count"] });
    }
  }, [count, t === undefined]); // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = (nt: Thread) => {
    qc.setQueryData(["thread", base, id], nt);
    qc.invalidateQueries({ queryKey: ["threads", base] });
    qc.invalidateQueries({ queryKey: ["hr-count"] });
  };
  const pending = usePendingFiles();
  const [renaming, setRenaming] = useState(false);
  const renameDialog = staff && t?.is_group ? <GroupNameDialog t={t} base={base} opened={renaming} onClose={() => setRenaming(false)} onSaved={refresh} /> : null;
  const [iconing, setIconing] = useState(false);
  const iconDialog = staff && t?.is_group ? <GroupIconDialog t={t} base={base} opened={iconing} onClose={() => setIconing(false)} onSaved={refresh} /> : null;
  const [recUi, setRecUi] = useState<RecUi | null>(null);
  // treść znika z pola od razu i stoi w rozmowie jako przygaszony dymek z zegarem, aż serwer potwierdzi
  const queued = useOutbox(base, id);
  const send = useMutation({
    mutationFn: (v: { text: string; files: File[]; key: string }) =>
      postQueued(base, id, v.text, v.files.map((f) => ({ name: f.name, blob: f })), v.key) as Promise<Thread>,
    onMutate: () => setBody(""),
    onSuccess: (nt) => {
      pending.clear();
      setError(null);
      refresh(nt);
    },
    onError: (e, v) => {
      // zerwane połączenie: wiadomość nie wraca do pola, tylko czeka w rozmowie i wyśle się sama (ten sam klucz –
      // jeśli serwer jednak ją zapisał, drugi raz nie powstanie)
      if (isRetryable(e)) {
        enqueue({ base, thread: id, text: v.text, files: v.files, key: v.key });
        pending.clear();
        setError(null);
        return;
      }
      setBody(v.text);
      setError(errorText(e));
    },
  });
  const setStatus = useMutation({
    mutationFn: (status: string) => api<Thread>(`${base}/${id}/status`, { method: "POST", body: { status } }),
    onSuccess: refresh,
    onError: (e) => setError(errorText(e)),
  });
  const archive = useMutation({
    mutationFn: (on: boolean) => api<Thread>(`${base}/${id}/${on ? "archive" : "unarchive"}`, { method: "POST" }),
    onSuccess: (nt) => {
      refresh(nt);
      onBack();
    },
    onError: (e) => setError(errorText(e)),
  });
  const canSend = !!body.trim() || pending.files.length > 0;
  // nagranie głosowe (przytrzymanie mikrofonu) – wysyłane od razu jako osobna wiadomość
  const voice = useMutation({
    mutationFn: (v: { f: File; key: string }) => postQueued(base, id, "", [{ name: v.f.name, blob: v.f }], v.key) as Promise<Thread>,
    onSuccess: (nt) => {
      setError(null);
      refresh(nt);
    },
    // bez sieci nagranie czeka w rozmowie; odrzucone przez serwer – wraca jako załącznik do ponownego wysłania
    onError: (e, v) => {
      if (isRetryable(e)) return void enqueue({ base, thread: id, text: "", files: [v.f], voice: true, key: v.key });
      pending.add([v.f]);
      setError(errorText(e));
    },
  });
  // bez sieci (albo gdy coś już czeka w tej rozmowie – kolejność) wiadomość od razu idzie do kolejki
  const mustQueue = () => !navigator.onLine || queued.some((q) => q.state === "wait");
  const submit = () => {
    if (!canSend || send.isPending) return;
    const files = pending.files.map((p) => p.file);
    if (mustQueue()) {
      enqueue({ base, thread: id, text: body, files });
      setBody("");
      pending.clear();
      setError(null);
      return;
    }
    send.mutate({ text: body, files, key: newMessageKey() });
  };
  const sendVoice = (f: File) => (mustQueue() ? enqueue({ base, thread: id, text: "", files: [f], voice: true }) : voice.mutate({ f, key: newMessageKey() }));
  const ghost: Ghost | null = send.isPending && send.variables
    ? { text: send.variables.text, label: send.variables.files ? T("Wysyłanie plików…") : "" }
    : voice.isPending
      ? { text: "", label: T("Wiadomość głosowa") }
      : null;
  const fresh = useFresh(id, t?.messages.map((m) => m.id));
  useEffect(() => {
    if (ghost) bottom.current?.scrollIntoView({ block: "end" });
  }, [!!ghost]); // eslint-disable-line react-hooks/exhaustive-deps
  // nowa wiadomość w kolejce (bez sieci) – widać ją od razu, jak wysyłaną
  useEffect(() => {
    if (queued.length) bottom.current?.scrollIntoView({ block: "end" });
  }, [queued.length]);
  if (mobile) {
    return (
      <>
      {renameDialog}
      {iconDialog}
      <MobileChat
        rename={renameDialog ? () => setRenaming(true) : undefined}
        setIcon={iconDialog ? () => setIconing(true) : undefined}
        t={t}
        staff={staff}
        onBack={onBack}
        body={body}
        setBody={setBody}
        submit={submit}
        sending={send.isPending}
        ghost={ghost}
        queued={queued}
        fresh={fresh}
        pending={pending}
        base={base}
        onVoice={sendVoice}
        error={error}
        speechNote={speechNote}
        clearSpeechNote={() => setSpeechNote(null)}
        lang={ownLang ?? "pl"}
        bottomRef={bottom}
        setStatus={(v) => setStatus.mutate(v)}
        archive={(on) => archive.mutate(on)}
        translate={cfg.data?.enabled ? { exhausted: cfg.data.exhausted, tr, run: translateMessage, hide: (mid) => setTr((x) => { const { [mid]: _d, ...rest } = x; return rest; }), langName } : null}
        listen={!staff && canSpeak() ? { speakingId, run: listen } : null}
        typingText={typingText}
        hrHere={hrHere}
      />
      </>
    );
  }
  // komputer: nagłówek z osobą (link do karty), separatory dni, godzina bez strefy przy dymku
  const tzNote = differsFromHome() ? ` · ${T("czas")}: ${tzCity(currentTz())}` : "";
  const items: ({ kind: "day"; label: string; key: string } | { kind: "msg"; m: Thread["messages"][number] })[] = [];
  let lastDay = "";
  for (const m of (ready ? t?.messages : undefined) ?? []) {
    const d = dayLabel(m.created_at, T);
    if (d !== lastDay) {
      items.push({ kind: "day", label: d, key: `d-${m.id}` });
      lastDay = d;
    }
    items.push({ kind: "msg", m });
  }
  const read = (m: { created_at: string }) => !!t?.other_seen_at && t.other_seen_at >= m.created_at;
  return (
    <Stack
      gap={0}
      h="100%"
      style={{ minHeight: 0 }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          pending.add(e.dataTransfer.files);
        }
      }}
    >
      {renameDialog}
      {iconDialog}
      <div className="ui-dchat-head">
        {showBack && (
          <ActionIcon variant="subtle" color="gray" size="lg" onClick={onBack} aria-label={T("Wróć do wiadomości")} style={{ flex: "none" }}>
            <IconChevronLeft size={20} />
          </ActionIcon>
        )}
        {!ready ? (
          <div style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", gap: "var(--s-2)", padding: "var(--s-1) 0" }} aria-hidden>
            <Skeleton height={16} width={200} />
            <Skeleton height={12} width={320} />
          </div>
        ) : (
        <>
        {t?.is_group && (
          <span className="ui-thread-avatar ui-gi-head" aria-hidden {...(iconDialog ? { onMouseDown: (e: React.MouseEvent) => e.detail > 1 && e.preventDefault(), onDoubleClick: () => setIconing(true), title: "Kliknij dwukrotnie, aby zmienić ikonę", style: { cursor: "pointer" } } : {})}>
            <GroupMark t={t} base={base} size={18} />
          </span>
        )}
        <div style={{ minWidth: 0, flex: 1 }} className="ui-chat-in">
          {staff && t?.employee_id ? (
            <Anchor component={Link} to={`/pracownicy/${t.employee_id}`} className="ui-chat-name">
              {t.employee_name}
            </Anchor>
          ) : (
            <Text fw={600} {...(renameDialog ? { onMouseDown: (e: React.MouseEvent) => e.detail > 1 && e.preventDefault(), onDoubleClick: () => setRenaming(true), title: "Kliknij dwukrotnie, aby zmienić nazwę grupy", style: { cursor: "text" } } : {})}>
              {staff ? (t?.employee_name ?? "…") : t ? ownTitle(t) : "…"}
            </Text>
          )}
          {staff && t?.employee_number && (
            <Text span size="sm" c="dimmed" className="ui-mono">
              {" "}
              · {t.employee_number}
            </Text>
          )}
          <Text size="sm" c="dimmed">
            {t?.is_group
              ? staff
                ? [t.subject, groupNote(t, T)].join(" · ")
                : [t.group_name ? t.subject : null, [T("Kadry"), shortNames(t.members ?? [])].join(", ")].filter(Boolean).join(" · ")
              : staff
                ? [t?.subject, t ? groupNote(t, T) : null, emp.data ? [emp.data.position?.name, emp.data.department?.name, emp.data.agency?.name].filter(Boolean).join(", ") : null].filter(Boolean).join(" · ")
                : hrHere
                  ? `${T("Kadry")} · ${T("dostępne teraz")}`
                  : T("Kadry")}
          </Text>
        </div>
        </>
        )}
        {t && ready && (
          <Group gap={8} wrap="nowrap" style={{ flex: "none" }} className="ui-chat-in">
            {staff && t.employee_id && t.employee_name && (
              <CallButton size="xs" peer={{ employeeId: t.employee_id, name: t.employee_name, meta: t.employee_number ?? undefined, threadId: t.id }} />
            )}
            {staff ? (
              t.status !== "done" ? (
                <Button size="xs" variant="default" loading={setStatus.isPending} onClick={() => setStatus.mutate("done")}>
                  Oznacz jako zakończoną
                </Button>
              ) : (
                <Text size="sm" c="dimmed">
                  zakończona
                </Text>
              )
            ) : (
              <Text size="sm" c="dimmed">
                {T(THREAD_STATUS[t.status].label)}
              </Text>
            )}
            <RowMenu
              label={t.subject}
              items={[
                { label: "Zmień nazwę grupy", icon: <IconPencil size={16} />, onClick: () => setRenaming(true), hidden: !renameDialog },
                { label: "Ikona rozmowy", icon: <IconPhoto size={16} />, onClick: () => setIconing(true), hidden: !iconDialog },
                { label: "Oznacz jako w toku", icon: <IconProgress size={16} />, onClick: () => setStatus.mutate("in_progress"), hidden: !staff || t.status === "in_progress" },
                { label: T("Przywróć z archiwum"), icon: <IconArchiveOff size={16} />, onClick: () => archive.mutate(false), hidden: !t.archived },
                { label: T("Archiwizuj"), icon: <IconArchive size={16} />, onClick: () => archive.mutate(true), hidden: t.archived || t.status !== "done" },
              ]}
            />
            {staff && !t.is_group && t.employee_id && <AsideToggle show="Pokaż pasek pracownika" hide="Schowaj pasek pracownika" />}
            {staff && t.is_group && <AsideToggle show="Pokaż uczestników" hide="Schowaj uczestników" />}
          </Group>
        )}
      </div>
      {cfg.data?.enabled && cfg.data.exhausted && (
        <Text size="xs" c="dimmed" px="lg" py={4} style={{ borderBottom: "1px solid var(--apt-line)" }}>
          {T("Miesięczny limit tłumaczeń wykorzystany – wróci od początku miesiąca.")}
        </Text>
      )}
      <OfflineBar />
      <ScrollArea style={{ flex: 1 }} type="auto">
        <Stack gap={8} py="sm" px="lg" className={ready ? "ui-chat-in" : undefined}>
          {!ready && chatSkeleton}
          {items.map((it) => {
            if (it.kind === "day")
              return (
                <div key={it.key} className="ui-chat-day">
                  {it.label}
                  {tzNote}
                </div>
              );
            const m = it.m;
            if (m.kind === "call") return <CallBubble key={m.id} m={m} staff={staff} T={T} who={staff ? m.author_name : null} />;
            if (m.kind === "status") {
              const label = T(THREAD_STATUS[m.body as ThreadRow["status"]]?.label ?? m.body);
              const text = m.body === "done_auto"
                ? T("Rozmowa zamknięta automatycznie – brak odpowiedzi przez 3 dni")
                : m.from_staff
                ? `${T("Status rozmowy zmieniono na: {label}", { label })}${staff && m.author_name ? ` (${m.author_name})` : ""}`
                : T("Rozmowa została otwarta ponownie");
              return (
                <Text key={m.id} size="xs" c="dimmed" ta="center" py={4}>
                  {text} · {hm(m.created_at)}
                </Text>
              );
            }
            const mine = isMine(m, staff);
            const trx = tr[m.id];
            const nr = mine && t?.is_group;
            return [
              <div key={m.id} className="ui-bub" data-mine={mine || undefined} data-media={!!m.files?.length || undefined} data-fresh={fresh(m.id) || undefined}>
                {!!m.files?.length && <MsgAttachments files={m.files} base={base} />}
                {t?.is_group && !mine && m.author_name && (
                  <Text size="xs" fw={600}>
                    {m.author_name}
                  </Text>
                )}
                {m.body && (
                  <div className={m.files?.length ? "ui-bub-text" : undefined} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                    {m.body}
                  </div>
                )}
                {trx && trx !== "loading" && (
                  <Box mt={8} pt={8} style={{ borderTop: "1px solid currentColor", opacity: 0.9 }}>
                    <Text size="xs" opacity={0.75}>
                      {T("Tłumaczenie:")} {langName(trx.source)} → {langName(trx.target)}
                    </Text>
                    <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{trx.text}</div>
                  </Box>
                )}
                <div className="ui-bub-meta">
                  <span style={{ display: "flex", gap: 12 }}>
                    {cfg.data?.enabled && !cfg.data.exhausted && !!m.body && (
                      trx === "loading" ? (
                        <span>{T("Tłumaczę…")}</span>
                      ) : trx ? (
                        <Anchor component="button" type="button" size="12px" c="inherit" onClick={() => setTr((x) => { const { [m.id]: _d, ...rest } = x; return rest; })}>
                          {T("Ukryj tłumaczenie")}
                        </Anchor>
                      ) : (
                        <Anchor component="button" type="button" size="12px" c="inherit" title={T("„Przetłumacz” wysyła treść jednej wiadomości do Google Cloud Translation.")} onClick={() => translateMessage(m.id)}>
                          {T("Przetłumacz")}
                        </Anchor>
                      )
                    )}
                    {!staff && !mine && !!m.body && canSpeak() && (
                      <Anchor component="button" type="button" size="12px" c="inherit" onClick={() => listen(m)}>
                        {speakingId === m.id ? T("Zatrzymaj") : T("Odsłuchaj")}
                      </Anchor>
                    )}
                  </span>
                  <span className="ui-bub-time">
                    {hm(m.created_at)}
                    {mine && <Receipt state={read(m) ? "read" : "sent"} pop={fresh(m.id)} seenAt={t?.other_seen_at} group={t?.is_group} />}
                  </span>
                </div>
              </div>,
              nr && t && (
                <div key={`nr${m.id}`} className="ui-readinfo-line">
                  <ReadInfo t={t} m={m} staff={staff} />
                </div>
              ),
            ];
          })}
          {ghost && (
            <div className="ui-bub" data-mine data-ghost aria-live="polite">
              <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{ghost.text || ghost.label}</div>
              <div className="ui-bub-meta">
                <span>{ghost.text && ghost.label}</span>
                <span className="ui-bub-time">
                  <Receipt state="sending" />
                </span>
              </div>
            </div>
          )}
          <QueuedBubbles items={queued} desktop />
          {typingText && <TypingBubble text={typingText} />}
          <div ref={bottom} />
        </Stack>
      </ScrollArea>
      {speechNote && (
        <Alert color="orange" m="xs" p="xs" withCloseButton onClose={() => setSpeechNote(null)}>
          {speechNote}
        </Alert>
      )}
      {error && (
        <Alert color="red" m="xs" p="xs">
          {error}
        </Alert>
      )}
      <div style={{ borderTop: "1px solid var(--apt-line)" }}>
      <PendingFiles pending={pending} busy={send.isPending} />
      <Group px={20} py={12} align="flex-end" wrap="nowrap" gap={12}>
        <span style={{ visibility: recUi ? "hidden" : undefined, display: "contents" }}>
          <AttachButton pending={pending} />
        </span>
        <DictateButton lang={ownLang ?? "pl"} value={body} onChange={setBody} onVoice={sendVoice} onRecUi={setRecUi} />
        {recUi && <RecLine s={recUi} />}
        <Textarea
          style={{ flex: 1, display: recUi ? "none" : undefined }}
          onPaste={(e) => {
            const fs = Array.from(e.clipboardData.files);
            if (fs.length) {
              e.preventDefault();
              pending.add(fs);
            }
          }}
          aria-label={staff ? "Treść odpowiedzi" : T("Treść wiadomości")}
          placeholder={staff ? "Twoja odpowiedź" : T("Twoja wiadomość")}
          autosize
          minRows={1}
          maxRows={6}
          maxLength={2000}
          value={body}
          onChange={(e) => setBody(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        {!recUi && (
          <Button className="ui-send" data-ready={canSend || undefined} disabled={!canSend || send.isPending} onClick={submit}>
            {T("Wyślij")}
          </Button>
        )}
      </Group>
      </div>
    </Stack>
  );
}


// godziny i dni rozmowy w strefie użytkownika (konto albo urządzenie) – jak w reszcie aplikacji
const hm = (iso: string) => timeIn(new Date(iso));
function dayLabel(iso: string, T: (s: string) => string): string {
  const day = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: currentTz() });
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(today.getTime() - 86_400_000);
  if (day(d) === day(today)) return T("Dziś");
  if (day(d) === day(y)) return T("Wczoraj");
  return d.toLocaleDateString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: currentTz() });
}

type TrState = Record<number, { text: string; source: string | null; target: string } | "loading">;

/** Pełny ekran na telefonie: blokuje przewijanie strony i dopasowuje się do klawiatury iOS. */
function useChatViewport(box: React.RefObject<HTMLDivElement>, on = true) {
  useEffect(() => {
    if (!on) return;
    const vv = window.visualViewport;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const fit = () => {
      if (!box.current || !vv) return;
      box.current.style.height = `${vv.height}px`;
      box.current.style.transform = `translateY(${vv.offsetTop}px)`;
    };
    fit();
    vv?.addEventListener("resize", fit);
    vv?.addEventListener("scroll", fit);
    return () => {
      document.body.style.overflow = prev;
      vv?.removeEventListener("resize", fit);
      vv?.removeEventListener("scroll", fit);
    };
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Rozmowa na telefonie: pełny ekran jak w komunikatorze (makieta „Listy · Rozmowa”). */
function MobileChat(props: {
  /** kadry, rozmowa grupowa: „Zmień nazwę grupy” w menu */
  rename?: () => void;
  setIcon?: () => void;
  t: Thread | undefined;
  staff: boolean;
  onBack: () => void;
  body: string;
  setBody: (v: string) => void;
  submit: () => void;
  sending: boolean;
  ghost: Ghost | null;
  queued: Queued[];
  fresh: (id: number) => boolean;
  pending: Pending;
  base: string;
  onVoice: (f: File) => void;
  error: string | null;
  speechNote: string | null;
  clearSpeechNote: () => void;
  lang: string;
  bottomRef: React.RefObject<HTMLDivElement>;
  setStatus: (v: string) => void;
  archive: (on: boolean) => void;
  translate: { exhausted: boolean; tr: TrState; run: (id: number) => void; hide: (id: number) => void; langName: (c: string | null) => string } | null;
  listen: { speakingId: number | null; run: (m: { id: number; body: string; from_staff: boolean }) => void } | null;
  /** „pisze…” drugiej strony – w nagłówku zamiast podtytułu i jako dymek pod wiadomościami */
  typingText?: string | null;
  /** pracownik: ktoś z kadr ma teraz aplikację otwartą */
  hrHere?: boolean;
}) {
  const { t, staff, translate: tl, listen } = props;
  const T = useT();
  const nav = useNavigate();
  const [menu, setMenu] = useState(false);
  const [people, setPeople] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useChatViewport(box);
  const { me: account } = useAuth();
  const myName = account?.user.full_name;
  // kolejne zmiany statusu bez wiadomości pomiędzy – pokazujemy tylko ostatnią
  const all = t?.messages ?? [];
  const msgs = all.filter((m, i) => !(m.kind === "status" && all[i + 1]?.kind === "status"));
  const read = (m: { created_at: string }) => !!t?.other_seen_at && t.other_seen_at >= m.created_at;
  // sygnał nowej wiadomości od drugiej strony, gdy rozmowa jest otwarta (nie przy jej otwarciu)
  const lastSeen = useRef<{ thread?: number; id?: number }>({});
  const lastMsg = all[all.length - 1];
  useEffect(() => {
    if (!t || !lastMsg) return;
    const was = lastSeen.current;
    if (was.thread === t.id && was.id !== undefined && lastMsg.id > was.id && lastMsg.kind === "message" && !isMine(lastMsg, staff)) incomingChime();
    lastSeen.current = { thread: t.id, id: lastMsg.id };
  }, [t?.id, lastMsg?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  let day = "";
  const statusActions = staff && t
    ? (Object.entries(THREAD_STATUS) as [ThreadRow["status"], { label: string }][])
        .filter(([v]) => v !== t.status)
        .map(([v, x]) => ({
          label: `${T("Oznacz jako")}: ${T(x.label).toLowerCase()}`,
          icon: v === "done" ? <IconCircleCheck size={20} /> : v === "in_progress" ? <IconProgress size={20} /> : <IconInbox size={20} />,
          onClick: () => props.setStatus(v),
        }))
    : [];
  return (
    <div className="ui-chat" ref={box}>
      <header className="ui-chat-head">
        <UnstyledButton className="ui-chat-btn" onClick={props.onBack} aria-label={T("Wróć do wiadomości")}>
          <IconChevronLeft size={26} stroke={2.2} />
        </UnstyledButton>
        {t?.is_group && (
          <span className="ui-thread-avatar ui-gi-head" aria-hidden onMouseDown={(e) => e.detail > 1 && e.preventDefault()} onDoubleClick={props.setIcon}>
            <GroupMark t={t} base={props.base} size={18} />
          </span>
        )}
        <span className={t ? "ui-chat-title ui-chat-in" : "ui-chat-title"}>
          <span className="ui-chat-name" onMouseDown={(e) => props.rename && e.detail > 1 && e.preventDefault()} onDoubleClick={props.rename}>
            {staff ? (t?.employee_name ?? "…") : t ? ownTitle(t) : "…"}
          </span>
          <span className="ui-chat-sub" aria-live="polite">
            {props.typingText ? props.typingText : <>
            {staff
              ? [t?.subject, t?.employee_number ? `nr ${t.employee_number}` : null, t?.is_group ? `${t.members?.length ?? 0} os.` : null].filter(Boolean).join(" · ")
              : `${t?.group_name ? `${t.subject} · ` : ""}${T("Kadry")}${props.hrHere ? ` · ${T("dostępne teraz")}` : ""}`}
            {t ? ` · ${T(THREAD_STATUS[t.status].label)}` : ""}
            </>}
          </span>
        </span>
        {staff && t && !t.is_group && t.employee_id ? (
          <UnstyledButton className="ui-chat-btn" aria-label={T("Zadzwoń")} onClick={() => void startCall({ employeeId: t.employee_id!, name: t.employee_name ?? "", meta: t.employee_number ?? undefined, threadId: t.id })}>
            <IconPhone size={24} />
          </UnstyledButton>
        ) : null}
        <UnstyledButton className="ui-chat-btn" onClick={() => setMenu(true)} aria-label={T("Więcej akcji")} disabled={!t}>
          <IconDots size={24} />
        </UnstyledButton>
      </header>
      <OfflineBar />
      <div className={t ? "ui-chat-body ui-chat-in" : "ui-chat-body"}>
        {!t && chatSkeleton}
        {msgs.map((m) => {
          const dl = dayLabel(m.created_at, T);
          const sep = dl !== day ? ((day = dl), <span key={`d${m.id}`} className="ui-chat-day">{dl}</span>) : null;
          if (m.kind === "call") {
            const who = staff && m.author_name && m.author_name !== myName ? m.author_name : null;
            return [sep, <CallBubble key={m.id} m={m} staff={staff} T={T} who={who} />];
          }
          if (m.kind === "status") {
            const label = T(THREAD_STATUS[m.body as ThreadRow["status"]]?.label ?? m.body);
            const text = m.body === "done_auto"
              ? T("Zamknięta automatycznie")
              : m.from_staff
              ? label
              : T("Otwarta ponownie");
            const who = staff && m.author_name && m.author_name !== myName ? ` · ${m.author_name}` : "";
            return [sep, <div key={m.id} className="ui-chat-event" role="note"><span>{text} · {hm(m.created_at)}{who}</span></div>];
          }
          const mine = isMine(m, staff);
          const trv = tl?.tr[m.id];
          const idx = msgs.indexOf(m);
          const nx = msgs[idx + 1];
          // podpis tylko pod ostatnim dymkiem z serii tej samej osoby
          const lastInRun = !nx || nx.kind !== "message" || nx.from_staff !== m.from_staff || nx.author_name !== m.author_name || dayLabel(nx.created_at, T) !== dl;
          // w grupie pod każdą moją wiadomością licznik „Przeczytało X z Y”
          const showMeta = lastInRun || !!trv || (listen?.speakingId === m.id) || (mine && !!t?.is_group);
          const meta = [mine && staff && m.author_name && m.author_name !== myName ? m.author_name : null, hm(m.created_at)].filter(Boolean).join(" · ");
          const canTr = tl && !tl.exhausted && !mine && !!m.body; // sam plik – nie ma czego tłumaczyć
          return [
            sep,
            <div key={m.id} className="ui-chat-msg" data-mine={mine || undefined} data-tight={!showMeta || undefined} data-fresh={props.fresh(m.id) || undefined}>
              {!!m.files?.length && <MsgAttachments files={m.files} base={props.base} />}
              {(m.body || (t?.is_group && !mine && m.author_name)) && <div className="ui-chat-bubble">
                {t?.is_group && !mine && m.author_name && <span className="ui-chat-author">{m.author_name}</span>}
                {m.body}
                {trv && trv !== "loading" && (
                  <div className="ui-chat-tr">
                    <span className="ui-chat-tr-label">{T("Tłumaczenie:")} {tl!.langName(trv.source)} → {tl!.langName(trv.target)}</span>
                    {trv.text}
                  </div>
                )}
              </div>}
              {showMeta && <span className="ui-chat-meta">
                {meta}
                {mine && <Receipt state={read(m) ? "read" : "sent"} pop={props.fresh(m.id)} seenAt={t?.other_seen_at} group={t?.is_group} />}
                {mine && t?.is_group && (
                  <>
                    {" · "}
                    <ReadInfo t={t} m={m} staff={staff} />
                  </>
                )}
                {canTr && (
                  <>
                    {" · "}
                    {trv === "loading" ? (
                      T("Tłumaczę…")
                    ) : (
                      <button type="button" className="ui-chat-link" onClick={() => (trv ? tl.hide(m.id) : tl.run(m.id))}>
                        {trv ? T("Ukryj tłumaczenie") : T("Przetłumacz")}
                      </button>
                    )}
                  </>
                )}
                {listen && !mine && !!m.body && (
                  <>
                    {" · "}
                    <button type="button" className="ui-chat-link" onClick={() => listen.run(m)}>
                      {listen.speakingId === m.id ? T("Zatrzymaj") : T("Odsłuchaj")}
                    </button>
                  </>
                )}
              </span>}
            </div>,
          ];
        })}
        {props.ghost && (
          <div className="ui-chat-msg" data-mine data-ghost aria-live="polite">
            <div className="ui-chat-bubble">{props.ghost.text || props.ghost.label}</div>
            <span className="ui-chat-meta">
              {props.ghost.text && props.ghost.label}
              <Receipt state="sending" />
            </span>
          </div>
        )}
        <QueuedBubbles items={props.queued} />
        {props.typingText && <TypingBubble text={props.typingText} phone />}
        <div ref={props.bottomRef} />
      </div>
      {props.speechNote && (
        <Alert color="orange" m="xs" p="xs" withCloseButton onClose={props.clearSpeechNote}>
          {props.speechNote}
        </Alert>
      )}
      {props.error && (
        <Alert color="red" m="xs" p="xs">
          {props.error}
        </Alert>
      )}
      <PendingFiles pending={props.pending} busy={props.sending} />
      <div className="ui-chat-compose">
        <AttachButton pending={props.pending} phone />
        <Textarea
          className="ui-chat-input"
          aria-label={staff ? "Treść odpowiedzi" : T("Treść wiadomości")}
          placeholder={staff ? "Napisz odpowiedź" : T("Napisz wiadomość")}
          autosize
          minRows={1}
          maxRows={5}
          maxLength={2000}
          radius="xl"
          size="md"
          value={props.body}
          onChange={(e) => props.setBody(e.currentTarget.value)}
        />
        <DictateButton lang={props.lang} value={props.body} onChange={props.setBody} onVoice={props.onVoice} />
        <ActionIcon className="ui-send" data-ready={!!props.body.trim() || !!props.pending.files.length || undefined} size={44} radius="xl" variant="filled" disabled={props.sending || (!props.body.trim() && !props.pending.files.length)} onClick={props.submit} aria-label={T("Wyślij")}>
          <IconArrowRight size={20} stroke={2.2} />
        </ActionIcon>
      </div>
      {staff && t?.is_group && (
        <Drawer opened={people} onClose={() => setPeople(false)} position="bottom" size="auto" radius="lg" withCloseButton={false} classNames={{ content: "ui-sheet" }} aria-label="Uczestnicy">
          <SheetHandle onClose={() => setPeople(false)} />
          <div style={{ padding: "0 var(--s-2) var(--s-4)" }}>
            <GroupAside base={props.base} threadId={t.id} />
          </div>
        </Drawer>
      )}
      {t && (
        <ActionSheet
          opened={menu}
          onClose={() => setMenu(false)}
          title={staff ? (t.employee_name ?? "") : ownTitle(t)}
          subtitle={`${T("Status")}: ${T(THREAD_STATUS[t.status].label).toLowerCase()}${tl ? ` · ${tl.exhausted ? T("Miesięczny limit tłumaczeń wykorzystany – wróci od początku miesiąca.") : T("„Przetłumacz” wysyła treść jednej wiadomości do Google Cloud Translation.")}` : ""}`}
          actions={[
            ...statusActions,
            ...(staff && t.employee_id ? [{ label: "Otwórz kartę pracownika", icon: <IconUser size={20} />, onClick: () => nav(`/pracownicy/${t.employee_id}`) }] : []),
            ...(staff && t.is_group ? [{ label: "Uczestnicy", icon: <IconUsers size={20} />, onClick: () => setPeople(true) }] : []),
            ...(props.rename ? [{ label: "Zmień nazwę grupy", icon: <IconPencil size={20} />, onClick: props.rename }] : []),
            ...(props.setIcon ? [{ label: "Ikona rozmowy", icon: <IconPhoto size={20} />, onClick: props.setIcon }] : []),
            ...(t.archived
              ? [{ label: T("Przywróć z archiwum"), icon: <IconArchiveOff size={20} />, onClick: () => props.archive(false) }]
              : t.status === "done"
              ? [{ label: T("Archiwizuj"), icon: <IconArchive size={20} />, onClick: () => props.archive(true) }]
              : []),
          ]}
        />
      )}
    </div>
  );
}

type Preset = { id: string; name: string };

type Pick = { id: string; name: string; number?: string };
type PickGroup = { key: string; label: string; ids: string[]; noacc?: number };

/** Rozwinięcie wydziału / agencji (jak w Komunikatach): aktywne osoby z kontem w aplikacji. */
type GroupPick = { label: string; people: { employee_id: number; name: string; number: string }[]; without_account: number };

function NewThread({ staff, preset, presetList, onCreated, onCancel, mobile }: { staff: boolean; preset?: Preset; presetList?: number; onCreated: (id: number) => void; onCancel: () => void; mobile?: boolean }) {
  const T = useT();
  const { me: account } = useAuth();
  const qc = useQueryClient();
  const [subject, setSubject] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  // odbiorcy (kadry): jedna osoba albo kilka – wtedy osobno do każdego albo wspólna rozmowa
  const [picks, setPicks] = useState<{ id: string; name: string; number?: string }[]>(preset ? [{ id: preset.id, name: preset.name }] : []);
  const [mode, setMode] = useState<"separate" | "group">("separate");
  // grupy z filtra (agencja / wydział) – w „Do” jeden kafelek zamiast kilkunastu nazwisk
  const [groups, setGroups] = useState<PickGroup[]>([]);
  const addGroup = (g: PickGroup, ps: Pick[]) => {
    setGroups((gs) => [...gs.filter((x) => x.key !== g.key), g]);
    setPicks((xs) => [...xs, ...ps.filter((p) => !xs.some((x) => x.id === p.id))].slice(0, 50));
  };
  const dropGroup = (g: PickGroup) => {
    const others = new Set(groups.filter((x) => x !== g).flatMap((x) => x.ids));
    setGroups((gs) => gs.filter((x) => x !== g));
    setPicks((xs) => xs.filter((x) => !g.ids.includes(x.id) || others.has(x.id)));
  };
  const inGroup = (id: string) => groups.some((g) => g.ids.includes(id));
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  // podpowiedzi w „Do” (wariant A): osoby, listy odbiorców, wydziały i agencje w jednym polu
  const recipientLists = useRecipientLists(staff);
  const agencies = useQuery({ queryKey: ["agencies"], queryFn: () => api<DictionaryItem[]>("/agencies"), enabled: staff });
  const departments = useQuery({ queryKey: ["departments"], queryFn: () => api<DictionaryItem[]>("/departments"), enabled: staff });
  const positions = useQuery({ queryKey: ["positions"], queryFn: () => api<DictionaryItem[]>("/positions"), enabled: staff });
  const addSuggestion = async (v: string) => {
    const [k, raw] = v.split(":");
    const id = Number(raw);
    const room = 50 - picks.length;
    let g: GroupPick;
    let key: string;
    if (k === "l") {
      const l = recipientLists.data?.find((x) => x.id === id);
      if (!l) return;
      g = { label: l.name, people: l.people, without_account: l.without_account };
      key = `l${id}`;
    } else {
      // a / d / p – agencja, wydział, stanowisko; g – połączenie, np. „g:a1.d2” (Grafton w Produkcji)
      const param = { a: "agency_id", d: "department_id", p: "position_id" } as Record<string, string>;
      const qs = k === "g" ? raw.split(".").map((x) => `${param[x[0]]}=${x.slice(1)}`).join("&") : `${param[k]}=${id}`;
      try {
        g = await api<GroupPick>(`/hr-messages/group-pick?${qs}`);
      } catch (e) {
        setError(errorText(e));
        return;
      }
      key = k === "g" ? `g${raw}` : `${k}${id}`;
    }
    const fresh = g.people.filter((p) => !picks.some((x) => x.id === String(p.employee_id)));
    if (!g.people.length) return notifications.show({ color: "orange", message: `${g.label}: nikt nie ma konta w aplikacji.` });
    if (fresh.length > room) return notifications.show({ color: "orange", message: `Najwyżej 50 odbiorców naraz – „${g.label}” ma ${g.people.length} os.` });
    // „bez konta” widać w podsumowaniu pod „Do” (kto nie dostanie)
    addGroup({ key, label: g.label, ids: g.people.map((p) => String(p.employee_id)), noacc: g.without_account }, g.people.map((p) => ({ id: String(p.employee_id), name: p.name, number: p.number })));
  };
  // lista / wydział / agencja jako pole zaznaczenia: drugie kliknięcie usuwa
  const toggleSuggestion = (v: string) => {
    const g = groups.find((x) => x.key === v.replace(":", ""));
    if (g) dropGroup(g);
    else void addSuggestion(v);
  };
  const sq = search.trim().toLowerCase();
  const match = (name: string) => !sq || name.toLowerCase().includes(sq);
  const listSuggestions = (recipientLists.data ?? []).filter((l) => !groups.some((g) => g.key === `l${l.id}`) && match(l.name));
  // wydział / agencja / stanowisko – pojedynczo, a gdy wpisane słowa pasują do dwóch lub trzech rodzajów,
  // także połączenie (np. „grafton prod” → „Grafton · Produkcja”: tylko osoby z agencji Grafton w Produkcji)
  const dicts = [
    { k: "a", label: "Agencja", items: (agencies.data ?? []).filter((d) => d.is_active) },
    { k: "d", label: "Wydział", items: (departments.data ?? []).filter((d) => d.is_active) },
    { k: "p", label: "Stanowisko", items: (positions.data ?? []).filter((d) => d.is_active) },
  ];
  const words = sq.split(/\s+/).filter((w) => w.length >= 2);
  const combos: { value: string; label: string }[] = [];
  if (words.length >= 2) {
    const per = dicts.map((d) => ({ ...d, hits: d.items.filter((i) => words.some((w) => i.name.toLowerCase().includes(w))).slice(0, 3) }));
    const pick = (i: number, acc: { k: string; it: DictionaryItem }[]) => {
      if (i === per.length) {
        const covered = words.every((w) => acc.some((x) => x.it.name.toLowerCase().includes(w)));
        if (acc.length >= 2 && covered) combos.push({ value: `g:${acc.map((x) => `${x.k}${x.it.id}`).join(".")}`, label: acc.map((x) => x.it.name).join(" · ") });
        return;
      }
      pick(i + 1, acc);
      for (const it of per[i].hits) pick(i + 1, [...acc, { k: per[i].k, it }]);
    };
    pick(0, []);
  }
  const dictAll = sq ? [...combos.slice(0, 6), ...dicts.flatMap((d) => d.items.filter((i) => match(i.name)).map((i) => ({ value: `${d.k}:${i.id}`, label: `${d.label}: ${i.name}` })))] : [];
  const dictSuggestions = dictAll.filter((o) => !groups.some((g) => g.key === o.value.replace(":", "")));
  // „Napisz do listy” (strona list odbiorców): lista od razu w „Do”, raz – po wczytaniu list
  const presetDone = useRef(false);
  useEffect(() => {
    if (!presetList || presetDone.current || !recipientLists.data) return;
    presetDone.current = true;
    void addSuggestion(`l:${presetList}`);
  }, [presetList, recipientLists.data]); // eslint-disable-line react-hooks/exhaustive-deps
  // „Zapisz jako listę”: dodane listy zostają listami, reszta (osoby, wydziały) – osobami
  const listGroups = groups.filter((g) => g.key.startsWith("l"));
  const saveIds = {
    employeeIds: picks.filter((x) => !listGroups.some((g) => g.ids.includes(x.id))).map((x) => Number(x.id)),
    listIds: listGroups.filter((g) => g.ids.some((id) => picks.some((x) => x.id === id))).map((g) => Number(g.key.slice(1))),
  };
  const groupChips = groups
    .map((g) => ({ g, n: g.ids.filter((id) => picks.some((x) => x.id === id)).length }))
    .filter((x) => x.n > 0)
    .map(({ g, n }) => (
      // najechanie / dotknięcie kafelka pokazuje, kto jest w środku
      <Tooltip
        key={`g${g.key}`}
        multiline
        w={260}
        events={{ hover: true, focus: true, touch: true }}
        label={picks.filter((x) => g.ids.includes(x.id)).map((x) => x.name).slice(0, 15).join(", ") + (n > 15 ? ` i ${n - 15} innych` : "")}
      >
      <span className="ui-nw-chip" tabIndex={0}>
        {g.label} · {n} os.
        <UnstyledButton className="ui-nw-chipx" onClick={() => dropGroup(g)} aria-label={`Usuń grupę – ${g.label}`}>
          <IconX size={14} />
        </UnstyledButton>
      </span>
      </Tooltip>
    ));
  // komu dojdzie: osoby bez powtórzeń (picks) i ilu z wybranych list / grup nie ma konta
  // shortcut: „bez konta” sumowane po grupach (serwer podaje liczbę, nie osoby) – przy nakładających się grupach
  // może być zawyżone; gdyby przeszkadzało, group-pick i listy muszą zwracać numery osób bez konta
  const noacc = groups.filter((g) => g.ids.some((id) => picks.some((x) => x.id === id))).reduce((n, g) => n + (g.noacc ?? 0), 0);
  // dopiero po wyborze (do osób bez konta i tak nie da się wysłać – nie ma czego objaśniać wcześniej)
  const summary = picks.length ? (
    <span className="ui-form-hint" aria-live="polite">
      Dostanie: <b>{picks.length} {plural(picks.length, "osoba", "osoby", "osób")}</b>
      {noacc > 0 && <span className="ui-warn"> · {noacc} bez konta – nie dostaną</span>}
    </span>
  ) : null;
  // komputer: kliknięcie wiersza nie zabiera fokusu polu „Do” – inaczej Mantine czyści wpisane szukanie i lista
  // przebudowuje się pod kursorem, zanim kliknięcie dojdzie
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();
  const check = (on: boolean) => (
    <span className="ui-check" data-on={on || undefined} aria-hidden>
      {on && <IconCheck size={16} stroke={3} aria-hidden />}
    </span>
  );
  // listy (+ wydziały / agencje przy wyszukiwaniu) i osoby z polem zaznaczenia – wzór z „Zaznacz kilka osób” (Pracownicy)
  const pickRows = (max: number, desktop = false) => {
    const lists = (recipientLists.data ?? []).filter((l) => match(l.name)).slice(0, sq ? 8 : 5);
    const groupRows = [...lists.map((l) => ({ value: `l:${l.id}`, label: l.name, sub: `Lista odbiorców · ${l.people.length} os.` })), ...dictAll.slice(0, 8).map((o) => ({ ...o, sub: "Wszyscy z kontem w aplikacji" }))];
    const list = (people.data ?? []).slice(0, max);
    const extra = picks.filter((x) => !inGroup(x.id) && !list.some((p) => String(p.employee_id) === x.id)).map((x) => ({ employee_id: Number(x.id), number: x.number ?? "", name: x.name }));
    const rows = [...extra, ...list];
    const head = (t: string) => (
      <Text size="xs" fw={600} c="dimmed" mt="sm" mb={4}>
        {t}
      </Text>
    );
    // skrót do strony list odbiorców – kto akurat wybiera, może poprawić listę
    const manage = (
      <Anchor component={Link} to="/listy-odbiorcow" size="xs" underline="always">
        Zarządzaj ›
      </Anchor>
    );
    if (desktop) {
      // komputer: lista do zaznaczania z Wzornika – grupy i wiersze jak w Checklistach (.ui-cl-*), kwadrat z zaznaczeniem
      const all: [string, { key: string; on: boolean; toggle: () => void; name: string; sub: string }[]][] = [
        [
          sq ? "Listy i grupy" : "Listy",
          groupRows.map((o) => ({ key: o.value, on: groups.some((g) => g.key === o.value.replace(":", "")), toggle: () => { setSearch(""); toggleSuggestion(o.value); }, name: o.label, sub: o.sub })),
        ],
        [
          "Osoby",
          rows.map((p) => ({ key: String(p.employee_id), on: picks.some((x) => x.id === String(p.employee_id)), toggle: () => togglePick({ id: String(p.employee_id), name: p.name, number: p.number }), name: p.name, sub: p.number ? `nr ${p.number}` : "" })),
        ],
      ];
      if (search.trim() && !rows.length && !groupRows.length) return <div className="ui-nw-empty">Brak pracownika z aktywnym kontem</div>;
      return (
        <div className="ui-cl-list" role="group" aria-label="Wybór odbiorców">
          {all
            .filter(([, items]) => items.length)
            .flatMap(([label, items]) => {
              const n = items.filter((x) => x.on).length;
              return [
                <div key={`g:${label}`} className="ui-cl-glabel">
                  {label}
                  <small>
                    {n ? `Zaznaczone: ${n} z ${items.length}` : items.length}
                    {label !== "Osoby" && <> · {manage}</>}
                  </small>
                </div>,
                ...items.map((x, i) => (
                  <div key={x.key} className="ui-cl-row" data-glast={i === items.length - 1 || undefined}>
                    <button type="button" className="ui-cl-pick" role="checkbox" aria-checked={x.on} onMouseDown={keepFocus} onClick={x.toggle}>
                      <span className="ui-cl-cb" data-on={x.on || undefined} aria-hidden>
                        {x.on && <IconCheck size={14} stroke={3} />}
                      </span>
                      <span className="ui-cl-text">
                        <span className="ui-cl-name">{x.name}</span>
                        {x.sub && <span className="ui-cl-meta">{x.sub}</span>}
                      </span>
                    </button>
                  </div>
                )),
              ];
            })}
        </div>
      );
    }
    return (
      <>
        {groupRows.length > 0 && (
          <Group justify="space-between" align="baseline">
            {head(sq ? "Listy i grupy" : "Listy")}
            {manage}
          </Group>
        )}
        {groupRows.length > 0 && (
          <div className="ui-group">
            {groupRows.map((o) => {
              const on = groups.some((g) => g.key === o.value.replace(":", ""));
              return (
                <UnstyledButton key={o.value} className="ui-pick-row" data-on={on || undefined} role="checkbox" aria-checked={on} onMouseDown={keepFocus} onClick={() => { setSearch(""); toggleSuggestion(o.value); }}>
                  {check(on)}
                  <span className="ui-thread-avatar" aria-hidden>{o.value.startsWith("l") ? <IconList size={20} /> : <IconUsers size={20} />}</span>
                  <span className="ui-row-text">
                    <span className="ui-thread-name">{o.label}</span>
                    <span className="ui-thread-snip">{o.sub}</span>
                  </span>
                </UnstyledButton>
              );
            })}
          </div>
        )}
        {rows.length > 0 && head("Osoby")}
        {rows.length > 0 && (
          <div className="ui-group">
            {rows.map((p) => {
              const on = picks.some((x) => x.id === String(p.employee_id));
              return (
                <UnstyledButton key={p.employee_id} className="ui-pick-row" data-on={on || undefined} role="checkbox" aria-checked={on} onMouseDown={keepFocus} onClick={() => togglePick({ id: String(p.employee_id), name: p.name, number: p.number })}>
                  {check(on)}
                  <span className="ui-thread-avatar" aria-hidden>{initials(p.name)}</span>
                  <span className="ui-row-text">
                    <span className="ui-thread-name">{p.name}</span>
                    {p.number && <span className="ui-thread-snip">nr {p.number}</span>}
                  </span>
                </UnstyledButton>
              );
            })}
          </div>
        )}
        {search.trim() && !rows.length && !groupRows.length && <span className="ui-form-hint">Brak pracownika z aktywnym kontem</span>}
      </>
    );
  };
  const employee = picks[0]?.id ?? null;
  const togglePick = (p: { id: string; name: string; number?: string }) =>
    setPicks((xs) => (xs.some((x) => x.id === p.id) ? xs.filter((x) => x.id !== p.id) : xs.length >= 50 ? xs : [...xs, p]));
  const many = picks.length > 1;
  const box = useRef<HTMLDivElement>(null);
  const [body, setBody] = useDraft(`apt-draft-${staff ? "hr" : "me"}-new${preset ? `-${preset.id}` : ""}`);
  const [step, setStep] = useState<1 | 2>(preset ? 2 : 1);
  const subjects = useQuery({ queryKey: ["thread-subjects"], queryFn: () => api<string[]>("/me/messages/subjects"), enabled: !staff });
  const people = useQuery({
    queryKey: ["thread-people", search],
    queryFn: () => api<{ employee_id: number; number: string; name: string }[]>(`/employee-accounts?status_filter=active&q=${encodeURIComponent(search)}`),
    enabled: staff,
  });
  // pliki idą w pierwszej wiadomości rozmowy (osobno do kilku osób – każda dostaje swoją kopię)
  const pending = usePendingFiles();
  const create = useMutation({
    mutationFn: () => {
      const url = staff ? "/hr-messages" : "/me/messages";
      const data = staff ? { employee_ids: picks.map((p) => Number(p.id)), mode, subject: custom.trim(), body } : { subject, body };
      if (!pending.files.length) return api<{ id: number }>(url, { method: "POST", body: data });
      const fd = pending.form(body);
      fd.delete("body");
      fd.append("data", JSON.stringify(data));
      return api<{ id: number }>(`${url}/with-files`, { method: "POST", form: fd });
    },
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: ["threads", staff ? "/hr-messages" : "/me/messages"] });
      setBody("");
      pending.clear();
      onCreated(t.id);
    },
    onError: (e) => setError(errorText(e)),
  });
  const ready = (!!body.trim() || pending.files.length > 0) && (staff ? !!employee && custom.trim().length >= 3 : !!subject);
  useChatViewport(box, false);
  useNavHeightVar();
  const picked = picks.length === 0 ? null : many ? `${picks.length} os.` : picks[0].name;
  const sendLabel = many ? T("Wyślij · {n} os.", { n: picks.length }) : T("Wyślij");
  const modeSwitch = many ? (
    <div className="ui-nw-mode">
      <SegmentedControl
        size="sm"
        fullWidth={!!mobile}
        value={mode}
        onChange={(v) => setMode(v as "separate" | "group")}
        data={[
          { value: "separate", label: "Osobno do każdego" },
          { value: "group", label: "Wspólna rozmowa" },
        ]}
      />
      <Text size="xs" c="dimmed">
        {mode === "group"
          ? "Wszyscy uczestnicy widzą wiadomości i nazwiska pozostałych."
          : "Każdy dostaje osobną rozmowę – odpowiedzi widzą tylko kadry."}
      </Text>
    </div>
  ) : null;
  const twoSteps = staff && !preset;
  const onTresc = !twoSteps || step === 2;
  const goBack = () => (twoSteps && step === 2 ? setStep(1) : onCancel());
  useMobileHeader(
    mobile
      ? {
          title: T("Nowa wiadomość"),
          subtitle: twoSteps ? (step === 1 ? "Krok 1 z 2 · Do kogo" : `Krok 2 z 2 · Treść · do ${picked ?? ""}`) : staff ? `Do: ${picked ?? ""}` : T("Do kadr"),
          onBack: goBack,
        }
      : null,
  );
  if (mobile) {
    return (
      <div className="ui-inpage" ref={box}>
        <div className="ui-chat-body ui-form-body">
          {!onTresc ? (
            <div className="ui-form-field">
              <span className="ui-form-label">Do kogo</span>
              <TextInput size="md" placeholder="Osoba, lista, wydział lub agencja" leftSection={<IconSearch size={18} aria-hidden />} value={search} onChange={(e) => setSearch(e.currentTarget.value)} aria-label="Szukaj pracownika" />
              {summary}
              {groupChips.length > 0 && <div className="ui-nw-to">{groupChips}</div>}
              {picks.length > 1 && <SaveAsList {...saveIds} />}
              {picks.length < 50 && pickRows(8)}
            </div>
          ) : (
            <>
              {modeSwitch}
              {staff ? (
                <>
                  <TextInput size="md" label="Temat" placeholder="Np. Odbiór karty" maxLength={80} value={custom} onChange={(e) => setCustom(e.currentTarget.value)} />
                  <span className="ui-count">{custom.length}/80</span>
                </>
              ) : (
                <Select size="md" label={T("Temat")} placeholder={T("Wybierz")} data={(subjects.data ?? []).map((x) => ({ value: x, label: T(x) }))} value={subject} onChange={setSubject} />
              )}
              <Textarea
                size="md"
                label={T("Treść")}
                autosize
                minRows={5}
                maxRows={12}
                maxLength={2000}
                value={body}
                onChange={(e) => setBody(e.currentTarget.value)}
                rightSection={<DictateButton lang={account?.user.language ?? "pl"} value={body} onChange={setBody} />}
                rightSectionProps={{ style: { alignItems: "flex-end", paddingBottom: 8 } }}
                rightSectionWidth={52}
              />
              <span className="ui-count">{body.length}/2000</span>
              <div className="ui-nw-files">
                <AttachButton pending={pending} phone />
                {pending.files.length || pending.error ? (
                  <PendingFiles pending={pending} busy={create.isPending} />
                ) : (
                  <Text size="sm" c="dimmed" className="ui-nw-files-hint">
                    {T("Dodaj zdjęcie lub plik (opcjonalnie)")}
                  </Text>
                )}
              </div>
              {staff && (
                <span className="ui-form-hint">
                  {many && mode === "group"
                    ? "Uczestnicy dostaną powiadomienie bez treści. Wspólną rozmowę kończysz sam – nie zamyka się po 3 dniach."
                    : "Pracownik dostanie powiadomienie bez treści (e-mail lub telefon, jeśli ma je włączone). Rozmowa zamknie się sama, jeśli nie odpowie przez 3 dni."}
                </span>
              )}
            </>
          )}
          {error && <Alert color="red">{error}</Alert>}
        </div>
        <div className="ui-chat-compose">
          {!onTresc ? (
            <Button size="lg" fullWidth radius="md" disabled={!picks.length} rightSection={<IconChevronRight size={18} />} onClick={() => setStep(2)}>
              {many ? `Dalej – treść · ${picks.length} os.` : "Dalej – treść"}
            </Button>
          ) : (
            <>
              {twoSteps && (
                <Button size="lg" radius="md" variant="default" onClick={() => setStep(1)} style={{ flex: "none", minWidth: 110 }}>
                  Wstecz
                </Button>
              )}
              <Button size="lg" fullWidth radius="md" leftSection={<IconArrowRight size={18} />} loading={create.isPending} disabled={!ready} onClick={() => create.mutate()}>
                {sendLabel}
              </Button>
            </>
          )}
        </div>
      </div>
    );
  }

  // komputer (wariant A): wygląda jak otwarta rozmowa – nagłówek z „✕”, wiersze „Do” i „Temat”, na dole ten sam pasek pisania
  // pliki można upuścić na okno – jak w otwartej rozmowie
  return (
    <Stack
      gap={0}
      h="100%"
      style={{ minHeight: 0 }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          pending.add(e.dataTransfer.files);
        }
      }}
    >
      <div className="ui-dchat-head">
        <Text fw={600} style={{ flex: 1 }}>
          {T("Nowa wiadomość")}
        </Text>
        <Tooltip label={T("Anuluj")}>
          <ActionIcon variant="subtle" color="gray" size="lg" onClick={onCancel} aria-label={T("Anuluj")}>
            <IconX size={18} />
          </ActionIcon>
        </Tooltip>
      </div>
      <div className="ui-nw-field">
        <span className="ui-nw-label">{T("Do")}</span>
        {!staff ? (
          <Text size="sm">{T("Kadry")}</Text>
        ) : (
          <div className="ui-nw-to">
            {groupChips}
            {picks.filter((x) => !inGroup(x.id)).map((x) => (
              <span className="ui-nw-chip" key={x.id}>
                {x.name}
                {x.number && <span className="ui-mono ui-nw-no">{x.number}</span>}
                <UnstyledButton className="ui-nw-chipx" onClick={() => togglePick(x)} aria-label={`Usuń odbiorcę – ${x.name}`}>
                  <IconX size={14} />
                </UnstyledButton>
              </span>
            ))}
            {picks.length < 50 && (
              <Select
                className="ui-nw-add"
                aria-label="Pracownik"
                placeholder={picks.length ? "Dopisz osobę lub listę" : "Osoba, lista, wydział lub agencja"}
                searchable
                data={[
                  ...(listSuggestions.length ? [{ group: "Listy odbiorców", items: listSuggestions.map((l) => ({ value: `l:${l.id}`, label: `${l.name} · ${l.people.length} os.` })) }] : []),
                  ...((people.data ?? []).some((p) => !picks.some((x) => x.id === String(p.employee_id)))
                    ? [{ group: "Osoby", items: (people.data ?? []).filter((p) => !picks.some((x) => x.id === String(p.employee_id))).map((p) => ({ value: `p:${p.employee_id}`, label: `${p.name} · ${p.number}` })) }]
                    : []),
                  ...(dictSuggestions.length ? [{ group: "Agencja / wydział / stanowisko", items: dictSuggestions }] : []),
                ]}
                value={null}
                onChange={(v) => {
                  if (!v) return;
                  setSearch("");
                  if (!v.startsWith("p:")) return void addSuggestion(v);
                  const p = (people.data ?? []).find((x) => `p:${x.employee_id}` === v);
                  if (p) togglePick({ id: String(p.employee_id), name: p.name, number: p.number });
                }}
                searchValue={search}
                onSearchChange={setSearch}
                nothingFoundMessage="Brak osoby, listy ani wydziału"
                filter={({ options }) => options}
              />
            )}
            {summary && <span style={{ flexBasis: "100%" }}>{summary}</span>}
          </div>
        )}
      </div>
      {staff && picks.length > 1 && (
        <div className="ui-nw-save">
          <SaveAsList {...saveIds} />
        </div>
      )}
      {many && <div className="ui-nw-field">
        <span className="ui-nw-label">{T("Tryb")}</span>
        {modeSwitch}
      </div>}
      <div className="ui-nw-field">
        <span className="ui-nw-label">{T("Temat")}</span>
        {staff ? (
          <>
            <TextInput style={{ flex: 1 }} aria-label="Temat" placeholder="Np. Odbiór karty" maxLength={80} value={custom} onChange={(e) => setCustom(e.currentTarget.value)} />
            <Text size="xs" c="dimmed" className="ui-nw-count">
              {custom.length}/80
            </Text>
          </>
        ) : (
          <Select style={{ flex: 1 }} aria-label={T("Temat")} placeholder={T("Wybierz")} data={(subjects.data ?? []).map((x) => ({ value: x, label: T(x) }))} value={subject} onChange={setSubject} />
        )}
      </div>
      {staff && !body.trim() && picks.length < 50 ? (
        <div className="ui-nw-pick ui-cl-paper">
          {pickRows(8, true)}
          {error && <Alert color="red" m="sm">{error}</Alert>}
        </div>
      ) : (
      <div className="ui-nw-empty">
        <Text size="sm" c="dimmed">
          {T("Napisz pierwszą wiadomość – pojawi się tu jak w rozmowie.")}
        </Text>
        <Text size="xs" c="dimmed" maw="46ch">
          {staff
            ? many && mode === "group"
              ? "Tylko osoby z aktywnym kontem w aplikacji. Uczestnicy dostaną powiadomienie bez treści. Wspólną rozmowę kończysz sam – nie zamyka się po 3 dniach."
              : "Tylko osoby z aktywnym kontem w aplikacji. Pracownik dostanie powiadomienie bez treści (e-mail lub telefon, jeśli ma je włączone). Rozmowa zamknie się sama, jeśli nie odpowie przez 3 dni."
            : T("Kadry odpowiedzą w tej rozmowie.")}
        </Text>
        {error && <Alert color="red">{error}</Alert>}
      </div>
      )}
      <div style={{ borderTop: "1px solid var(--apt-line)" }}>
      <PendingFiles pending={pending} busy={create.isPending} />
      <Group px={20} py={12} align="flex-end" wrap="nowrap" gap={12}>
        <AttachButton pending={pending} />
        <DictateButton lang={account?.user.language ?? "pl"} value={body} onChange={setBody} />
        <Textarea
          style={{ flex: 1 }}
          onPaste={(e) => {
            const fs = Array.from(e.clipboardData.files);
            if (fs.length) {
              e.preventDefault();
              pending.add(fs);
            }
          }}
          aria-label={T("Treść")}
          placeholder={T("Twoja wiadomość")}
          autosize
          minRows={3}
          maxRows={6}
          maxLength={2000}
          value={body}
          onChange={(e) => setBody(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (ready && !create.isPending) create.mutate();
            }
          }}
        />
        <Button loading={create.isPending} disabled={!ready} onClick={() => create.mutate()}>
          {sendLabel}
        </Button>
      </Group>
      </div>
    </Stack>
  );
}

/** Skrzynka w stylu komunikatora: lista rozmów po lewej, rozmowa po prawej (na telefonie jedno okno naraz). */
export function Messenger({ staff, preset, presetList }: { staff: boolean; preset?: Preset; /** „Napisz do listy” ze strony list odbiorców */ presetList?: number }) {
  const T = useT();
  const base = staff ? "/hr-messages" : "/me/messages";
  const mobile = useIsPhone();
  const navigate = useNavigate();
  const [openId, setOpenId] = useUrlOpen();
  const [composing, setComposing] = useState(!!preset || !!presetList);
  const [q, setQ] = useState("");
  const msgTab = useAuth().me?.prefs?.msg_tab;
  const [status, setStatus] = useState("");
  const [view, setView] = useUrlTab("widok", ["active", "archive"] as const, "active");
  const [, setUrl] = useSearchParams();
  const list = useQuery({
    queryKey: ["threads", base, q, status, view],
    queryFn: () => {
      const p = new URLSearchParams();
      if (view === "archive") p.set("archived", "true");
      if (q.trim()) p.set("q", q.trim());
      if (status) p.set("status_filter", status);
      return api<ThreadRow[]>(`${base}?${p.toString()}`);
    },
    refetchInterval: 4000,
    ...LIVE,
  });
  const rows = list.data ?? [];
  // telefon: akcje wiersza (przesunięcie / przytrzymanie) – te same co „⋯” w otwartej rozmowie
  const qcRow = useQueryClient();
  // rozmowa wczytuje się już przy najechaniu / dotknięciu wiersza – otwarcie bez czekania (ten sam klucz co w rozmowie)
  const warmThread = (tid: number, eid?: number | null) => {
    void qcRow.prefetchQuery({ queryKey: ["thread", base, tid], queryFn: () => api<Thread>(`${base}/${tid}`), staleTime: 10_000 });
    // kadry na komputerze: opis osoby w nagłówku i pasek pracownika – żeby cała rozmowa weszła naraz
    if (staff && eid) warmEmployee(qcRow, eid);
  };
  const rowAct = useMutation({
    mutationFn: (v: { id: number; act: "done" | "in_progress" | "archive" | "unarchive" }) =>
      v.act === "archive" || v.act === "unarchive"
        ? api<Thread>(`${base}/${v.id}/${v.act}`, { method: "POST" })
        : api<Thread>(`${base}/${v.id}/status`, { method: "POST", body: { status: v.act } }),
    onSuccess: (_r, v) => {
      qcRow.invalidateQueries({ queryKey: ["threads", base] });
      qcRow.invalidateQueries({ queryKey: ["hr-count"] });
      const msg = { done: T("Rozmowa zakończona"), in_progress: T("Rozmowa w toku"), archive: T("Przeniesiono do archiwum"), unarchive: T("Przywrócono z archiwum") }[v.act];
      notifications.show({ color: "green", message: msg });
    },
    onError: (e) => notifications.show({ color: "red", message: errorText(e) }),
  });
  const rowActions = (t: ThreadRow): RowAction[] => {
    const a: RowAction[] = [];
    if (staff && t.status !== "done" && !t.archived) a.push({ label: T("Zakończ"), tone: "accent", icon: <IconCheck size={20} />, onClick: () => rowAct.mutate({ id: t.id, act: "done" }) });
    if (t.status === "done" && !t.archived) a.push({ label: T("Archiwizuj"), icon: <IconArchive size={20} />, onClick: () => rowAct.mutate({ id: t.id, act: "archive" }) });
    if (t.archived) a.push({ label: T("Przywróć"), icon: <IconArchiveOff size={20} />, onClick: () => rowAct.mutate({ id: t.id, act: "unarchive" }) });
    if (staff && t.status === "new" && !t.archived)
      a.push({ label: T("Oznacz jako w toku"), icon: <IconProgress size={20} />, menuOnly: true, onClick: () => rowAct.mutate({ id: t.id, act: "in_progress" }) });
    a.push({ label: T("Otwórz rozmowę"), icon: <IconMessage size={20} />, menuOnly: true, onClick: () => { setOpenId(t.id); setComposing(false); } });
    return a;
  };
  // telefon: wszystkie zakładki wczytane od razu – przesuwanie pokazuje gotową treść
  const segs: string[] = staff ? ["all", "new", "archive"] : ["all", "archive"];
  const segQuery = (sv: string) => ({
    queryKey: ["threads", base, q, sv === "new" ? "new" : "", sv === "archive" ? "archive" : "active"],
    queryFn: () => {
      const p = new URLSearchParams();
      if (sv === "archive") p.set("archived", "true");
      if (q.trim()) p.set("q", q.trim());
      if (sv === "new") p.set("status_filter", "new");
      return api<ThreadRow[]>(`${base}?${p.toString()}`);
    },
    refetchInterval: 4000,
    enabled: !!mobile && (sv !== "new" || staff),
    ...LIVE,
  });
  const segQ = { all: useQuery(segQuery("all")), new: useQuery(segQuery("new")), archive: useQuery(segQuery("archive")) } as Record<string, ReturnType<typeof useQuery<ThreadRow[]>>>;
  const counts = useQuery({ queryKey: ["hr-count", "seg"], queryFn: () => api<{ new: number; unread: number }>("/hr-messages/count"), enabled: staff && !!mobile, refetchInterval: 10000, ...LIVE });
  const deskCounts = useQuery({ queryKey: ["hr-count", "desk"], queryFn: () => api<{ new: number; unread: number }>("/hr-messages/count"), enabled: staff && !mobile, refetchInterval: 10000, ...LIVE });
  const newRows = useQuery({
    queryKey: ["threads", base, "", "new", "active"],
    queryFn: () => api<ThreadRow[]>(`${base}?status_filter=new`),
    enabled: staff && !mobile,
    refetchInterval: 10000,
    ...LIVE,
  });
  // komputer: na start „Nowe”, a gdy nowych nie ma – „W toku” (bez osobnego „Wszystkie”)
  useEffect(() => {
    if (staff && !mobile && view === "active" && status === "" && deskCounts.data) setStatus(msgTab ?? (deskCounts.data.new ? "new" : "in_progress"));
  }, [staff, mobile, view, status, deskCounts.data]);
  const oldestNew = [...(newRows.data ?? [])].sort((x, y) => (x.updated_at < y.updated_at ? -1 : 1))[0];
  // wąski obszar na komputerze (< 880 px, ten sam próg co Checklisty): lista albo rozmowa, nie obie ściśnięte
  const [pageRef, narrow] = useNarrowArea(!!mobile);
  const single = !!mobile || narrow;
  // pracownik, dwa panele: bez wybranej rozmowy od razu otwiera się najnowsza (bez pustej połowy)
  const shownId = openId ?? (!staff && !single && !composing ? (rows[0]?.id ?? null) : null);
  const showList = !single || (openId === null && !composing);
  const showRight = !single || openId !== null || composing;
  const back = () => {
    setOpenId(null);
    setComposing(false);
  };
  // pasek obok rozmowy z samej rozmowy (ta sama pamięć co rozmowa) – także gdy nie ma jej w bieżącej zakładce listy
  const openThread = useQuery({ queryKey: ["thread", base, openId], queryFn: () => api<Thread>(`${base}/${openId}`), enabled: staff && !mobile && !!openId });
  if (mobile && showList) {
    const unreadN = rows.filter((t) => t.unread).length;
    const newN = counts.data?.new ?? 0;
    const seg = view === "archive" ? "archive" : status === "new" ? "new" : "all";
  const compose = () => {
      setComposing(true);
      setOpenId(null);
    };
    return (
      <Stack gap="md">
        <PageHead
          title={T("Wiadomości")}
          subtitle={view === "active" && unreadN ? `${unreadN} ${plural(unreadN, T("nieprzeczytany"), T("nieprzeczytane"), T("nieprzeczytanych"))}` : undefined}
          action={{ label: staff ? T("Nowa wiadomość") : T("Napisz"), icon: <IconPencil size={20} />, onClick: compose, showLabel: !staff }}
          extra={staff ? { label: "Listy odbiorców", icon: <IconAddressBook size={22} />, onClick: () => navigate("/listy-odbiorcow") } : undefined}
        />
        {staff && (
          <TextInput size="md" aria-label="Szukaj wiadomości" placeholder="Nazwisko lub temat" leftSection={<IconSearch size={18} aria-hidden />} value={q} onChange={(e) => setQ(e.currentTarget.value)} />
        )}
        <Segments
          value={seg}
          onChange={(v) => {
            setView(v === "archive" ? "archive" : "active");
            setStatus(v === "new" ? "new" : "");
          }}
          items={[
            { value: "all", label: T("Wszystkie") },
            ...(staff ? [{ value: "new", label: newN ? `Bez odpowiedzi · ${newN}` : "Bez odpowiedzi" }] : []),
            { value: "archive", label: T("Archiwum") },
          ]}
        />
        <SwipePager
          index={Math.max(0, segs.indexOf(seg))}
          onIndex={(i) => {
            const v = segs[i];
            setView(v === "archive" ? "archive" : "active");
            setStatus(v === "new" ? "new" : "");
          }}
        >
          {segs.map((sv) => {
            const src = segQ[sv];
            const rs = src.data ?? [];
            return (
              <div key={sv}>
                {src.data && rs.length === 0 ? (
                  <CompactEmpty
                    title={q.trim() ? `Brak wyników dla „${q.trim()}”` : sv === "archive" ? T("Archiwum jest puste") : sv === "new" ? "Brak nowych rozmów" : staff ? T("Brak wiadomości") : T("Nie masz jeszcze wiadomości")}
                    text={sv === "archive" ? undefined : staff ? "Możesz sam zacząć rozmowę ikoną ołówka." : T("Masz pytanie do kadr? Napisz tutaj – odpowiedź zobaczysz w tym miejscu.")}
                  />
                ) : (
                  <div className="ui-group">
                    {rs.map((t) => {
                      // pracownik rozmawia zawsze z kadrami, więc wiersz rozpoznaje po temacie
                      const name = staff ? (t.employee_name ?? "") : ownTitle(t);
                      const snip = (t.last_from_staff === staff ? T("Ty:") + " " : "") + (t.preview || t.subject);
                      return (
                        <SwipeRow key={`${t.id}${bumpOf(t) ?? ""}`} actions={rowActions(t)} menuTitle={name} menuSubtitle={t.subject !== name ? t.subject : undefined}>
                        <UnstyledButton className="ui-thread" data-unread={t.unread || undefined} data-bump={bumpOf(t) ? true : undefined} onPointerDown={() => warmThread(t.id)} onClick={() => { setOpenId(t.id); setComposing(false); }}>
                          {/* u pracownika każda rozmowa jest z kadrami – kółko „K” nic nie mówi i zabiera miejsce na temat */}
                          {(staff || t.is_group) && <span className="ui-thread-avatar" aria-hidden>{t.is_group ? <GroupMark t={t} base={base} /> : initials(name)}</span>}
                          <span className="ui-row-text">
                            <span className="ui-thread-line">
                              <span className="ui-thread-name">{name}</span>
                              <span className="ui-thread-time">{shortTime(t.updated_at)}</span>
                            </span>
                            <span className="ui-thread-line">
                              <span className="ui-thread-snip">{[staff || t.group_name ? t.subject : null, groupNote(t, T), snip].filter(Boolean).join(" · ")}</span>
                              {t.unread ? (
                                <span className="ui-thread-count" aria-label={`${T("Nieprzeczytane")}: ${t.unread_count || 1}`}>{t.unread_count || 1}</span>
                              ) : null}
                            </span>
                          </span>
                        </UnstyledButton>
                        </SwipeRow>
                      );
                    })}
                  </div>
                )}
                {!staff && sv !== "archive" && <MyCalls mobile T={T} />}
              </div>
            );
          })}
        </SwipePager>
      </Stack>
    );
  }

  // komputer: filtr statusu jednym przełącznikiem na szerokość wyszukiwarki
  const deskSeg = view === "archive" ? "archive" : status || "all";
  const deskItems = staff
    ? [
        { value: "new", label: deskCounts.data?.new ? `${T("Bez odpowiedzi")} · ${deskCounts.data.new}` : T("Bez odpowiedzi") },
        { value: "in_progress", label: T("W toku") },
        { value: "done", label: T("Zakończone") },
      ]
    : [
        { value: "all", label: T("Aktywne") },
        { value: "archive", label: T("Archiwum") },
      ];
  const goDesk = (v: string) => {
                // jedna zmiana adresu: widok i zamknięcie rozmowy razem (dwie osobne nadpisywały się – Archiwum nie dało się otworzyć)
                setUrl(
                  (p) => {
                    const n = new URLSearchParams(p);
                    if (v === "archive") n.set("widok", "archive");
                    else n.delete("widok");
                    n.delete("id");
                    return n;
                  },
                  { replace: true },
                );
                setStatus(v === "archive" || v === "all" ? "" : v);
                setComposing(false);
  };
  const compose = () => {
    setComposing(true);
    setOpenId(null);
  };
  const openRow = rows.find((r) => r.id === openId);
  const side = openThread.data?.id === openId ? openThread.data : openRow;
  return (
    <div ref={pageRef}>
    <MasterDetail
      mobile={!!mobile}
      single={narrow}
      showList={showList}
      showRight={showRight}
      plainDetail
      head={
        !staff ? (
          // pracownik: nagłówek jak Komunikaty – tytuł z licznikiem nieprzeczytanych, akcja po prawej
          <PageTitle
            title={T("Wiadomości")}
            meta={view === "active" && rows.some((r) => r.unread) ? ((n) => `${n} ${plural(n, T("nieprzeczytany"), T("nieprzeczytane"), T("nieprzeczytanych"))}`)(rows.filter((r) => r.unread).length) : undefined}
            actions={<Button onClick={compose}>{T("Nowa wiadomość")}</Button>}
          />
        ) : (
          // kadry: PageTitle z licznikiem; Archiwum w „⋯” (cztery zakładki nie mieściły się w kolumnie listy)
          <PageTitle
            title="Wiadomości"
            meta={view === "archive" ? "Archiwum" : deskCounts.data?.new ? `${deskCounts.data.new} bez odpowiedzi` : undefined}
            actions={
              <>
                <Button onClick={compose}>Nowa wiadomość</Button>
                <RowMenu
                  label="Wiadomości"
                  items={[
                    view === "archive"
                      ? { label: "Wróć do aktywnych", icon: <IconArchiveOff size={16} />, onClick: () => goDesk("") }
                      : { label: "Archiwum", icon: <IconArchive size={16} />, onClick: () => goDesk("archive") },
                    { label: "Listy odbiorców", icon: <IconAddressBook size={16} />, onClick: () => navigate("/listy-odbiorcow") },
                  ]}
                />
              </>
            }
          />
        )
      }
      aside={
        staff && !composing && side?.employee_id ? (
          <EmployeeAside employeeId={side.employee_id} threadId={side.id} />
        ) : staff && !composing && side?.is_group ? (
          <GroupAside base={base} threadId={side.id} />
        ) : undefined
      }
      list={
        <>
          <div className="ui-inbox-tools">
            {staff && (
              <TextInput aria-label="Szukaj wiadomości" placeholder="Szukaj: nazwisko, temat, treść" leftSection={<IconSearch size={16} />} value={q} onChange={(e) => setQ(e.currentTarget.value)} />
            )}
            <SegmentedControl
              fullWidth
              value={deskSeg === "all" && staff ? "" : deskSeg}
              onChange={goDesk}
              data={deskItems}
            />
          </div>
          <ScrollArea style={{ flex: 1 }}>
            {rows.length === 0 &&
              (q.trim() || (status && view !== "archive") ? (
                <EmptyState
                  search
                  title={q.trim() ? `Brak wyników dla „${q.trim()}”` : "Brak rozmów w tym filtrze"}
                  text="Sprawdź pisownię albo wybierz inny filtr."
                  action={{ label: "Wyczyść wyszukiwanie i filtr", onClick: () => { setQ(""); setStatus(""); } }}
                />
              ) : view === "archive" ? (
                <EmptyState title={T("Archiwum jest puste")} text={T("Zakończone rozmowy trafiają tu po kliknięciu „Archiwizuj” albo po 30 dniach bez ruchu.")} />
              ) : (
                <EmptyState
                  title={staff ? T("Brak wiadomości") : T("Nie masz jeszcze wiadomości")}
                  text={staff ? "Pracownicy nie napisali jeszcze do kadr. Możesz też sam zacząć rozmowę." : T("Masz pytanie do kadr? Napisz tutaj – odpowiedź zobaczysz w tym miejscu.")}
                />
              ))}
            {rows.map((t) => {
              const name = staff ? (t.employee_name ?? "") : ownTitle(t);
              return (
                <UnstyledButton
                  key={`${t.id}${bumpOf(t) ?? ""}`}
                  data-bump={bumpOf(t) ? true : undefined}
                  className="ui-inrow"
                  data-unread={t.unread || undefined}
                  data-selected={shownId === t.id || undefined}
                  aria-current={shownId === t.id || undefined}
                  onClick={() => { setOpenId(t.id); setComposing(false); }}
                  onMouseEnter={() => warmThread(t.id, t.employee_id)}
                  onFocus={() => warmThread(t.id, t.employee_id)}
                >
                  <span className="ui-inrow-name">
                    {t.unread && <span className="ui-inrow-dot" aria-label={T("Nieprzeczytane")} />}
                    {t.is_group && (
                      <span className="ui-inrow-gi" aria-hidden>
                        <GroupMark t={t} base={base} size={14} />
                      </span>
                    )}
                    {name}
                  </span>
                  <span className="ui-inrow-time">{shortTime(t.updated_at)}</span>
                  {(staff || groupNote(t, T)) && (
                    <span className="ui-inrow-sub">{[staff || t.group_name ? t.subject : null, groupNote(t, T)].filter(Boolean).join(" · ")}</span>
                  )}
                  <span className="ui-inrow-pv">{(t.last_from_staff === staff ? T("Ty:") + " " : "") + t.preview}</span>
                  {t.status === "done" && <span className="ui-inrow-st">{T("zakończona")}</span>}
                </UnstyledButton>
              );
            })}
            {!staff && view !== "archive" && <MyCalls mobile={false} T={T} />}
          </ScrollArea>
        </>
      }
      detail={
        composing ? (
          <NewThread staff={staff} preset={preset} presetList={presetList} onCreated={(id) => { setComposing(false); setOpenId(id); }} onCancel={back} mobile={!!mobile} />
        ) : shownId !== null ? (
          <Conversation key={shownId} base={base} id={shownId} staff={staff} onBack={back} showBack={single} mobile={!!mobile} />
        ) : staff && (deskCounts.data?.new ?? 0) > 0 ? (
          <div className="ui-chat-empty">
            <Text fw={600} size="lg">
              {deskCounts.data!.new === 1 ? "1 nowa rozmowa czeka na odpowiedź" : `Nowe rozmowy czekające na odpowiedź: ${deskCounts.data!.new}`}
            </Text>
            {oldestNew && (
              <>
                <Text c="dimmed" size="sm">
                  Najstarsza: {oldestNew.employee_name}, {shortTime(oldestNew.updated_at)}
                </Text>
                <Button variant="default" onClick={() => setOpenId(oldestNew.id)}>
                  Otwórz najstarszą
                </Button>
              </>
            )}
          </div>
        ) : (
          <div className="ui-chat-empty">
            <Text c="dimmed">{T("Wybierz rozmowę z listy.")}</Text>
          </div>
        )
      }
    />
    </div>
  );
}

// wpis rozmowy głosowej w wątku – dymek jak w komunikatorach: kółko z ikoną, rodzaj rozmowy, czas trwania i godzina
function CallBubble({ m, staff, T, who }: { m: { body: string; created_at: string; from_staff: boolean; note?: string | null }; staff: boolean; T: (s: string) => string; who?: string | null }) {
  const [st, secs] = m.body.split(":");
  const missed = st === "missed";
  const s = Number(secs) || 0;
  const title = missed ? (staff ? "Nieodebrana rozmowa" : "Nieodebrana rozmowa od kadr") : st === "declined" ? "Rozmowa odrzucona" : "Rozmowa głosowa";
  const len = st === "completed" ? (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`) : null;
  const sub = [len, hm(m.created_at), who].filter(Boolean).join(" · ");
  return (
    <div className="ui-callbubble" role="note" data-mine={m.from_staff === staff || undefined} data-missed={missed || undefined}>
      <span className="ui-callbubble-ic" aria-hidden>
        {missed ? <IconPhoneX size={20} /> : st === "declined" ? <IconPhoneOff size={20} /> : <IconPhone size={20} />}
      </span>
      <span className="ui-row-text">
        <span className="ui-callbubble-title">{T(title)}</span>
        <span className="ui-callbubble-sub">{sub}</span>
        {staff && m.note && <span className="ui-callbubble-note">{m.note}</span>}
      </span>
    </div>
  );
}
