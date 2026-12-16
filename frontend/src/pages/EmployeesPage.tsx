import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { rangeToggle, SelectionBar } from "../components/SelectionBar";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { SavedFilters, describeQuery, useSavedFilters } from "../components/SavedFilters";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ActionIcon, Anchor, Button, Checkbox, Modal, Paper, Group, Pagination, SegmentedControl, Skeleton, Stack, Table, Text, TextInput, Tooltip, UnstyledButton } from "@mantine/core";
import { Drawer } from "../components/AptDrawer";
import { useDebouncedValue, useMediaQuery } from "@mantine/hooks";
import { IconCertificate, IconFileSpreadsheet, IconFileText, IconPencil, IconPlus, IconPrinter, IconSearch, IconCheck, IconAlertTriangle, IconChevronRight, IconDots, IconDotsVertical, IconAdjustmentsHorizontal, IconBookmark, IconChecks, IconStar, IconStarOff, IconTrash, IconMessage } from "@tabler/icons-react";

import { api, apiDownload, errorText, formatDate, formatPhone, type Employee, type Page } from "../api";
import { notifications } from "@mantine/notifications";
import { useAuth } from "../auth";
import { useAgencies, useDepartments, usePositions } from "../dictionaries";
import { EmployeePhoto } from "../components/EmployeePhoto";
import { PhoneFlag } from "../components/PhoneFlag";
import { MultiPick } from "../components/MultiPick";
// okna akcji zbiorczych wczytują się dopiero przy pierwszym użyciu (lista ładuje się szybciej);
// zaczynają się pobierać już przy zaznaczeniu pierwszej osoby – kliknięcie w akcję nie czeka
const loadPrint = () => import("../components/PrintCardsModal");
const loadDocs = () => import("../components/BatchDocumentsModal");
const loadTraining = () => import("../components/TrainingsCard");
const PrintCardsModal = lazy(() => loadPrint().then((m) => ({ default: m.PrintCardsModal })));
const BatchDocumentsModal = lazy(() => loadDocs().then((m) => ({ default: m.BatchDocumentsModal })));
const TrainingModal = lazy(() => loadTraining().then((m) => ({ default: m.TrainingModal })));
import { EmptyState, ErrorState } from "../components/States";
import { ActionSheet, Chips, ListRow, PageHead, PickSheet, RowMenu, Segments, SheetHandle, StatusBadge as Status, PageTitle, SwipeRow, type RowAction } from "../components/Mobile";
import { useIsPhone } from "../lib/device";
import { EMP_COLS, empCols, empPhones, SPLIT_COLS, type EmpCol } from "../lib/empCols";

const PAGE_SIZE = 50;

const MISSING = [
  { value: "photo", label: "Brak zdjęcia" },
  { value: "pesel", label: "Brak PESEL" },
  { value: "birth_date", label: "Brak daty urodzenia" },
  { value: "country", label: "Brak obywatelstwa" },
  { value: "agency", label: "Brak APT" },
  { value: "department", label: "Brak wydziału" },
  { value: "position", label: "Brak stanowiska" },
  { value: "card", label: "Bez wydrukowanej karty" },
];

