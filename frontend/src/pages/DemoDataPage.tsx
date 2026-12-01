/* Dane demo (tylko piaskownica, administrator): stan danych, zapisany stan, scenariusze pokazów, „Co by wyszło”. */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Anchor,
  Button,
  Group,
  Paper,
  SegmentedControl,
  Stack,
  Text,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconDeviceFloppy,
  IconRefresh,
  IconUsersPlus,
} from "@tabler/icons-react";
import { Link } from "react-router-dom";

import { api, errorText, formatDateTime } from "../api";
import { useAuth } from "../auth";
import {
  FormDialog,
  InfoRow,
  PageHead,
  PageTitle,
  RowMenu,
  SectionHead,
} from "../components/Mobile";
import { useConfirm } from "../lib/confirm";
import { useIsPhone } from "../lib/device";
import { PresentShow, TrainingAdmin } from "../components/DemoTraining";

type Status = {
  employees: number;
  last_reset: string | null;
  reset_hour: number;
  snapshot_at: string | null;
};
type Scenario = {
  key: string;
  title: string;
  summary: string;
  steps: string[];
  link: string;
};
type Sent = {
  kind: "email" | "sms" | "push";
  to: string;
  subject: string;
  body: string;
  at: string;
};

// wiersz listy jak w „Stanie systemu”, ale dwie kolumny: treść (z opisem pod tytułem) i przycisk – także na telefonie
const ROW = { gridTemplateColumns: "minmax(0,1fr) auto" };

const KIND: Record<Sent["kind"], string> = {
  email: "E-mail",
  sms: "SMS",
  push: "Powiadomienie",
};
const SIZES = [
  { value: "mala", label: "Mała · 40" },
  { value: "srednia", label: "Średnia · 300" },
  { value: "duza", label: "Duża · 2000" },
];

