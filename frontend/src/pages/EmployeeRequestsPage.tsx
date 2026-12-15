import { useState, type FormEvent } from "react";
import { DemoFillPrompt } from "../components/Demo";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Anchor, Button, Checkbox, Group, Modal, SegmentedControl, SimpleGrid, Stack, Table, Text, Textarea, TextInput, Paper, VisuallyHidden } from "@mantine/core";
import { Select } from "../components/AptSelect";
import { notifications } from "@mantine/notifications";
import { IconPlus } from "@tabler/icons-react";

import { useAuth } from "../auth";
import { ApiError, api, errorText, formatDate, formatDateTime, type EmployeeRequest } from "../api";
import { badgeTone, CompactEmpty, ListRow, PageHead, Segments, StatusBadge, SwipePager, FormDialog, PageTitle } from "../components/Mobile";
import { options, useCountries, useDepartments, usePositions } from "../dictionaries";
import { ErrorState, EmptyState, Loading } from "../components/States";
import { DateField } from "../components/DateField";
import { useIsPhone } from "../lib/device";

const STATUS: Record<EmployeeRequest["status"], { label: string; color: string }> = {
  pending: { label: "Czeka na kadry", color: "orange" },
  approved: { label: "Zatwierdzone", color: "teal" },
  rejected: { label: "Odrzucone", color: "red" },
};

interface FormValues {
  first_name: string;
  last_name: string;
  pesel: string;
  country_id: string | null;
  department_id: string | null;
  position_id: string | null;
  hire_date: string;
  notes: string;
}
const EMPTY: FormValues = {
  first_name: "",
  last_name: "",
  pesel: "",
  country_id: null,
  department_id: null,
  position_id: null,
  hire_date: "",
  notes: "",
};

function PersonFields({ v, set, notes = true }: { v: FormValues; set: (v: FormValues) => void; notes?: boolean }) {
  const countries = useCountries();
  const departments = useDepartments();
  const positions = usePositions();
  const num = (x: string | null) => (x ? Number(x) : null);
  return (
    <Stack gap="sm">
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <TextInput label="Imię" required value={v.first_name} onChange={(e) => set({ ...v, first_name: e.currentTarget.value })} />
        <TextInput label="Nazwisko" required value={v.last_name} onChange={(e) => set({ ...v, last_name: e.currentTarget.value })} />
        <TextInput
          label="PESEL"
          inputMode="numeric"
          maxLength={11}
          value={v.pesel}
          onChange={(e) => set({ ...v, pesel: e.currentTarget.value.replace(/\D/g, "") })}
          styles={{ input: { fontFamily: "var(--mantine-font-family-monospace)", letterSpacing: 1 } }}
        />
        <Select label="Obywatelstwo" searchable clearable data={options(countries.data, num(v.country_id))} value={v.country_id} onChange={(x) => set({ ...v, country_id: x })} />
        <Select
          label="Wydział"
          searchable
          clearable
          data={options(departments.data, num(v.department_id))}
          value={v.department_id}
          onChange={(x) => set({ ...v, department_id: x, position_id: null })}
        />
        <Select
          label="Stanowisko"
          searchable
          clearable
          data={options(positions.data, num(v.position_id), (p) => !p.department_id || !v.department_id || p.department_id === num(v.department_id))}
          value={v.position_id}
          onChange={(x) => set({ ...v, position_id: x })}
        />
        <DateField label="Data rozpoczęcia pracy"  value={v.hire_date} onChange={(e) => set({ ...v, hire_date: e.currentTarget.value })} />
      </SimpleGrid>
      {notes && (
        <Textarea label="Uwagi dla kadr" autosize minRows={2} maxLength={1000} value={v.notes} onChange={(e) => set({ ...v, notes: e.currentTarget.value })} />
      )}
    </Stack>
  );
}

function body(v: FormValues) {
  return {
    first_name: v.first_name,
    last_name: v.last_name,
    pesel: v.pesel || null,
    country_id: v.country_id ? Number(v.country_id) : null,
    department_id: v.department_id ? Number(v.department_id) : null,
    position_id: v.position_id ? Number(v.position_id) : null,
    hire_date: v.hire_date || null,
    notes: v.notes || null,
  };
}

