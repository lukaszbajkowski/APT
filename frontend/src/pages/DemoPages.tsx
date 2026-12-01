/*
 * Tryb demo – panel administratora (sekcja „Demo” w menu): Start demo, Pokazy, Uczestnicy, Co by wyszło, Dane i stan.
 * Sprawdzone klocki ze Wzornika: PageTitle / PageHead, sekcje .ui-dsec z SectionHead, listy .ui-cases + .ui-st-row,
 * InfoRow, StatusBadge, FormDialog, RowMenu, układ dwóch kolumn .ui-two (jak „Stan systemu”).
 */
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Anchor, Button, CopyButton, Group, Paper, SegmentedControl, Select, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconDeviceFloppy, IconRefresh, IconUserPlus, IconUsersPlus } from "@tabler/icons-react";
import { Link } from "react-router-dom";

import { api, errorText, formatDateTime } from "../api";
import { useAuth } from "../auth";
import { PresentShow } from "../components/DemoTraining";
import { FormDialog, InfoRow, PageHead, PageTitle, RowMenu, SectionHead, StatusBadge } from "../components/Mobile";
import { useConfirm } from "../lib/confirm";
import { useIsPhone } from "../lib/device";

type Status = { employees: number; last_reset: string | null; reset_hour: number; snapshot_at: string | null };
type Scenario = { key: string; title: string; summary: string; steps: string[]; link: string };
type Sent = { kind: "email" | "sms" | "push"; to: string; subject: string; body: string; at: string };
type Invitee = {
  id: number;
  name: string;
  role: string;
  email: string | null;
  sent_at: string | null;
  expires_at: string;
  joined_at: string | null;
  last_seen_at: string | null;
  expired: boolean;
  started: number;
  finished: number;
  total: number;
};
type Result = { name: string; role_label: string; exercise: string; tasks: string | null; quiz: string | null; started_at: string; finished_at: string | null };

// wiersz listy jak w „Stanie systemu”, dwie kolumny: treść (z opisem pod tytułem) i akcja – także na telefonie
const ROW = { gridTemplateColumns: "minmax(0,1fr) auto" };
const KIND: Record<Sent["kind"], string> = { email: "E-mail", sms: "SMS", push: "Powiadomienie" };
const ROLES = [
  { value: "hr", label: "Kadry" },
  { value: "manager", label: "Kierownik" },
  { value: "agency", label: "Agencja" },
];
const SIZES = [
  { value: "mala", label: "Mała · 40" },
  { value: "srednia", label: "Średnia · 300" },
  { value: "duza", label: "Duża · 2000" },
];

const useStatus = () => useQuery({ queryKey: ["demo-status"], queryFn: () => api<Status>("/demo/status") });
const useInvitees = () => useQuery({ queryKey: ["demo-invites"], queryFn: () => api<Invitee[]>("/demo/invites"), refetchInterval: 15000 });
const useScenarios = () => useQuery({ queryKey: ["demo-scenarios"], queryFn: () => api<Scenario[]>("/demo/scenarios") });
const useOutbox = () => useQuery({ queryKey: ["demo-outbox"], queryFn: () => api<Sent[]>("/demo/outbox"), refetchInterval: 5000 });
const fail = (e: unknown) => notifications.show({ color: "red", message: errorText(e) });

function inviteeStatus(i: Invitee): { tone: "ok" | "warn" | "neutral" | "wait"; label: string } {
  if (i.total > 0 && i.finished >= i.total) return { tone: "ok", label: "Ukończył wszystko" };
  if (i.expired) return { tone: "neutral", label: "Link wygasł" };
  if (!i.joined_at) return { tone: "wait", label: "Jeszcze nie wszedł" };
  if (!i.started) return { tone: "wait", label: "Wszedł, nie zaczął ćwiczeń" };
  return { tone: "warn", label: `W trakcie · ukończone ${i.finished}/${i.total}` };
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="ui-st-row">
      <span className="ui-cnt-dim">{children}</span>
    </div>
  );
}

