/*
 * Tryb demo – ćwiczenia szkoleniowe (wspólna piaskownica): lista ćwiczeń, panel trwającego ćwiczenia (widoczny na
 * każdym ekranie, na telefonie arkusz od dołu), zaproszenia i wyniki dla administratora, tryb prezentacji pokazów.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Anchor, Button, CopyButton, Group, Modal, Paper, Radio, Select, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconChevronLeft, IconChevronRight, IconChevronUp } from "@tabler/icons-react";

import { ACTION_LABELS, api, errorText, formatDateTime } from "../api";
import { useAuth } from "../auth";
import { Drawer } from "./AptDrawer";
import { SheetHandle, StatusBadge } from "./Mobile";
import { useIsPhone } from "../lib/device";

export type Exercise = {
  key: string;
  title: string;
  role_label: string;
  minutes: number;
  summary: string;
  started: boolean;
  finished: boolean;
  score: number | null;
  quiz_total: number;
  tasks: { key: string; text: string; hint: string; done: boolean }[];
  quiz: { q: string; options: string[] }[];
  answers: number[] | null;
  correct: number[] | null;
  changes?: { action: string; at: string; details: Record<string, unknown> | null }[];
};

// trwające ćwiczenie – na tym urządzeniu (panel ma iść za uczestnikiem po całej aplikacji)
const KEY = "apt-demo-exercise";
const subs = new Set<() => void>();
const read = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
export function setActiveExercise(key: string | null) {
  try {
    if (key) localStorage.setItem(KEY, key);
    else localStorage.removeItem(KEY);
  } catch {
    /* bez pamięci – panel tylko do końca wizyty */
  }
  subs.forEach((f) => f());
}
const useActiveExercise = () =>
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    read,
  );

const label = (a: string) => ACTION_LABELS[a] ?? a;

/** Lista ćwiczeń (ekran „Ćwiczenia”). */
export function ExerciseList() {
  const qc = useQueryClient();
  const active = useActiveExercise();
  const list = useQuery({ queryKey: ["demo-exercises"], queryFn: () => api<Exercise[]>("/demo/exercises") });
  const start = useMutation({
    mutationFn: (key: string) => api<Exercise>(`/demo/exercises/${key}/start`, { method: "POST" }),
    onSuccess: (e) => {
      qc.invalidateQueries();
      setActiveExercise(e.key);
    },
    onError: (e) => notifications.show({ color: "red", message: errorText(e) }),
  });
  return (
    <Paper withBorder radius="md" className="ui-cases">
      {(list.data ?? []).map((e) => {
        const done = e.tasks.filter((t) => t.done).length;
        return (
          <div key={e.key} className="ui-st-row" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
            <span>
              <Text fw={600} size="sm">
                {e.title}
              </Text>
              <Text size="xs" c="dimmed">
                {e.role_label} · ok. {e.minutes} min · {e.summary}
              </Text>
              {e.finished && (
                <Text size="xs" c="dimmed">
                  Zaliczone zadania {done}/{e.tasks.length} · sprawdzian {e.score}/{e.quiz_total}
                </Text>
              )}
            </span>
            <span>
              {active === e.key && !e.finished ? (
                <Text size="sm" c="dimmed">
                  W trakcie
                </Text>
              ) : (
                <Button variant="default" size="xs" loading={start.isPending && start.variables === e.key} onClick={() => start.mutate(e.key)}>
                  {e.started ? "Zacznij od nowa" : "Rozpocznij"}
                </Button>
              )}
            </span>
          </div>
        );
      })}
    </Paper>
  );
}

