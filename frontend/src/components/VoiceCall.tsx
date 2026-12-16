/**
 * Rozmowa głosowa – widoki (makieta „Rozmowa głosowa”, wersja F):
 * - CallScreen: pełny ekran – pracownik (dzwonienie, rozmowa) i kadry na telefonie;
 * - CallDock: blok w menu bocznym kadr nad kontem (menu rozwinięte i zwinięte do ikon);
 * - CallButton: „Zadzwoń” na karcie pracownika i w rozmowie;
 * - CallHost: komunikaty (błąd mikrofonu, nieodebrana) – raz w układzie aplikacji.
 */
import { useEffect, useRef, useState } from "react";
import {
  ActionIcon,
  Anchor,
  Button,
  Popover,
  Stack,
  Text,
  Textarea,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconMicrophone,
  IconVolume,
  IconMicrophoneOff,
  IconPhone,
  IconPhoneEnd,
  IconPhoneX,
  IconPhoneIncoming,
  IconArrowDownLeft,
  IconId,
  IconNote,
} from "@tabler/icons-react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, formatDateTime, shortTime } from "../api";
import { useIsPhone } from "../lib/device";
import { ListRow, Section, SectionHead } from "./Mobile";
import { Modal } from "./AptDrawer";
import {
  answer,
  callDuration,
  hangup,
  saveNote,
  setAfterCall,
  startCall,
  toggleMute,
  toggleSpeaker,
  useCall,
  type CallPeer,
} from "../lib/call";

function useNow(on: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [on]);
  return now;
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

function statusText(
  phase: string,
  startedAt: number | null,
  now: number,
  staff: boolean,
): string {
  if (phase === "connecting") return "Łączenie…";
  if (phase === "outgoing") return "Dzwonię…";
  if (phase === "incoming") return staff ? "Dzwoni" : "Dzwonią do Ciebie";
  return `W rozmowie · ${callDuration(startedAt, now)}`;
}

function RoundButton({
  label,
  onClick,
  tone,
  pressed,
  children,
}: {
  label: string;
  onClick: () => void;
  tone: "ok" | "end" | "plain";
  pressed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="ui-call-act">
      <button
        type="button"
        className="ui-call-btn"
        data-tone={tone}
        data-on={pressed || undefined}
        onClick={onClick}
        aria-label={label}
        aria-pressed={pressed}
      >
        {children}
      </button>
      <span aria-hidden>{label}</span>
    </div>
  );
}