/** Nagłówek strony: komputer – PageTitle, telefon – PageHead (jak na innych ekranach). */
function Head({ title, meta, description, actions, phoneAction, phoneExtra }: { title: string; meta?: string; description: string; actions?: ReactNode; phoneAction?: { label: string; icon: ReactNode; onClick: () => void }; phoneExtra?: { label: string; icon: ReactNode; onClick: () => void } }) {
  const phone = useIsPhone();
  return phone ? <PageHead title={title} subtitle={meta ?? description} action={phoneAction} extra={phoneExtra} /> : <PageTitle title={title} meta={meta} description={description} actions={actions} />;
}

// ---------------------------------------------------------------- zaproszenie

/** Okno „Zaproś na szkolenie”: imię, e-mail (opcjonalnie), rola → link i (z adresem) e-mail do uczestnika. */
function InviteDialog({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string | null>("hr");
  const [done, setDone] = useState<{ url: string; email: string; sent: boolean; enabled: boolean } | null>(null);
  const create = useMutation({
    mutationFn: () => api<{ url: string; sent: boolean; mail_enabled: boolean }>("/demo/invites", { method: "POST", body: { name: name.trim(), role, email: email.trim() || null } }),
    onSuccess: (r) => {
      setDone({ url: r.url, email: email.trim(), sent: r.sent, enabled: r.mail_enabled });
      qc.invalidateQueries({ queryKey: ["demo-invites"] });
    },
    onError: fail,
  });
  const close = () => {
    setDone(null);
    setName("");
    setEmail("");
    onClose();
  };
  return (
    <FormDialog
      opened={opened}
      onClose={close}
      title="Zaproś na szkolenie"
      subtitle="Osobisty link na 7 dni – uczestnik wchodzi tylko do trybu demo, w wybranej roli, prosto do ćwiczeń."
      primary={done ? { label: "Gotowe", onClick: close } : { label: "Utwórz zaproszenie", onClick: () => create.mutate(), loading: create.isPending, disabled: name.trim().length < 2 }}
      cancel={done ? false : "Anuluj"}
      dirty={false}
    >
      {done ? (
        <Stack gap="sm">
          <Text size="sm">
            {done.email
              ? done.sent
                ? `Wysłano zaproszenie na ${done.email}.`
                : done.enabled
                  ? `Nie udało się wysłać na ${done.email} – skopiuj link i wyślij go sam.`
                  : "Poczta nie jest skonfigurowana na serwerze – skopiuj link i wyślij go sam."
              : "Skopiuj link i przekaż go uczestnikowi."}
          </Text>
          <Text size="sm" className="ui-mono" style={{ wordBreak: "break-all" }}>
            {done.url}
          </Text>
          <CopyButton value={done.url}>{({ copied, copy }) => <Button variant="default" onClick={copy}>{copied ? "Skopiowano" : "Kopiuj link"}</Button>}</CopyButton>
        </Stack>
      ) : (
        <Stack gap="sm">
          <TextInput data-autofocus label="Imię i nazwisko uczestnika" value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={120} />
          <TextInput label="E-mail (opcjonalnie)" description="Z adresem zaproszenie wyjdzie od razu na skrzynkę." type="email" value={email} onChange={(e) => setEmail(e.currentTarget.value)} maxLength={254} />
          <Select label="Rola w ćwiczeniach" data={ROLES} value={role} onChange={setRole} allowDeselect={false} />
        </Stack>
      )}
    </FormDialog>
  );
}

// ---------------------------------------------------------------- listy

function Participants({ limit }: { limit?: number }) {
  const qc = useQueryClient();
  const q = useInvitees();
  const del = useMutation({ mutationFn: (id: number) => api(`/demo/invites/${id}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["demo-invites"] }), onError: fail });
  const rows = (q.data ?? []).slice(0, limit);
  return (
    <Paper withBorder radius="md" className="ui-cases">
      {rows.length === 0 && <Empty>Nikt jeszcze nie został zaproszony.</Empty>}
      {rows.map((i) => {
        const st = inviteeStatus(i);
        return (
          <div key={i.id} className="ui-st-row" style={ROW}>
            <span>
              <Group gap="xs" wrap="wrap">
                <Text size="sm" fw={600}>
                  {i.name}
                </Text>
                <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
              </Group>
              <Text size="xs" c="dimmed">
                {[
                  ROLES.find((r) => r.value === i.role)?.label,
                  i.email ? `${i.email}${i.sent_at ? " (wysłano)" : ""}` : "link do przekazania",
                  i.last_seen_at ? `ostatnio ${formatDateTime(i.last_seen_at)}` : null,
                  i.expired ? `link wygasł ${formatDateTime(i.expires_at)}` : `link ważny do ${formatDateTime(i.expires_at)}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </span>
            <RowMenu label={i.name} items={[]} danger={{ label: i.expired ? "Usuń z listy" : "Unieważnij zaproszenie", onClick: () => del.mutate(i.id) }} />
          </div>
        );
      })}
    </Paper>
  );
}

