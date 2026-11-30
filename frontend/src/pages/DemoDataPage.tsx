/* Dane demo (tylko piaskownica, administrator): ile danych jest, kiedy reset, hurtowe dodawanie i reset od razu. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconRefresh, IconUsersPlus } from "@tabler/icons-react";

import { api, errorText, formatDate } from "../api";
import { useAuth } from "../auth";
import { InfoRow, PageHead, PageTitle, RowMenu } from "../components/Mobile";
import { useConfirm } from "../lib/confirm";
import { useIsPhone } from "../lib/device";

type Status = { employees: number; last_reset: string | null; reset_hour: number };

export function DemoDataPage() {
  const { me } = useAuth();
  const phone = useIsPhone();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const status = useQuery({ queryKey: ["demo-status"], queryFn: () => api<Status>("/demo/status"), enabled: !!me?.demo });
  const add = useMutation({
    mutationFn: () => api<{ added: number }>("/demo/employees", { method: "POST", body: { count: 20 } }),
    onSuccess: (r) => {
      qc.invalidateQueries();
      notifications.show({ color: "green", message: `Dodano losowych pracowników: ${r.added}.` });
    },
    onError: (e) => notifications.show({ color: "red", message: errorText(e) }),
  });
  const reset = useMutation({
    mutationFn: () => api("/demo/reset", { method: "POST" }),
    // reset czyści też sesje – serwer daje nową, strona wczytuje się od nowa
    onSuccess: () => window.location.assign("/"),
    onError: (e) => notifications.show({ color: "red", message: errorText(e) }),
  });
  const askReset = () =>
    confirm({
      title: "Zresetować dane demo?",
      message: "Znikną wszystkie zmiany w trybie demo – wróci 40 losowych pracowników. Prawdziwych danych to nie dotyczy.",
      confirmLabel: "Zresetuj",
      danger: true,
    }).then((ok) => ok && reset.mutate());

  if (!me?.demo) return <Text c="dimmed">Ten ekran działa tylko w trybie demo.</Text>;
  const s = status.data;
  const next = s ? `${String(s.reset_hour).padStart(2, "0")}:00` : "";
  const title = "Dane demo";
  const description = "Hurtowe dane do pokazów i reset bez czekania do nocy. Dotyczy tylko trybu demo.";
  const addLabel = "Dodaj 20 losowych pracowników";
  return (
    <Stack gap={phone ? 24 : "lg"}>
      {phone ? (
        <PageHead
          title={title}
          subtitle={description}
          action={{ label: addLabel, icon: <IconUsersPlus size={20} />, onClick: () => add.mutate() }}
          extra={{ label: "Zresetuj dane demo", icon: <IconRefresh size={20} />, onClick: askReset }}
        />
      ) : (
        <PageTitle
          title={title}
          description={description}
          actions={
            <>
              <Button leftSection={<IconUsersPlus size={16} />} loading={add.isPending} onClick={() => add.mutate()}>
                {addLabel}
              </Button>
              <RowMenu label={title} items={[]} danger={{ label: "Zresetuj dane demo…", icon: <IconRefresh size={16} />, onClick: askReset }} />
            </>
          }
        />
      )}
      <div style={{ maxWidth: phone ? undefined : 480 }}>
        <InfoRow label="Pracownicy">{s ? s.employees : "…"}</InfoRow>
        <InfoRow label="Ostatni reset">{s ? (s.last_reset ? formatDate(s.last_reset) : "jeszcze nie było") : "…"}</InfoRow>
        <InfoRow label="Reset automatyczny">{s ? `codziennie o ${next}` : "…"}</InfoRow>
      </div>
    </Stack>
  );
}