export function DemoDataPage() {
  const { me } = useAuth();
  const phone = useIsPhone();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [resetOpen, setResetOpen] = useState(false);
  const [size, setSize] = useState("mala");
  const [prepared, setPrepared] = useState<Record<string, boolean>>({});
  const [shown, setShown] = useState<string | null>(null);
  const [tab, setTab] = useState<"pokazy" | "cwiczenia">("pokazy");
  const [presenting, setPresenting] = useState<Scenario | null>(null);
  const on = !!me?.demo;
  const status = useQuery({
    queryKey: ["demo-status"],
    queryFn: () => api<Status>("/demo/status"),
    enabled: on,
  });
  const scenarios = useQuery({
    queryKey: ["demo-scenarios"],
    queryFn: () => api<Scenario[]>("/demo/scenarios"),
    enabled: on,
  });
  const outbox = useQuery({
    queryKey: ["demo-outbox"],
    queryFn: () => api<Sent[]>("/demo/outbox"),
    enabled: on,
    refetchInterval: 5000,
  });
  const fail = (e: unknown) =>
    notifications.show({ color: "red", message: errorText(e) });
  const add = useMutation({
    mutationFn: () =>
      api<{ added: number }>("/demo/employees", {
        method: "POST",
        body: { count: 20 },
      }),
    onSuccess: (r) => {
      qc.invalidateQueries();
      notifications.show({
        color: "green",
        message: `Dodano losowych pracowników: ${r.added}.`,
      });
    },
    onError: fail,
  });
  const save = useMutation({
    mutationFn: () => api("/demo/snapshot", { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["demo-status"] });
      notifications.show({
        color: "green",
        message: "Zapisano stan demo – możesz do niego wrócić w każdej chwili.",
      });
    },
    onError: fail,
  });
  // reset i powrót do zapisanego czyszczą też sesje – serwer daje nową, strona wczytuje się od nowa
  const reset = useMutation({
    mutationFn: () => api("/demo/reset", { method: "POST", body: { size } }),
    onSuccess: () => window.location.assign("/"),
    onError: fail,
  });
  const restore = useMutation({
    mutationFn: () => api("/demo/snapshot/restore", { method: "POST" }),
    onSuccess: () => window.location.assign("/dane-demo"),
    onError: fail,
  });
  const prepare = useMutation({
    mutationFn: (key: string) =>
      api<Scenario>(`/demo/scenarios/${key}`, { method: "POST" }),
    onSuccess: (s) => {
      qc.invalidateQueries();
      setPrepared((p) => ({ ...p, [s.key]: true }));
    },
    onError: fail,
  });
  const askRestore = () =>
    confirm({
      title: "Wrócić do zapisanego stanu?",
      message: "Zmiany od zapisania znikną.",
      confirmLabel: "Wróć do zapisanego",
    }).then((ok) => ok && restore.mutate());

  if (!on) return <Text c="dimmed">Ten ekran działa tylko w trybie demo.</Text>;
  const s = status.data;
  const title = "Dane demo";
  const description =
    "Pokazy aplikacji, hurtowe dane i powrót do zapisanego stanu. Dotyczy tylko trybu demo.";
  const addBtn = (
    <Button
      variant="default"
      leftSection={<IconUsersPlus size={16} />}
      loading={add.isPending}
      onClick={() => add.mutate()}
    >
      Dodaj 20 losowych pracowników
    </Button>
  );
  return (
    <Stack gap={phone ? 24 : "lg"}>
      {phone ? (
        <PageHead
          title={title}
          subtitle={description}
          action={{
            label: "Zapisz stan",
            icon: <IconDeviceFloppy size={20} />,
            onClick: () => save.mutate(),
          }}
          extra={{
            label: "Zresetuj dane demo",
            icon: <IconRefresh size={20} />,
            onClick: () => setResetOpen(true),
          }}
        />
      ) : (
        <PageTitle
          title={title}
          description={description}
          actions={
            <>
              {addBtn}
              <Button
                leftSection={<IconDeviceFloppy size={16} />}
                loading={save.isPending}
                onClick={() => save.mutate()}
              >
                Zapisz stan
              </Button>
              <RowMenu
                label={title}
                items={[]}
                danger={{
                  label: "Zresetuj dane demo…",
                  icon: <IconRefresh size={16} />,
                  onClick: () => setResetOpen(true),
                }}
              />
            </>
          }
        />
      )}
      <div style={{ maxWidth: phone ? undefined : 480 }}>
        <InfoRow label="Pracownicy">{s ? s.employees : "…"}</InfoRow>
        <InfoRow label="Zapisany stan">
          {s?.snapshot_at ? (
            <>
              {formatDateTime(s.snapshot_at)} ·{" "}
              <Anchor component="button" type="button" onClick={askRestore}>
                Wróć do zapisanego
              </Anchor>
            </>
          ) : (
            "brak"
          )}
        </InfoRow>
        <InfoRow label="Reset automatyczny">
          {s ? `codziennie o ${String(s.reset_hour).padStart(2, "0")}:00` : "…"}
        </InfoRow>
      </div>
      {phone && addBtn}
      <SegmentedControl
        fullWidth={phone}
        style={phone ? undefined : { alignSelf: "flex-start" }}
        value={tab}
        onChange={(v) => setTab(v as "pokazy" | "cwiczenia")}
        data={[
          { value: "pokazy", label: "Pokazy" },
          { value: "cwiczenia", label: "Uczestnicy i wyniki" },
        ]}
      />
      {tab === "cwiczenia" ? (
        <TrainingAdmin />
      ) : (
        <>
          <section className="ui-dsec">
            <SectionHead title="Pokazy" />
            <Text size="sm" c="dimmed" mb="sm">
              Najmocniejsze strony aplikacji, po kolei – razem ok. 15 minut.
              „Przygotuj” dokłada dane, a kroki mówią, co kliknąć i co
              powiedzieć.
            </Text>
            <Paper withBorder radius="md" className="ui-cases">
              {(scenarios.data ?? []).map((sc) => (
                <div key={sc.key} className="ui-st-row" style={ROW}>
                  <span>
                    <Text fw={600} size="sm">
                      {sc.title}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {sc.summary}
                    </Text>
                    {prepared[sc.key] && (
                      <ol
                        style={{
                          margin: "var(--s-2) 0 0",
                          paddingLeft: "var(--s-5)",
                          color: "var(--mantine-color-text)",
                        }}
                      >
                        {sc.steps.map((st) => (
                          <li key={st}>{st}</li>
                        ))}
                      </ol>
                    )}
                  </span>
                  <span>
                    {prepared[sc.key] ? (
                      <Group gap="xs" wrap="nowrap">
                        <Button
                          variant="default"
                          size="xs"
                          onClick={() => setPresenting(sc)}
                        >
                          Tryb prezentacji
                        </Button>
                        <Button
                          component={Link}
                          to={sc.link}
                          variant="default"
                          size="xs"
                        >
                          Otwórz ekran
                        </Button>
                      </Group>
                    ) : (
                      <Button
                        variant="default"
                        size="xs"
                        loading={
                          prepare.isPending && prepare.variables === sc.key
                        }
                        onClick={() => prepare.mutate(sc.key)}
                      >
                        Przygotuj
                      </Button>
                    )}
                  </span>
                </div>
              ))}
            </Paper>
          </section>

          <section className="ui-dsec">
            <SectionHead title="Co by wyszło" />
            <Text size="sm" c="dimmed" mb="sm">
              E-maile, SMS-y i powiadomienia, których demo nie wysyła – z
              treścią, do sprawdzenia szablonów.
            </Text>
            <Paper withBorder radius="md" className="ui-cases">
              {(outbox.data ?? []).length === 0 && (
                <div className="ui-st-row">
                  <span className="ui-cnt-dim">
                    Jeszcze nic – wyślij wiadomość, komunikat albo zaproszenie.
                  </span>
                </div>
              )}
              {(outbox.data ?? []).slice(0, 50).map((m, i) => {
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
                        <Text
                          size="sm"
                          mt="xs"
                          style={{ whiteSpace: "pre-wrap" }}
                        >
                          {m.body}
                        </Text>
                      )}
                    </span>
                    <span>
                      {m.body && m.subject && (
                        <Button
                          variant="default"
                          size="xs"
                          onClick={() => setShown(shown === id ? null : id)}
                        >
                          {shown === id ? "Ukryj treść" : "Pokaż treść"}
                        </Button>
                      )}
                    </span>
                  </div>
                );
              })}
            </Paper>
          </section>
        </>
      )}
      <PresentShow show={presenting} onClose={() => setPresenting(null)} />

      <FormDialog
        opened={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Zresetować dane demo?"
        subtitle="Znikną wszystkie zmiany w trybie demo. Prawdziwych danych to nie dotyczy."
        primary={{
          label: "Zresetuj",
          color: "red",
          onClick: () => reset.mutate(),
          loading: reset.isPending,
        }}
        dirty={false}
      >
        <Stack gap="xs">
          <Text size="sm" fw={600}>
            Wielkość firmy
          </Text>
          <SegmentedControl
            fullWidth
            data={SIZES}
            value={size}
            onChange={setSize}
          />
          <Group gap={4}>
            <Text size="xs" c="dimmed">
              Duża – sprawdzenie list i wyszukiwania przy wielu osobach; reset
              trwa ok. minuty.
            </Text>
          </Group>
        </Stack>
      </FormDialog>
    </Stack>
  );
}