/** Pełny ekran rozmowy (pracownik; kadry na telefonie). */
export function CallScreen({ staff }: { staff: boolean }) {
  const c = useCall();
  const now = useNow(c.phase === "active");
  const open = c.phase !== "idle";
  const name = c.peer?.name ?? "Kadry";
  // dzwoni kierownik albo agencja: „Jan Nowak dzwoni”, pod spodem „kierownik”
  const [who, role] = name.split(" · ");
  const hr = !staff && name === "Kadry";
  const title =
    c.phase === "incoming"
      ? hr
        ? "Kadry dzwonią"
        : `${who} dzwoni`
      : staff
        ? name
        : hr
          ? "Rozmowa z kadrami"
          : who;
  return (
    <Modal
      opened={open}
      onClose={() => undefined}
      fullScreen
      withCloseButton={false}
      closeOnEscape={false}
      closeOnClickOutside={false}
      aria-label={title}
      transitionProps={{ duration: 0 }}
    >
      <div className="ui-call-screen">
        <div className="ui-call-who" tabIndex={-1} data-autofocus>
          <div className="ui-call-avatar" aria-hidden>
            {hr ? "K" : initials(who)}
          </div>
          <Text component="h2" size="xl" fw={600} m={0}>
            {title}
          </Text>
          <Text c="dimmed" aria-live="polite">
            {c.phase === "incoming"
              ? role
                ? `${role[0].toUpperCase()}${role.slice(1)} · rozmowa w aplikacji`
                : "Rozmowa głosowa w aplikacji"
              : statusText(c.phase, c.startedAt, now, staff)}
          </Text>
          {c.phase === "active" && c.code && (
            <Text size="sm" c="dimmed">
              Kod rozmowy: <span className="ui-call-code">{c.code}</span>
            </Text>
          )}
        </div>
        <div className="ui-call-actions">
          {c.phase === "incoming" ? (
            <>
              <RoundButton
                label="Odrzuć"
                tone="end"
                onClick={() => void hangup()}
              >
                <IconPhoneEnd size={28} />
              </RoundButton>
              <RoundButton
                label="Odbierz"
                tone="ok"
                onClick={() => void answer()}
              >
                <IconPhone size={28} />
              </RoundButton>
            </>
          ) : (
            <>
              <RoundButton
                label={c.muted ? "Włącz mikrofon" : "Wycisz"}
                tone="plain"
                onClick={toggleMute}
              >
                {c.muted ? (
                  <IconMicrophoneOff size={26} />
                ) : (
                  <IconMicrophone size={26} />
                )}
              </RoundButton>
              <RoundButton
                label="Rozłącz"
                tone="end"
                onClick={() => void hangup()}
              >
                <IconPhoneEnd size={28} />
              </RoundButton>
              <RoundButton
                label="Głośnik"
                tone="plain"
                pressed={c.speaker}
                onClick={() => void toggleSpeaker()}
              >
                <IconVolume size={26} />
              </RoundButton>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

function NoteDialog({
  id,
  opened,
  onClose,
}: {
  id: number | null;
  opened: boolean;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal opened={opened} onClose={onClose} title="Notatka z rozmowy">
      <Stack gap="md">
        <Textarea
          label="Notatka"
          description="Widzą ją tylko kadry, na karcie pracownika."
          autosize
          minRows={4}
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          data-autofocus
        />
        <Button
          loading={busy}
          onClick={() => {
            if (!id) return;
            setBusy(true);
            saveNote(id, text)
              .then(() => {
                notifications.show({
                  color: "green",
                  message: "Notatka zapisana.",
                });
                onClose();
              })
              .catch((e: Error) =>
                notifications.show({ color: "red", message: e.message }),
              )
              .finally(() => setBusy(false));
          }}
        >
          Zapisz notatkę
        </Button>
      </Stack>
    </Modal>
  );
}

/** Po zakończonej rozmowie (także nieodebranej lub odrzuconej) dzwoniący dostaje okno notatki – można wyłączyć w Ustawieniach. */
export function CallNotePrompt() {
  const c = useCall();
  const prefs = useAuth().me?.prefs;
  const onDone = prefs?.call_note ?? true;
  const onMissed = prefs?.call_note_missed ?? true;
  const last = useRef<number | null>(null);
  const [note, setNote] = useState<number | null>(null);
  useEffect(() => {
    if (c.id) last.current = c.id;
  }, [c.id]);
  useEffect(() => {
    if (
      c.ended &&
      last.current &&
      (c.ended.status === "completed"
        ? onDone
        : ["missed", "declined"].includes(c.ended.status) && onMissed)
    )
      setNote(last.current);
    if (c.ended) last.current = null;
  }, [c.ended, onDone, onMissed]);
  return (
    <NoteDialog
      id={note}
      opened={note !== null}
      onClose={() => setNote(null)}
    />
  );
}

/** Blok rozmowy w menu bocznym kadr (komputer i tablet). */
export function CallDock({ rail, bar }: { rail: boolean; bar?: boolean }) {
  const c = useCall();
  const now = useNow(c.phase === "active");
  const [note, setNote] = useState<number | null>(null);
  const live =
    c.phase === "connecting" || c.phase === "outgoing" || c.phase === "active";
  const noteDialog = (
    <NoteDialog
      id={note}
      opened={note !== null}
      onClose={() => setNote(null)}
    />
  );
  if (!live || !c.peer) return noteDialog;
  const status = statusText(c.phase, c.startedAt, now, true);
  const card = `/pracownicy/${c.peer.employeeId}`;
  const mute = (
    <Tooltip label={c.muted ? "Włącz mikrofon" : "Wycisz"} withArrow>
      <ActionIcon
        variant="default"
        size={36}
        onClick={toggleMute}
        aria-label={c.muted ? "Włącz mikrofon" : "Wycisz"}
        aria-pressed={c.muted}
      >
        {c.muted ? (
          <IconMicrophoneOff size={18} />
        ) : (
          <IconMicrophone size={18} />
        )}
      </ActionIcon>
    </Tooltip>
  );
  const end = (label: boolean) =>
    label ? (
      <Button
        color="red"
        size="xs"
        h={36}
        leftSection={<IconPhoneEnd size={16} />}
        onClick={() => void hangup()}
      >
        Rozłącz
      </Button>
    ) : (
      <Tooltip label="Rozłącz" withArrow position="right">
        <ActionIcon
          color="red"
          variant="filled"
          size={36}
          onClick={() => void hangup()}
          aria-label={`Rozłącz – ${c.peer!.name}`}
        >
          <IconPhoneEnd size={18} />
        </ActionIcon>
      </Tooltip>
    );
  if (bar) {
    // pasek u dołu: kapsuła nad paskiem (C2) – skaluje się z paskiem, bez powiększania pod kursorem
    const round = (
      label: string,
      icon: React.ReactNode,
      onClick: () => void,
      extra?: Record<string, unknown>,
    ) => (
      <Tooltip
        label={label}
        position="top"
        classNames={{ tooltip: "ui-dock-tt" }}
      >
        <ActionIcon
          radius="xl"
          className="ui-call-cap-btn"
          variant="default"
          onClick={onClick}
          aria-label={label}
          {...extra}
        >
          {icon}
        </ActionIcon>
      </Tooltip>
    );
    return (
      <div
        className="ui-call-cap"
        role="region"
        aria-label={`Rozmowa głosowa – ${c.peer.name}`}
      >
        <span className="ui-call-avatar ui-call-cap-av" data-live aria-hidden>
          {initials(c.peer.name)}
        </span>
        <div className="ui-call-cap-who">
          <Text size="sm" fw={600} truncate>
            {c.peer.name}
          </Text>
          <Text size="xs" c="dimmed" aria-live="polite">
            {c.phase === "active" ? callDuration(c.startedAt, now) : status}
            {c.code && (
              <>
                {" · kod "}
                <span className="ui-call-code">{c.code}</span>
              </>
            )}
          </Text>
        </div>
        <span className="ui-call-cap-sep" aria-hidden />
        <Tooltip
          label="Karta pracownika"
          position="top"
          classNames={{ tooltip: "ui-dock-tt" }}
        >
          <ActionIcon
            component={Link}
            to={card}
            radius="xl"
            className="ui-call-cap-btn"
            variant="default"
            aria-label="Karta pracownika"
          >
            <IconId size={18} />
          </ActionIcon>
        </Tooltip>
        {c.id &&
          round("Notatka z rozmowy", <IconNote size={18} />, () =>
            setNote(c.id),
          )}
        <span className="ui-call-cap-sep" aria-hidden />
        {round(
          c.muted ? "Włącz mikrofon" : "Wycisz",
          c.muted ? (
            <IconMicrophoneOff size={18} />
          ) : (
            <IconMicrophone size={18} />
          ),
          toggleMute,
          { "aria-pressed": c.muted },
        )}
        <Tooltip
          label="Rozłącz"
          position="top"
          classNames={{ tooltip: "ui-dock-tt" }}
        >
          <ActionIcon
            radius="xl"
            color="red"
            variant="filled"
            className="ui-call-cap-btn"
            onClick={() => void hangup()}
            aria-label={`Rozłącz – ${c.peer.name}`}
          >
            <IconPhoneEnd size={18} />
          </ActionIcon>
        </Tooltip>
        {noteDialog}
      </div>
    );
  }
  if (rail)
    return (
      <div
        className="ui-call-dock"
        data-rail
        data-bar={bar || undefined}
        role="region"
        aria-label={`Rozmowa głosowa – ${c.peer.name}`}
      >
        <Popover position={bar ? "top" : "right-end"} withArrow shadow="md">
          <Popover.Target>
            <button
              type="button"
              className="ui-call-avatar ui-call-avatar-sm"
              data-live
              aria-label={`${c.peer.name} – szczegóły rozmowy`}
            >
              {initials(c.peer.name)}
            </button>
          </Popover.Target>
          <Popover.Dropdown>
            <Stack gap={4}>
              <Text size="sm" fw={600}>
                {c.peer.name}
              </Text>
              <Text size="xs" c="dimmed">
                {status}
              </Text>
              {c.code && (
                <Text size="xs" c="dimmed">
                  Kod rozmowy: <span className="ui-call-code">{c.code}</span>
                </Text>
              )}
              <Anchor component={Link} to={card} size="sm">
                Karta pracownika
              </Anchor>
              {c.id && (
                <Anchor
                  component="button"
                  type="button"
                  size="sm"
                  onClick={() => setNote(c.id)}
                >
                  Notatka z rozmowy
                </Anchor>
              )}
            </Stack>
          </Popover.Dropdown>
        </Popover>
        <Text size="xs" className="ui-call-time">
          {c.phase === "active" ? callDuration(c.startedAt, now) : "…"}
        </Text>
        {mute}
        {end(false)}
        {noteDialog}
      </div>
    );
  return (
    <div
      className="ui-call-dock"
      role="region"
      aria-label={`Rozmowa głosowa – ${c.peer.name}`}
    >
      <div className="ui-call-dock-who">
        <span
          className="ui-call-avatar ui-call-avatar-sm"
          data-live
          aria-hidden
        >
          {initials(c.peer.name)}
        </span>
        <div style={{ minWidth: 0 }}>
          <Text size="sm" fw={600} truncate>
            {c.peer.name}
          </Text>
          <Text size="xs" c="dimmed" aria-live="polite">
            {status}
          </Text>
          {c.code && (
            <Tooltip
              label="Ten sam kod u obu osób = nikt pośrodku nie słucha. Porównajcie go na głos."
              multiline
              w={240}
              withArrow
            >
              <Text size="xs" c="dimmed" tabIndex={0}>
                Kod rozmowy: <span className="ui-call-code">{c.code}</span>
              </Text>
            </Tooltip>
          )}
        </div>
      </div>
      <Text size="xs">
        <Anchor component={Link} to={card} size="xs">
          Karta
        </Anchor>
        {c.id && (
          <>
            {" · "}
            <Anchor
              component="button"
              type="button"
              size="xs"
              onClick={() => setNote(c.id)}
            >
              Notatka
            </Anchor>
          </>
        )}
      </Text>
      <div className="ui-call-dock-actions">
        {mute}
        {end(true)}
      </div>
      {noteDialog}
    </div>
  );
}

/** „Zadzwoń” – kadry, na karcie pracownika i w rozmowie. */
export function CallButton({
  peer,
  size,
  fullWidth,
}: {
  peer: CallPeer;
  size?: string;
  fullWidth?: boolean;
}) {
  const c = useCall();
  return (
    <Button
      variant="default"
      size={size}
      fullWidth={fullWidth}
      leftSection={<IconPhone size={16} />}
      disabled={c.phase !== "idle"}
      onClick={() => void startCall(peer)}
    >
      Zadzwoń
    </Button>
  );
}

/** Komunikaty po rozmowie – raz w układzie aplikacji. */
export function CallHost() {
  const c = useCall();
  const navigate = useNavigate();
  const { hasRole } = useAuth();
  const employee = hasRole("employee");
  // pracownik po rozmowie wraca do wątku, w którym zapisała się rozmowa
  useEffect(() => {
    if (!employee) return;
    setAfterCall((id) => navigate(`/moje-konto/wiadomosci?id=${id}`));
    return () => setAfterCall(null);
  }, [employee, navigate]);
  useEffect(() => {
    if (c.error) notifications.show({ color: "red", message: c.error });
  }, [c.error]);
  useEffect(() => {
    if (!c.ended) return;
    const msg = {
      missed: "Nikt nie odebrał.",
      declined: "Rozmowa odrzucona.",
      failed: "Połączenie przerwane.",
    }[c.ended.status];
    if (msg) notifications.show({ message: msg });
  }, [c.ended]);
  return null;
}

type CallRow = {
  id: number;
  status: string;
  started_at: string;
  answered_at: string | null;
  ended_at: string | null;
  staff_name: string | null;
  note: string | null;
  mine?: boolean; // notatkę może zmienić (kadry – każdą; kierownik, agencja – swoje rozmowy)
};

function rowTitle(r: CallRow): string {
  if (r.status === "missed") return "Nieodebrana";
  if (r.status === "declined") return "Odrzucona";
  if (r.status === "ringing" || r.status === "active") return "W trakcie";
  if (!r.answered_at || !r.ended_at) return "Rozmowa";
  const s = Math.max(
    0,
    Math.round((Date.parse(r.ended_at) - Date.parse(r.answered_at)) / 1000),
  );
  return s < 60
    ? `Rozmowa · ${s} s`
    : `Rozmowa · ${Math.floor(s / 60)} min ${s % 60} s`;
}

/** Rozmowy głosowe na karcie pracownika (tylko kadry). Bez rozmów – sekcji nie ma. */
export function CallsCard({ employeeId }: { employeeId: number }) {
  const mobile = useIsPhone();
  const c = useCall();
  const [edit, setEdit] = useState<CallRow | null>(null);
  const [text, setText] = useState("");
  const [showOld, setShowOld] = useState(false);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["voice-calls", employeeId],
    queryFn: () => api<CallRow[]>(`/live/calls?employee_id=${employeeId}`),
  });
  useEffect(() => {
    if (c.phase === "idle")
      void qc.invalidateQueries({ queryKey: ["voice-calls", employeeId] });
  }, [c.phase, qc, employeeId]);
  const save = useMutation({
    mutationFn: () => saveNote(edit!.id, text),
    onSuccess: () => {
      setEdit(null);
      void qc.invalidateQueries({ queryKey: ["voice-calls", employeeId] });
    },
    onError: (e: Error) =>
      notifications.show({ color: "red", message: e.message }),
  });
  if (!q.data?.length) return null;
  const open = (r: CallRow) => {
    setText(r.note ?? "");
    setEdit(r);
  };
  const dialog = (
    <Modal
      opened={!!edit}
      onClose={() => setEdit(null)}
      title="Notatka z rozmowy"
    >
      <Stack gap="md">
        <Textarea
          label="Notatka"
          description="Widzą ją tylko kadry."
          autosize
          minRows={4}
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          data-autofocus
        />
        <Button loading={save.isPending} onClick={() => save.mutate()}>
          Zapisz notatkę
        </Button>
      </Stack>
    </Modal>
  );
  // więcej niż 3 rozmowy: reszta zwinięta pod „Pokaż starsze”
  const all = q.data;
  const shown = showOld ? all : all.slice(0, 3);
  const older = all.length - shown.length;
  const more =
    older > 0 ? (
      <Anchor
        component="button"
        type="button"
        size="sm"
        fw={600}
        onClick={() => setShowOld(true)}
        style={{ alignSelf: "flex-start" }}
      >
        {`Pokaż starsze rozmowy (${older})`}
      </Anchor>
    ) : null;
  const meta = (r: CallRow) =>
    [formatDateTime(r.started_at), r.staff_name].filter(Boolean).join(" · ");
  if (mobile)
    return (
      <Section title="Rozmowy">
        {shown.map((r) => (
          <ListRow
            key={r.id}
            title={rowTitle(r)}
            description={[meta(r), r.note].filter(Boolean).join(" · ")}
            onClick={r.mine ? () => open(r) : undefined}
          />
        ))}
        {more}
        {dialog}
      </Section>
    );
  return (
    <section className="ui-dsec">
      <SectionHead title="Rozmowy" />
      <div className="ui-dlist">
        {shown.map((r) => (
          <div key={r.id} className="ui-drow">
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="ui-drow-title">{rowTitle(r)}</div>
              <div className="ui-drow-meta">{meta(r)}</div>
              {r.note && (
                <Text size="sm" mt={4}>
                  {r.note}
                </Text>
              )}
            </div>
            {r.mine && (
              <Anchor
                component="button"
                type="button"
                size="sm"
                fw={600}
                onClick={() => open(r)}
              >
                {r.note ? "Zmień notatkę" : "Dodaj notatkę"}
              </Anchor>
            )}
          </div>
        ))}
      </div>
      {more && <div style={{ marginTop: "var(--s-2)" }}>{more}</div>}
      {dialog}
    </section>
  );
}

type MyCallRow = {
  id: number;
  status: string;
  started_at: string;
  seconds: number;
  thread_id?: number | null;
  who?: string | null; // kierownik / agencja: „Jan Nowak · kierownik”; kadry – brak
};

/** Pracownik: ostatnie rozmowy z kadrami pod listą wiadomości (wpisy są też w samych rozmowach). */
export function MyCalls({
  mobile,
  T,
}: {
  mobile: boolean;
  T: (s: string) => string;
}) {
  const c = useCall();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const q = useQuery({
    queryKey: ["my-calls"],
    queryFn: () => api<MyCallRow[]>("/live/my-calls"),
  });
  useEffect(() => {
    if (c.phase === "idle")
      void qc.invalidateQueries({ queryKey: ["my-calls"] });
  }, [c.phase, qc]);
  if (!q.data?.length) return null;
  const rows = q.data.map((r) => {
    const missed = r.status === "missed";
    const s = r.seconds || 0;
    const len = s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
    const sub =
      r.status === "missed"
        ? T("Nieodebrana")
        : r.status === "declined"
          ? T("Odrzucona")
          : `${T("Odebrana")} · ${len}`;
    const [who, role] = (r.who ?? "").split(" · ");
    return {
      ...r,
      missed,
      sub: role ? `${sub} · ${T(role)}` : sub,
      name: r.who ? who : T("Kadry"),
      when: shortTime(r.started_at),
    };
  });
  // wzór jak lista połączeń w komunikatorach: kółko z ikoną, kto, strzałka + stan, godzina po prawej
  // na komputerze lista stoi w obramowanej kolumnie – bez drugiej ramki
  const list = (
    <div className={mobile ? "ui-group" : "ui-mycalls-list"}>
      {rows.map((r) => (
        <div
          key={r.id}
          className="ui-thread ui-callrow"
          data-missed={r.missed || undefined}
        >
          <span className="ui-thread-avatar" aria-hidden>
            {r.missed ? (
              <IconPhoneX size={20} />
            ) : (
              <IconPhoneIncoming size={20} />
            )}
          </span>
          <span className="ui-row-text">
            <span className="ui-thread-line">
              <span className="ui-thread-name">{r.name}</span>
              <span className="ui-thread-time">{r.when}</span>
            </span>
            <span className="ui-thread-line">
              <span className="ui-thread-snip ui-callrow-sub">
                <IconArrowDownLeft size={16} aria-hidden />
                {r.sub}
              </span>
            </span>
          </span>
        </div>
      ))}
    </div>
  );
  if (mobile)
    return <Section title={T("Ostatnie rozmowy głosowe")}>{list}</Section>;
  // komputer: te same wiersze co lista rozmów nad nimi (.ui-inrow) – klik otwiera wątek z wpisem o rozmowie
  return (
    <div className="ui-mycalls">
      <Text component="h2" size="sm" fw={600} m={0} className="ui-mycalls-head">
        {T("Ostatnie rozmowy głosowe")}
      </Text>
      {rows.map((r) => (
        <UnstyledButton
          key={r.id}
          className="ui-inrow ui-callrow"
          data-missed={r.missed || undefined}
          disabled={!r.thread_id}
          onClick={() =>
            r.thread_id && navigate(`/moje-konto/wiadomosci?id=${r.thread_id}`)
          }
        >
          <span className="ui-inrow-name ui-callrow-sub">
            {r.missed ? (
              <IconPhoneX size={16} aria-hidden />
            ) : (
              <IconPhoneIncoming size={16} aria-hidden />
            )}
            {r.sub}
          </span>
          <span className="ui-inrow-time">{r.when}</span>
        </UnstyledButton>
      ))}
    </div>
  );
}
