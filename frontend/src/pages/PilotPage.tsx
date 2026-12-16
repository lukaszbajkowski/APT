/** Ekran „Pilot” (administrator): mierniki z planu pilotu dla jednej agencji i wydziału (docs/08-pilot.md). */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Anchor, Group, Paper, Select, Skeleton, Stack, Table, Text, Title } from "@mantine/core";
import { Link } from "react-router-dom";

import { api, type DictionaryItem } from "../api";
import { useAuth } from "../auth";
import { DateField } from "../components/DateField";
import { CompactEmpty, ListRow, PageHead, PageTitle, StatusBadge } from "../components/Mobile";
import { ErrorState } from "../components/States";
import { useIsPhone } from "../lib/device";

type Metric = { key: string; name: string; source: string; url: string; state: string; value: string; goal: string; grade: "ok" | "warn" | "bad" | "none" };
type Pilot = { configured: boolean; day: number | null; days: number; people: number; metrics: Metric[]; weeks: { label: string; text: string }[] };

const GRADE: Record<Metric["grade"], { tone: "ok" | "warn" | "error" | "neutral"; label: string }> = {
  ok: { tone: "ok", label: "Osiągnięty" },
  warn: { tone: "warn", label: "Poniżej celu" },
  bad: { tone: "error", label: "Do poprawy" },
  none: { tone: "neutral", label: "Brak danych" },
};

