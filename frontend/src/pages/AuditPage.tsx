import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Alert,
  Group,
  Pagination,
  Stack,
  Table,
  Text,
  TextInput,
  Paper,
} from "@mantine/core";
import { Select } from "../components/AptSelect";
import { useDebouncedValue } from "@mantine/hooks";
import { IconAdjustmentsHorizontal, IconSearch } from "@tabler/icons-react";
import {
  Chips,
  CompactEmpty,
  FilterSheet,
  ListRow,
  Pager,
  PageHead,
  PageTitle,
} from "../components/Mobile";
import { ErrorState } from "../components/States";

import {
  ACTION_LABELS,
  api,
  ApiError,
  formatDate,
  formatDateTime,
  type AuditEntry,
  type Page,
} from "../api";
import { Loading } from "../components/States";
import { DateField } from "../components/DateField";
import { useIsPhone } from "../lib/device";

const PAGE_SIZE = 50;

const ENTITY: Record<string, string> = {
  employee: "pracownik",
  user: "konto",
  training_type: "szkolenie",
  template: "szablon",
  service_notice: "komunikat techniczny",
  broadcast: "komunikat",
  report: "raport",
  position: "stanowisko",
  import: "import",
  employee_request: "zgłoszenie",
  country: "kraj",
  checklist: "checklista",
  agency: "APT",
  site_info: "dane firmy",
  document: "dokument",
  card: "karta",
};

const KEY: Record<string, string> = {
  number: "nr",
  name: "nazwa",
  kind: "rodzaj",
  thread: "rozmowa",
  format: "format",
  template: "szablon",
  source: "źródło",
  reason: "powód",
  method: "sposób",
  count: "liczba",
  sent: "wysłano",
  agency: "APT",
  username: "login",
  role: "rola",
  list: "lista",
  document: "dokument",
  target: "do",
  shared: "wspólna",
  report: "raport",
  lang: "język",
  files: "pliki",
  fields: "pola",
  chars: "znaki",
  subject: "temat",
  status: "stan",
  size: "rozmiar",
  version: "wersja",
  timezone: "strefa",
  unread: "nieprzeczytane",
  via: "przez",
};

const VALUE: Record<string, string> = {
  link: "link",
  email: "e-mail",
  sms: "SMS",
  qr: "kod QR",
};

/** Szczegóły wpisu po polsku: znane klucze ze słownika, wartości tak / nie, daty jak w aplikacji, reszta bez zmian. */
const CALL: Record<string, string> = {
  completed: "odebrana",
  missed: "nieodebrana",
  declined: "odrzucona",
};

function detailText(k: string, v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (k === "days") return `${String(v)} dni`;
  if (k === "seconds") return `${String(v)} s`;
  if (k === "staff_user_id") return null;
  if (k === "status" && CALL[String(v)]) return CALL[String(v)];
  if (k === "notified") return v ? "z powiadomieniem" : "bez powiadomienia";
  if (k === "channel") return VALUE[String(v)] ?? String(v);
  if (k === "valid_until" || k === "termination_date")
    return `${k === "valid_until" ? "ważny do" : "zwolnienie"} ${formatDate(String(v))}`;
  const val =
    typeof v === "boolean"
      ? v
        ? "tak"
        : "nie"
      : typeof v === "object"
        ? JSON.stringify(v)
        : String(v);
  return KEY[k] ? `${KEY[k]} ${val}` : `${k}: ${val}`;
}

function entityText(e: AuditEntry): string | null {
  if (!e.entity_type) return null;
  return `${ENTITY[e.entity_type] ?? e.entity_type} nr ${e.entity_id}`;
}