function Results() {
  const q = useQuery({ queryKey: ["demo-results"], queryFn: () => api<Result[]>("/demo/results"), refetchInterval: 10000 });
  return (
    <Paper withBorder radius="md" className="ui-cases">
      {(q.data ?? []).length === 0 && <Empty>Wyniki pojawią się, gdy ktoś rozpocznie ćwiczenie.</Empty>}
      {(q.data ?? []).map((r) => (
        <div key={r.name + r.exercise + r.started_at} className="ui-st-row" style={ROW}>
          <span>
            <Text size="sm" fw={600}>
              {r.name} · {r.exercise}
            </Text>
            <Text size="xs" c="dimmed">
              {r.role_label} · {r.finished_at ? `zakończone ${formatDateTime(r.finished_at)}` : `w trakcie od ${formatDateTime(r.started_at)}`}
            </Text>
          </span>
          <Text size="sm">{r.finished_at ? `Zadania ${r.tasks} · Sprawdzian ${r.quiz}` : "—"}</Text>
        </div>
      ))}
    </Paper>
  );
}

function Shows({ limit }: { limit?: number }) {
  const qc = useQueryClient();
  const q = useScenarios();
  const [prepared, setPrepared] = useState<Record<string, Scenario>>({});
  const [presenting, setPresenting] = useState<Scenario | null>(null);
  const prepare = useMutation({
    mutationFn: (key: string) => api<Scenario>(`/demo/scenarios/${key}`, { method: "POST" }),
    onSuccess: (s) => {
      qc.invalidateQueries();
      setPrepared((p) => ({ ...p, [s.key]: s }));
    },
    onError: fail,
  });
  return (
    <>
      <Paper withBorder radius="md" className="ui-cases">
        {(q.data ?? []).slice(0, limit).map((sc) => {
          const ready = prepared[sc.key];
          return (
            <div key={sc.key} className="ui-st-row" style={ROW}>
              <span>
                <Text fw={600} size="sm">
                  {sc.title}
                </Text>
                <Text size="xs" c="dimmed">
                  {sc.summary}
                </Text>
                {ready && (
                  <ol style={{ margin: "var(--s-2) 0 0", paddingLeft: "var(--s-5)", fontSize: 14, lineHeight: "20px" }}>
                    {ready.steps.map((st) => (
                      <li key={st}>{st}</li>
                    ))}
                  </ol>
                )}
              </span>
              <span>
                {ready ? (
                  <Group gap="xs" wrap="nowrap">
                    <Button variant="default" size="xs" onClick={() => setPresenting(ready)}>
                      Prezentuj
                    </Button>
                    <Button component={Link} to={ready.link} variant="default" size="xs">
                      Otwórz ekran
                    </Button>
                  </Group>
                ) : (
                  <Button variant="default" size="xs" loading={prepare.isPending && prepare.variables === sc.key} onClick={() => prepare.mutate(sc.key)}>
                    Przygotuj
                  </Button>
                )}
              </span>
            </div>
          );
        })}
      </Paper>
      <PresentShow show={presenting} onClose={() => setPresenting(null)} />
    </>
  );
}

