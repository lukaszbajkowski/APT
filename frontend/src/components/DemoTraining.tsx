/*
 * Tryb demo – ćwiczenia szkoleniowe (wspólna piaskownica): lista ćwiczeń, panel trwającego ćwiczenia (widoczny na
 * każdym ekranie, na telefonie arkusz od dołu), zaproszenia i wyniki dla administratora, tryb prezentacji pokazów.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Anchor, Button, Group, Modal, Paper, Progress, Radio, Stack, Text, UnstyledButton } from "@mantine/core";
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
  const rows = list.data ?? [];
  const finished = rows.filter((e) => e.finished).length;
  return (
    <Stack gap="md">
      <div style={{ maxWidth: 360 }}>
        <Text fw={600} size="sm">
          Twój postęp: {finished} z {rows.length} {rows.length === 1 ? "ćwiczenia" : "ćwiczeń"}
        </Text>
        <Progress value={rows.length ? (finished / rows.length) * 100 : 0} size="sm" mt={6} aria-label="Postęp ćwiczeń" />
      </div>
      <Paper withBorder radius="md" className="ui-cases">
        {rows.map((e, n) => {
          const done = e.tasks.filter((t) => t.done).length;
          const running = active === e.key && !e.finished;
          const st = e.finished
            ? ({ tone: "ok", label: `Ukończone · sprawdzian ${e.score}/${e.quiz_total}` } as const)
            : running || e.started
              ? ({ tone: "warn", label: `W trakcie · ${done} z ${e.tasks.length} zadań` } as const)
              : null;
          return (
            <div key={e.key} className="ui-st-row" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
              <span>
                <Group gap="xs" wrap="wrap">
                  <Text fw={600} size="sm">
                    {n + 1}. {e.title}
                  </Text>
                  {st && <StatusBadge tone={st.tone}>{st.label}</StatusBadge>}
                </Group>
                <Text size="xs" c="dimmed">
                  {e.role_label} · ok. {e.minutes} min · {e.summary}
                </Text>
              </span>
              <Button
                variant={running ? "filled" : "default"}
                size="xs"
                loading={start.isPending && start.variables === e.key}
                onClick={() => (e.started && !e.finished ? setActiveExercise(e.key) : start.mutate(e.key))}
              >
                {e.finished ? "Powtórz" : e.started ? "Kontynuuj" : "Rozpocznij"}
              </Button>
            </div>
          );
        })}
      </Paper>
    </Stack>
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