function describe(e: AuditEntry): string {
  const d = e.details ?? {};
  switch (e.action) {
    case "user_created":
    case "user_deleted":
      return `login: ${String(d.username ?? "")}, rola: ${String(d.role ?? "")}`;
    case "login_failed":
      if (d.reason === "unknown") return "nieznany login";
      if (d.reason === "inactive") return "konto wyłączone";
      return d.locked
        ? "błędne hasło – konto zablokowane"
        : d.failed_count
          ? `błędne hasło (${String(d.failed_count)})`
          : "błędne hasło";
    case "login":
      return d.mfa === "recovery"
        ? "z kodem zapasowym 2FA"
        : d.mfa
          ? "z kodem 2FA"
          : "";
    case "logout":
      return d.reason === "idle" ? "po 30 min bezczynności" : "";
    case "session_expired":
      return d.reason === "idle"
        ? "bezczynność"
        : "upłynął maksymalny czas sesji (12 h)";
    case "mfa_failed":
      return d.locked
        ? "błędny kod – konto zablokowane"
        : d.failed_count
          ? `błędny kod (${String(d.failed_count)})`
          : "błędny kod";
    default:
      return e.details
        ? Object.entries(e.details)
            .map(([k, v]) => detailText(k, v))
            .filter(Boolean)
            .join(" · ")
        : "";
  }
}