export function PilotPage() {
  const phone = useIsPhone();
  const { me, setMe } = useAuth();
  const qc = useQueryClient();
  const cfg = me?.prefs?.pilot;
  const q = useQuery({ queryKey: ["pilot", cfg], queryFn: () => api<Pilot>("/pilot") });
  const agencies = useQuery({ queryKey: ["agencies"], queryFn: () => api<DictionaryItem[]>("/agencies") });
  const departments = useQuery({ queryKey: ["departments"], queryFn: () => api<DictionaryItem[]>("/departments") });

  const save = (next: { agency_id?: number; department_id?: number | null; start?: string }) => {
    if (!me) return;
    const merged = { ...cfg, ...next };
    if (!merged.agency_id || !merged.start) {
      setMe({ ...me, prefs: { ...me.prefs, pilot: merged as never } });
      return;
    }
    const body = { agency_id: merged.agency_id, department_id: merged.department_id ?? null, start: merged.start };
    setMe({ ...me, prefs: { ...me.prefs, pilot: body } });
    void api("/auth/prefs", { method: "PATCH", body: { pilot: body } })
      .then(() => qc.invalidateQueries({ queryKey: ["pilot"] }))
      .catch(() => undefined);
  };

  const ok = q.data?.metrics.filter((m) => m.grade === "ok").length ?? 0;
  const meta = q.data?.configured ? `Dzień ${Math.min(q.data.day ?? 0, q.data.days)} z ${q.data.days} · ${ok} z ${q.data.metrics.length} mierników osiągniętych · ${q.data.people} osób` : undefined;
  const pickers = (
    <>
      <Select
        aria-label="Agencja pilotu"
        placeholder="Agencja"
        searchable
        value={cfg?.agency_id ? String(cfg.agency_id) : null}
        data={(agencies.data ?? []).filter((a) => a.is_active).map((a) => ({ value: String(a.id), label: a.name }))}
        onChange={(v) => v && save({ agency_id: Number(v) })}
      />
      <Select
        aria-label="Wydział pilotu"
        placeholder="Wszystkie wydziały"
        clearable
        value={cfg?.department_id ? String(cfg.department_id) : null}
        data={(departments.data ?? []).filter((d) => d.is_active).map((d) => ({ value: String(d.id), label: d.name }))}
        onChange={(v) => save({ department_id: v ? Number(v) : null })}
      />
      <DateField aria-label="Start pilotu" placeholder="Start" value={cfg?.start ?? ""} onChange={(e) => e.currentTarget.value && save({ start: e.currentTarget.value })} />
    </>
  );
  const desc = "Mierniki z planu pilotu dla wybranej agencji i wydziału, liczone na bieżąco. Wiersz otwiera ekran, z którego pochodzi liczba.";

  const body = q.isLoading ? (
    phone ? (
      <div className="ui-group" aria-busy="true" aria-label="Ładowanie">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="ui-row" style={{ padding: "var(--s-3) var(--s-4)" }}>
            <Skeleton height={14} width="60%" />
            <Skeleton height={12} width="40%" mt={6} />
          </div>
        ))}
      </div>
    ) : (
      <Paper withBorder radius="md" aria-busy="true" aria-label="Ładowanie" style={{ overflow: "hidden" }}>
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <Group key={i} p="sm" gap="md" style={{ borderBottom: "1px solid var(--apt-line)" }}>
            <Skeleton height={14} width="25%" />
            <Skeleton height={14} width="25%" />
            <Skeleton height={14} width={60} ml="auto" />
            <Skeleton height={18} width={100} radius="xl" />
          </Group>
        ))}
      </Paper>
    )
  ) : q.error ? (
    <ErrorState error={q.error} onRetry={() => q.refetch()} />
  ) : !q.data?.configured ? (
    <CompactEmpty title="Wybierz agencję i datę startu" text="Mierniki pojawią się po wybraniu agencji pilotu i dnia, w którym się zaczął." />
  ) : phone ? (
    <div className="ui-group">
      {q.data.metrics.map((m) => (
        <ListRow
          key={m.key}
          to={m.url}
          title={m.name}
          description={
            <>
              {m.state} · Cel {m.goal}
              <br />
              <StatusBadge tone={GRADE[m.grade].tone}>
                {m.value} · {GRADE[m.grade].label}
              </StatusBadge>
            </>
          }
        />
      ))}
    </div>
  ) : (
    <Paper withBorder radius="md" style={{ overflow: "hidden" }}>
      <Table.ScrollContainer minWidth={760} type="native">
      <Table highlightOnHover verticalSpacing={8} className="ui-emp-table">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Miernik</Table.Th>
            <Table.Th>Stan</Table.Th>
            <Table.Th ta="right">Wynik</Table.Th>
            <Table.Th>Cel</Table.Th>
            <Table.Th>Ocena</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {q.data.metrics.map((m) => (
            <Table.Tr key={m.key}>
              <Table.Td>
                <Anchor component={Link} to={m.url} fw={600}>
                  {m.name}
                </Anchor>
                <Text size="xs" c="dimmed">
                  {m.source}
                </Text>
              </Table.Td>
              <Table.Td>{m.state}</Table.Td>
              <Table.Td ta="right" fw={600} style={{ fontVariantNumeric: "tabular-nums" }}>
                {m.value}
              </Table.Td>
              <Table.Td c="dimmed">{m.goal}</Table.Td>
              <Table.Td>
                <StatusBadge tone={GRADE[m.grade].tone}>{GRADE[m.grade].label}</StatusBadge>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      </Table.ScrollContainer>
    </Paper>
  );

  const weeks = q.data?.configured && (
    <section>
      <Title order={2} size="lg" mb={4}>
        Tydzień po tygodniu
      </Title>
      <Text size="xs" c="dimmed" mb="sm">
        Wydrukowane karty i założone konta na koniec każdego tygodnia.
      </Text>
      <div className="ui-group">
        {q.data.weeks.map((w) => (
          <ListRow key={w.label} title={w.label} description={w.text} />
        ))}
      </div>
    </section>
  );

  if (phone)
    return (
      <Stack gap="md">
        <PageHead title="Pilot" subtitle={meta} />
        <Stack gap="xs">{pickers}</Stack>
        {body}
        {weeks}
      </Stack>
    );
  return (
    <Stack gap="lg">
      <PageTitle title="Pilot" meta={meta} description={desc} actions={pickers} />
      {body}
      {weeks}
    </Stack>
  );
}