function NewRequest({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState<FormValues>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () => api<EmployeeRequest>("/employee-requests", { method: "POST", body: body(v) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["employee-requests"] });
      notifications.show({ color: "green", message: "Zgłoszenie wysłane do kadr." });
      setV(EMPTY);
      onClose();
    },
    onError: (e) => setError(errorText(e)),
  });
  return (
    <Modal opened={opened} onClose={onClose} title="Zgłoś nową osobę" size="lg">
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setError(null);
          create.mutate();
        }}
      >
        <Stack>
          {error && <Alert color="red">{error}</Alert>}
          <DemoFillPrompt
            onFill={async () => {
              const p = await api<{ first_name: string; last_name: string; pesel: string | null; country_id: number | null; department_id: number | null; position_id: number | null; hire_date: string }>("/demo/fake-employee");
              const id = (x: number | null) => (x == null ? null : String(x));
              setV({ ...EMPTY, first_name: p.first_name, last_name: p.last_name, pesel: p.pesel ?? "", country_id: id(p.country_id), department_id: id(p.department_id), position_id: id(p.position_id), hire_date: p.hire_date });
            }}
          />
          <PersonFields v={v} set={setV} />
          <Text size="xs" c="dimmed">
            Kadry sprawdzą dane i dodadzą osobę do kartoteki. Po zatwierdzeniu zobaczysz ją na liście pracowników i możesz wtedy wgrać
            zdjęcie oraz badania lekarskie.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Anuluj
            </Button>
            <Button type="submit" loading={create.isPending} disabled={!v.first_name.trim() || !v.last_name.trim()}>
              Wyślij zgłoszenie
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

