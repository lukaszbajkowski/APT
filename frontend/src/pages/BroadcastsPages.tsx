import { PageHelpButton } from "../components/TourCards";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ActionIcon, Alert, Anchor, Progress, Avatar, Badge, Box, Button, ScrollArea, UnstyledButton, Checkbox, FileButton, FileInput, Group, SegmentedControl, Stack, Table, Text, Textarea, TextInput, Title } from "@mantine/core";
import { Select } from "../components/AptSelect";
import { notifications } from "@mantine/notifications";
import { IconAddressBook, IconArrowLeft, IconArrowRight, IconChevronRight, IconPaperclip, IconFileText, IconMaximize, IconPlus, IconSearch, IconPlayerStop, IconSpeakerphone, IconVolume, IconUsers, IconArchive, IconArchiveOff, IconBell } from "@tabler/icons-react";

import { api, errorText, formatDateTime, shortTime, type DictionaryItem } from "../api";
import { useAuth } from "../auth";
import { useNavigate } from "react-router-dom";
import { PageSheet } from "../components/PageSheet";
import { infoQuery } from "../components/AttachmentViewer";
import { loadPage } from "../lib/pageCache";
import { breakableName, DocumentViewer } from "../components/DocumentViewer";
import { useT } from "../lib/i18n";
import { useUrlOpen, useUrlTab } from "../lib/urlState";
import { canSpeak, speak, speechLang, stopSpeaking } from "../lib/speech";
import { EmptyState, Loading } from "../components/States";
import { useConfirm } from "../lib/confirm";
import { MasterDetail, useNarrowArea } from "../components/MasterDetail";
import { cap, RowMenu, CompactEmpty, ListRow, PageHead, PageTitle, Section, Segments, StatusBadge, SwipePager, SwipeRow, useMobileHeader, useNavHeightVar, useSwipeAnywhere, type RowAction } from "../components/Mobile";
import { useRecipientLists } from "../components/RecipientLists";
import { isPhone, useIsPhone } from "../lib/device";

interface FileRef {
  id: number;
  name: string;
  size: number;
}
interface Broadcast {
  id: number;
  finished: boolean;
  files: FileRef[];
  archived: boolean;
  kind: "info" | "document";
  subject: string;
  body: string;
  target: string;
  created_by_name: string | null;
  created_at: string;
  total: number;
  read: number;
}
interface Preview {
  total: number;
  with_account: number;
  with_email: number;
  unreachable: number;
}
interface Recipient {
  employee_id: number;
  name: string;
  read_at: string | null;
  opened_at?: string | null;
}

/** Stan odbiorcy: potwierdził, otworzył bez potwierdzenia, nie otworzył. */
type RecState = "read" | "opened" | "unopened";
const recState = (r: Recipient): RecState => (r.read_at ? "read" : r.opened_at ? "opened" : "unopened");
const recOrder: Record<RecState, number> = { unopened: 0, opened: 1, read: 2 };
function RecBadge({ r }: { r: Recipient }) {
  const st = recState(r);
  if (st === "read") return <StatusBadge tone="ok">{`Potwierdził(a) ${formatDateTime(r.read_at!)}`}</StatusBadge>;
  if (st === "opened") return <StatusBadge tone="warn">{`Otworzył(a) ${formatDateTime(r.opened_at!)} – bez potwierdzenia`}</StatusBadge>;
  return <StatusBadge tone="wait">Nie otworzył(a)</StatusBadge>;
}

/**
 * Załącznik komunikatu: karta pliku (ikona, pełna nazwa, liczba stron, „Pełny ekran”) i pod nią strony jako obrazy
 * ze znakiem wodnym, bez pobierania pliku. Dotknięcie nagłówka albo stron otwiera dokument na pełnym ekranie.
 */
