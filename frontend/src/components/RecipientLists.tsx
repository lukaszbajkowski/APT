/*
 * Listy odbiorców wiadomości (kadry) – zapisane zestawy osób i innych list do szybkiego wybierania w „Do”.
 * „Tylko dla mnie” albo „Dla wszystkich z kadr”; lista może zawierać inne listy, ale nie siebie samą
 * (także pośrednio) – takie listy są w podpowiedziach wyłączone, serwer sprawdza to samo.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Popover, SegmentedControl, Select, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconEdit, IconList, IconTrash, IconX } from "@tabler/icons-react";

import { api, errorText } from "../api";
import { useIsPhone } from "../lib/device";
import { useConfirm } from "../lib/confirm";
import { FormDialog, ListRow, RowMenu, StatusBadge } from "./Mobile";

export type RecipientList = {
  id: number;
  name: string;
  shared: boolean;
  mine: boolean;
  owner_name: string | null;
  items: { kind: "person" | "list"; id: number; name: string; number: string | null }[];
  people: { employee_id: number; name: string; number: string }[];
  without_account: number;
  contains: number[];
};

export function useRecipientLists(enabled = true) {
  return useQuery({ queryKey: ["recipient-lists"], queryFn: () => api<RecipientList[]>("/recipient-lists"), enabled });
}

const osob = (n: number) => `${n} os.`;

/** Nazwa + kto widzi – wspólne pola zapisu i edycji. */
function NameShared({ name, setName, shared, setShared, phone, lockedBy }: { name: string; setName: (v: string) => void; shared: boolean; setShared: (v: boolean) => void; phone?: boolean; /** cudza lista – „kto widzi” zmienia tylko autor */ lockedBy?: string | null }) {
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

type Member = { kind: "person" | "list"; id: number; name: string; number?: string | null };

/** Usuwanie listy z potwierdzeniem – z menu wiersza i z okna edycji. */
function useDeleteList(lists: RecipientList[], onDone?: () => void) {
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

/** Edycja (albo nowa) lista: nazwa, kto widzi, odbiorcy – osoby i inne listy z jednego pola podpowiedzi. */
function ListEditor({ list, lists, onClose }: { list: RecipientList | null; lists: RecipientList[]; onClose: () => void }) {
  const phone = useIsPhone();
  const qc = useQueryClient();
  const remove = useDeleteList(lists, onClose);
  const [name, setName] = useState(list?.name ?? "");
  const [shared, setShared] = useState(list?.shared ?? false);
  const [members, setMembers] = useState<Member[]>(list?.items.map((i) => ({ kind: i.kind, id: i.id, name: i.name, number: i.number })) ?? []);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const people = useQuery({
    queryKey: ["thread-people", search],
    queryFn: () => api<{ employee_id: number; number: string; name: string }[]>(`/employee-accounts?status_filter=active&q=${encodeURIComponent(search)}`),
  });
  const has = (kind: Member["kind"], id: number) => members.some((m) => m.kind === kind && m.id === id);
  // listy, które zawierają edytowaną (także pośrednio), nie mogą trafić do niej – zapętlenie
  const blocked = (l: RecipientList) => !!list && (l.id === list.id || l.contains.includes(list.id));
  const q = search.trim().toLowerCase();
  const listOpts = lists
    .filter((l) => !has("list", l.id) && (!q || l.name.toLowerCase().includes(q)))
    .map((l) => ({
      value: `l:${l.id}`,
      label: blocked(l) ? `${l.name} – zawiera tę listę, nie można` : shared && !l.shared ? `${l.name} – prywatna, nie pasuje do wspólnej` : `${l.name} · ${osob(l.people.length)}`,
      disabled: blocked(l) || (shared && !l.shared),
    }));
  const personOpts = (people.data ?? []).filter((p) => !has("person", p.employee_id)).map((p) => ({ value: `p:${p.employee_id}`, label: `${p.name} · ${p.number}` }));
  // podgląd sumy: osoby wprost + osoby z dodanych list, bez powtórzeń
  const total = new Set<number>([...members.filter((m) => m.kind === "person").map((m) => m.id), ...members.filter((m) => m.kind === "list").flatMap((m) => lists.find((l) => l.id === m.id)?.people.map((p) => p.employee_id) ?? [])]);
  const missing = members.filter((m) => m.kind === "list").reduce((s, m) => s + (lists.find((l) => l.id === m.id)?.without_account ?? 0), 0);
  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), shared, employee_ids: members.filter((m) => m.kind === "person").map((m) => m.id), list_ids: members.filter((m) => m.kind === "list").map((m) => m.id) };
      return list ? api<RecipientList>(`/recipient-lists/${list.id}`, { method: "PUT", body }) : api<RecipientList>("/recipient-lists", { method: "POST", body });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["recipient-lists"] });
      notifications.show({ color: "green", message: "Zapisano listę." });
      onClose();
    },
    onError: (e) => setError(errorText(e)),
  });
  return (
    <FormDialog
      opened
      onClose={onClose}
      title={list ? "Edytuj listę" : "Nowa lista odbiorców"}
      subtitle={list?.name}
      primary={{ label: "Zapisz", onClick: () => save.mutate(), loading: save.isPending, disabled: !name.trim() || !members.length }}
    >
      <Stack gap="sm">
        {error && <Alert color="red">{error}</Alert>}
        <NameShared name={name} setName={setName} shared={shared} setShared={setShared} phone={phone} lockedBy={list && !list.mine ? list.owner_name : undefined} />
        <Stack gap={4}>
          <Text size="sm" fw={600}>
            Odbiorcy
          </Text>
          {members.length > 0 && (
            <div className="ui-nw-to">
              {members.map((m) => (
                <span className="ui-nw-chip" key={`${m.kind}${m.id}`}>
                  {m.kind === "list" && <IconList size={14} aria-hidden />}
                  {m.name}
                  {m.kind === "list" && <span className="ui-nw-no">· {osob(lists.find((l) => l.id === m.id)?.people.length ?? 0)}</span>}
                  <UnstyledButton className="ui-nw-chipx" onClick={() => setMembers((xs) => xs.filter((x) => x !== m))} aria-label={`Usuń z listy – ${m.name}`}>
                    <IconX size={14} />
                  </UnstyledButton>
                </span>
              ))}
            </div>
          )}
          <Select
            size={phone ? "md" : "sm"}
            aria-label="Dopisz osobę lub listę"
            placeholder="Dopisz osobę lub listę"
            searchable
            data={[
              ...(listOpts.length ? [{ group: "Listy odbiorców", items: listOpts }] : []),
              ...(personOpts.length ? [{ group: "Osoby", items: personOpts }] : []),
            ]}
            value={null}
            onChange={(v) => {
              if (!v) return;
              const [k, raw] = v.split(":");
              const id = Number(raw);
              if (k === "l") {
                const l = lists.find((x) => x.id === id);
                if (l) setMembers((xs) => [...xs, { kind: "list", id, name: l.name }]);
              } else {
                const p = people.data?.find((x) => x.employee_id === id);
                if (p) setMembers((xs) => [...xs, { kind: "person", id, name: p.name, number: p.number }]);
              }
              setSearch("");
            }}
            searchValue={search}
            onSearchChange={setSearch}
            nothingFoundMessage="Brak osoby lub listy"
            filter={({ options }) => options}
            comboboxProps={{ withinPortal: true }}
          />
          <Text size="sm" c="dimmed">
            Razem {osob(total.size)} (bez powtórzeń)
          </Text>
          {missing > 0 && <span className="ui-hint-warn">{missing} bez konta – nie dostaną wiadomości.</span>}
        </Stack>
        {list && (
          <Button
            variant="subtle"
            color="red"
            leftSection={<IconTrash size={16} />}
            style={{ alignSelf: "flex-start" }}
            loading={remove.pending}
            onClick={() => remove.ask(list)}
          >
            Usuń listę
          </Button>
        )}
      </Stack>
    </FormDialog>
  );
}