export function AuditPage() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [debouncedUsername] = useDebouncedValue(username, 300);

  const params = new URLSearchParams({
    limit: String(PAGE_SIZE),
    offset: String((page - 1) * PAGE_SIZE),
  });
  if (action) params.set("action", action);
  if (debouncedUsername.trim())
    params.set("username", debouncedUsername.trim());
  if (dateFrom)
    params.set("date_from", new Date(`${dateFrom}T00:00:00`).toISOString());
  if (dateTo) {
    const end = new Date(`${dateTo}T00:00:00`);
    end.setDate(end.getDate() + 1);
    params.set("date_to", end.toISOString());
  }

  const actions = useQuery({
    queryKey: ["audit-actions"],
    queryFn: () => api<string[]>("/audit/actions"),
  });
  const log = useQuery({
    queryKey: ["audit", params.toString()],
    queryFn: () => api<Page<AuditEntry>>(`/audit?${params.toString()}`),
    placeholderData: keepPreviousData,
  });

  const resetPage =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setPage(1);
    };

  const mobile = useIsPhone();
  const [sheet, setSheet] = useState(false);
  if (mobile) {
    const nFilters = (action ? 1 : 0) + (dateFrom ? 1 : 0) + (dateTo ? 1 : 0);
    const total = log.data?.total;
    const range =
      dateFrom || dateTo
        ? `${dateFrom ? dateFrom.split("-").reverse().join(".") : "…"} – ${dateTo ? dateTo.split("-").reverse().join(".") : "…"}`
        : null;
    return (
      <Stack gap={16}>
        <PageHead
          title="Dziennik zdarzeń"
          subtitle={total !== undefined ? `Znaleziono ${total}` : undefined}
        />
        <TextInput
          aria-label="Szukaj po loginie"
          placeholder="Login użytkownika"
          leftSection={<IconSearch size={18} aria-hidden />}
          size="md"
          value={username}
          onChange={(e) => {
            setUsername(e.currentTarget.value);
            setPage(1);
          }}
        />
        <Chips
          items={[
            {
              label: nFilters ? `Filtry · ${nFilters}` : "Filtry",
              icon: (
                <IconAdjustmentsHorizontal size={16} stroke={2.2} aria-hidden />
              ),
              active: nFilters > 0,
              onClick: () => setSheet(true),
            },
            ...(action
              ? [
                  {
                    label: ACTION_LABELS[action] ?? action,
                    active: true,
                    onClick: () => setSheet(true),
                  },
                ]
              : []),
            ...(range
              ? [{ label: range, active: true, onClick: () => setSheet(true) }]
              : []),
          ]}
        />
        {log.isLoading && <Loading />}
        {log.error && (
          <ErrorState error={log.error} onRetry={() => log.refetch()} />
        )}
        {log.data &&
          (log.data.items.length === 0 ? (
            <CompactEmpty
              title="Brak zdarzeń"
              text="Zmień filtry albo wyczyść wyszukiwanie."
            />
          ) : (
            <div className="ui-group">
              {log.data.items.map((e) => {
                const extra = describe(e);
                return (
                  <ListRow
                    key={e.id}
                    title={ACTION_LABELS[e.action] ?? e.action}
                    description={[
                      formatDateTime(e.ts),
                      e.username ?? "—",
                      entityText(e),
                      extra || null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  />
                );
              })}
            </div>
          ))}
        {log.data && (
          <Pager
            page={page}
            pages={Math.ceil(log.data.total / PAGE_SIZE)}
            onPage={setPage}
          />
        )}
        <FilterSheet
          opened={sheet}
          onClose={() => setSheet(false)}
          onClear={() => {
            setAction(null);
            setDateFrom("");
            setDateTo("");
            setPage(1);
          }}
          showLabel={
            total === undefined
              ? "Pokaż"
              : total === 0
                ? "Brak wyników"
                : `Pokaż ${total}`
          }
        >
          <Select
            label="Zdarzenie"
            placeholder="Wszystkie"
            clearable
            data={(actions.data ?? []).map((a) => ({
              value: a,
              label: ACTION_LABELS[a] ?? a,
            }))}
            value={action}
            onChange={resetPage(setAction)}
          />
          <DateField
            label="Od"
            value={dateFrom}
            onChange={(e) => resetPage(setDateFrom)(e.currentTarget.value)}
          />
          <DateField
            label="Do"
            value={dateTo}
            onChange={(e) => resetPage(setDateTo)(e.currentTarget.value)}
          />
        </FilterSheet>
      </Stack>
    );
  }

  return (
    <Stack>
      <PageTitle
        title="Dziennik zdarzeń"
        meta={log.data ? `Znaleziono ${log.data.total}` : undefined}
      />
      <Group align="flex-end">
        <Select
          label="Zdarzenie"
          placeholder="Wszystkie"
          clearable
          w={260}
          data={(actions.data ?? []).map((a) => ({
            value: a,
            label: ACTION_LABELS[a] ?? a,
          }))}
          value={action}
          onChange={resetPage(setAction)}
        />
        <TextInput
          label="Użytkownik"
          placeholder="Login"
          value={username}
          onChange={(e) => {
            setUsername(e.currentTarget.value);
            setPage(1);
          }}
        />
        <DateField
          label="Od"
          value={dateFrom}
          onChange={(e) => resetPage(setDateFrom)(e.currentTarget.value)}
        />
        <DateField
          label="Do"
          value={dateTo}
          onChange={(e) => resetPage(setDateTo)(e.currentTarget.value)}
        />
      </Group>

      {log.isLoading && <Loading />}
      {log.error && (
        <Alert color="red">
          {log.error instanceof ApiError ? log.error.message : "Błąd"}
        </Alert>
      )}

      {log.data && (
        <>
          <Paper withBorder radius="md" style={{ overflow: "hidden" }}>
            <Table.ScrollContainer minWidth={800}>
              <Table
                highlightOnHover
                verticalSpacing={8}
                className="ui-emp-table"
              >
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Czas</Table.Th>
                    <Table.Th>Użytkownik</Table.Th>
                    <Table.Th>Zdarzenie</Table.Th>
                    <Table.Th>Obiekt</Table.Th>
                    <Table.Th>Szczegóły</Table.Th>
                    <Table.Th>IP</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {log.data.items.map((e) => (
                    <Table.Tr key={e.id}>
                      <Table.Td style={{ whiteSpace: "nowrap" }}>
                        {formatDateTime(e.ts)}
                      </Table.Td>
                      <Table.Td>{e.username ?? "—"}</Table.Td>
                      <Table.Td>{ACTION_LABELS[e.action] ?? e.action}</Table.Td>
                      <Table.Td>{entityText(e) ?? "—"}</Table.Td>
                      <Table.Td maw={360}>
                        <Text size="xs" lineClamp={2}>
                          {describe(e)}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        {e.ip ? (
                          <Text component="span" ff="monospace" size="sm">
                            {e.ip}
                          </Text>
                        ) : (
                          "—"
                        )}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </Paper>
          {log.data.total > PAGE_SIZE && (
            <Pagination
              total={Math.ceil(log.data.total / PAGE_SIZE)}
              value={page}
              onChange={setPage}
            />
          )}
        </>
      )}
    </Stack>
  );
}