function InlineDoc({ base, compact, size }: { base: string; compact?: boolean; size?: number }) {
  const t = useT();
  // to samo zapytanie co w podglądzie – pełny ekran bierze liczbę stron z pamięci
  const info = useQuery(infoQuery(base));
  const [full, setFull] = useState(false);
  const tile = useRef<HTMLDivElement>(null);
  const warm = () => void loadPage(`/api${base}/page/0`).catch(() => undefined);
  // kafelek załącznika: 1. strona (ze znakiem wodnym) do pamięci aplikacji, gdy kafelek pojawi się na ekranie;
  // przy „oszczędzaniu danych” – dopiero przy dotknięciu
  const ready = !!info.data && info.data.pages > 0;
  useEffect(() => {
    const el = tile.current;
    const saveData = !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (!el || !ready || saveData || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((es) => {
      if (!es.some((x) => x.isIntersecting)) return;
      io.disconnect();
      warm();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [base, ready]);
  if (info.isLoading) return <Loading />;
  if (info.error || !info.data) return <Alert color="red">{errorText(info.error)}</Alert>;
  const { title, pages } = info.data;
  const ext = /\.([a-z0-9]{2,4})$/i.exec(title)?.[1]?.toUpperCase();
  const image = !!ext && ["JPG", "JPEG", "PNG"].includes(ext);
  const few = pages % 10 >= 2 && pages % 10 <= 4 && (pages % 100 < 12 || pages % 100 > 14);
  const count = pages === 1 ? t("1 strona") : `${pages} ${few ? t("strony") : t("stron")}`;
  const open = () => setFull(true);
  if (compact)
    // załącznik jak w poczcie: ikona, nazwa, liczba stron i rozmiar, „Otwórz” (pełny ekran, bez pobierania)
    return (
      <div className="ui-attach" ref={tile} onPointerEnter={warm} onPointerDown={warm} onFocus={warm}>
        <span className="ui-attach-ico" aria-hidden>
          {ext ?? "PLIK"}
        </span>
        <span style={{ minWidth: 0, flex: 1 }}>
          <span className="ui-doc-name" style={{ display: "block" }}>{breakableName(title)}</span>
          <span className="ui-doc-meta">{[count, size ? `${Math.max(1, Math.round(size / 1024))} KB` : null].filter(Boolean).join(" · ")}</span>
        </span>
        <Button size="xs" variant="default" onClick={open}>
          {t("Otwórz")}
        </Button>
        {full && <DocumentViewer docId={base} opened onClose={() => setFull(false)} base={base} variant="attachment" image={image} />}
      </div>
    );
  return (
    <div className="ui-doc">
      <UnstyledButton className="ui-doc-head" onClick={open} aria-label={`${t("Otwórz na pełnym ekranie")}: ${title}`}>
        <span className="ui-row-icon" aria-hidden>
          <IconFileText size={22} />
        </span>
        <span className="ui-doc-text">
          <span className="ui-doc-name">{breakableName(title)}</span>
          <span className="ui-doc-meta">{[ext, count].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="ui-doc-open" aria-hidden>
          <IconMaximize size={20} />
        </span>
      </UnstyledButton>
      <div
        className="ui-doc-pages"
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        onClick={open}
        aria-hidden
      >
        {Array.from({ length: pages }, (_, i) => (
          <PageSheet key={i} index={i} src={`/api${base}/page/${i}`} keep />
        ))}
      </div>
      {full && <DocumentViewer docId={base} opened onClose={() => setFull(false)} base={base} variant="attachment" image={image} />}
    </div>
  );
}

function FileDocs({ files, staff, compact }: { files: FileRef[]; staff?: boolean; compact?: boolean }) {
  return (
    <>
      {files.map((f) => (
        <InlineDoc key={f.id} compact={compact} size={f.size} base={staff ? `/broadcasts/files/${f.id}/preview` : `/me/broadcasts/files/${f.id}/preview`} />
      ))}
    </>
  );
}

/** Zakładka „Kto przeczytał”: przypomnienie, wyszukiwarka, filtr i lista przewijana osobno (komunikat może iść do setek osób). */
function RecipientsPane({ id, mobile }: { id: number; mobile?: boolean }) {
  const [q, setQ] = useState("");
  const [f, setF] = useState<"all" | RecState>("all");
  const remind = useMutation({
    mutationFn: () => api<{ unread: number; pushed: number }>(`/broadcasts/${id}/remind`, { method: "POST" }),
    onSuccess: (r) => notifications.show({ color: "green", message: `Przypomnienie wysłane na ${r.pushed} z ${r.unread} kont.` }),
  });
  const data = useQuery({ queryKey: ["bc-recipients", id], queryFn: () => api<Recipient[]>(`/broadcasts/${id}/recipients`) });
  const all = data.data ?? [];
  const unread = all.filter((r) => !r.read_at).length;
  const rows = all
    .filter((r) => (!q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase())) && (f === "all" || recState(r) === f))
    .sort((a, b) => recOrder[recState(a)] - recOrder[recState(b)]);
  if (mobile)
    return (
      <Stack gap={16}>
        <Button
          size="lg"
          fullWidth
          variant={unread ? "filled" : "default"}
          loading={remind.isPending}
          disabled={unread === 0}
          onClick={() => remind.mutate()}
          h="auto"
          mih={50}
          styles={{ label: { whiteSpace: "normal", textAlign: "center", lineHeight: 1.3, paddingBlock: 8 } }}
        >
          {unread ? `Przypomnij niepotwierdzonym · ${unread} os.` : "Wszyscy potwierdzili"}
        </Button>
        <TextInput size="md" aria-label="Szukaj osoby" placeholder="Szukaj: nazwisko" leftSection={<IconSearch size={18} aria-hidden />} value={q} onChange={(e) => setQ(e.currentTarget.value)} />
        <Segments
          value={f}
          onChange={(v) => setF(v as "all" | RecState)}
          items={[
            { value: "all", label: "Wszyscy" },
            { value: "unopened", label: "Nie otworzyli" },
            { value: "opened", label: "Bez potwierdzenia" },
            { value: "read", label: "Potwierdzili" },
          ]}
        />
        {data.isLoading ? (
          <Loading />
        ) : rows.length === 0 ? (
          <CompactEmpty title="Brak osób" text={q.trim() ? "Sprawdź pisownię nazwiska." : "Nikt nie pasuje do tego filtra."} />
        ) : (
          <div className="ui-group">
            {rows.map((r) => (
              <ListRow
                key={r.employee_id}
                title={r.name}
                description={r.read_at ? `Potwierdził(a) ${formatDateTime(r.read_at)}` : r.opened_at ? `Otworzył(a) ${formatDateTime(r.opened_at)}` : undefined}
                trailing={recState(r) === "read" ? <StatusBadge tone="ok">Potwierdzone</StatusBadge> : recState(r) === "opened" ? <StatusBadge tone="warn">Bez potwierdzenia</StatusBadge> : <StatusBadge tone="wait">Nie otworzył(a)</StatusBadge>}
              />
            ))}
          </div>
        )}
      </Stack>
    );
  return (
    <>
      <Group p="sm" gap="xs" style={{ borderBottom: "1px solid var(--apt-line)" }}>
        <Button size="compact-sm" variant="light" loading={remind.isPending} disabled={unread === 0} onClick={() => remind.mutate()}>
          Przypomnij tym, którzy nie potwierdzili ({unread})
        </Button>
        <TextInput size="xs" aria-label="Szukaj osoby" style={{ flex: 1, minWidth: 140 }} placeholder="Szukaj: nazwisko" leftSection={<IconSearch size={14} />} value={q} onChange={(e) => setQ(e.currentTarget.value)} />
        <SegmentedControl
          size="xs"
          value={f}
          onChange={(v) => setF(v as "all" | RecState)}
          data={[
            { value: "all", label: "Wszyscy" },
            { value: "unopened", label: "Nie otworzyli" },
            { value: "opened", label: "Bez potwierdzenia" },
            { value: "read", label: "Potwierdzili" },
          ]}
        />
      </Group>
      <ScrollArea style={{ flex: 1 }}>
        {data.isLoading && <Loading />}
        {!data.isLoading && rows.length === 0 && (
          <Text size="sm" c="dimmed" p="md">
            Brak osób dla tego filtra.
          </Text>
        )}
        <Table verticalSpacing={6} fz="sm" px="sm">
          <Table.Tbody>
            {rows.map((r) => (
              <Table.Tr key={r.employee_id}>
                <Table.Td pl="md">{r.name}</Table.Td>
                <Table.Td ta="right" pr="md">
                  <RecBadge r={r} />
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </ScrollArea>
    </>
  );
}

/** Komunikaty do grup w stylu „Napisz do kadr”: lista po lewej („+” = nowy), szczegóły lub formularz po prawej. */
export function BroadcastsPage() {
  const qc = useQueryClient();
  const mobile = useIsPhone();
  const agencies = useQuery({ queryKey: ["agencies"], queryFn: () => api<DictionaryItem[]>("/agencies") });
  const departments = useQuery({ queryKey: ["departments"], queryFn: () => api<DictionaryItem[]>("/departments") });
  const [archive, setArchive] = useState(false);
  const list = useQuery({
    queryKey: ["broadcasts", archive],
    queryFn: () => api<Broadcast[]>(`/broadcasts?archived=${archive}`),
    refetchInterval: 15_000,
  });
  // telefon: obie listy wczytane od razu, żeby przesuwanie zakładek pokazywało gotową treść
  const live = useQuery({ queryKey: ["broadcasts", false], queryFn: () => api<Broadcast[]>(`/broadcasts?archived=false`), refetchInterval: 15_000, enabled: !!mobile });
  const arch2 = useQuery({ queryKey: ["broadcasts", true], queryFn: () => api<Broadcast[]>(`/broadcasts?archived=true`), refetchInterval: 15_000, enabled: !!mobile });
  const [openId, setOpenId] = useState<number | null>(null);
  const [tab, setTab] = useState<"content" | "read">("content");
  useEffect(() => setTab("content"), [openId]);
  // „Komunikat do listy” ze strony list odbiorców: ?lista=ID – od razu nowy komunikat do tej listy
  const presetList = new URLSearchParams(window.location.search).get("lista");
  const navigate = useNavigate();
  const [composing, setComposing] = useState(!!presetList);
  const [agency, setAgency] = useState<string | null>(null);
  const [dept, setDept] = useState<string | null>(null);
  const [everyone, setEveryone] = useState(false);
  // lista odbiorców (jak w „Nowa wiadomość”) – zamiast agencji / wydziału
  const [rlist, setRlist] = useState<string | null>(presetList && /^\d+$/.test(presetList) ? presetList : null);
  const rlists = useRecipientLists();
  const pickList = (v: string | null) => {
    setRlist(v);
    if (v) {
      setAgency(null);
      setDept(null);
      setEveryone(false);
    }
  };
  const [kind, setKind] = useState<"info" | "document">("info");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [cStep, setCStep] = useState<1 | 2>(1);
  useNavHeightVar();
  useEffect(() => {
    if (composing) setCStep(1);
  }, [composing]);
  const arch = useMutation({
    mutationFn: (v: { id: number; on: boolean }) => api(`/broadcasts/${v.id}/archive?on=${v.on}`, { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["broadcasts"] });
      setOpenId(null);
    },
  });
  const target = rlist ? { list_id: Number(rlist) } : { agency_id: agency ? Number(agency) : null, department_id: dept ? Number(dept) : null, everyone };
  const hasTarget = !!(agency || dept || everyone || rlist);
  const preview = useQuery({
    queryKey: ["bc-preview", agency, dept, everyone, rlist],
    queryFn: () => api<Preview>("/broadcasts/preview", { method: "POST", body: target }),
    enabled: hasTarget && composing,
  });
  const confirm = useConfirm();
  const send = useMutation({
    mutationFn: () => {
      const f = new FormData();
      f.append("kind", kind);
      f.append("subject", subject);
      f.append("body", body);
      if (agency) f.append("agency_id", agency);
      if (dept) f.append("department_id", dept);
      if (everyone) f.append("everyone", "true");
      if (rlist) f.append("list_id", rlist);
      files.forEach((x) => f.append("files", x));
      return api<Broadcast>("/broadcasts", { method: "POST", form: f });
    },
    onSuccess: (b) => {
      qc.invalidateQueries({ queryKey: ["broadcasts"] });
      notifications.show({
        color: "green",
        title: "Komunikat wysłany",
        message: `Trafił do ${b.total} osób. Pracownicy dostają powiadomienie i e-mail; w zakładce „Kto przeczytał” zobaczysz, kto go otworzył.`,
        autoClose: 8000,
      });
      setSubject("");
      setBody("");
      setFiles([]);
      setError(null);
      setArchive(false);
      setComposing(false);
      setOpenId(b.id);
    },
    onError: (e) => setError(errorText(e)),
  });
  const opts = (d?: DictionaryItem[]) => (d ?? []).filter((x) => x.is_active).map((x) => ({ value: String(x.id), label: x.name }));
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(() => (isPhone ? "" : "open"));
  const remindAll = useMutation({
    mutationFn: (id: number) => api<{ unread: number; pushed: number }>(`/broadcasts/${id}/remind`, { method: "POST" }),
    onSuccess: (r) => notifications.show({ color: "green", message: `Przypomnienie wysłane do ${r.unread} ${r.unread === 1 ? "osoby" : "osób"} (powiadomienie w aplikacji: ${r.pushed}).` }),
    onError: (e) => notifications.show({ color: "red", message: errorText(e) }),
  });
  const all = list.data ?? [];
  // komputer: gdy nic nie jest „w toku”, na start pokazujemy zakończone (raz, po wczytaniu listy)
  const fellBack = useRef(false);
  useEffect(() => {
    if (!mobile && !fellBack.current && list.data && !archive && status === "open") {
      fellBack.current = true;
      if (list.data.length && list.data.every((x) => x.finished)) setStatus("done");
    }
  }, [mobile, list.data, archive, status]);
  const rows = all.filter(
    (x) =>
      (!q.trim() || `${x.subject} ${x.target}`.toLowerCase().includes(q.trim().toLowerCase())) &&
      (status === "" || (status === "done") === x.finished || (status === "open" && !x.finished)),
  );
  const b = all.find((x) => x.id === openId) ?? null;
  const hasRight = composing || b !== null;
  const [pageRef, narrow] = useNarrowArea(!!mobile);
  const single = !!mobile || narrow;
  const showList = !single || !hasRight;
  const showRight = !single || hasRight;
  const listName = rlists.data?.find((x) => String(x.id) === rlist)?.name;
  const audience = rlist
    ? `lista „${listName ?? ""}”`
    : everyone
    ? "wszyscy aktywni"
    : [agencies.data?.find((x) => String(x.id) === agency)?.name, departments.data?.find((x) => String(x.id) === dept)?.name].filter(Boolean).join(", ");
  const canSend = hasTarget && !!preview.data?.total && !!subject.trim() && (kind === "document" ? files.length > 0 : !!body.trim() || files.length > 0);
  useMobileHeader(
    mobile && composing
      ? {
          title: "Nowy komunikat",
          subtitle: cStep === 1 ? "Krok 1 z 2 · Do kogo" : `Krok 2 z 2 · Treść · ${audience}${preview.data ? `, ${preview.data.total} os.` : ""}`,
          onBack: () => (cStep === 2 ? setCStep(1) : back()),
        }
      : mobile && b
        ? { title: b.subject, subtitle: `${b.kind === "document" ? "Dokument · " : ""}${b.target} · ${formatDateTime(b.created_at)}`, onBack: () => back() }
        : null,
  );
  // przesunięcie palcem w bok przełącza „Komunikat” ↔ „Dokument do zapoznania się” (jak zakładki)
  useSwipeAnywhere(!!mobile && composing && cStep === 2, () => setKind("document"), () => setKind("info"));
  const mobileComposer = (
    <div className="ui-inpage">
      <div className="ui-chat-body ui-form-body">
        {cStep === 1 ? (
          <>
            <Text size="sm" c="dimmed">Pracownik dostaje powiadomienie i e-mail w swoim języku, czyta komunikat w aplikacji i potwierdza przeczytanie.</Text>
            {!hasTarget && <span className="ui-hint-warn">Wybierz listę odbiorców, agencję, wydział albo „Wszyscy”, żeby przejść dalej.</span>}
            {hasTarget && preview.data?.total === 0 && <span className="ui-hint-warn">Brak aktywnych pracowników w tej grupie – wybierz inną.</span>}
            <Select size="md" label="Lista odbiorców" placeholder="Bez listy – wybierz agencję lub wydział" clearable data={(rlists.data ?? []).map((x) => ({ value: String(x.id), label: `${x.name} · ${x.people.length + x.without_account} os.` }))} value={rlist} onChange={pickList} />
            <Group grow align="flex-start" gap={12}>
              <Select size="md" label="Agencja" placeholder="Wszystkie" clearable data={opts(agencies.data)} value={agency} onChange={setAgency} disabled={!!rlist} />
              <Select size="md" label="Wydział" placeholder="Wszystkie" clearable data={opts(departments.data)} value={dept} onChange={setDept} disabled={!!rlist} />
            </Group>
            <Checkbox size="md" label="Wszyscy aktywni pracownicy" checked={everyone} onChange={(e) => setEveryone(e.currentTarget.checked)} disabled={!!rlist} />
            {preview.data && (
              <div className="ui-summary">
                Odbiorców: <b>{preview.data.total}</b>
                <small>
                  z kontem w aplikacji: {preview.data.with_account} · z e-mailem: {preview.data.with_email}
                  {preview.data.unreachable > 0 ? ` · bez żadnego kontaktu: ${preview.data.unreachable}` : ""}
                </small>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="ui-seg2" role="radiogroup" aria-label="Rodzaj">
              {([["info", "Komunikat"], ["document", "Dokument do zapoznania się"]] as const).map(([v, l]) => (
                <UnstyledButton key={v} role="radio" aria-checked={kind === v} data-on={kind === v || undefined} onClick={() => setKind(v)}>
                  {l}
                </UnstyledButton>
              ))}
            </div>
            <TextInput size="md" label="Temat" maxLength={80} value={subject} onChange={(e) => setSubject(e.currentTarget.value)} />
            <span className="ui-count">{subject.length}/80</span>
            <Textarea
              size="md"
              label={kind === "document" ? <>Treść <Text span c="dimmed" fw={400} inherit>(opcjonalna)</Text></> : "Treść"}
              autosize
              minRows={4}
              maxLength={2000}
              value={body}
              onChange={(e) => setBody(e.currentTarget.value)}
            />
            <span className="ui-count">{body.length}/2000</span>
            <div className="ui-form-field">
              {kind === "document" && (
                <span className="ui-form-label">
                  Dokument <span className="ui-warn-line" style={{ display: "inline" }}>* wymagany</span>
                </span>
              )}
              <FileButton multiple accept="application/pdf,image/jpeg,image/png" onChange={(v) => setFiles([...files, ...(v ?? [])].slice(0, 5))}>
                {(props) => (
                  <UnstyledButton {...props} className="ui-drop-row" data-warn={(kind === "document" && files.length === 0) || undefined}>
                    <span style={{ color: "var(--mantine-primary-color-text)", display: "flex", flex: "none" }}><IconPaperclip size={22} aria-hidden /></span>
                    <span className="ui-row-text">
                      <span className="ui-row-title">Dodaj pliki</span>
                      <span className="ui-row-desc">PDF, JPG, PNG – do 5 plików, po 15 MB. Pracownik zobaczy je w aplikacji, bez pobierania.</span>
                    </span>
                  </UnstyledButton>
                )}
              </FileButton>
              {files.length > 0 && (
                <div className="ui-group">
                  {files.map((f, i) => (
                    <div key={i} className="ui-pick-row">
                      <IconFileText size={20} aria-hidden />
                      <span className="ui-row-text"><span className="ui-row-title">{f.name}</span></span>
                      <Button variant="subtle" onClick={() => setFiles(files.filter((_, j) => j !== i))}>Usuń</Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
        {error && <Alert color="red">{error}</Alert>}
      </div>
      <div className="ui-chat-compose">
        {cStep === 1 ? (
          <Button size="lg" fullWidth radius="md" rightSection={<IconChevronRight size={18} />} disabled={!hasTarget || !preview.data?.total} onClick={() => setCStep(2)}>
            Dalej – treść
          </Button>
        ) : (
          <>
            <Button size="lg" radius="md" variant="default" onClick={() => setCStep(1)} style={{ flex: "none", minWidth: 110 }}>
              Wstecz
            </Button>
            <Button
              size="lg"
              fullWidth
              radius="md"
              leftSection={<IconArrowRight size={18} />}
              loading={send.isPending}
              disabled={!canSend}
              onClick={() => confirm({ title: "Wysłać komunikat?", message: `Komunikat „${subject.trim()}” trafi do ${preview.data?.total ?? 0} osób. Tej operacji nie da się cofnąć.`, confirmLabel: "Wyślij" }).then((ok) => ok && send.mutate())}
            >
              Wyślij
            </Button>
          </>
        )}
      </div>
    </div>
  );

  const back = () => {
    setComposing(false);
    setOpenId(null);
  };
  if (mobile && showList) {
    const seg = archive ? "archive" : status === "done" ? "done" : "active";
    return (
      <Stack gap="md">
        <PageHead
          title="Komunikaty"
          subtitle="Do grup pracowników"
          action={{ label: "Nowy komunikat", icon: <IconPlus size={22} />, onClick: () => { setComposing(true); setOpenId(null); } }}
          extra={{ label: "Listy odbiorców", icon: <IconAddressBook size={22} />, onClick: () => navigate("/listy-odbiorcow") }}
        />
        <Segments
          value={seg}
          onChange={(v) => {
            setArchive(v === "archive");
            setStatus(v === "done" ? "done" : v === "active" ? "open" : "");
          }}
          items={[
            { value: "active", label: "W toku" },
            { value: "done", label: "Zakończone" },
            { value: "archive", label: "Archiwum" },
          ]}
        />
        <SwipePager
          index={["active", "done", "archive"].indexOf(seg)}
          onIndex={(i) => {
            const v = ["active", "done", "archive"][i];
            setArchive(v === "archive");
            setStatus(v === "done" ? "done" : v === "active" ? "open" : "");
          }}
        >
          {(["active", "done", "archive"] as const).map((v) => {
            const src = v === "archive" ? arch2.data : live.data;
            const items = (src ?? []).filter((x) => v === "archive" || (v === "done") === x.finished);
            return (
              <Stack key={v} gap="md">
                {!src && <Loading rows={3} />}
                {src && items.length === 0 && <CompactEmpty title="Brak komunikatów" text={v === "archive" ? undefined : "Nowy komunikat dodasz przyciskiem „+”."} />}
                {items.length > 0 && (
                  <div className="ui-group">
                    {items.map((x) => {
                        // akcje wiersza (przesunięcie / przytrzymanie) – te same co przyciski w otwartym komunikacie
                        const a: RowAction[] = [];
                        if (v !== "archive" && x.read < x.total)
                          a.push({ label: "Przypomnij", description: `Nieodczytane: ${x.total - x.read}`, tone: "accent", icon: <IconBell size={20} />, onClick: () => remindAll.mutate(x.id) });
                        if (v === "archive") a.push({ label: "Przywróć", icon: <IconArchiveOff size={20} />, onClick: () => arch.mutate({ id: x.id, on: false }) });
                        else if (x.finished) a.push({ label: "Archiwizuj", icon: <IconArchive size={20} />, onClick: () => arch.mutate({ id: x.id, on: true }) });
                        a.push({ label: "Otwórz", icon: <IconChevronRight size={20} />, menuOnly: true, onClick: () => setOpenId(x.id) });
                        return (
                      <SwipeRow key={x.id} actions={a} menuTitle={x.subject} menuSubtitle={x.target}>
                      <UnstyledButton className="ui-bc" onClick={() => setOpenId(x.id)}>
                        <span className="ui-thread-line">
                          <span className="ui-thread-name">{x.subject}</span>
                          <span className="ui-thread-time">{shortTime(x.created_at)}</span>
                        </span>
                        <span className="ui-row-desc">{x.target}{x.kind === "document" ? " · Dokument" : ""}</span>
                        <span className="ui-bc-read">
                          <span className="ui-bc-bar" role="img" aria-label={`Potwierdziło ${x.read} z ${x.total}`}>
                            <span style={{ width: `${x.total ? Math.round((x.read / x.total) * 100) : 0}%` }} />
                          </span>
                          <span>Potwierdziło {x.read} z {x.total}</span>
                        </span>
                      </UnstyledButton>
                      </SwipeRow>
                        );
                    })}
                  </div>
                )}
              </Stack>
            );
          })}
        </SwipePager>
      </Stack>
    );
  }
  const bcSeg = archive ? "a" : status === "done" ? "done" : "open";
  return (
    <div ref={pageRef}>
    <MasterDetail
      mobile={!!mobile}
      single={narrow}
      showList={showList}
      showRight={showRight}
      head={
        <div className="ui-inbox-head">
          <Title order={1}>Komunikaty</Title>
          <Group gap={8} wrap="nowrap">
            <Button onClick={() => { setOpenId(null); setComposing(true); }}>Nowy komunikat</Button>
            <RowMenu label="Komunikaty" items={[{ label: "Listy odbiorców", icon: <IconAddressBook size={16} />, onClick: () => navigate("/listy-odbiorcow") }]} />
            <span className="ui-desktop-only ui-page-help-wrap">
              <PageHelpButton square />
            </span>
          </Group>
        </div>
      }
      list={
        <>
          <div className="ui-inbox-tools">
            <TextInput aria-label="Szukaj komunikatów" placeholder="Szukaj: temat lub odbiorcy" leftSection={<IconSearch size={16} />} value={q} onChange={(e) => setQ(e.currentTarget.value)} />
            <SegmentedControl
              fullWidth
              value={bcSeg}
              onChange={(v) => {
                setArchive(v === "a");
                setStatus(v === "done" ? "done" : v === "open" ? "open" : "");
                back();
              }}
              data={[
                { value: "open", label: "W toku" },
                { value: "done", label: "Zakończone" },
                { value: "a", label: "Archiwum" },
              ]}
            />
          </div>
          <ScrollArea style={{ flex: 1 }}>
            {list.isLoading && <Loading />}
            {!list.isLoading && rows.length === 0 &&
              (q.trim() ? (
                <EmptyState
                  search
                  title={`Brak wyników dla „${q.trim()}”`}
                  text="Sprawdź pisownię albo wybierz inny filtr."
                  action={{ label: "Wyczyść wyszukiwanie", onClick: () => setQ("") }}
                />
              ) : archive ? (
                <EmptyState title="Archiwum jest puste" text="Zakończone komunikaty trafiają tu po archiwizacji albo po 30 dniach bez ruchu." />
              ) : (
                <EmptyState title={status === "done" ? "Brak zakończonych komunikatów" : "Brak komunikatów w toku"} text="Komunikat trafia do wszystkich aktywnych pracowników wybranej agencji lub wydziału." />
              ))}
            {rows.map((x) => (
              <UnstyledButton
                key={x.id}
                className="ui-inrow"
                data-selected={openId === x.id || undefined}
                aria-current={openId === x.id || undefined}
                onClick={() => {
                  setComposing(false);
                  setOpenId(x.id);
                }}
              >
                <span className="ui-inrow-name" style={{ fontWeight: 600 }}>
                  {x.subject}
                </span>
                <span className="ui-inrow-time">{shortTime(x.created_at)}</span>
                <span className="ui-inrow-sub">
                  {cap(x.target)}
                  {x.kind === "document" ? " · dokument do zapoznania" : ""}
                </span>
                <span className="ui-inrow-st">
                  potwierdziło {x.read} z {x.total}
                  {x.finished ? " · zakończony" : ""}
                </span>
              </UnstyledButton>
            ))}
          </ScrollArea>
        </>
      }
      detail={
        <>
  {composing && mobile ? (
    mobileComposer
  ) : composing ? (
    <>
      <Group p="sm" gap="xs" wrap="nowrap" style={{ borderBottom: "1px solid var(--apt-line)" }}>
        {single && (
          <ActionIcon variant="subtle" onClick={back} aria-label="Wróć">
            <IconArrowLeft size={18} />
          </ActionIcon>
        )}
        <Text fw={600}>Nowy komunikat</Text>
      </Group>
      <ScrollArea style={{ flex: 1 }} p="md">
        <Stack pb="md">
          <Text c="dimmed" size="sm">
            Wiadomość do listy odbiorców albo do wszystkich aktywnych pracowników agencji lub wydziału. Pracownik dostaje powiadomienie i e-mail w swoim
            języku, czyta komunikat w aplikacji i potwierdza przeczytanie.
          </Text>
          {error && <Alert color="red">{error}</Alert>}
          <Select label="Lista odbiorców" placeholder="Bez listy – wybierz agencję lub wydział" clearable data={(rlists.data ?? []).map((x) => ({ value: String(x.id), label: `${x.name} · ${x.people.length + x.without_account} os.` }))} value={rlist} onChange={pickList} />
          <Group grow align="flex-end">
            <Select label="Agencja" clearable data={opts(agencies.data)} value={agency} onChange={setAgency} disabled={!!rlist} />
            <Select label="Wydział" clearable data={opts(departments.data)} value={dept} onChange={setDept} disabled={!!rlist} />
          </Group>
          <Checkbox label="Wszyscy aktywni pracownicy" checked={everyone} onChange={(e) => setEveryone(e.currentTarget.checked)} disabled={!!rlist} />
          {preview.data && (
            <Text size="sm">
              Odbiorców: <b>{preview.data.total}</b> (z kontem w aplikacji: {preview.data.with_account}, z e-mailem: {preview.data.with_email}
              {preview.data.unreachable > 0 ? `, bez żadnego kontaktu: ${preview.data.unreachable}` : ""}).
            </Text>
          )}
          <SegmentedControl
            value={kind}
            onChange={(v) => setKind(v as "info" | "document")}
            data={[
              { value: "info", label: "Komunikat" },
              { value: "document", label: "Dokument do zapoznania się" },
            ]}
          />
          <TextInput label="Temat" maxLength={80} value={subject} onChange={(e) => setSubject(e.currentTarget.value)} />
          <Textarea label={files.length ? "Treść (opcjonalna – dokument będzie widoczny w komunikacie)" : "Treść"} placeholder="Treść komunikatu" autosize minRows={4} maxLength={2000} value={body} onChange={(e) => setBody(e.currentTarget.value)} />
          <FileInput
            label="Dokumenty (PDF, JPG, PNG – do 5 plików, po 15 MB). Pracownik zobaczy je otwarte w aplikacji, bez pobierania."
            placeholder="Dodaj pliki"
            accept="application/pdf,image/jpeg,image/png"
            multiple
            clearable
            value={files}
            onChange={(v) => setFiles((v ?? []).slice(0, 5))}
          />
        </Stack>
      </ScrollArea>
      <Group p="sm" justify="space-between" style={{ borderTop: "1px solid var(--apt-line)" }}>
        <Text size="xs" c="dimmed">
          {!hasTarget
            ? "Wybierz listę odbiorców, agencję, wydział albo „Wszyscy”."
            : preview.data && preview.data.total === 0
            ? "Brak aktywnych pracowników w tej grupie – wybierz inną."
            : !subject.trim()
            ? "Wpisz temat komunikatu."
            : kind === "document" && files.length === 0
            ? "Dokument do zapoznania się wymaga pliku."
            : !body.trim() && files.length === 0
            ? "Dodaj treść albo dokument."
            : ""}
        </Text>
        <Button
          disabled={!canSend}
          loading={send.isPending}
          onClick={() => {
            confirm({ title: "Wysłać komunikat?", message: `Komunikat „${subject.trim()}” trafi do ${preview.data?.total ?? 0} osób. Tej operacji nie da się cofnąć.`, confirmLabel: "Wyślij" }).then((ok) => ok && send.mutate());
          }}
        >
          Wyślij
        </Button>
      </Group>
    </>
  ) : b === null ? (
    <Stack h="100%" align="center" justify="center">
      <Text c="dimmed">Wybierz komunikat z listy.</Text>
    </Stack>
  ) : mobile ? (
    <Stack gap={16}>
      <Segments
        value={tab}
        onChange={(v) => setTab(v === "read" ? "read" : "content")}
        items={[
          { value: "content", label: "Treść" },
          { value: "read", label: `Kto przeczytał · ${b.read}/${b.total}` },
        ]}
      />
      <SwipePager index={tab === "read" ? 1 : 0} onIndex={(i) => setTab(i === 1 ? "read" : "content")}>
        {[
          <Stack key="c" gap={16}>
            {b.body && <Text style={{ whiteSpace: "pre-wrap" }}>{b.body}</Text>}
            <FileDocs files={b.files} staff compact={b.kind !== "document"} />
            <Section title="Szczegóły">
              <ListRow title="Odbiorcy" description={b.target} />
              <ListRow title="Wysłał(a)" description={`${b.created_by_name ?? "—"} · ${formatDateTime(b.created_at)}`} />
            </Section>
            <Button
              size="lg"
              fullWidth
              variant="default"
              loading={arch.isPending}
              disabled={!archive && !b.finished}
              onClick={() => arch.mutate({ id: b.id, on: !archive })}
            >
              {archive ? "Przywróć z archiwum" : "Archiwizuj"}
            </Button>
            {!archive && !b.finished && (
              <Text size="sm" c="dimmed">
                Archiwizować można zakończony komunikat: przeczytany przez wszystkich albo starszy niż 3 dni. Po 30 dniach bez ruchu trafia do archiwum sam.
              </Text>
            )}
          </Stack>,
          <RecipientsPane key="r" id={b.id} mobile />,
        ]}
      </SwipePager>
    </Stack>
  ) : (
    <>
      <div className="ui-dchat-head" style={{ alignItems: "flex-start" }}>
        {single && (
          <ActionIcon variant="subtle" color="gray" size="lg" onClick={back} aria-label="Wróć do komunikatów" style={{ flex: "none" }}>
            <IconArrowLeft size={18} />
          </ActionIcon>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <Title order={2} className="ui-dsec-title">
            {b.subject}
          </Title>
          <Text size="sm" c="dimmed">
            {cap(b.target)} ({b.total} {b.total === 1 ? "osoba" : "osób"}) · {formatDateTime(b.created_at)} · {b.created_by_name ?? "—"}
            {b.kind === "document" ? " · dokument do zapoznania" : ""}
          </Text>
          <Group gap={12} mt={8} wrap="wrap">
            <Progress value={b.total ? (b.read / b.total) * 100 : 0} w={140} size="sm" aria-label={`Potwierdziło ${b.read} z ${b.total}`} />
            <Text size="sm" style={{ whiteSpace: "nowrap" }}>
              potwierdziło <b>{b.read} z {b.total}</b>
            </Text>
            {tab === "read" ? (
              <Anchor component="button" type="button" size="sm" fw={600} onClick={() => setTab("content")}>
                Wróć do treści
              </Anchor>
            ) : (
              b.read < b.total && (
                <Anchor component="button" type="button" size="sm" fw={600} onClick={() => setTab("read")}>
                  Pokaż, kto nie potwierdził
                </Anchor>
              )
            )}
          </Group>
        </div>
        <Group gap={8} wrap="nowrap" style={{ flex: "none" }}>
          {!archive && b.read < b.total && (
            <Button size="xs" loading={remindAll.isPending} onClick={() => remindAll.mutate(b.id)}>
              Przypomnij niepotwierdzonym ({b.total - b.read})
            </Button>
          )}
          <RowMenu
            label={b.subject}
            items={[
              { label: "Kto przeczytał", icon: <IconUsers size={16} />, onClick: () => setTab("read") },
              { label: archive ? "Przywróć z archiwum" : "Archiwizuj", icon: <IconArchive size={16} />, onClick: () => arch.mutate({ id: b.id, on: !archive }), hidden: !archive && !b.finished },
            ]}
          />
        </Group>
      </div>
      {tab === "read" ? (
        <RecipientsPane id={b.id} />
      ) : (
        <ScrollArea style={{ flex: 1 }}>
          <Stack gap="md" p="lg" pb="xl" maw="calc(72ch + 2 * var(--mantine-spacing-lg))">
            {b.body && <Text style={{ whiteSpace: "pre-wrap" }}>{b.body}</Text>}
            {/* komunikat: plik jako załącznik (otwiera się na pełnym ekranie); dokument do zapoznania: strony na miejscu */}
            <FileDocs files={b.files} staff compact={b.kind !== "document"} />
            {!archive && (
              <Text size="xs" c="dimmed">
                Komunikat jest zakończony, gdy przeczytali go wszyscy albo minęły 3 dni; zakończony możesz zarchiwizować (w „⋯”), a po 30 dniach bez
                ruchu trafia do archiwum sam.
              </Text>
            )}
          </Stack>
        </ScrollArea>
      )}
    </>
  )}
        </>
      }
    />
    </div>
  );
}

/** Wyraźne oznaczenie dokumentu do zapoznania (u pracownika): bursztyn, dopóki nie potwierdzi. */
function KindMark({ kind, done }: { kind: "info" | "document"; done: boolean }) {
  const t = useT();
  if (kind !== "document") return null;
  return (
    <span className="ui-kindmark" data-done={done || undefined}>
      <IconFileText size={16} aria-hidden />
      {done ? t("Dokument – zapoznanie potwierdzone") : t("Dokument – potwierdź zapoznanie się")}
    </span>
  );
}

interface Mine {
  id: number;
  archived: boolean;
  own_archived: boolean;
  files: FileRef[];
  kind: "info" | "document";
  subject: string;
  body: string;
  sent_at: string;
  read_at: string | null;
}


/** Pierwsze otwarcie komunikatu – kadry widzą „otworzył(a), bez potwierdzenia” (raz na komunikat). */
function useMarkOpened(m: Mine | null) {
  const sent = useRef(new Set<number>());
  const id = m && !m.read_at ? m.id : null;
  useEffect(() => {
    if (id === null || sent.current.has(id)) return;
    sent.current.add(id);
    api(`/me/broadcasts/${id}/opened`, { method: "POST" }).catch(() => sent.current.delete(id));
  }, [id]);
}

/** Komunikaty pracownika: na telefonie lista jak „Wiadomości” i szczegół z paskiem górnym, na komputerze dwa panele. */
export function MyBroadcastsPage() {
  const mobile = useIsPhone();
  return mobile ? <MyBroadcastsMobile /> : <MyBroadcastsDesktop />;
}

function MyBroadcastsMobile() {
  const t = useT();
  const qc = useQueryClient();
  const { me } = useAuth();
  const lang = me?.user.language ?? "pl";
  const [seg, setSeg] = useUrlTab("widok", ["active", "archive"] as const, "active");
  const [openId, setOpenId] = useUrlOpen();
  const [speaking, setSpeaking] = useState(false);
  const [noVoice, setNoVoice] = useState(false);
  // obie zakładki wczytane od razu – przesunięcie palcem pokazuje gotową listę
  const active = useQuery({ queryKey: ["my-broadcasts", lang, "active"], queryFn: () => api<Mine[]>("/me/broadcasts?archived=false"), refetchOnWindowFocus: true, refetchInterval: 15_000 });
  const archive = useQuery({ queryKey: ["my-broadcasts", lang, "archive"], queryFn: () => api<Mine[]>("/me/broadcasts?archived=true"), refetchOnWindowFocus: true });
  const stop = () => {
    stopSpeaking();
    setSpeaking(false);
  };
  useEffect(() => stop, [lang, openId]);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["my-broadcasts"], exact: false });
    qc.invalidateQueries({ queryKey: ["my-bc-count"] });
  };
  const read = useMutation({
    mutationFn: (id: number) => api(`/me/broadcasts/${id}/read`, { method: "POST" }),
    onSuccess: () => {
      refresh();
      notifications.show({ color: "teal", message: t("Potwierdzono") });
    },
  });
  const arch = useMutation({
    mutationFn: (v: { id: number; on: boolean }) => api(`/me/broadcasts/${v.id}/archive?on=${v.on}`, { method: "POST" }),
    onSuccess: (_d, v) => {
      refresh();
      setOpenId(null);
      notifications.show({ color: "teal", message: v.on ? t("Przeniesiono do archiwum") : t("Przywrócono z archiwum") });
    },
  });
  const all = [...(active.data ?? []), ...(archive.data ?? [])];
  const m = all.find((x) => x.id === openId) ?? null;
  const unreadN = (active.data ?? []).filter((x) => !x.read_at).length;
  useMarkOpened(m);
  useMobileHeader(m ? { title: t("Komunikat"), subtitle: `${t("Kadry")} · ${formatDateTime(m.sent_at)}`, onBack: () => setOpenId(null) } : null);
  useNavHeightVar(true);

  if (m) {
    const kindIcon = m.kind === "document" ? <IconFileText size={22} /> : <IconSpeakerphone size={22} />;
    return (
      <div className="ui-inpage">
        <div className="ui-chat-body ui-form-body">
          <Group gap="md" wrap="nowrap" align="flex-start">
            <span className="ui-row-icon" aria-hidden>{kindIcon}</span>
            <Stack gap={8} style={{ minWidth: 0 }}>
              <Title order={1} size="h3" lh={1.25} style={{ overflowWrap: "anywhere" }}>
                {m.subject}
              </Title>
              <KindMark kind={m.kind} done={!!m.read_at} />
              <Group gap={8}>
                {m.kind !== "document" && (m.read_at ? <StatusBadge tone="ok">{t("Potwierdzone")}</StatusBadge> : <StatusBadge tone="wait">{t("Do potwierdzenia")}</StatusBadge>)}
              </Group>
            </Stack>
          </Group>
          {m.body && <Text size="md" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.body}</Text>}
          <FileDocs files={m.files} compact={m.kind !== "document"} />
          {canSpeak() && (
            <Button
              variant="default"
              size="md"
              leftSection={speaking ? <IconPlayerStop size={18} /> : <IconVolume size={18} />}
              onClick={() => {
                if (speaking) return stop();
                stopSpeaking();
                setNoVoice(false);
                setSpeaking(true);
                if (speak(`${m.subject}. ${m.body}`, speechLang(lang), () => setSpeaking(false)) === "no-voice") {
                  setNoVoice(true);
                  setSpeaking(false);
                }
              }}
            >
              {speaking ? t("Zatrzymaj") : t("Odsłuchaj")}
            </Button>
          )}
          {noVoice && <Text size="sm" c="dimmed">{t("Brak głosu dla tego języka w tym urządzeniu.")}</Text>}
          {m.read_at && <Text size="sm" c="dimmed">{t("Potwierdzone {date}", { date: formatDateTime(m.read_at) })}</Text>}
        </div>
        <div className="ui-chat-compose">
          {!m.read_at ? (
            <Button size="lg" fullWidth radius="md" loading={read.isPending} onClick={() => read.mutate(m.id)}>
              {m.kind === "document" ? t("Zapoznałem(-am) się") : t("Przeczytałem(-am)")}
            </Button>
          ) : !m.archived || m.own_archived ? (
            <Button size="lg" fullWidth radius="md" variant="default" loading={arch.isPending} onClick={() => arch.mutate({ id: m.id, on: !m.own_archived })}>
              {m.own_archived ? t("Przywróć z archiwum") : t("Przenieś do archiwum")}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  const segs = ["active", "archive"] as const;
  return (
    <Stack gap="md">
      <PageHead title={t("Komunikaty")} subtitle={unreadN ? `${unreadN} ${t("nieprzeczytane")}` : undefined} />
      <Segments
        value={seg}
        onChange={(v) => setSeg(v as "active" | "archive")}
        items={[
          { value: "active", label: t("Aktywne") },
          { value: "archive", label: t("Archiwum") },
        ]}
      />
      <SwipePager index={segs.indexOf(seg)} onIndex={(i) => setSeg(segs[i])}>
        {segs.map((sv) => {
          const src = sv === "active" ? active : archive;
          const rs = src.data ?? [];
          return (
            <div key={sv}>
              {!src.data ? (
                <Loading rows={3} />
              ) : rs.length === 0 ? (
                <CompactEmpty
                  title={sv === "archive" ? t("Archiwum jest puste") : t("Brak komunikatów")}
                  text={sv === "archive" ? t("Zarchiwizowane komunikaty pojawią się tutaj.") : t("Gdy kadry coś wyślą, dostaniesz powiadomienie.")}
                />
              ) : (
                <div className="ui-group">
                  {rs.map((x) => (
                    <UnstyledButton key={x.id} className="ui-thread" data-unread={!x.read_at || undefined} onClick={() => setOpenId(x.id)}>
                      <span className="ui-thread-avatar" aria-hidden>
                        {x.kind === "document" ? <IconFileText size={20} /> : <IconSpeakerphone size={20} />}
                      </span>
                      <span className="ui-row-text">
                        <span className="ui-thread-line">
                          <span className="ui-thread-name">{x.subject}</span>
                          <span className="ui-thread-time">{shortTime(x.sent_at)}</span>
                        </span>
                        <span className="ui-thread-line">
                          <span className="ui-thread-snip">
                            {x.kind === "document" && !x.read_at && <span className="ui-warn">{t("Dokument do potwierdzenia")} · </span>}
                            {x.body || (x.files.length ? x.files[0].name : "")}
                          </span>
                          {!x.read_at ? <span className="ui-thread-dot" role="img" aria-label={t("Nieprzeczytane")} /> : null}
                        </span>
                      </span>
                    </UnstyledButton>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </SwipePager>
    </Stack>
  );
}

function MyBroadcastsDesktop() {
  const t = useT();
  const qc = useQueryClient();
  const { me } = useAuth();
  const lang = me?.user.language ?? "pl";
  const mobile = useIsPhone();
  const [view, setView] = useState<"active" | "archive">("active");
  // otwarty komunikat w adresie (?id=) – link z powiadomienia i e-maila otwiera od razu ten komunikat
  const [openId, setOpenId] = useUrlOpen();
  const [speaking, setSpeaking] = useState<number | null>(null);
  const [noVoice, setNoVoice] = useState(false);
  const q = useQuery({
    queryKey: ["my-broadcasts", lang, view],
    queryFn: () => api<Mine[]>(`/me/broadcasts?archived=${view === "archive"}`),
    refetchOnWindowFocus: true,
    refetchInterval: 15_000,
  });
  // komunikat z adresu jest w drugiej zakładce (np. już w archiwum) – przełącz na nią
  const otherView = view === "active" ? "archive" : "active";
  const missing = openId !== null && !!q.data && !q.data.some((x) => x.id === openId);
  const other = useQuery({
    queryKey: ["my-broadcasts", lang, otherView],
    queryFn: () => api<Mine[]>(`/me/broadcasts?archived=${otherView === "archive"}`),
    enabled: missing,
  });
  useEffect(() => {
    if (missing && other.data?.some((x) => x.id === openId)) setView(otherView);
  }, [missing, other.data, openId, otherView]);
  // zmiana języka: przerwij odczyt i pokaż komunikaty od nowa w nowym języku (treść tłumaczy serwer)
  useEffect(() => {
    stopSpeaking();
    setSpeaking(null);
    setNoVoice(false);
  }, [lang]);
  useEffect(() => () => stopSpeaking(), []);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["my-broadcasts"], exact: false });
    qc.invalidateQueries({ queryKey: ["my-bc-count"] });
  };
  const read = useMutation({
    mutationFn: (id: number) => api(`/me/broadcasts/${id}/read`, { method: "POST" }),
    onSuccess: refresh,
  });
  const arch = useMutation({
    mutationFn: (v: { id: number; on: boolean }) => api(`/me/broadcasts/${v.id}/archive?on=${v.on}`, { method: "POST" }),
    onSuccess: (_d, v) => {
      refresh();
      if (v.on || view === "archive") setOpenId(null);
    },
  });
  const rows = q.data ?? [];
  const [pageRef, narrow] = useNarrowArea(!!mobile);
  const single = !!mobile || narrow;
  // dwa panele: bez wybranego komunikatu od razu otwiera się najnowszy (bez pustej połowy „Wybierz komunikat”)
  const shownId = openId ?? (single ? null : (rows[0]?.id ?? null));
  const m = rows.find((x) => x.id === shownId) ?? null;
  useMarkOpened(m);
  const showList = !single || m === null;
  const showRight = !single || m !== null;
  const stop = () => {
    stopSpeaking();
    setSpeaking(null);
  };
  const unreadNote = view === "active" && rows.some((x) => !x.read_at) ? `${rows.filter((x) => !x.read_at).length} ${t("nieprzeczytane")}` : undefined;
  return (
    <div ref={pageRef}>
    <MasterDetail
      mobile={!!mobile}
      single={narrow}
      showList={showList}
      showRight={showRight}
      // nagłówek strony jak na pozostałych ekranach pracownika (Do podpisu, Napisz do kadr)
      head={mobile ? undefined : <PageTitle title={t("Komunikaty")} meta={unreadNote} />}
      list={
        <>
  <Stack p={mobile ? 0 : "sm"} gap="md" pb={mobile ? "md" : undefined}>
    {mobile && <PageHead title={t("Komunikaty")} subtitle={unreadNote} />}
    {mobile ? (
      <Segments
        value={view}
        onChange={(v) => {
          stop();
          setView(v as "active" | "archive");
          setOpenId(null);
        }}
        items={[
          { value: "active", label: t("Aktywne") },
          { value: "archive", label: t("Archiwum") },
        ]}
      />
    ) : (
      <SegmentedControl
        size="xs"
        fullWidth
        value={view}
        onChange={(v) => {
          stop();
          setView(v as "active" | "archive");
          setOpenId(null);
        }}
        data={[
          { value: "active", label: t("Aktywne") },
          { value: "archive", label: t("Archiwum") },
        ]}
      />
    )}
  </Stack>
  <ScrollArea style={{ flex: 1 }}>
    {q.isLoading && <Loading />}
    {!q.isLoading && rows.length === 0 && (
      <EmptyState
        title={view === "archive" ? t("Archiwum jest puste") : t("Brak komunikatów")}
        text={
          view === "archive"
            ? t("Zarchiwizowane komunikaty pojawią się tutaj.")
            : t("Kadry nie wysłały jeszcze komunikatu. Gdy coś się pojawi, dostaniesz powiadomienie.")
        }
      />
    )}
    {rows.map((x) => (
      <UnstyledButton
        key={x.id}
        w="100%"
        p="sm"
        onClick={() => {
          stop();
          setOpenId(x.id);
        }}
        bg={shownId === x.id ? "var(--mantine-color-default-hover)" : undefined}
      >
        <Group wrap="nowrap" align="flex-start">
          <Avatar radius="xl" color={x.kind === "document" ? "teal" : "blue"}>
            {x.kind === "document" ? <IconFileText size={18} /> : <IconSpeakerphone size={18} />}
          </Avatar>
          <Box style={{ flex: 1, minWidth: 0 }}>
            <Group justify="space-between" wrap="nowrap" gap={4}>
              <Text size={mobile ? "md" : "sm"} fw={x.read_at ? 500 : 700} lineClamp={1}>
                {x.subject}
              </Text>
              <Text size="xs" c="dimmed">
                {shortTime(x.sent_at)}
              </Text>
            </Group>
            <Group justify="space-between" wrap="nowrap" gap={4}>
              <Text size={mobile ? "sm" : "xs"} c="dimmed" lineClamp={1} style={{ flex: 1 }}>
                {x.kind === "document" && !x.read_at && <span className="ui-warn">{t("Dokument do potwierdzenia")} · </span>}
                {x.body || (x.files.length ? x.files[0].name : "")}
              </Text>
              {!x.read_at ? (
                <Badge size="xs" circle aria-label="Nieprzeczytane" />
              ) : (
                <StatusBadge tone="ok">
                  {t("Potwierdzone")}
                </StatusBadge>
              )}
            </Group>
          </Box>
        </Group>
      </UnstyledButton>
    ))}
  </ScrollArea>
        </>
      }
      detail={
        <>
  {m === null ? (
    <Stack h="100%" align="center" justify="center">
      <Text c="dimmed">{t("Wybierz komunikat")}</Text>
    </Stack>
  ) : (
    <>
      <Group p="sm" gap="xs" wrap="nowrap" style={{ borderBottom: "1px solid var(--apt-line)" }}>
        {single && (
          <ActionIcon variant="subtle" onClick={() => { stop(); setOpenId(null); }} aria-label={t("Wróć")}>
            <IconArrowLeft size={18} />
          </ActionIcon>
        )}
        <Box style={{ flex: 1, minWidth: 0 }}>
          <Text fw={600} lineClamp={2}>
            {m.subject}
          </Text>
          <Text size="xs" c="dimmed">
            {t("Kadry")} · {formatDateTime(m.sent_at)}
          </Text>
          <Box mt={8}>
            <KindMark kind={m.kind} done={!!m.read_at} />
          </Box>
        </Box>
        {!m.read_at && m.kind === "document" && (
          <Button size="xs" loading={read.isPending} onClick={() => read.mutate(m.id)}>
            {t("Zapoznałem(-am) się z dokumentem")}
          </Button>
        )}
        {m.read_at && (!m.archived || m.own_archived) && (
          <Button size="xs" variant="default" loading={arch.isPending} onClick={() => arch.mutate({ id: m.id, on: !m.own_archived })}>
            {m.own_archived ? t("Przywróć") : t("Archiwizuj")}
          </Button>
        )}
      </Group>
      <ScrollArea style={{ flex: 1 }} p="md">
        <Stack gap="sm" pb="md">
          {m.body && <Text maw="72ch" style={{ whiteSpace: "pre-wrap" }}>{m.body}</Text>}
          <FileDocs files={m.files} compact={m.kind !== "document"} />
          {canSpeak() && (
            <Group>
              <Button
                size="compact-sm"
                variant="light"
                leftSection={speaking === m.id ? <IconPlayerStop size={14} /> : <IconVolume size={14} />}
                onClick={() => {
                  if (speaking === m.id) {
                    stop();
                    return;
                  }
                  stopSpeaking();
                  setNoVoice(false);
                  setSpeaking(m.id);
                  if (speak(`${m.subject}. ${m.body}`, speechLang(lang), () => setSpeaking(null)) === "no-voice") {
                    setNoVoice(true);
                    setSpeaking(null);
                  }
                }}
              >
                {speaking === m.id ? t("Zatrzymaj") : t("Odsłuchaj")}
              </Button>
            </Group>
          )}
          {noVoice && (
            <Text size="xs" c="dimmed">
              {t("Brak głosu dla tego języka w tym urządzeniu.")}
            </Text>
          )}
        </Stack>
      </ScrollArea>
      {/* dokument: potwierdzenie jest na górze, przy znaczniku – tu tylko zwykły komunikat albo data potwierdzenia */}
      {(m.read_at || m.kind !== "document") && (
        <Box p="sm" style={{ borderTop: "1px solid var(--apt-line)" }}>
          {!m.read_at ? (
            <Button fullWidth loading={read.isPending} onClick={() => read.mutate(m.id)}>
              {t("Przeczytałem(-am)")}
            </Button>
          ) : (
            <Text size="sm" c="dimmed">
              {t("Potwierdzone")} · {formatDateTime(m.read_at)}
            </Text>
          )}
        </Box>
      )}
    </>
  )}
        </>
      }
    />
    </div>
  );
}
