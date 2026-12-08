import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Group, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconMail, IconPhone } from "@tabler/icons-react";

import { api, errorText, formatPhone, phoneCountry, type Employee } from "../api";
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
            {isMail ? t("E-mail") : kind === "abroad" ? t("Telefon zagraniczny") : t("Telefon polski")}:{" "}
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