export function EmployeesPage() {
  const { hasRole, me } = useAuth();
  const staff = hasRole("admin", "hr");
  const mobile = useIsPhone();
  const compactRows = !mobile && me?.prefs?.density === "compact";
  // węższe okno: kolumna „Wymaga uwagi” skrócona (pierwszy powód i liczba, pełna lista w dymku)
  const narrowList = useMediaQuery("(max-width: 80em)", false, { getInitialValueInEffect: false });
  const canPrint = hasRole("admin", "hr", "manager");
  // kolumny tabeli (komputer) – wybór i kolejność z „Ustawień”
  const cols = empCols(me?.prefs?.emp_cols, canPrint);
  const phones = empPhones(me?.prefs?.emp_phones);
  const firstSplit = cols.find((c) => SPLIT_COLS.includes(c));
  const combo = (e: Employee) =>
    (["position", "department", "agency"] as const).filter((k) => cols.includes(k)).map((k) => e[k]?.name).filter((x): x is string => !!x);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const anySelected = selected.size > 0;
  useEffect(() => {
    if (!anySelected) return;
    void loadDocs().catch(() => undefined);
    void loadTraining().catch(() => undefined);
    if (canPrint) void loadPrint().catch(() => undefined);
  }, [anySelected, canPrint]);
  const [printOpen, setPrintOpen] = useState(false);
  const [selectingAll, setSelectingAll] = useState(false);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const q = params.get("q") ?? "";
  const status = params.get("status") ?? "active";
  // wielokrotny wybór: ?agency=1&agency=2 …; „agency” itd. = pierwsza wartość (do krótkich podpisów)
  const agencyIds = params.getAll("agency");
  const departmentIds = params.getAll("department");
  const positionIds = params.getAll("position");
  const agency = agencyIds[0] ?? null;
  const department = departmentIds[0] ?? null;
  const position = positionIds[0] ?? null;
  const missing = params.getAll("missing");
  const attentionOnly = params.get("uwaga") === "1";
  // „Wymaga uwagi” to pierwsza opcja „Braków danych”: dowolny powód z kolumny (braki, terminy, zaległe zadania)
  const brakiOptions = [
    ...(canPrint ? [{ value: "attention", label: "Wymaga uwagi" }] : []),
    ...(staff ? MISSING : MISSING.filter((m) => !["pesel", "birth_date"].includes(m.value))),
  ];
  const brakiValue = [...(attentionOnly ? ["attention"] : []), ...missing];
  const setBraki = (v: string[]) => update({ uwaga: v.includes("attention") ? "1" : null, missing: v.filter((x) => x !== "attention") });
  const sort = params.get("sort") ?? "name";
  const page = Number(params.get("page") ?? "1");
  const [debouncedQ] = useDebouncedValue(q, 300);

  const agencies = useAgencies();
  const departments = useDepartments();
  const positions = usePositions();


  function update(changes: Record<string, string | string[] | null>, resetPage = true) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      next.delete(key);
      if (Array.isArray(value)) value.forEach((v) => next.append(key, v));
      else if (value !== null && value !== "") next.set(key, value);
    }
    if (resetPage) next.delete("page");
    setParams(next, { replace: true });
  }

  const query = useMemo(() => {
    const p = new URLSearchParams({
      status,
      sort,
      limit: String(PAGE_SIZE),
      offset: String((page - 1) * PAGE_SIZE),
    });
    if (debouncedQ.trim()) p.set("q", debouncedQ.trim());
    agencyIds.forEach((v) => p.append("agency_id", v));
    departmentIds.forEach((v) => p.append("department_id", v));
    positionIds.forEach((v) => p.append("position_id", v));
    missing.forEach((m) => p.append("missing", m));
    if (attentionOnly) p.set("attention", "true");
    return p.toString();
  }, [status, sort, page, debouncedQ, agencyIds.join(), departmentIds.join(), positionIds.join(), missing, attentionOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  const filterQuery = useMemo(() => {
    const p = new URLSearchParams(query);
    p.delete("limit");
    p.delete("offset");
    return p.toString();
  }, [query]);

  const [exporting, setExporting] = useState(false);
  const activeFilters = [agency, department, position].filter(Boolean).length + (missing.length ? 1 : 0);
  const [docsOpen, setDocsOpen] = useState(false);
  const [pick, setPick] = useState<null | "status" | "agency" | "department" | "missing" | "add" | "more" | "selmore" | "filters" | "saved">(null);
  const [sub, setSub] = useState<null | "agency" | "department" | "position" | "missing">(null);
  const [selMode, setSelMode] = useState(false);
  // druk jednej karty prosto z listy (przesunięcie wiersza / przytrzymanie) – bez ruszania zaznaczenia
  const [printOne, setPrintOne] = useState<number[] | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [viewMenu, setViewMenu] = useState<string | null>(null);
  const saved = useSavedFilters();
  // domyślny widok: otwiera się sam, gdy wchodzisz na listę bez żadnych filtrów
  useEffect(() => {
    if (!params.toString() && saved.defaultView) setParams(new URLSearchParams(saved.defaultView.query), { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [trainingOpen, setTrainingOpen] = useState(false);
  async function exportXlsx(withPesel: boolean, format: "xlsx" | "pdf" = "xlsx") {
    setExporting(true);
    try {
      const q = new URLSearchParams(filterQuery);
      if (withPesel) q.set("include_pesel", "true");
      if (format === "pdf") q.set("format", "pdf");
      await apiDownload(`/reports/employees.xlsx?${q.toString()}`, undefined, `pracownicy.${format}`);
      notifications.show({
        color: withPesel ? "orange" : "green",
        message: withPesel
          ? "Pobrano listę z numerami PESEL – przechowuj plik bezpiecznie i usuń, gdy nie będzie potrzebny."
          : "Pobrano listę pracowników.",
      });
    } catch (e) {
      notifications.show({ color: "red", message: errorText(e) });
    } finally {
      setExporting(false);
    }
  }

  async function selectAllResults() {
    setSelectingAll(true);
    try {
      const ids = await api<number[]>(`/employees/ids?${filterQuery}`);
      setSelected(new Set(ids));
    } finally {
      setSelectingAll(false);
    }
  }

  const lastPicked = useRef<number | null>(null);
  /** kliknięcie pola wiersza na komputerze: z Shift zaznacza zakres od ostatnio klikniętego */
  function pickRow(id: number, shift: boolean) {
    const ids = list.data?.items.map((e) => e.id) ?? [];
    setSelected((prev) => rangeToggle(ids, lastPicked.current, id, shift, prev));
    lastPicked.current = id;
  }

  function toggle(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const list = useQuery({
    queryKey: ["employees", query],
    queryFn: () => api<Page<Employee>>(`/employees?${query}`),
    placeholderData: keepPreviousData,
  });

  // „Wymaga uwagi” dla widocznej strony – jedno zapytanie
  const pageIds = (list.data?.items ?? []).map((e) => e.id);
  const attention = useQuery({
    queryKey: ["employees-attention", pageIds],
    queryFn: () => api<Record<number, string[]>>(`/employees/attention?${pageIds.map((i) => `ids=${i}`).join("&")}`),
    enabled: !mobile && canPrint && pageIds.length > 0,
    placeholderData: keepPreviousData,
  });
  // sortowanie kolumną: rosnąco → malejąco → wyłączone (domyślna kolejność alfabetyczna, bez strzałki)
  const explicitSort = params.get("sort");
  const sortHeader = (key: string, label: string, className?: string) => {
    const active = explicitSort === key || explicitSort === `-${key}`;
    const desc = explicitSort === `-${key}`;
    return (
      <Table.Th className={className} aria-sort={!active ? undefined : desc ? "descending" : "ascending"}>
        <button
          type="button"
          onClick={() => update({ sort: !active ? key : !desc ? `-${key}` : null }, false)}
          style={{ all: "unset", cursor: "pointer", fontWeight: 600 }}
        >
          {label}
          {active ? (desc ? " ↓" : " ↑") : ""}
        </button>
      </Table.Th>
    );
  };


  if (mobile) {
    const STATUS = [
      { value: "active", label: "Aktywni" },
      { value: "terminated", label: "Archiwum" },
      { value: "all", label: "Wszyscy" },
    ];
    const name1 = (list: { id: number; name: string }[] | undefined, id: string | null) => list?.find((x) => String(x.id) === id)?.name;
    // jedna wybrana – jej nazwa, kilka – „n wybrane”
    const name = (list: { id: number; name: string }[] | undefined, id: string | null) => {
      const ids = list === agencies.data ? agencyIds : list === departments.data ? departmentIds : list === positions.data ? positionIds : id ? [id] : [];
      return ids.length > 1 ? `${ids.length} wybrane` : name1(list, id);
    };
    const names = {
      agency: (id: string) => name(agencies.data, id),
      department: (id: string) => name(departments.data, id),
      position: (id: string) => name(positions.data, id),
    };
    const total = list.data?.total;
    const missingOpts = staff ? MISSING : MISSING.filter((m) => !["pesel", "birth_date"].includes(m.value));
    const warnOf = (e: Employee) =>
      [!e.has_photo && "zdjęcia", staff && !e.has_pesel && "PESEL"].filter(Boolean).join(", ");
    const cur = new URLSearchParams(params);
    cur.delete("page");
    const curQuery = cur.toString();
    const nFilters = activeFilters + (status !== "active" ? 1 : 0);
    const people = (n: number) => (n === 1 ? "osoba" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "osoby" : "osób");
    const summary = [name(agencies.data, agency), name(departments.data, department), name(positions.data, position), missing.length ? "z brakami" : null].filter(Boolean).join(", ");
    const subtitle =
      total === undefined
        ? undefined
        : summary || q.trim()
        ? `${total} ${people(total)} · ${summary || `„${q.trim()}”`}`
        : total === 0
        ? "Brak pracowników"
        : status === "active"
        ? `${total} ${total === 1 ? "aktywny" : "aktywnych"}`
        : `${total} ${people(total)} · ${STATUS.find((x) => x.value === status)?.label.toLowerCase()}`;
    const positionOpts = (positions.data ?? []).filter((p) => !departmentIds.length || p.department_id === null || departmentIds.includes(String(p.department_id)));
    const exitSel = () => {
      setSelMode(false);
      setSelected(new Set());
    };
    const openSave = (initial = "") => {
      setSaveName(initial);
      setSaveOpen(true);
    };
    const curView = saved.items.find((i) => i.query === curQuery);
    const row = (label: string, value: string | undefined, on: boolean, onClick: () => void) => (
      <UnstyledButton className="ui-filter-row" onClick={onClick}>
        <span className="ui-filter-label">{label}</span>
        <span className="ui-filter-value" data-on={on || undefined}>
          {value}
          <IconChevronRight size={16} aria-hidden />
        </span>
      </UnstyledButton>
    );
    return (
      <Stack gap="md" pb={selMode ? 80 : undefined}>
        {selMode ? (
          <div className="ui-selhead">
            <UnstyledButton className="ui-selhead-btn" onClick={exitSel}>Anuluj</UnstyledButton>
            <span className="ui-selhead-title" role="status" aria-live="polite">Zaznaczono {selected.size}</span>
            <UnstyledButton
              className="ui-selhead-btn"
              disabled={selectingAll}
              onClick={() => (selected.size && list.data && selected.size >= list.data.total ? setSelected(new Set()) : selectAllResults())}
            >
              {list.data && selected.size >= list.data.total && selected.size > 0 ? "Odznacz" : `Wszystkie (${total ?? 0})`}
            </UnstyledButton>
          </div>
        ) : (
          <PageHead
            title="Pracownicy"
            subtitle={subtitle}
            extra={{ label: "Więcej akcji", icon: <IconDots size={22} stroke={2.4} />, onClick: () => setPick("more") }}
            action={staff ? { label: "Dodaj pracownika", icon: <IconPlus size={22} />, onClick: () => setPick("add") } : undefined}
          />
        )}
        {!selMode && (
          <TextInput
            aria-label="Szukaj pracownika"
            placeholder="Nazwisko, imię lub nr karty"
            leftSection={<IconSearch size={18} aria-hidden />}
            size="md"
            value={q}
            onChange={(e) => update({ q: e.currentTarget.value })}
          />
        )}
        <Chips
          items={[
            { label: nFilters ? `Filtry · ${nFilters}` : "Filtry", icon: <IconAdjustmentsHorizontal size={16} stroke={2.2} aria-hidden />, active: nFilters > 0, onClick: () => setPick("filters") },
            { label: curView ? curView.name : "Zapisane", icon: <IconBookmark size={15} stroke={2.2} aria-hidden />, active: !!curView, menu: true, onClick: () => setPick("saved") },
            { label: STATUS.find((x) => x.value === status)?.label ?? "Aktywni", menu: true, onClick: () => setPick("status") },
            { label: brakiValue.length ? (attentionOnly && !missing.length ? "Wymaga uwagi" : `Braki: ${brakiValue.length}`) : "Z brakami", warn: true, active: brakiValue.length > 0, menu: true, onClick: () => setPick("missing") },
            { label: name(agencies.data, agency) ?? "Agencja", active: !!agency, menu: true, onClick: () => setPick("agency") },
          ]}
        />
        {list.isLoading && <EmployeeRowsSkeleton staff={staff} />}
        {list.error && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
        {list.data && list.data.items.length === 0 && (
          <EmptyState
            search={params.toString() !== ""}
            title={q.trim() ? `Brak wyników dla „${q.trim()}”` : params.toString() ? "Brak pracowników dla tych filtrów" : "Nie ma jeszcze pracowników"}
            text={params.toString() ? "Sprawdź pisownię albo wyczyść filtry." : staff ? "Dodaj pierwszego pracownika albo zaimportuj listę z arkusza." : "Pojawią się tu osoby, którymi się zajmujesz, gdy kadry je dodadzą."}
            action={params.toString() ? { label: "Wyczyść filtry", onClick: () => setParams(new URLSearchParams(), { replace: true }) } : undefined}
          />
        )}
        {list.data && list.data.items.length > 0 && (
          <div className="ui-group">
            {list.data.items.map((e) => {
              const w = warnOf(e);
              const on = selected.has(e.id);
              const row = (
                <ListRow
                  to={selMode ? undefined : `/pracownicy/${e.id}`}
                  onClick={selMode ? () => toggle(e.id) : undefined}
                  pressed={selMode ? on : undefined}
                  leading={
                    <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      {selMode && (
                        <span className="ui-check" data-on={on || undefined} aria-hidden>
                          {on && <IconCheck size={16} stroke={3} aria-hidden />}
                        </span>
                      )}
                      <EmployeePhoto employee={e} width={48} />
                    </span>
                  }
                  title={`${e.last_name} ${e.first_name}`}
                  description={
                    <>
                      {[e.department?.name, e.position?.name, e.agency?.name].filter(Boolean).join(" · ") || null}
                      {staff && (e.contact_phone ?? e.contact_phone_abroad) && (
                        <span className="ui-emp-phone ui-phone-num">
                          <PhoneFlag value={e.contact_phone ?? e.contact_phone_abroad} />
                          {formatPhone(e.contact_phone ?? e.contact_phone_abroad)}
                        </span>
                      )}
                      {w && (
                        <span className="ui-warn-line">
                          <IconAlertTriangle size={12} stroke={2.6} aria-hidden /> Brak {w}
                        </span>
                      )}
                      {e.status !== "active" && <Status tone="neutral">Archiwum</Status>}
                    </>
                  }
                  trailing={
                    <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontFamily: "var(--mantine-font-family-monospace)", fontSize: 13, color: "var(--mantine-color-dimmed)" }}>{e.number_display}</span>
                      {!selMode && <IconChevronRight size={16} className="ui-row-chevron" aria-hidden />}
                    </span>
                  }
                />
              );
              if (selMode) return <div key={e.id}>{row}</div>;
              const full = `${e.last_name} ${e.first_name}`;
              const actions: RowAction[] = [];
              if (staff && e.status === "active")
                actions.push({
                  label: "Napisz",
                  tone: "accent",
                  icon: <IconMessage size={20} />,
                  onClick: () => navigate(`/wiadomosci?do=${e.id}&nazwa=${encodeURIComponent(`${full} (${e.number_display})`)}`),
                });
              if (canPrint)
                actions.push({
                  label: "Drukuj",
                  icon: <IconPrinter size={20} />,
                  description: "Karta identyfikacyjna",
                  onClick: () => {
                    setPrintOne([e.id]);
                    setPrintOpen(true);
                  },
                });
              actions.push({ label: "Otwórz kartę", icon: <IconChevronRight size={20} />, menuOnly: true, onClick: () => navigate(`/pracownicy/${e.id}`) });
              if (canPrint)
                actions.push({
                  label: "Zaznacz",
                  description: "Wybierz kilka osób – druk kart, dokumenty, szkolenia",
                  icon: <IconChecks size={20} />,
                  menuOnly: true,
                  onClick: () => {
                    setSelMode(true);
                    setSelected(new Set([e.id]));
                  },
                });
              return (
                <SwipeRow key={e.id} actions={actions} menuTitle={full} menuSubtitle={<span className="ui-mono">{e.number_display}</span>}>
                  {row}
                </SwipeRow>
              );
            })}
          </div>
        )}
        {list.data && list.data.total > PAGE_SIZE && (
          <Pagination total={Math.ceil(list.data.total / PAGE_SIZE)} value={page} onChange={(p) => update({ page: p === 1 ? null : String(p) }, false)} />
        )}

        {selMode && (
          <div className="ui-selbar">
            <Button size="lg" radius="md" style={{ flex: 1 }} leftSection={<IconPrinter size={18} />} disabled={!selected.size} onClick={() => setPrintOpen(true)}>
              Drukuj karty{selected.size ? ` (${selected.size})` : ""}
            </Button>
            {staff && (
              <ActionIcon size={50} radius="md" variant="default" aria-label="Inne akcje dla zaznaczonych" disabled={!selected.size} onClick={() => setPick("selmore")}>
                <IconDots size={22} stroke={2.4} />
              </ActionIcon>
            )}
          </div>
        )}

        {/* menu ⋯ */}
        <ActionSheet
          opened={pick === "more"}
          onClose={() => setPick(null)}
          title="Pracownicy"
          subtitle={total !== undefined ? `${total} ${people(total)} w bieżącym widoku` : undefined}
          actions={[
            ...(canPrint ? [{ label: "Zaznacz kilka osób", description: staff ? "Druk kart, dokumenty, szkolenie dla grupy" : "Druk kart dla grupy", icon: <IconChecks size={20} />, onClick: () => setSelMode(true) }] : []),
            { label: "Zapisz ten widok", description: describeQuery(curQuery, names), icon: <IconBookmark size={20} />, onClick: () => openSave(curView?.name ?? "") },
            // eksport: te same role co na serwerze (raporty) – agencja ma swoje „Zestawienia”
            ...(canPrint
              ? [
                  { label: "Pobierz listę – Excel", description: "Z bieżącymi filtrami", icon: <IconFileSpreadsheet size={20} />, disabled: exporting || !total, onClick: () => exportXlsx(false) },
                  { label: "Pobierz listę – PDF", icon: <IconFileText size={20} />, disabled: exporting || !total, onClick: () => exportXlsx(false, "pdf") },
                ]
              : []),
            ...(staff
              ? [
                  { label: "Z numerami PESEL – Excel", description: "Dane wrażliwe · pobranie trafia do dziennika", icon: <IconAlertTriangle size={20} />, warn: true, disabled: exporting || !total, onClick: () => exportXlsx(true) },
                  { label: "Z numerami PESEL – PDF", description: "Dane wrażliwe · pobranie trafia do dziennika", icon: <IconAlertTriangle size={20} />, warn: true, disabled: exporting || !total, onClick: () => exportXlsx(true, "pdf") },
                ]
              : []),
          ]}
        />
        <ActionSheet
          opened={pick === "selmore"}
          onClose={() => setPick(null)}
          title={`Zaznaczone: ${selected.size}`}
          actions={[
            { label: "Wystaw dokument", icon: <IconFileText size={20} />, onClick: () => setDocsOpen(true) },
            { label: "Dodaj szkolenie", description: selected.size > 200 ? "Najwyżej 200 osób naraz" : undefined, icon: <IconCertificate size={20} />, disabled: selected.size > 200, onClick: () => setTrainingOpen(true) },
          ]}
        />

        {/* wszystkie filtry */}
        <Drawer opened={pick === "filters"} onClose={() => setPick(null)} position="bottom" size="auto" radius="lg" withCloseButton={false} classNames={{ content: "ui-sheet" }} aria-label="Filtry">
          <SheetHandle onClose={() => setPick(null)}>
            <div className="ui-sheet-head">
              <div className="ui-sheet-title">Filtry</div>
            </div>
          </SheetHandle>
          <div style={{ padding: "0 16px 10px" }}>
            <Segments value={status} onChange={(v) => update({ status: v === "active" ? null : v })} items={STATUS} />
          </div>
          {row("Agencja", name(agencies.data, agency) ?? "Wszystkie", !!agency, () => setSub("agency"))}
          {row("Wydział", name(departments.data, department) ?? "Wszystkie", !!department, () => setSub("department"))}
          {row("Stanowisko", name(positions.data, position) ?? "Wszystkie", !!position, () => setSub("position"))}
          {row("Braki danych", missing.length ? (missing.length === 1 ? missingOpts.find((m) => m.value === missing[0])?.label : `${missing.length} rodzaje`) : "Bez filtra", missing.length > 0, () => setSub("missing"))}
          <UnstyledButton className="ui-filter-save" onClick={() => openSave(curView?.name ?? "")}>
            <IconBookmark size={18} aria-hidden /> Zapisz jako widok…
          </UnstyledButton>
          <div className="ui-filter-foot">
            <Button size="lg" variant="default" radius="md" style={{ flex: 1 }} onClick={() => setParams(new URLSearchParams(q ? { q } : {}), { replace: true })}>
              Wyczyść
            </Button>
            <Button size="lg" radius="md" style={{ flex: 2 }} onClick={() => setPick(null)}>
              {total === undefined ? "Pokaż" : total === 0 ? "Brak wyników" : `Pokaż ${total} ${people(total)}`}
            </Button>
          </div>
        </Drawer>

        {/* zapisane widoki */}
        <Drawer opened={pick === "saved"} onClose={() => setPick(null)} position="bottom" size="auto" radius="lg" withCloseButton={false} classNames={{ content: "ui-sheet" }} aria-label="Zapisane widoki">
          <SheetHandle onClose={() => setPick(null)}>
            <div className="ui-sheet-head">
              <div className="ui-sheet-title">Zapisane widoki</div>
              <div className="ui-row-desc">{saved.items.length ? "Dotknij, aby zastosować. Widoki są zapisane w tej przeglądarce." : "Nie masz jeszcze zapisanych widoków."}</div>
            </div>
          </SheetHandle>
          {saved.items.map((v) => (
            <div key={v.name} className="ui-view-row">
              <UnstyledButton
                className="ui-view-main"
                onClick={() => {
                  setParams(new URLSearchParams(v.query), { replace: true });
                  setPick(null);
                }}
              >
                <IconBookmark size={20} className="ui-view-icon" data-on={v.query === curQuery || undefined} aria-hidden />
                <span className="ui-row-text">
                  <span className="ui-row-title">
                    {v.name}
                    {v.default && <span className="ui-view-tag"> · domyślny</span>}
                  </span>
                  <span className="ui-row-desc">{describeQuery(v.query, names)}</span>
                </span>
              </UnstyledButton>
              <ActionIcon size={44} variant="subtle" color="gray" aria-label={`Opcje widoku ${v.name}`} onClick={() => setViewMenu(v.name)}>
                <IconDotsVertical size={20} />
              </ActionIcon>
            </div>
          ))}
          <UnstyledButton className="ui-filter-save" onClick={() => openSave(curView?.name ?? "")}>
            <IconPlus size={18} aria-hidden /> Zapisz bieżące filtry
          </UnstyledButton>
        </Drawer>
        <ActionSheet
          opened={viewMenu !== null}
          onClose={() => setViewMenu(null)}
          title={viewMenu ?? ""}
          actions={
            viewMenu
              ? [
                  saved.items.find((i) => i.name === viewMenu)?.default
                    ? { label: "Przestań używać jako domyślny", icon: <IconStarOff size={20} />, onClick: () => saved.setDefault(null) }
                    : { label: "Ustaw jako domyślny", description: "Otwiera się sam, gdy wchodzisz na listę bez filtrów", icon: <IconStar size={20} />, onClick: () => saved.setDefault(viewMenu) },
                  { label: "Zmień nazwę", icon: <IconPencil size={20} />, onClick: () => { setRenaming(viewMenu); setSaveName(viewMenu); setSaveOpen(true); } },
                  { label: "Usuń widok", icon: <IconTrash size={20} />, danger: true, onClick: () => saved.remove(viewMenu) },
                ]
              : []
          }
        />
        <Modal
          opened={saveOpen}
          onClose={() => { setSaveOpen(false); setRenaming(null); }}
          title={renaming ? "Zmień nazwę widoku" : "Zapisz widok"}
          size="sm"
        >
          <Stack>
            {!renaming && <Text size="sm" c="dimmed">{describeQuery(curQuery, names)}</Text>}
            <TextInput size="md" label="Nazwa" placeholder="Np. Suszarnia – braki" maxLength={40} value={saveName} onChange={(e) => setSaveName(e.currentTarget.value)} data-autofocus />
            <Button
              size="md"
              disabled={!saveName.trim()}
              onClick={() => {
                if (renaming) saved.rename(renaming, saveName.trim());
                else saved.save(saveName.trim(), curQuery);
                notifications.show({ color: "green", message: renaming ? "Zmieniono nazwę widoku." : `Zapisano widok „${saveName.trim()}”.` });
                setSaveOpen(false);
                setRenaming(null);
              }}
            >
              Zapisz
            </Button>
          </Stack>
        </Modal>

        <PickSheet opened={pick === "status"} onClose={() => setPick(null)} title="Pokaż" options={STATUS} value={[status]} onChange={(v) => update({ status: v[0] === "active" ? null : v[0] })} />
        <PickSheet opened={pick === "missing" || sub === "missing"} onClose={() => { setPick((x) => (x === "missing" ? null : x)); setSub(null); }} title="Braki w danych" options={brakiOptions} value={brakiValue} multiple clearLabel="Bez filtra" onChange={(v) => setBraki(v as string[])} />
        <PickSheet
          opened={pick === "agency" || sub === "agency"}
          onClose={() => { setPick((x) => (x === "agency" ? null : x)); setSub(null); }}
          title="Agencja (APT)"
          options={(agencies.data ?? []).map((a) => ({ value: String(a.id), label: a.name }))}
          value={agencyIds}
          multiple
          clearLabel="Wszystkie agencje"
          onChange={(v) => update({ agency: v as string[] })}
        />
        <PickSheet
          opened={sub === "department"}
          onClose={() => setSub(null)}
          title="Wydział"
          options={(departments.data ?? []).map((a) => ({ value: String(a.id), label: a.name }))}
          value={departmentIds}
          multiple
          clearLabel="Wszystkie wydziały"
          onChange={(v) => update({ department: v as string[], position: null })}
        />
        <PickSheet
          opened={sub === "position"}
          onClose={() => setSub(null)}
          title="Stanowisko"
          options={positionOpts.map((a) => ({ value: String(a.id), label: a.name }))}
          value={positionIds}
          multiple
          clearLabel="Wszystkie stanowiska"
          onChange={(v) => update({ position: v as string[] })}
        />
        <ActionSheet
          opened={pick === "add"}
          onClose={() => setPick(null)}
          title="Dodaj pracownika"
          actions={[
            { label: "Wpisz ręcznie", icon: <IconPencil size={20} />, onClick: () => navigate("/pracownicy/nowy") },
            { label: "Importuj z arkusza", description: "Excel, Numbers lub CSV", icon: <IconFileSpreadsheet size={20} />, onClick: () => navigate("/pracownicy/import") },
          ]}
        />
        <Suspense fallback={null}>
          {canPrint && printOpen && (
            <PrintCardsModal
              ids={printOne ?? [...selected]}
              opened={printOpen}
              onClose={() => {
                setPrintOpen(false);
                setPrintOne(null);
              }}
            />
          )}
          {trainingOpen && <TrainingModal employeeIds={[...selected]} editing={null} opened={trainingOpen} onClose={() => setTrainingOpen(false)} />}
          {docsOpen && <BatchDocumentsModal ids={[...selected]} opened={docsOpen} onClose={() => setDocsOpen(false)} />}
        </Suspense>
      </Stack>
    );
  }

  const countText = list.data
    ? list.data.total === 0
      ? params.toString() ? "brak wyników" : "brak pracowników"
      : status === "active" && !params.toString().replace(/(^|&)sort=[^&]*/, "")
        ? `${list.data.total} aktywnych`
        : `znaleziono: ${list.data.total}`
    : null;
  return (
    <Stack gap="md" className="ui-emp">
      <PageTitle
        title="Pracownicy"
        meta={countText}
        actions={
          staff && (
            <>
              <Button variant="default" component={Link} to="/pracownicy/import">
                Import z arkusza
              </Button>
              <Button component={Link} to="/pracownicy/nowy">
                Dodaj pracownika
              </Button>
            </>
          )
        }
      />

      {/* wiersz 1: wyszukiwarka i status; wiersz 2: wszystkie filtry na całą szerokość */}
      <Group align="center" gap={12} wrap="nowrap" className="ui-emp-search-row">
        <TextInput
          aria-label="Szukaj pracownika"
          placeholder="Nazwisko, imię lub nr karty"
          leftSection={<IconSearch size={16} aria-hidden />}
          value={q}
          onChange={(e) => update({ q: e.currentTarget.value })}
          style={{ flex: 1, minWidth: 0 }}
        />
        <SegmentedControl
          value={status}
          onChange={(v) => update({ status: v === "active" ? null : v })}
          data={[
            { value: "active", label: "Aktywni" },
            { value: "terminated", label: "Archiwum" },
            { value: "all", label: "Wszyscy" },
          ]}
        />
      </Group>
      <div className="ui-filterbar">
        <MultiPick label="Agencja" options={(agencies.data ?? []).filter((x) => x.is_active || agencyIds.includes(String(x.id))).map((x) => ({ value: String(x.id), label: x.name }))} value={agencyIds} onChange={(v) => update({ agency: v })} />
        <MultiPick label="Wydział" options={(departments.data ?? []).filter((x) => x.is_active || departmentIds.includes(String(x.id))).map((x) => ({ value: String(x.id), label: x.name }))} value={departmentIds} onChange={(v) => update({ department: v, position: null })} />
        <MultiPick
          label="Stanowisko"
          options={(positions.data ?? [])
            .filter((x) => (x.is_active || positionIds.includes(String(x.id))) && (!departmentIds.length || x.department_id === null || departmentIds.includes(String(x.department_id))))
            .map((x) => ({ value: String(x.id), label: x.name }))}
          value={positionIds}
          onChange={(v) => update({ position: v })}
        />
        <MultiPick label="Braki danych" options={brakiOptions} value={brakiValue} onChange={setBraki} />
        <SavedFilters params={params} onApply={(p) => setParams(p, { replace: true })} />
      </div>

      {list.isLoading && <EmployeeTableSkeleton staff={staff} cols={cols} compact={compactRows} />}
      {list.error && <ErrorState error={list.error} onRetry={() => list.refetch()} />}

      {list.data && list.data.items.length === 0 && (
        <EmptyState
          search={params.toString() !== ""}
          title={q.trim() ? `Brak wyników dla „${q.trim()}”` : params.toString() ? "Brak pracowników dla tych filtrów" : "Nie ma jeszcze pracowników"}
          text={params.toString() ? "Sprawdź pisownię albo wyczyść filtry." : staff ? "Dodaj pierwszego pracownika ręcznie albo zaimportuj listę z arkusza." : "Pojawią się tu osoby, którymi się zajmujesz, gdy kadry je dodadzą."}
          action={
            params.toString()
              ? { label: "Wyczyść wyszukiwanie i filtry", onClick: () => setParams(new URLSearchParams(), { replace: true }) }
              : staff
              ? { label: "Importuj z arkusza", onClick: () => navigate("/pracownicy/import") }
              : undefined
          }
          secondary={!params.toString() && staff ? { label: "Dodaj ręcznie", onClick: () => navigate("/pracownicy/nowy") } : undefined}
        />
      )}

      {list.data && list.data.items.length > 0 && mobile && (
        <Paper withBorder radius="lg" style={{ overflow: "hidden" }}>
          {list.data.items.map((e, i) => (
            <Group
              key={e.id}
              wrap="nowrap"
              gap="sm"
              px="sm"
              py={12}
              className={selected.has(e.id) ? "row-selected" : undefined}
              style={{ borderTop: i ? "1px solid var(--apt-line)" : undefined }}
            >
              {canPrint && selected.size > 0 && (
                <Checkbox aria-label={`Zaznacz ${e.last_name} ${e.first_name}`} checked={selected.has(e.id)} onChange={() => toggle(e.id)} />
              )}
              <UnstyledButton component={Link} to={`/pracownicy/${e.id}`} style={{ display: "flex", alignItems: "center", gap: 12, flex: 1, minWidth: 0 }}>
                <EmployeePhoto employee={e} width={40} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Text fw={700} size="sm" truncate>
                    {e.last_name} {e.first_name}
                  </Text>
                  <Text size="xs" c="dimmed" truncate>
                    {[e.department?.name, e.position?.name, e.agency?.name].filter(Boolean).join(" · ") || null}
                  </Text>
                </div>
                <Stack gap={4} align="flex-end">
                  <Text size="xs" c="dimmed" ff="monospace">
                    {e.number_display}
                  </Text>
                  {e.status !== "active" && <EmpStatus active={false} />}
                </Stack>
              </UnstyledButton>
            </Group>
          ))}
        </Paper>
      )}

      {list.data && list.data.items.length > 0 && !mobile && (
        <Paper withBorder radius="md" style={{ overflow: "hidden" }}>
        <Table.ScrollContainer minWidth={560}>
          <Table highlightOnHover verticalSpacing={8} className="ui-emp-table">
            <Table.Thead>
              <Table.Tr>
                {canPrint && (
                  <Table.Th w={36}>
                    <label className="ui-hit ui-hit-sq" style={{ display: "inline-flex" }}>
                      <Checkbox
                        aria-label="Zaznacz wszystkich na tej stronie"
                        checked={list.data.items.every((e) => selected.has(e.id))}
                        indeterminate={
                          list.data.items.some((e) => selected.has(e.id)) &&
                          !list.data.items.every((e) => selected.has(e.id))
                        }
                        onChange={(ev) => {
                          const on = ev.currentTarget.checked;
                          setSelected((prev) => {
                            const next = new Set(prev);
                            list.data!.items.forEach((e) => (on ? next.add(e.id) : next.delete(e.id)));
                            return next;
                          });
                        }}
                      />
                    </label>
                  </Table.Th>
                )}
                {sortHeader("name", "Nazwisko i imię")}
                {cols.map((c) =>
                  c === "number" ? (
                    <Fragment key={c}>{sortHeader("number", "Nr", "col-nr")}</Fragment>
                  ) : c === "hire" ? (
                    <Fragment key={c}>{sortHeader("hire_date", "Zatrudniony", "col-hire")}</Fragment>
                  ) : c === "attention" ? (
                    <Table.Th key={c}>Wymaga uwagi</Table.Th>
                  ) : (
                    <Fragment key={c}>
                      <Table.Th className="col-split">{EMP_COLS.find((x) => x.key === c)!.label}</Table.Th>
                      {c === firstSplit && <Table.Th className="col-combo">Przydział</Table.Th>}
                    </Fragment>
                  ),
                )}
                {status !== "active" && <Table.Th>Status</Table.Th>}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {list.data.items.map((e) => (
                <Table.Tr
                  key={e.id}
                  style={{ cursor: "pointer" }}
                  className={selected.has(e.id) ? "row-selected" : undefined}
                  onClick={() => navigate(`/pracownicy/${e.id}`)}
                >
                  {canPrint && (
                    <Table.Td
                      onClick={(ev) => ev.stopPropagation()}
                      // Shift + kliknięcie zaznacza zakres wierszy – bez zaznaczania przy tym tekstu na stronie
                      onMouseDown={(ev) => ev.shiftKey && ev.preventDefault()}
                    >
                      <label className="ui-hit ui-hit-sq" style={{ display: "inline-flex" }}>
                        <Checkbox
                          aria-label={`Zaznacz ${e.last_name} ${e.first_name}`}
                          checked={selected.has(e.id)}
                          onChange={() => undefined}
                          onClick={(ev) => pickRow(e.id, ev.shiftKey)}
                        />
                      </label>
                    </Table.Td>
                  )}
                  <Table.Td>
                    <Group gap={12} wrap="nowrap">
                      {/* kadry i admin: większe zdjęcie, pod nazwiskiem telefon z flagą (kierownik i agencja – bez zmian) */}
                      <span style={{ width: compactRows ? 24 : staff ? 36 : 28, flex: "none" }}>
                        <EmployeePhoto employee={e} width={compactRows ? 24 : staff ? 36 : 28} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <Link
                          to={`/pracownicy/${e.id}`}
                          onClick={(ev) => ev.stopPropagation()}
                          style={{ color: "inherit", textDecoration: "none", fontWeight: 600 }}
                        >
                          {e.last_name} {e.first_name}
                        </Link>
                        <span className="col-nr-in ui-mono">{e.number_display}</span>
                        {staff &&
                          [phones.includes("pl") ? e.contact_phone : null, phones.includes("abroad") ? e.contact_phone_abroad : null]
                            .filter(Boolean)
                            .map((ph) => (
                              <span key={ph} className="ui-emp-phone ui-phone-num">
                                <PhoneFlag value={ph} />
                                {formatPhone(ph)}
                              </span>
                            ))}
                      </div>
                    </Group>
                  </Table.Td>
                  {cols.map((c) =>
                    c === "number" ? (
                      <Table.Td key={c} className="ui-mono col-nr">{e.number_display}</Table.Td>
                    ) : c === "hire" ? (
                      <Table.Td key={c} className="col-hire">{formatDate(e.hire_date)}</Table.Td>
                    ) : c === "attention" ? (
                      <Table.Td key={c} className="ui-warn ui-emp-att">
                        <AttentionCell reasons={attention.data?.[e.id] ?? []} compact={!!narrowList || compactRows} />
                      </Table.Td>
                    ) : (
                      <Fragment key={c}>
                        <Table.Td className="col-split">{(c === "agency" ? e.agency : c === "department" ? e.department : e.position)?.name ?? "—"}</Table.Td>
                        {/* węższy ekran: przydział w jednej kolumnie (z wybranych: stanowisko, wydział, agencja) */}
                        {c === firstSplit && (
                          <Table.Td className="col-combo">
                            <div>{combo(e)[0] ?? "—"}</div>
                            <Text size="xs" c="dimmed">
                              {combo(e).slice(1).join(" · ") || null}
                            </Text>
                          </Table.Td>
                        )}
                      </Fragment>
                    ),
                  )}
                  {status !== "active" && (
                    <Table.Td>
                      <EmpStatus active={e.status === "active"} />
                    </Table.Td>
                  )}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        </Paper>
      )}

      {canPrint && list.data && !mobile && (
        <SelectionBar
          count={selected.size}
          total={list.data.total}
          onSelectAll={selectAllResults}
          selectingAll={selectingAll}
          onClear={() => {
            setSelected(new Set());
            lastPicked.current = null;
          }}
        >
          <Button size="sm" leftSection={<IconPrinter size={16} />} onClick={() => setPrintOpen(true)}>
            Drukuj karty ({selected.size})
          </Button>
          {staff && (
            <Button size="sm" variant="default" leftSection={<IconFileText size={16} />} onClick={() => setDocsOpen(true)}>
              Dokument ({selected.size})
            </Button>
          )}
          {staff && (
            <Tooltip label="Najwyżej 200 osób naraz" disabled={selected.size <= 200} withArrow>
              <Button size="sm" variant="default" leftSection={<IconCertificate size={16} />} disabled={selected.size > 200} onClick={() => setTrainingOpen(true)}>
                Szkolenie ({selected.size})
              </Button>
            </Tooltip>
          )}
        </SelectionBar>
      )}

      {list.data && list.data.total > 0 && (
        <Group justify="space-between" gap="sm">
          <Text size="sm" c="dimmed">
            {list.data.total === 1 ? "1 osoba" : `${list.data.total} osób`}
            {canPrint && " · Shift + kliknięcie zaznacza zakres"}
            {canPrint && selected.size === 0 && list.data.total > 1 && (
              <>
                {" · "}
                <Anchor component="button" type="button" size="sm" onClick={selectAllResults}>
                  zaznacz wszystkich ({list.data.total})
                </Anchor>
              </>
            )}
          </Text>
          {canPrint && (
          <Group gap={8}>
            <Text size="sm" c="dimmed">
              Eksport listy z bieżącymi filtrami:
            </Text>
            <Button size="xs" variant="default" loading={exporting} onClick={() => exportXlsx(false)}>
              Excel
            </Button>
            <Button size="xs" variant="default" loading={exporting} onClick={() => exportXlsx(false, "pdf")}>
              PDF
            </Button>
            {staff && (
              <RowMenu
                label="Eksport z numerami PESEL"
                items={[
                  { label: "Excel z numerami PESEL", onClick: () => exportXlsx(true) },
                  { label: "PDF z numerami PESEL", onClick: () => exportXlsx(true, "pdf") },
                ]}
              />
            )}
          </Group>
          )}
        </Group>
      )}

      {list.data && list.data.total > PAGE_SIZE && (
        <Pagination
          total={Math.ceil(list.data.total / PAGE_SIZE)}
          value={page}
          onChange={(p) => update({ page: p === 1 ? null : String(p) }, false)}
        />
      )}

      <Suspense fallback={null}>
        {canPrint && printOpen && <PrintCardsModal ids={[...selected]} opened={printOpen} onClose={() => setPrintOpen(false)} />}
        {trainingOpen && (
          <TrainingModal employeeIds={[...selected]} editing={null} opened={trainingOpen} onClose={() => setTrainingOpen(false)} />
        )}
        {docsOpen && <BatchDocumentsModal ids={[...selected]} opened={docsOpen} onClose={() => setDocsOpen(false)} />}
      </Suspense>
    </Stack>
  );
}

function AttentionCell({ reasons, compact }: { reasons: string[]; compact: boolean }) {
  const full = reasons.join(", ");
  // „brak zdjęcia, PESEL, obywatelstwa” liczy się jako kilka powodów
  const parts = reasons.flatMap((r) => (r.startsWith("brak ") ? r.slice(5).split(", ").map((x, i) => (i === 0 ? `brak ${x}` : `brak ${x}`)) : [r]));
  if (!compact || parts.length <= 1) return <>{full}</>;
  const n = parts.length;
  const more = n - 1;
  return (
    <Tooltip label={full} multiline w={280} withArrow>
      <span className="ui-att-short" style={{ cursor: "help" }} tabIndex={0}>
        {parts[0]} · {more === 1 ? "+1 powód" : more < 5 ? `+${more} powody` : `+${more} powodów`}
      </span>
    </Tooltip>
  );
}

function EmpStatus({ active }: { active: boolean }) {
  return <Status tone={active ? "ok" : "neutral"}>{active ? "aktywny" : "archiwum"}</Status>;
}

/** Szkielet listy na telefonie – te same wiersze w ramce co gotowa lista (zdjęcie 48, nazwisko, przydział, telefon, numer). */
function EmployeeRowsSkeleton({ staff }: { staff: boolean }) {
  const w = 48;
  return (
    <div className="ui-group" aria-busy="true" aria-label="Ładowanie listy pracowników">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={`r${i}`} className="ui-row" style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Skeleton width={w} height={Math.round((w * 4) / 3)} radius={6} style={{ flex: "none" }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <Skeleton height={16} width={`${70 - (i % 3) * 12}%`} mb={8} />
            <Skeleton height={12} width="55%" />
            {staff && <Skeleton height={12} width="40%" mt={8} />}
          </div>
          <Skeleton height={12} width={48} style={{ flex: "none" }} />
        </div>
      ))}
    </div>
  );
}

/** Szkielet tabeli na komputerze – ramka, wiersz nagłówka i wiersze o wysokości gotowych (zdjęcie 36 dla kadr, 28 dla pozostałych). */
function EmployeeTableSkeleton({ staff, cols, compact }: { staff: boolean; cols: EmpCol[]; compact?: boolean }) {
  // tyle kolumn, ile w gotowej tabeli (nazwisko + wybrane); szerokości przybliżone
  const px: Record<EmpCol, number> = { number: 48, agency: 60, department: 60, position: 80, hire: 70, attention: 90 };
  const w = compact ? 24 : staff ? 36 : 28;
  return (
    <Paper withBorder radius="md" style={{ overflow: "hidden" }} aria-busy="true" aria-label="Ładowanie listy pracowników">
      <Table verticalSpacing={8} className="ui-emp-table">
        <Table.Thead>
          <Table.Tr>
            {[30, ...cols.map((c) => px[c] / 6)].map((p, i) => (
              <Table.Th key={`h${i}`}>
                <Skeleton height={12} width={`${p * 3}%`} />
              </Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {Array.from({ length: 8 }, (_, i) => (
            <Table.Tr key={`r${i}`}>
              <Table.Td>
                <Group gap={12} wrap="nowrap">
                  <Skeleton width={w} height={Math.round((w * 4) / 3)} radius={6} style={{ flex: "none" }} />
                  <div style={{ flex: 1 }}>
                    <Skeleton height={14} width={`${75 - (i % 3) * 12}%`} />
                    {staff && !compact && <Skeleton height={10} width="45%" mt={6} />}
                  </div>
                </Group>
              </Table.Td>
              {cols.map((c, j) => (
                <Table.Td key={`c${j}`}>
                  <Skeleton height={12} width={px[c]} />
                </Table.Td>
              ))}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Paper>
  );
}
