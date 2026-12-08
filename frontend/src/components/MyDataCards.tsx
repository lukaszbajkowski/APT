import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Avatar, Button, Card, Group, Stack, Table, Text, TextInput, Title } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconCamera, IconMail, IconPhone } from "@tabler/icons-react";

import { api, errorText, formatDate, formatPhone, phoneCountry, withAcct, type Employee } from "../api";
import { PhoneFlag } from "./PhoneFlag";
import { phoneHint } from "./PhoneField";
import { useT } from "../lib/i18n";
import { PhotoEditor } from "./PhotoEditor";
import { useConfirm } from "../lib/confirm";
import { StatusBadge, badgeTone } from "./Mobile";

export interface MyEmployee {
  number: string;
  first_name: string;
  last_name: string;
  sex: string | null;
  birth_date: string | null;
  pesel_masked: string | null;
  country: string | null;
  agency: string | null;
  department: string | null;
  position: string | null;
  hire_date: string | null;
  termination_date: string | null;
  status: string;
  has_photo: boolean;
  photo_version: string | null;
  phone: string | null;
  phone_verified: boolean;
  phone_abroad: string | null;
  phone_abroad_verified: boolean;
  email: string | null;
  email_verified: boolean;
  has_passkey: boolean;
}

interface History {
  periods: { hire_date: string | null; termination_date: string | null; agency: string | null; department: string | null; position: string | null; current: boolean }[];
  assignments: { valid_from: string; agency: string | null; department: string | null; position: string | null }[];
}

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  const t = useT();
  return (
    <Group justify="space-between" wrap="nowrap" align="flex-start">
      <Text size="sm" c="dimmed">
        {t(label)}
      </Text>
      <Text size="sm" ta="right">
        {value || "—"}
      </Text>
    </Group>
  );
}

export function ContactEditor({
  kind,
  current,
  verified,
  base = "/me/contact",
  queryKey = ["my-employee"],
}: {
  kind: "phone" | "abroad" | "email";
  current: string | null;
  verified: boolean;
  base?: string;
  queryKey?: unknown[];
}) {
  const qc = useQueryClient();
  const t = useT();
  const [value, setValue] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isMail = kind === "email";
  const done = (data: unknown) => {
    qc.setQueryData(queryKey, data);
    setSentTo(null);
    setValue("");
    setCode("");
    setError(null);
  };
  const start = useMutation({
    mutationFn: () => api<{ sent_to: string }>(`${base}/${kind}/start`, { method: "POST", body: { value } }),
    onSuccess: (r) => {
      setError(null);
      setSentTo(r.sent_to);
    },
    onError: (e) => setError(errorText(e)),
  });
  const confirm = useMutation({
    mutationFn: () => api<unknown>(`${base}/${kind}/confirm`, { method: "POST", body: { code } }),
    onSuccess: (d) => {
      done(d);
      notifications.show({ color: "green", message: isMail ? t("Zapisano adres e-mail.") : t("Zapisano numer telefonu.") });
    },
    onError: (e) => setError(errorText(e)),
  });
  const ask = useConfirm();
  const remove = useMutation({
    mutationFn: () => api<unknown>(`${base}/${kind}`, { method: "DELETE" }),
    onSuccess: done,
    onError: (e) => setError(errorText(e)),
  });
  return (
    <Stack gap="xs">
      <Group justify="space-between">
        <Group gap="xs">
          {isMail ? <IconMail size={18} /> : <IconPhone size={18} />}
          <Text size="sm" fw={500}>
            {isMail ? t("E-mail") : kind === "abroad" ? t("Telefon zagraniczny") : t("Telefon w Polsce")}:{" "}
            {current && !isMail ? (
              <span className="ui-phone-num">
                <PhoneFlag value={current} />
                {formatPhone(current)}
              </span>
            ) : (
              (current ?? t("nie podano"))
            )}
          </Text>
          {current && <StatusBadge tone={badgeTone(verified ? "green" : "gray")}>{verified ? t("Potwierdzony") : t("Niepotwierdzony")}</StatusBadge>}
        </Group>
        {current && (
          <Button size="xs" variant="subtle" color="red" loading={remove.isPending} onClick={() => ask({ title: "Usunąć dane?", message: "Usunąć ten wpis z Twoich danych?", confirmLabel: "Usuń", danger: true }).then((ok) => ok && remove.mutate())}>
            {t("Usuń")}
          </Button>
        )}
      </Group>
      {error && <Alert color="red">{error}</Alert>}
      {sentTo ? (
        <Group align="flex-end">
          <TextInput
            label={
              <span className="ui-phone-num">
                {!isMail && <PhoneFlag value={value} />}
                {t("Kod wysłany na {to}", { to: sentTo })}
              </span>
            }
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(e.currentTarget.value)}
          />
          <Button loading={confirm.isPending} disabled={code.length < 4} onClick={() => confirm.mutate()}>
            {t("Potwierdź")}
          </Button>
          <Button variant="default" onClick={() => setSentTo(null)}>
            {t("Anuluj")}
          </Button>
        </Group>
      ) : (
        <Group align="flex-end">
          <TextInput
            label={current ? t("Nowa wartość") : isMail ? t("Adres e-mail") : t("Numer telefonu")}
            type={isMail ? "email" : "tel"}
            leftSection={!isMail && phoneCountry(value) ? <PhoneFlag value={value} /> : undefined}
            description={!isMail && phoneHint(value, kind === "abroad") ? t(phoneHint(value, kind === "abroad")!) : undefined}
            value={value}
            onChange={(e) => setValue(e.currentTarget.value)}
          />
          <Button loading={start.isPending} disabled={value.length < 3} onClick={() => start.mutate()}>
            {t("Wyślij kod")}
          </Button>
        </Group>
      )}
    </Stack>
  );
}