function Outbox({ limit }: { limit?: number }) {
  const q = useOutbox();
  const [shown, setShown] = useState<string | null>(null);
  const rows = (q.data ?? []).slice(0, limit ?? 50);
  return (
    <Paper withBorder radius="md" className="ui-cases">
      {rows.length === 0 && <Empty>Jeszcze nic – wyślij wiadomość, komunikat albo zaproszenie do aplikacji.</Empty>}
      {rows.map((m, i) => {
        const id = `${m.at}-${i}`;
        return (
          <div key={id} className="ui-st-row" style={ROW}>
            <span>
              <Text size="sm" fw={600}>
                {m.subject || m.body.slice(0, 60)}
              </Text>
              <Text size="xs" c="dimmed">
                {KIND[m.kind]} · do: {m.to} · {formatDateTime(m.at)}
              </Text>
              {shown === id && (
                <Text size="sm" mt="xs" style={{ whiteSpace: "pre-wrap" }}>
                  {m.body}
                </Text>
              )}
            </span>
            <span>
              {m.body && m.subject && !limit && (
                <Button variant="default" size="xs" onClick={() => setShown(shown === id ? null : id)}>
                  {shown === id ? "Ukryj treść" : "Pokaż treść"}
                </Button>
              )}
            </span>
          </div>
        );
      })}
    </Paper>
  );
}

// ---------------------------------------------------------------- dane: zapis stanu i reset

function useDataActions() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const save = useMutation({
    mutationFn: () => api("/demo/snapshot", { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["demo-status"] });
      notifications.show({ color: "green", message: "Zapisano stan demo – możesz do niego wrócić w każdej chwili." });
    },
    onError: fail,
  });
  // powrót do zapisanego i reset czyszczą też sesje – serwer daje nową, strona wczytuje się od nowa
  const restore = useMutation({ mutationFn: () => api("/demo/snapshot/restore", { method: "POST" }), onSuccess: () => window.location.assign("/demo"), onError: fail });
  const askRestore = () => confirm({ title: "Wrócić do zapisanego stanu?", message: "Zmiany od zapisania znikną.", confirmLabel: "Wróć do zapisanego" }).then((ok) => ok && restore.mutate());
  return { save, askRestore };
}