function Decide({ r, onClose }: { r: EmployeeRequest; onClose: () => void }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<"approve" | "reject">("approve");
  const [v, setV] = useState<FormValues>({
    first_name: r.first_name,
    last_name: r.last_name,
    pesel: r.pesel ?? "",
    country_id: r.country_id ? String(r.country_id) : null,
    department_id: r.department_id ? String(r.department_id) : null,
    position_id: r.position_id ? String(r.position_id) : null,
    hire_date: r.hire_date ?? "",
    notes: r.notes ?? "",
  });
  const [reason, setReason] = useState("");
  const [duplicate, setDuplicate] = useState<{ number: string; name: string; id: number } | null>(null);
  const [confirmDup, setConfirmDup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = () => {
    qc.invalidateQueries({ queryKey: ["employee-requests"] });
    qc.invalidateQueries({ queryKey: ["employees"] });
    onClose();
  };
  const approve = useMutation({
    mutationFn: () => {
      const b = body(v);
      return api<EmployeeRequest>(`/employee-requests/${r.id}/approve`, {
        method: "POST",
        body: {
          first_name: b.first_name,
          last_name: b.last_name,
          pesel: b.pesel,
          country_id: b.country_id,
          department_id: b.department_id,
          position_id: b.position_id,
          hire_date: b.hire_date,
          confirm_duplicate: confirmDup,
        },
      });
    },
    onSuccess: () => {
      notifications.show({ color: "green", message: "Zatwierdzono – osoba dodana do kartoteki." });
      done();
    },
    onError: (e) => {
      if (e instanceof ApiError && (e.code === "possible_duplicate" || e.code === "pesel_duplicate")) {
        setDuplicate(e.data?.employee as { number: string; name: string; id: number });
      }
      setError(errorText(e));
    },
  });
  const reject = useMutation({
    mutationFn: () => api(`/employee-requests/${r.id}/reject`, { method: "POST", body: { reason: reason.trim() } }),
    onSuccess: () => {
      notifications.show({ color: "green", message: "Zgłoszenie odrzucone." });
      done();
    },
    onError: (e) => setError(errorText(e)),
  });
  return (
    <FormDialog
      opened
      onClose={onClose}
      title={`Zgłoszenie: ${r.last_name} ${r.first_name}`}
      subtitle={r.agency.name}
      size="lg"
      primary={
        mode === "approve"
          ? { label: "Zatwierdź i dodaj do kartoteki", loading: approve.isPending, onClick: () => approve.mutate() }
          : { label: "Odrzuć zgłoszenie", color: "red", loading: reject.isPending, disabled: reason.trim().length < 3, onClick: () => reject.mutate() }
      }
    >
      <Stack>
        <SegmentedControl
          value={mode}
          onChange={(x) => setMode(x as "approve" | "reject")}
          data={[
            { value: "approve", label: "Zatwierdź" },
            { value: "reject", label: "Odrzuć" },
          ]}
        />
        {error && <Alert color="red">{error}</Alert>}
        {mode === "approve" ? (
          <>
            <Text size="sm" c="dimmed">
              Sprawdź i w razie potrzeby popraw dane. Po zatwierdzeniu osoba trafi do kartoteki w APT „{r.agency.name}”.
            </Text>
            <PersonFields v={v} set={setV} notes={false} />
            {r.notes && (
              <Alert color="gray" variant="light" title="Uwagi agencji">
                {r.notes}
              </Alert>
            )}
            {duplicate && (
              <Alert color="orange">
                <Stack gap={8}>
                  <Text size="sm">
                    W kartotece jest już podobna osoba:{" "}
                    <Anchor component={Link} to={`/pracownicy/${duplicate.id}`} target="_blank" size="sm">
                      {duplicate.name} ({duplicate.number})
                    </Anchor>
                  </Text>
                  <Checkbox label="To inna osoba – dodaj mimo to" checked={confirmDup} onChange={(e) => setConfirmDup(e.currentTarget.checked)} />
                </Stack>
              </Alert>
            )}
          </>
        ) : (
          <>
            <Textarea
              label="Powód odrzucenia"
              description="Agencja zobaczy ten powód przy swoim zgłoszeniu."
              autosize
              minRows={2}
              value={reason}
              onChange={(e) => setReason(e.currentTarget.value)}
            />
          </>
        )}
      </Stack>
    </FormDialog>
  );
}

export function EmployeeRequestsPage() {
  const { hasRole } = useAuth();
  const isAgency = hasRole("agency");
  const q = useQuery({ queryKey: ["employee-requests"], queryFn: () => api<EmployeeRequest[]>("/employee-requests") });
  const mobile = useIsPhone();
  const [newOpen, setNewOpen] = useState(false);
  const [deciding, setDeciding] = useState<EmployeeRequest | null>(null);
  const [show, setShow] = useState<"pending" | "all">("pending");
  const rows = (q.data ?? []).filter((r) => show === "all" || r.status === "pending");
  const pending = (q.data ?? []).filter((r) => r.status === "pending").length;

  return (
    <Stack>
      {mobile ? (
        <>
          <PageHead
            title="Zgłoszenia"
            subtitle={isAgency ? "Nowe osoby do kartoteki" : "Od agencji pracy"}
            action={isAgency ? { label: "Zgłoś osobę", icon: <IconPlus size={22} />, onClick: () => setNewOpen(true) } : undefined}
          />
          <Segments value={show} onChange={(x) => setShow(x as "pending" | "all")} items={[{ value: "pending", label: `Oczekujące · ${pending}` }, { value: "all", label: "Wszystkie" }]} />
        </>
      ) : (
        <PageTitle
          title="Zgłoszenia nowych osób"
          description={
            <>
              {isAgency
                ? "Zgłoś osobę, która ma zacząć pracę – kadry sprawdzą dane i dodadzą ją do kartoteki."
                : "Osoby zgłoszone przez agencje pracy. Zatwierdzenie dodaje osobę do kartoteki (te same kontrole co przy ręcznym dodaniu)."}
            </>
          }
          actions={
            <>
              <Group gap="sm">
                <SegmentedControl
                  size="xs"
                  value={show}
                  onChange={(x) => setShow(x as "pending" | "all")}
                  data={[
                    { value: "pending", label: `Oczekujące · ${pending}` },
                    { value: "all", label: "Wszystkie" },
                  ]}
                />
                {isAgency && (
                  <Button onClick={() => setNewOpen(true)}>
                    Zgłoś osobę
                  </Button>
                )}
              </Group>
            </>
          }
        />
      )}
      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {!mobile && q.data && rows.length === 0 && <EmptyState compact title={show === "pending" ? "Brak oczekujących zgłoszeń" : "Brak zgłoszeń"} text={isAgency ? "Zgłoś osobę przyciskiem „+”, a kadry ją sprawdzą." : "Gdy agencja zgłosi nową osobę, pojawi się tutaj do rozpatrzenia."} />}
      {/* telefon: obie zakładki wczytane od razu – sąsiednia lista jedzie za palcem */}
      {mobile && q.data && (
        <SwipePager index={show === "pending" ? 0 : 1} onIndex={(i) => setShow(i === 0 ? "pending" : "all")}>
          {(["pending", "all"] as const).map((tab) => {
            const list = (q.data ?? []).filter((r) => tab === "all" || r.status === "pending");
            return list.length === 0 ? (
              <CompactEmpty
                key={tab}
                title={tab === "pending" ? "Brak oczekujących zgłoszeń" : "Brak zgłoszeń"}
                text={isAgency ? "Zgłoś osobę przyciskiem „+”, a kadry ją sprawdzą." : "Gdy agencja zgłosi nową osobę, pojawi się tutaj do rozpatrzenia."}
              />
            ) : (
              <div key={tab} className="ui-group">
                {list.map((r) => (
                  <ListRow
                    key={r.id}
                    title={`${r.last_name} ${r.first_name}`}
                    description={`${isAgency ? "" : `${r.agency.name} · `}start ${formatDate(r.hire_date)}`}
                    trailing={<StatusBadge tone={r.status === "pending" ? "wait" : r.status === "rejected" ? "error" : "ok"}>{STATUS[r.status].label}</StatusBadge>}
                    onClick={!isAgency && r.status === "pending" ? () => setDeciding(r) : undefined}
                    to={r.employee_id ? `/pracownicy/${r.employee_id}` : undefined}
                  />
                ))}
              </div>
            );
          })}
        </SwipePager>
      )}
      {!mobile && rows.length > 0 && (
        <Paper withBorder radius="md" style={{ overflow: "hidden" }}>
          <Table.ScrollContainer minWidth={720}>
            <Table highlightOnHover verticalSpacing={8} className="ui-emp-table">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Osoba</Table.Th>
                  {!isAgency && <Table.Th>APT</Table.Th>}
                  <Table.Th>Start pracy</Table.Th>
                  <Table.Th>Zgłoszono</Table.Th>
                  <Table.Th>Status</Table.Th>
                  <Table.Th><VisuallyHidden>Akcje</VisuallyHidden></Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map((r) => (
                  <Table.Tr key={r.id}>
                    <Table.Td>
                      <Text size="sm" fw={500}>
                        {r.employee_id ? (
                          <Anchor component={Link} to={`/pracownicy/${r.employee_id}`} size="sm">
                            {r.last_name} {r.first_name}
                          </Anchor>
                        ) : (
                          `${r.last_name} ${r.first_name}`
                        )}
                      </Text>
                      {r.pesel && (
                        <Text size="xs" c="dimmed" ff="monospace">
                          {r.pesel}
                        </Text>
                      )}
                    </Table.Td>
                    {!isAgency && <Table.Td>{r.agency.name}</Table.Td>}
                    <Table.Td>{formatDate(r.hire_date)}</Table.Td>
                    <Table.Td>
                      <Text size="sm">{formatDateTime(r.created_at)}</Text>
                      <Text size="xs" c="dimmed">
                        {r.created_by_name}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <StatusBadge tone={badgeTone(STATUS[r.status].color)}>
                        {STATUS[r.status].label}
                      </StatusBadge>
                      {r.status === "rejected" && r.reject_reason && (
                        <Text size="xs" c="dimmed" mt={4}>
                          {r.reject_reason}
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td ta="right">
                      {!isAgency && r.status === "pending" && (
                        <Button size="compact-sm" variant="light" onClick={() => setDeciding(r)}>
                          Rozpatrz
                        </Button>
                      )}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Paper>
      )}
      {isAgency && <NewRequest opened={newOpen} onClose={() => setNewOpen(false)} />}
      {deciding && <Decide r={deciding} onClose={() => setDeciding(null)} />}
    </Stack>
  );
}
