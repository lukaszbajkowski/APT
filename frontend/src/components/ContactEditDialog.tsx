import { useEffect, useState } from "react";
import { Alert, Stack, TextInput } from "@mantine/core";
import { PhoneFlag } from "./PhoneFlag";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, errorText, phoneCountry, phoneNeedsCountry } from "../api";
import { FormDialog } from "./Mobile";

/** Kadry wpisują telefon i e-mail pracownika (zapis bez kodu – kontakt niepotwierdzony). Puste pole usuwa kontakt. */
export function ContactEditDialog({
  employeeId,
  opened,
  onClose,
  phone,
  email,
}: {
  employeeId: number;
  opened: boolean;
  onClose: () => void;
  phone: string | null;
  email: string | null;
}) {
  const qc = useQueryClient();
  const [p, setP] = useState(phone ?? "");
  const [m, setM] = useState(email ?? "");
  useEffect(() => {
    if (opened) {
      setP(phone ?? "");
      setM(email ?? "");
    }
  }, [opened, phone, email]);
  const save = useMutation({
    mutationFn: async () => {
      const put = (kind: string, old: string | null, v: string) => {
        const value = v.trim();
        if (value === (old ?? "")) return Promise.resolve();
        return value
          ? api(`/employees/${employeeId}/contact/${kind}`, { method: "PUT", body: { value } })
          : api(`/employees/${employeeId}/contact/${kind}`, { method: "DELETE" });
      };
      await put("phone", phone, p);
      await put("email", email, m);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["employee", employeeId] });
      void qc.invalidateQueries({ queryKey: ["employee", String(employeeId)] });
      void qc.invalidateQueries({ queryKey: ["employee-accounts"] });
      onClose();
    },
  });
  return (
    <FormDialog
      opened={opened}
      onClose={onClose}
      title="Kontakt"
      subtitle="Wpisany tutaj kontakt jest niepotwierdzony – pracownik może go potwierdzić kodem. Aby usunąć wpis, wyczyść pole."
      dirty={p !== (phone ?? "") || m !== (email ?? "")}
      primary={{ label: "Zapisz", loading: save.isPending, onClick: () => save.mutate() }}
    >
      <Stack gap={12}>
        {save.isError && <Alert color="red">{errorText(save.error)}</Alert>}
        <TextInput label="Telefon" type="tel" autoComplete="off" leftSection={phoneCountry(p) ? <PhoneFlag value={p} /> : undefined} description={phoneNeedsCountry(p) ? "Dopisz kierunkowy kraju, np. +49 151 12345678 – z samym zerem nie wiadomo, z jakiego kraju jest numer." : undefined} value={p} onChange={(e) => setP(e.currentTarget.value)} />
        <TextInput label="E-mail" type="email" autoComplete="off" value={m} onChange={(e) => setM(e.currentTarget.value)} />
      </Stack>
    </FormDialog>
  );
}