/** Panel trwającego ćwiczenia: zadania odhaczają się same, „co się zmieniło”, sprawdzian na końcu. */
export function ExercisePanel() {
  const { me } = useAuth();
  const phone = useIsPhone();
  const key = useActiveExercise();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const on = !!me?.demo && !!key;
  const st = useQuery({
    queryKey: ["demo-exercise", key],
    queryFn: () => api<Exercise>(`/demo/exercises/${key}`),
    enabled: on,
    refetchInterval: (q) => (q.state.data?.finished ? false : 4000),
  });
  useEffect(() => setAnswers({}), [key]);
  const finish = useMutation({
    mutationFn: () => api<Exercise>(`/demo/exercises/${key}/finish`, { method: "POST", body: { answers: (st.data?.quiz ?? []).map((_, i) => answers[i] ?? -1) } }),
    onSuccess: (e) => {
      qc.setQueryData(["demo-exercise", key], e);
      qc.invalidateQueries({ queryKey: ["demo-exercises"] });
    },
    onError: (e) => notifications.show({ color: "red", message: errorText(e) }),
  });
  if (!on || !st.data) return null;
  const e = st.data;
  const done = e.tasks.filter((t) => t.done).length;
  const allDone = done === e.tasks.length;
  const body = (
    <Stack gap="sm">
      <div>
        <Text fw={600}>{e.title}</Text>
        <Text size="xs" c="dimmed">
          {e.finished ? "Zakończone" : `${done} z ${e.tasks.length} zadań · możesz chodzić po całej aplikacji`}
        </Text>
      </div>
      {e.tasks.map((t) => (
        <div key={t.key} style={{ display: "flex", gap: "var(--s-2)", alignItems: "flex-start" }}>
          <span className="ui-cl-cb" data-on={t.done || undefined} aria-hidden style={{ marginTop: 2 }}>
            {t.done ? "✓" : null}
          </span>
          <div style={{ minWidth: 0 }}>
            <Text size="sm" td={t.done ? "line-through" : undefined} c={t.done ? "dimmed" : undefined}>
              {t.text}
            </Text>
            {!t.done && (
              <Anchor component="button" type="button" size="xs" onClick={() => setHint(hint === t.key ? null : t.key)}>
                {hint === t.key ? "Ukryj podpowiedź" : "Podpowiedź"}
              </Anchor>
            )}
            {hint === t.key && (
              <Text size="xs" c="dimmed">
                {t.hint}
              </Text>
            )}
          </div>
        </div>
      ))}
      {(e.changes ?? []).length > 0 && (
        <div>
          <Text size="xs" fw={600}>
            Co się zmieniło w aplikacji
          </Text>
          {(e.changes ?? []).slice(0, 6).map((c) => (
            <Text key={c.at + c.action} size="xs" c="dimmed">
              {formatDateTime(c.at).split(", ")[1] ?? ""} · {label(c.action)}
            </Text>
          ))}
        </div>
      )}
      {(allDone || e.finished) && (
        <Stack gap="xs">
          <Text size="sm" fw={600}>
            Sprawdzian
          </Text>
          {e.quiz.map((q, i) => (
            <Radio.Group key={q.q} label={q.q} value={answers[i] != null ? String(answers[i]) : e.answers ? String(e.answers[i]) : null} onChange={(v) => setAnswers((a) => ({ ...a, [i]: Number(v) }))}>
              <Stack gap={4} mt={4}>
                {q.options.map((o, k) => (
                  <Radio key={o} value={String(k)} disabled={e.finished} label={e.finished && e.correct?.[i] === k ? `${o} ✓` : o} />
                ))}
              </Stack>
            </Radio.Group>
          ))}
          {e.finished ? (
            <Text size="sm">
              Wynik: zadania {done}/{e.tasks.length}, sprawdzian {e.score}/{e.quiz_total}.
            </Text>
          ) : (
            <Button size="xs" loading={finish.isPending} disabled={Object.keys(answers).length < e.quiz.length} onClick={() => finish.mutate()}>
              Zakończ i sprawdź
            </Button>
          )}
        </Stack>
      )}
      <Group gap="xs" justify="flex-end">
        <Button size="xs" variant="default" onClick={() => setActiveExercise(null)}>
          {e.finished ? "Zamknij" : "Schowaj ćwiczenie"}
        </Button>
      </Group>
    </Stack>
  );
  if (phone)
    return (
      <>
        <UnstyledButton className="ui-ex-bar" onClick={() => setOpen(true)} aria-label={`Ćwiczenie: ${e.title} – pokaż zadania`}>
          <span>
            Ćwiczenie · {done}/{e.tasks.length}
          </span>
          <IconChevronUp size={18} aria-hidden />
        </UnstyledButton>
        <Drawer opened={open} onClose={() => setOpen(false)} position="bottom" size="auto" radius="lg" withCloseButton={false} classNames={{ content: "ui-sheet" }} aria-label={`Ćwiczenie: ${e.title}`}>
          <SheetHandle onClose={() => setOpen(false)} />
          <div style={{ padding: "0 var(--s-2) var(--s-4)" }}>{body}</div>
        </Drawer>
      </>
    );
  return (
    <Paper withBorder radius="md" shadow="lg" p="md" className="ui-ex-panel" role="complementary" aria-label={`Ćwiczenie: ${e.title}`}>
      {body}
    </Paper>
  );
}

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