export function MyDataCards() {
  const t = useT();
  const [, setParams] = useSearchParams();
  const setPhotoOpen = (v: boolean) => setParams(v ? { zdjecie: "1" } : {});
  const mine = useQuery({ queryKey: ["my-employee"], queryFn: () => api<MyEmployee>("/me/employee"), refetchInterval: 30_000, refetchOnWindowFocus: true });
  const history = useQuery({ queryKey: ["my-history"], queryFn: () => api<History>("/me/history"), refetchInterval: 60_000, refetchOnWindowFocus: true });
  const d = mine.data;
  if (!d) return null;
  return (
    <>
      <Card withBorder padding="lg">
        <Group align="flex-start" wrap="nowrap">
          <Stack align="center" gap="xs">
            <Avatar size={96} radius="md" variant="light" alt={t("Twoje zdjęcie")} src={d.has_photo ? withAcct(`/api/me/photo?v=${d.photo_version}`) : null}>
              {d.first_name[0]}
              {d.last_name[0]}
            </Avatar>
            <Button size="xs" variant="light" leftSection={<IconCamera size={14} />} onClick={() => setPhotoOpen(true)}>
              {d.has_photo ? t("Zmień zdjęcie") : t("Dodaj zdjęcie")}
            </Button>
          </Stack>
          <Stack gap={4} style={{ flex: 1 }}>
            <Title order={2} size="h4">
              {d.first_name} {d.last_name}
            </Title>
            <Row label="Numer ewidencyjny" value={d.number} />
            <Row label="Data urodzenia" value={d.birth_date ? formatDate(d.birth_date) : null} />
            <Row label="PESEL" value={d.pesel_masked} />
            <Row label="Obywatelstwo" value={d.country} />
            <Row label="Agencja" value={d.agency} />
            <Row label="Wydział" value={d.department} />
            <Row label="Stanowisko" value={d.position} />
            <Row label="Zatrudniony od" value={d.hire_date ? formatDate(d.hire_date) : null} />
            <Text size="xs" c="dimmed" mt="xs">
              {t("Imię, nazwisko, obywatelstwo, płeć i PESEL zmieniają wyłącznie kadry – zgłoś to poza aplikacją.")}
            </Text>
          </Stack>
        </Group>
      </Card>
      <Card withBorder padding="lg" id="kontakt">
        <Title order={2} size="h4" mb="xs">
          {t("Dane kontaktowe")}
        </Title>
        <Text size="xs" c="dimmed" mb="sm">
          {t("Widzą je tylko kadry i administrator. Zmiana wymaga kodu wysłanego na nowy numer lub adres.")}
        </Text>
        <Stack>
          <ContactEditor kind="phone" current={d.phone} verified={d.phone_verified} />
          <ContactEditor kind="abroad" current={d.phone_abroad} verified={d.phone_abroad_verified} />
          <ContactEditor kind="email" current={d.email} verified={d.email_verified} />
        </Stack>
      </Card>
      {history.data && (history.data.periods.length > 0 || history.data.assignments.length > 0) && (
        <Card withBorder padding="lg">
          <Title order={2} size="h4" mb="xs">
            {t("Historia zatrudnienia")}
          </Title>
          <Table.ScrollContainer minWidth={420}>
            <Table fz="sm">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>{t("Okres")}</Table.Th>
                  <Table.Th>{t("Agencja")}</Table.Th>
                  <Table.Th>{t("Wydział")}</Table.Th>
                  <Table.Th>{t("Stanowisko")}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {history.data.periods.map((p, i) => (
                  <Table.Tr key={i}>
                    <Table.Td>
                      {p.hire_date ? formatDate(p.hire_date) : "?"} – {p.termination_date ? formatDate(p.termination_date) : t("obecnie")}
                    </Table.Td>
                    <Table.Td>{p.agency ?? "—"}</Table.Td>
                    <Table.Td>{p.department ?? "—"}</Table.Td>
                    <Table.Td>{p.position ?? "—"}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          {history.data.assignments.length > 0 && (
            <>
              <Text size="sm" fw={500} mt="md" mb={4}>
                {t("Zmiany wydziału i stanowiska")}
              </Text>
              <Table fz="sm">
                <Table.Tbody>
                  {history.data.assignments.map((a, i) => (
                    <Table.Tr key={i}>
                      <Table.Td>{t("od {date}", { date: formatDate(a.valid_from) })}</Table.Td>
                      <Table.Td>{a.department ?? "—"}</Table.Td>
                      <Table.Td>{a.position ?? "—"}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </>
          )}
        </Card>
      )}
      <MyPhotoEditor />
    </>
  );
}

/** Edytor własnego zdjęcia – otwiera go parametr ?zdjecie=1 (strona główna, „Moje dane”). */
export function MyPhotoEditor() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const mine = useQuery({ queryKey: ["my-employee"], queryFn: () => api<MyEmployee>("/me/employee") });
  const d = mine.data;
  if (!d) return null;
  const asEmployee = { id: 0, first_name: d.first_name, last_name: d.last_name } as unknown as Employee;
  return (
    <PhotoEditor
      employee={asEmployee}
      opened={params.get("zdjecie") === "1"}
      onClose={() =>
        setParams((p) => {
          const n = new URLSearchParams(p);
          n.delete("zdjecie");
          return n;
        })
      }
      endpoint="/me/photo"
      onSaved={() => qc.invalidateQueries({ queryKey: ["my-employee"] })}
    />
  );
}
