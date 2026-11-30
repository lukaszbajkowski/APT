/*
 * Listy odbiorców wiadomości (kadry) – zapisane zestawy osób i innych list do szybkiego wybierania w „Do”.
 * „Tylko dla mnie” albo „Dla wszystkich z kadr”; lista może zawierać inne listy, ale nie siebie samą
 * (także pośrednio) – takie listy są w podpowiedziach wyłączone, serwer sprawdza to samo.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Popover, SegmentedControl, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";

import { api, errorText } from "../api";
import { useIsPhone } from "../lib/device";
import { useConfirm } from "../lib/confirm";
import { FormDialog } from "./Mobile";

export type RecipientList = {
  id: number;
  name: string;
  shared: boolean;
  mine: boolean;
  owner_name: string | null;
  updated_at: string;
  items: { kind: "person" | "list"; id: number; name: string; number: string | null }[];
  people: { employee_id: number; name: string; number: string }[];
  without_account: number;
  contains: number[];
};

export function useRecipientLists(enabled = true) {
  return useQuery({ queryKey: ["recipient-lists"], queryFn: () => api<RecipientList[]>("/recipient-lists"), enabled });
}

/** Nazwa + kto widzi – wspólne pola zapisu i edycji. */
export function NameShared({ name, setName, shared, setShared, phone, lockedBy }: { name: string; setName: (v: string) => void; shared: boolean; setShared: (v: boolean) => void; phone?: boolean; /** cudza lista – „kto widzi” zmienia tylko autor */ lockedBy?: string | null }) {
  return (
    <>
      <TextInput size={phone ? "md" : "sm"} label="Nazwa" placeholder="Np. Brygadziści – zmiana A" maxLength={120} value={name} onChange={(e) => setName(e.currentTarget.value)} />
      <Stack gap={4}>
        <Text size="sm" fw={600}>
          Kto widzi
        </Text>
        <SegmentedControl
          fullWidth
          size={phone ? "md" : "sm"}
          value={shared ? "shared" : "mine"}
          onChange={(v) => setShared(v === "shared")}
          disabled={lockedBy !== undefined}
          data={[
            { value: "mine", label: "Tylko ja" },
            { value: "shared", label: "Wszyscy z kadr" },
          ]}
        />
        {lockedBy !== undefined && (
          <Text size="xs" c="dimmed">
            Zmienia tylko autor{lockedBy ? `: ${lockedBy}` : ""}.
          </Text>
        )}
      </Stack>
    </>
  );
}

/** „Zapisz jako listę” pod polem „Do”: bieżący wybór (osoby i dodane listy) jako nowa lista. */
export function SaveAsList({ employeeIds, listIds }: { employeeIds: number[]; listIds: number[] }) {
  const phone = useIsPhone();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api<RecipientList>("/recipient-lists", { method: "POST", body: { name: name.trim(), shared, employee_ids: employeeIds, list_ids: listIds } }),
    onSuccess: (l) => {
      qc.invalidateQueries({ queryKey: ["recipient-lists"] });
      notifications.show({ color: "green", message: `Zapisano listę „${l.name}”.` });
      setOpen(false);
      setName("");
      setError(null);
    },
    onError: (e) => setError(errorText(e)),
  });
  const link = (
    <button type="button" className="ui-chat-link" onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={open}>
      Zapisz jako listę
    </button>
  );
  const form = (
    <Stack gap="sm">
      {error && <Alert color="red">{error}</Alert>}
      <NameShared name={name} setName={setName} shared={shared} setShared={setShared} phone={phone} />
    </Stack>
  );
  if (phone)
    return (
      <>
        {link}
        <FormDialog opened={open} onClose={() => setOpen(false)} title="Zapisz jako listę odbiorców" primary={{ label: "Zapisz listę", onClick: () => save.mutate(), loading: save.isPending, disabled: !name.trim() }}>
          {form}
        </FormDialog>
      </>
    );
  return (
    <Popover opened={open} onChange={setOpen} position="bottom-start" shadow="lg" radius="md" width={340} trapFocus closeOnEscape transitionProps={{ transition: "pop", duration: 180 }}>
      <Popover.Target>{link}</Popover.Target>
      <Popover.Dropdown p="md">
        <Text fw={600} mb="sm">
          Zapisz jako listę odbiorców
        </Text>
        {form}
        <div className="ui-mich-actions" style={{ marginTop: "var(--s-4)" }}>
          <Button variant="default" size="sm" onClick={() => setOpen(false)}>
            Anuluj
          </Button>
          <Button size="sm" loading={save.isPending} disabled={!name.trim()} onClick={() => save.mutate()}>
            Zapisz listę
          </Button>
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}

/** Usuwanie listy z potwierdzeniem – z menu wiersza i z okna edycji. */
export function useDeleteList(lists: RecipientList[], onDone?: () => void) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const del = useMutation({
    mutationFn: (l: RecipientList) => api(`/recipient-lists/${l.id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["recipient-lists"] });
      onDone?.();
    },
    onError: (e) => notifications.show({ color: "red", message: errorText(e) }),
  });
  const ask = (l: RecipientList) => {
    const parents = lists.filter((x) => x.contains.includes(l.id) && x.items.some((i) => i.kind === "list" && i.id === l.id));
    confirm({
      title: `Usunąć listę „${l.name}”?`,
      message: parents.length ? `Zniknie też z list: ${parents.map((p) => `„${p.name}”`).join(", ")}. Wysłane wiadomości zostają.` : "Wysłane wiadomości zostają.",
      confirmLabel: "Usuń listę",
      danger: true,
    }).then((ok) => ok && del.mutate(l));
  };
  return { ask, pending: del.isPending };
}