/** Stan uczestnika na liście: link wygasł / nie wszedł / w trakcie / ukończył wszystko. */
function inviteeStatus(i: Invitee): { tone: "ok" | "warn" | "neutral" | "wait"; label: string } {
  if (i.total > 0 && i.finished >= i.total) return { tone: "ok", label: "Ukończył wszystko" };
  if (i.expired) return { tone: "neutral", label: "Link wygasł" };
  if (!i.joined_at) return { tone: "wait", label: "Jeszcze nie wszedł" };
  if (!i.started) return { tone: "wait", label: "Wszedł, nie zaczął ćwiczeń" };
  return { tone: "warn", label: `W trakcie · ukończone ${i.finished}/${i.total}` };
}

/** Administrator: zaproszenia na szkolenie i wyniki uczestników (zakładka „Ćwiczenia” w „Dane demo”). */
export function TrainingAdmin() {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<{ email: string; sent: boolean; enabled: boolean } | null>(null);
  const [role, setRole] = useState<string | null>("hr");
  const [link, setLink] = useState<string | null>(null);
  const invites = useQuery({ queryKey: ["demo-invites"], queryFn: () => api<Invitee[]>("/demo/invites"), refetchInterval: 15000 });
  const results = useQuery({ queryKey: ["demo-results"], queryFn: () => api<{ name: string; role_label: string; exercise: string; tasks: string | null; quiz: string | null; started_at: string; finished_at: string | null }[]>("/demo/results"), refetchInterval: 10000 });
  const create = useMutation({
    mutationFn: () => api<{ url: string; sent: boolean; mail_enabled: boolean }>("/demo/invites", { method: "POST", body: { name: name.trim(), role, email: email.trim() || null } }),
    onSuccess: (r) => {
      setLink(r.url);
      setSentTo(email.trim() ? { email: email.trim(), sent: r.sent, enabled: r.mail_enabled } : null);
      setName("");
      setEmail("");
      qc.invalidateQueries({ queryKey: ["demo-invites"] });
    },
    onError: (e) => notifications.show({ color: "red", message: errorText(e) }),
  });
  const del = useMutation({ mutationFn: (id: number) => api(`/demo/invites/${id}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["demo-invites"] }) });
  const ROLES = [
    { value: "hr", label: "Kadry" },
    { value: "manager", label: "Kierownik" },
    { value: "agency", label: "Agencja" },
  ];
  return (
    <Stack gap="lg">
      <section className="ui-dsec">
        <Text fw={600} mb={4}>
          Zaproś na szkolenie
        </Text>
        <Text size="sm" c="dimmed" mb="sm">
          Osobisty link na 7 dni – uczestnik wchodzi tylko do trybu demo, w wybranej roli, prosto do ćwiczeń. Z adresem
          e-mail zaproszenie wyjdzie od razu na skrzynkę.
        </Text>
        <Group align="flex-end" gap="sm" wrap="wrap">
          <TextInput label="Imię i nazwisko uczestnika" value={name} onChange={(ev) => setName(ev.currentTarget.value)} maxLength={120} style={{ flex: "1 1 220px" }} />
          <TextInput label="E-mail (opcjonalnie)" type="email" value={email} onChange={(ev) => setEmail(ev.currentTarget.value)} maxLength={254} style={{ flex: "1 1 220px" }} />
          <Select label="Rola" data={ROLES} value={role} onChange={setRole} allowDeselect={false} style={{ flex: "0 1 160px" }} />
          <Button variant="default" loading={create.isPending} disabled={name.trim().length < 2} onClick={() => create.mutate()}>
            Utwórz zaproszenie
          </Button>
        </Group>
        {sentTo && (
          <Text size="sm" mt="sm" c={sentTo.sent ? undefined : "orange"}>
            {sentTo.sent
              ? `Wysłano zaproszenie na ${sentTo.email}.`
              : sentTo.enabled
                ? `Nie udało się wysłać na ${sentTo.email} – skopiuj link poniżej i wyślij go sam.`
                : "Poczta nie jest skonfigurowana na serwerze – skopiuj link poniżej i wyślij go sam."}
          </Text>
        )}
        {link && (
          <Group gap="xs" mt="sm" wrap="nowrap">
            <Text size="sm" style={{ wordBreak: "break-all", flex: 1 }} className="ui-mono">
              {link}
            </Text>
            <CopyButton value={link}>{({ copied, copy }) => <Button size="xs" variant="default" onClick={copy}>{copied ? "Skopiowano" : "Kopiuj link"}</Button>}</CopyButton>
          </Group>
        )}
      </section>
      <section className="ui-dsec">
        <Text fw={600} mb={4}>
          Uczestnicy{(invites.data ?? []).length ? ` · ${invites.data!.length}` : ""}
        </Text>
        <Text size="sm" c="dimmed" mb="sm">
          Kto ma zaproszenie, czy już wszedł i ile ćwiczeń ukończył.
        </Text>
        <Paper withBorder radius="md" className="ui-cases">
          {(invites.data ?? []).length === 0 && (
            <div className="ui-st-row">
              <span className="ui-cnt-dim">Nikt jeszcze nie został zaproszony.</span>
            </div>
          )}
          {(invites.data ?? []).map((i) => {
            const st = inviteeStatus(i);
            return (
              <div key={i.id} className="ui-st-row" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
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
                <Button size="xs" variant="default" onClick={() => del.mutate(i.id)}>
                  {i.expired ? "Usuń" : "Unieważnij"}
                </Button>
              </div>
            );
          })}
        </Paper>
      </section>
      <section className="ui-dsec">
        <Text fw={600} mb="sm">
          Wyniki
        </Text>
        <Paper withBorder radius="md" className="ui-cases">
          {(results.data ?? []).length === 0 && (
            <div className="ui-st-row">
              <span className="ui-cnt-dim">Wyniki pojawią się, gdy ktoś rozpocznie ćwiczenie.</span>
            </div>
          )}
          {(results.data ?? []).map((r) => (
            <div key={r.name + r.exercise + r.started_at} className="ui-st-row" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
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
      </section>
    </Stack>
  );
}

/** Tryb prezentacji pokazu: duża karta kroku na rzutnik, ← → między krokami, Esc zamyka. */
export function PresentShow({ show, onClose }: { show: { title: string; summary: string; steps: string[] } | null; onClose: () => void }) {
  const [i, setI] = useState(0);
  useEffect(() => setI(0), [show]);
  useEffect(() => {
    if (!show) return;
    const k = (ev: KeyboardEvent) => {
      if (ev.key === "ArrowRight") setI((x) => Math.min(x + 1, show.steps.length - 1));
      if (ev.key === "ArrowLeft") setI((x) => Math.max(x - 1, 0));
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [show]);
  if (!show) return null;
  const [action, point] = show.steps[i].split(" – ");
  return (
    <Modal opened onClose={onClose} fullScreen withCloseButton={false} classNames={{ content: "ui-present" }} aria-label={`Pokaz: ${show.title}`}>
      <div className="ui-present-in">
        <Text size="sm" className="ui-present-meta">
          Pokaz · {show.title} · krok {i + 1} z {show.steps.length}
        </Text>
        <Text component="h1" className="ui-present-title">
          {point ? point.charAt(0).toUpperCase() + point.slice(1) : show.summary}
        </Text>
        <Text className="ui-present-step">{action}</Text>
        <Group gap="sm" mt="xl">
          <Button variant="default" leftSection={<IconChevronLeft size={16} />} disabled={i === 0} onClick={() => setI(i - 1)}>
            Wstecz
          </Button>
          {i < show.steps.length - 1 ? (
            <Button rightSection={<IconChevronRight size={16} />} onClick={() => setI(i + 1)}>
              Dalej
            </Button>
          ) : (
            <Button onClick={onClose}>Zakończ pokaz</Button>
          )}
          <Text size="xs" c="dimmed">
            ← → · Esc – zamknij
          </Text>
        </Group>
      </div>
    </Modal>
  );
}