/** Okno „Listy odbiorców”: wszystkie widoczne listy, nowa lista, edycja i usuwanie. */
export function RecipientListsDialog({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const lists = useRecipientLists(opened);
  const [editing, setEditing] = useState<RecipientList | "new" | null>(null);
  const rows = lists.data ?? [];
  const remove = useDeleteList(rows);
  return (
    <>
      <FormDialog opened={opened && !editing} onClose={onClose} title="Listy odbiorców" subtitle="Do szybkiego wybierania w polu „Do”" cancel={false} primary={{ label: "Nowa lista", onClick: () => setEditing("new") }}>
        {lists.isLoading ? null : rows.length === 0 ? (
          <Text size="sm" c="dimmed">
            Nie ma jeszcze list. Wybierz kilka osób w „Nowa wiadomość” i kliknij „Zapisz jako listę” albo dodaj listę tutaj.
          </Text>
        ) : (
          <div className="ui-group">
            {rows.map((l) => (
              <ListRow
                key={l.id}
                leading={<IconList size={20} aria-hidden />}
                title={l.name}
                description={[
                  osob(l.people.length),
                  l.items.some((i) => i.kind === "list") ? `zawiera: ${l.items.filter((i) => i.kind === "list").map((i) => i.name).join(", ")}` : null,
                  l.without_account ? `${l.without_account} bez konta` : null,
                  !l.mine && l.owner_name ? `autor: ${l.owner_name}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                trailing={
                  <span style={{ display: "flex", gap: "var(--s-2)", alignItems: "center", flex: "none" }}>
                    <StatusBadge tone="neutral">{l.shared ? "Wspólna" : "Twoja"}</StatusBadge>
                    <RowMenu label={l.name} items={[{ label: "Edytuj", icon: <IconEdit size={16} />, onClick: () => setEditing(l) }]} danger={{ label: "Usuń", icon: <IconTrash size={16} />, onClick: () => remove.ask(l) }} />
                  </span>
                }
              />
            ))}
          </div>
        )}
      </FormDialog>
      {editing && <ListEditor list={editing === "new" ? null : editing} lists={rows} onClose={() => setEditing(null)} />}
    </>
  );
}