function ResetDialog({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const [size, setSize] = useState("mala");
  const reset = useMutation({ mutationFn: () => api("/demo/reset", { method: "POST", body: { size } }), onSuccess: () => window.location.assign("/demo"), onError: fail });
  return (
    <FormDialog opened={opened} onClose={onClose} title="Zresetować dane demo?" subtitle="Znikną wszystkie zmiany w trybie demo. Zaproszenia i wyniki uczestników zostają." primary={{ label: "Zresetuj", color: "red", onClick: () => reset.mutate(), loading: reset.isPending }} dirty={false}>
      <Stack gap="xs">
        <Text size="sm" fw={600}>
          Wielkość firmy
        </Text>
        <SegmentedControl fullWidth data={SIZES} value={size} onChange={setSize} />
        <Text size="xs" c="dimmed">
          Duża – sprawdzenie list i wyszukiwania przy wielu osobach; reset trwa ok. minuty.
        </Text>
      </Stack>
    </FormDialog>
  );
}

function DataFacts({ s, onRestore }: { s?: Status; onRestore: () => void }) {
  return (
    <div>
      <InfoRow label="Pracownicy">{s ? s.employees : "…"}</InfoRow>
      <InfoRow label="Zapisany stan">
        {s?.snapshot_at ? (
          <>
            {formatDateTime(s.snapshot_at)} ·{" "}
            <Anchor component="button" type="button" onClick={onRestore}>
              Wróć do zapisanego
            </Anchor>
          </>
        ) : (
          "brak"
        )}
      </InfoRow>
      <InfoRow label="Reset automatyczny">{s ? `codziennie o ${String(s.reset_hour).padStart(2, "0")}:00` : "…"}</InfoRow>
    </div>
  );
}

function OnlyDemo({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  if (!me?.demo) return <Text c="dimmed">Ten ekran działa tylko w trybie demo.</Text>;
  return <>{children}</>;
}

// ---------------------------------------------------------------- strony

/** Start demo – strona główna administratora w trybie demo. */
export function DemoStartPage() {
  const phone = useIsPhone();
  const status = useStatus();
  const invitees = useInvitees();
  const { save, askRestore } = useDataActions();
  const [inviting, setInviting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const people = invitees.data ?? [];
  const active = people.filter((i) => i.started && i.finished < i.total && !i.expired).length;
  const meta = `${people.length} ${people.length === 1 ? "uczestnik" : "uczestników"} · ${active} w trakcie · ${status.data?.employees ?? "…"} osób w danych`;
  return (
    <OnlyDemo>
      <Stack gap={phone ? 24 : "lg"}>
        <Head
          title="Start demo"
          meta={meta}
          description="Pokazy, szkolenia i dane testowe. Nic tutaj nie dotyka prawdziwej aplikacji."
          actions={
            <>
              <Button variant="default" leftSection={<IconDeviceFloppy size={16} />} loading={save.isPending} onClick={() => save.mutate()}>
                Zapisz stan
              </Button>
              <Button leftSection={<IconUserPlus size={16} />} onClick={() => setInviting(true)}>
                Zaproś na szkolenie
              </Button>
              <RowMenu label="Start demo" items={[]} danger={{ label: "Zresetuj dane demo…", icon: <IconRefresh size={16} />, onClick: () => setResetting(true) }} />
            </>
          }
          phoneAction={{ label: "Zaproś na szkolenie", icon: <IconUserPlus size={20} />, onClick: () => setInviting(true) }}
          phoneExtra={{ label: "Zapisz stan", icon: <IconDeviceFloppy size={20} />, onClick: () => save.mutate() }}
        />
        <div className="ui-two">
          <section className="ui-dsec">
            <SectionHead title="Uczestnicy" extra={<Anchor component={Link} to="/demo/uczestnicy" size="sm" fw={600}>Wszyscy i wyniki</Anchor>} />
            <Participants limit={5} />
          </section>
          <section className="ui-dsec">
            <SectionHead title="Pokazy" extra={<Anchor component={Link} to="/demo/pokazy" size="sm" fw={600}>Wszystkie</Anchor>} />
            <Shows limit={3} />
          </section>
          <section className="ui-dsec">
            <SectionHead title="Dane testowe" extra={<Anchor component={Link} to="/dane-demo" size="sm" fw={600}>Dane i stan</Anchor>} />
            <DataFacts s={status.data} onRestore={askRestore} />
          </section>
          <section className="ui-dsec">
            <SectionHead title="Co by wyszło" extra={<Anchor component={Link} to="/demo/wysylki" size="sm" fw={600}>Wszystko</Anchor>} />
            <Outbox limit={3} />
          </section>
        </div>
        <InviteDialog opened={inviting} onClose={() => setInviting(false)} />
        <ResetDialog opened={resetting} onClose={() => setResetting(false)} />
      </Stack>
    </OnlyDemo>
  );
}

export function DemoShowsPage() {
  return (
    <OnlyDemo>
      <Stack gap="lg">
        <Head title="Pokazy" description="Najmocniejsze strony aplikacji, po kolei – razem ok. 15 minut. „Przygotuj” dokłada dane, kroki mówią, co kliknąć i co powiedzieć." />
        <Shows />
      </Stack>
    </OnlyDemo>
  );
}

export function DemoPeoplePage() {
  const q = useInvitees();
  const [inviting, setInviting] = useState(false);
  const n = q.data?.length ?? 0;
  return (
    <OnlyDemo>
      <Stack gap="lg">
        <Head
          title="Uczestnicy"
          meta={q.data ? `${n} ${n === 1 ? "osoba" : "osób"}` : undefined}
          description="Kto ma zaproszenie, czy już wszedł i ile ćwiczeń ukończył."
          actions={
            <Button leftSection={<IconUserPlus size={16} />} onClick={() => setInviting(true)}>
              Zaproś na szkolenie
            </Button>
          }
          phoneAction={{ label: "Zaproś na szkolenie", icon: <IconUserPlus size={20} />, onClick: () => setInviting(true) }}
        />
        <Participants />
        <section className="ui-dsec">
          <SectionHead title="Wyniki" />
          <Results />
        </section>
        <InviteDialog opened={inviting} onClose={() => setInviting(false)} />
      </Stack>
    </OnlyDemo>
  );
}

export function DemoOutboxPage() {
  return (
    <OnlyDemo>
      <Stack gap="lg">
        <Head title="Co by wyszło" description="E-maile, SMS-y i powiadomienia, których demo nie wysyła – z treścią, do sprawdzenia szablonów." />
        <Outbox />
      </Stack>
    </OnlyDemo>
  );
}

/** Dane i stan: liczby, zapis stanu, hurtowe dodawanie, reset z wielkością firmy. */
export function DemoDataPage() {
  const phone = useIsPhone();
  const qc = useQueryClient();
  const status = useStatus();
  const { save, askRestore } = useDataActions();
  const [resetting, setResetting] = useState(false);
  const add = useMutation({
    mutationFn: () => api<{ added: number }>("/demo/employees", { method: "POST", body: { count: 20 } }),
    onSuccess: (r) => {
      qc.invalidateQueries();
      notifications.show({ color: "green", message: `Dodano losowych pracowników: ${r.added}.` });
    },
    onError: fail,
  });
  return (
    <OnlyDemo>
      <Stack gap="lg">
        <Head
          title="Dane i stan"
          description="Dane testowe piaskownicy: zapis stanu i powrót do niego, hurtowe dodawanie, reset."
          actions={
            <>
              <Button variant="default" leftSection={<IconUsersPlus size={16} />} loading={add.isPending} onClick={() => add.mutate()}>
                Dodaj 20 losowych pracowników
              </Button>
              <Button leftSection={<IconDeviceFloppy size={16} />} loading={save.isPending} onClick={() => save.mutate()}>
                Zapisz stan
              </Button>
              <RowMenu label="Dane i stan" items={[]} danger={{ label: "Zresetuj dane demo…", icon: <IconRefresh size={16} />, onClick: () => setResetting(true) }} />
            </>
          }
          phoneAction={{ label: "Zapisz stan", icon: <IconDeviceFloppy size={20} />, onClick: () => save.mutate() }}
          phoneExtra={{ label: "Zresetuj dane demo", icon: <IconRefresh size={20} />, onClick: () => setResetting(true) }}
        />
        <div style={{ maxWidth: phone ? undefined : 480 }}>
          <DataFacts s={status.data} onRestore={askRestore} />
        </div>
        {phone && (
          <Button variant="default" leftSection={<IconUsersPlus size={16} />} loading={add.isPending} onClick={() => add.mutate()}>
            Dodaj 20 losowych pracowników
          </Button>
        )}
        <ResetDialog opened={resetting} onClose={() => setResetting(false)} />
      </Stack>
    </OnlyDemo>
  );
}
