/*
 * Listy odbiorców (kadry): osobna strona w Komunikacji (makieta „Listy odbiorców – strona”, zaakceptowana 11.2026).
 * Komputer – lista + szczegóły jak Wiadomości / Komunikaty (MasterDetail), skład jako „Lista do zaznaczania” (Wzornik),
 * pasek zapisu jak w edycji szablonu. Telefon – lista w ramce (przesunięcie: Napisz / Edytuj), szczegóły i edycja
 * na osobnych ekranach, wybór jak „Zaznacz kilka osób”.
 */
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Group, Paper, SegmentedControl, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconCheck, IconEdit, IconList, IconMessage, IconPlus, IconSearch, IconSpeakerphone, IconTrash } from "@tabler/icons-react";
import { useNavigate } from "react-router-dom";

import { api, errorText, formatDateTime } from "../api";
import { useIsPhone } from "../lib/device";
import { useUrlOpen } from "../lib/urlState";
import { plural } from "../lib/plural";
import { MasterDetail, useNarrowArea } from "../components/MasterDetail";
import { EmptyState } from "../components/States";
import { InfoRow, ListRow, PageHead, PageTitle, RowMenu, Section, SwipeRow, useMobileHeader, useNavHeightVar, type RowAction } from "../components/Mobile";
import { NameShared, useDeleteList, useRecipientLists, type RecipientList } from "../components/RecipientLists";

type Member = { kind: "person" | "list"; id: number; name: string; number?: string | null };
const osob = (n: number) => `${n} ${plural(n, "osoba", "osoby", "osób")}`;
const initials = (n: string) =>
  n
    .split(/\s+/)
    .map((x) => x[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

export function RecipientListsPage() {
  const phone = useIsPhone();
  const navigate = useNavigate();
  const lists = useRecipientLists();
  const all = lists.data ?? [];
  const [openId, setOpenId] = useUrlOpen();
  const [editing, setEditing] = useState<"new" | number | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "mine" | "shared">("all");
  const remove = useDeleteList(all, () => setOpenId(null));
  const sq = q.trim().toLowerCase();
  // szukanie po nazwie listy albo osobie w niej (znajduje listy, w których ktoś jest)
  const rows = all.filter(
    (l) =>
      (filter === "all" || (filter === "mine" ? l.mine : l.shared)) &&
      (!sq || l.name.toLowerCase().includes(sq) || l.people.some((p) => p.name.toLowerCase().includes(sq))),
  );
  const sel = all.find((l) => l.id === openId) ?? null;
  const writeTo = (l: RecipientList) => navigate(`/wiadomosci?lista=${l.id}`);
  const announce = (l: RecipientList) => navigate(`/komunikaty?lista=${l.id}`);
  const edit = (l: RecipientList) => {
    setOpenId(l.id);
    setEditing(l.id);
  };
  const [pageRef, narrow] = useNarrowArea(phone);
  const editingList = editing === "new" ? null : editing !== null ? all.find((l) => l.id === editing) ?? null : null;
  const inEditor = editing !== null;
  useNavHeightVar(phone);
  useMobileHeader(
    phone && inEditor
      ? { title: editing === "new" ? "Nowa lista" : "Edytuj listę", subtitle: editingList?.name, onBack: () => setEditing(null) }
      : phone && sel
        ? { title: sel.name, subtitle: `${sel.shared ? "Wspólna" : "Prywatna"} · ${osob(sel.people.length)}`, onBack: () => setOpenId(null) }
        : null,
  );
  const sub = (l: RecipientList) => [osob(l.people.length), l.shared ? "Wspólna" : "Prywatna", !l.mine && l.owner_name ? l.owner_name : null].filter(Boolean).join(" · ");
  const editor = inEditor ? <ListEditor key={String(editing)} list={editingList} lists={all} phone={phone} onDone={(id) => { setEditing(null); if (id) setOpenId(id); }} /> : null;
  const detail = sel ? <ListDetail list={sel} lists={all} phone={phone} onEdit={() => setEditing(sel.id)} onWrite={() => writeTo(sel)} onAnnounce={() => announce(sel)} onDelete={() => remove.ask(sel)} /> : null;

  if (phone) {
    if (editor) return editor;
    if (detail) return detail;
    return (
      <Stack gap="md">
        <PageHead title="Listy odbiorców" subtitle={all.length ? `${all.length} ${plural(all.length, "lista", "listy", "list")}` : undefined} action={{ label: "Nowa lista", icon: <IconPlus size={22} />, onClick: () => setEditing("new") }} />
        {!lists.isLoading && !all.length ? (
          <EmptyState title="Nie ma jeszcze list" text="Wybierz kilka osób w „Nowa wiadomość” i „Zapisz jako listę” albo dodaj listę tutaj." action={{ label: "Nowa lista", onClick: () => setEditing("new") }} />
        ) : (
          <div className="ui-group">
            {all.map((l) => {
              const actions: RowAction[] = [
                { label: "Napisz", tone: "accent", icon: <IconMessage size={20} />, onClick: () => writeTo(l) },
                { label: "Edytuj", icon: <IconEdit size={20} />, onClick: () => edit(l) },
                { label: "Komunikat do listy", icon: <IconSpeakerphone size={20} />, menuOnly: true, onClick: () => announce(l) },
              ];
              return (
                <SwipeRow key={l.id} actions={actions} menuTitle={l.name} menuSubtitle={sub(l)}>
                  <ListRow leading={<span className="ui-thread-avatar" aria-hidden><IconList size={20} /></span>} title={l.name} description={sub(l)} onClick={() => setOpenId(l.id)} />
                </SwipeRow>
              );
            })}
          </div>
        )}
      </Stack>
    );
  }

  const head = (
    <PageTitle
      title="Listy odbiorców"
      meta={lists.data ? `${all.length} ${all.length === 1 ? "lista" : all.length % 10 >= 2 && all.length % 10 <= 4 && (all.length % 100 < 10 || all.length % 100 >= 20) ? "listy" : "list"}` : undefined}
      actions={<Button onClick={() => setEditing("new")}>Nowa lista</Button>}
    />
  );
  if (lists.data && all.length === 0 && !inEditor)
    return (
      <Stack gap="lg" ref={pageRef}>
        {head}
        <Paper withBorder radius="md">
          <EmptyState title="Nie ma jeszcze list" text="Wybierz kilka osób w „Nowa wiadomość” i „Zapisz jako listę” albo dodaj listę tutaj." />
        </Paper>
      </Stack>
    );
  const single = narrow;
  const showList = !single || (openId === null && !inEditor);
  const showRight = !single || openId !== null || inEditor;
  return (
    <div ref={pageRef}>
      <MasterDetail
        mobile={false}
        single={single}
        showList={showList}
        showRight={showRight}
        plainDetail
        head={head}
        list={
          <>
            <div className="ui-inbox-tools">
              <TextInput aria-label="Szukaj listy lub osoby" placeholder="Szukaj listy lub osoby" leftSection={<IconSearch size={16} />} value={q} onChange={(e) => setQ(e.currentTarget.value)} />
              <SegmentedControl
                fullWidth
                value={filter}
                onChange={(v) => setFilter(v as typeof filter)}
                data={[
                  { value: "all", label: "Wszystkie" },
                  { value: "mine", label: "Moje" },
                  { value: "shared", label: "Wspólne" },
                ]}
              />
            </div>
            {rows.map((l) => (
              <UnstyledButton key={l.id} className="ui-inrow" data-selected={l.id === openId || undefined} onClick={() => { setEditing(null); setOpenId(l.id); }}>
                <span className="ui-inrow-name">{l.name}</span>
                <span className="ui-inrow-time">{formatDateTime(l.updated_at).slice(0, 5)}</span>
                <span className="ui-inrow-sub">{sub(l)}</span>
              </UnstyledButton>
            ))}
            {!lists.isLoading && !rows.length && (
              <div className="ui-chat-empty">
                <Text size="sm" c="dimmed">
                  {all.length ? "Brak list dla tego wyszukiwania." : "Nie ma jeszcze list. Dodaj pierwszą albo zapisz wybór z „Nowa wiadomość”."}
                </Text>
              </div>
            )}
          </>
        }
        detail={
          editor ??
          detail ?? (
            <div className="ui-chat-empty">
              <Text size="sm" c="dimmed">
                Wybierz listę, żeby zobaczyć skład.
              </Text>
            </div>
          )
        }
      />
    </div>
  );
}

/** Skład i komu dojdzie – szczegóły wybranej listy. */
function ListDetail({ list, lists, phone, onEdit, onWrite, onAnnounce, onDelete }: { list: RecipientList; lists: RecipientList[]; phone: boolean; onEdit: () => void; onWrite: () => void; onAnnounce: () => void; onDelete: () => void }) {
  const inner = list.items.filter((i) => i.kind === "list");
  const persons = list.items.filter((i) => i.kind === "person");
  const rows = (
    <>
      <InfoRow label="Dostanie">
        {osob(list.people.length)}
        {list.without_account > 0 && <span className="ui-warn"> · {list.without_account} bez konta – nie dostaną</span>}
      </InfoRow>
      <InfoRow label="Kto widzi">{list.shared ? "Wszyscy z kadr" : "Tylko autor"}</InfoRow>
      <InfoRow label="Autor">{`${list.owner_name ?? "—"} · zmieniona ${formatDateTime(list.updated_at)}`}</InfoRow>
    </>
  );
  // telefon: pary w ramce (jak Moje dane); komputer: w panelu bez drugiej ramki
  const facts = phone ? <div className="ui-group">{rows}</div> : <div>{rows}</div>;
  const menu = <RowMenu label={list.name} items={[{ label: "Komunikat do listy", icon: <IconSpeakerphone size={16} />, onClick: onAnnounce }]} danger={{ label: "Usuń listę", icon: <IconTrash size={16} />, onClick: onDelete }} />;
  if (phone)
    return (
      <div className="ui-inpage">
        <div className="ui-chat-body ui-form-body">
          {facts}
          {inner.length > 0 && (
            <Section title="Listy">
              <div className="ui-group">
                {inner.map((i) => (
                  <ListRow key={`l${i.id}`} leading={<span className="ui-thread-avatar" aria-hidden><IconList size={20} /></span>} title={i.name} description={`Lista odbiorców · ${osob(lists.find((l) => l.id === i.id)?.people.length ?? 0)}`} />
                ))}
              </div>
            </Section>
          )}
          {persons.length > 0 && (
          <Section title="Osoby">
            <div className="ui-group">
              {persons.map((p) => (
                <ListRow key={`p${p.id}`} leading={<span className="ui-thread-avatar" aria-hidden>{initials(p.name)}</span>} title={p.name} description={p.number ? `nr ${p.number}` : undefined} />
              ))}
            </div>
          </Section>
          )}
          <Group gap="xs">
            <Button variant="default" leftSection={<IconEdit size={16} />} onClick={onEdit}>
              Edytuj
            </Button>
            {menu}
          </Group>
        </div>
        <div className="ui-chat-compose">
          <Button size="lg" fullWidth radius="md" leftSection={<IconMessage size={18} />} onClick={onWrite}>
            Napisz do listy
          </Button>
        </div>
      </div>
    );
  return (
    <Stack gap={0} h="100%" style={{ minHeight: 0 }}>
      <div className="ui-dchat-head">
        <span style={{ flex: 1, minWidth: 0 }}>
          <Text fw={600}>{list.name}</Text>
          <Text size="xs" c="dimmed">
            {list.shared ? "Wspólna" : "Prywatna"}
          </Text>
        </span>
        <Button variant="default" onClick={onWrite}>
          Napisz do listy
        </Button>
        <Button variant="default" onClick={onEdit}>
          Edytuj
        </Button>
        {menu}
      </div>
      <div className="ui-nw-pick ui-cl-paper">
        <Stack gap="md">
          {facts}
          <PickList
            groups={[
              ["Listy", inner.map((i) => ({ key: `l${i.id}`, name: i.name, sub: `Lista odbiorców · ${osob(lists.find((l) => l.id === i.id)?.people.length ?? 0)}` }))],
              ["Osoby", persons.map((p) => ({ key: `p${p.id}`, name: p.name, sub: p.number ? `nr ${p.number}` : "" }))],
            ]}
          />
        </Stack>
      </div>
    </Stack>
  );
}

type PickItem = { key: string; name: string; sub: string; on?: boolean; disabled?: string; toggle?: () => void };

/** „Lista do zaznaczania” z Wzornika (grupy i wiersze jak w Checklistach); bez `toggle` – sam podgląd składu. */
function PickList({ groups }: { groups: [string, PickItem[]][] }) {
  return (
    <div className="ui-cl-list" role="group">
      {groups
        .filter(([, items]) => items.length)
        .flatMap(([label, items]) => {
          const pick = items.some((x) => x.toggle);
          const n = items.filter((x) => x.on).length;
          return [
            <div key={`g:${label}`} className="ui-cl-glabel">
              {label}
              <small>{pick && n ? `Zaznaczone: ${n} z ${items.length}` : items.length}</small>
            </div>,
            ...items.map((x, i) => {
              const body: ReactNode = (
                <>
                  {pick && (
                    <span className="ui-cl-cb" data-on={x.on || undefined} aria-hidden>
                      {x.on && <IconCheck size={14} stroke={3} />}
                    </span>
                  )}
                  <span className="ui-cl-text">
                    <span className="ui-cl-name">{x.name}</span>
                    {(x.disabled || x.sub) && <span className="ui-cl-meta">{x.disabled ?? x.sub}</span>}
                  </span>
                </>
              );
              return (
                <div key={x.key} className="ui-cl-row" data-glast={i === items.length - 1 || undefined}>
                  {pick ? (
                    <button type="button" className="ui-cl-pick" role="checkbox" aria-checked={!!x.on} aria-disabled={!!x.disabled} disabled={!!x.disabled} onClick={x.toggle}>
                      {body}
                    </button>
                  ) : (
                    <div className="ui-cl-pick" style={{ cursor: "default" }}>
                      {body}
                    </div>
                  )}
                </div>
              );
            }),
          ];
        })}
    </div>
  );
}

/** Nowa lista albo edycja: nazwa, kto widzi, skład (listy i osoby) z wyszukiwarką; zapis przez API list odbiorców. */
function ListEditor({ list, lists, phone, onDone }: { list: RecipientList | null; lists: RecipientList[]; phone: boolean; onDone: (id?: number) => void }) {
  const qc = useQueryClient();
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
  const toggle = (m: Member) => setMembers((xs) => (xs.some((x) => x.kind === m.kind && x.id === m.id) ? xs.filter((x) => !(x.kind === m.kind && x.id === m.id)) : [...xs, m]));
  // listy, które zawierają edytowaną (także pośrednio), nie mogą do niej trafić – zapętlenie; serwer sprawdza to samo
  const blocked = (l: RecipientList) => !!list && (l.id === list.id || l.contains.includes(list.id));
  const sq = search.trim().toLowerCase();
  const listItems: PickItem[] = lists
    .filter((l) => (!list || l.id !== list.id) && (!sq || l.name.toLowerCase().includes(sq) || has("list", l.id)))
    .map((l) => ({
      key: `l${l.id}`,
      name: l.name,
      sub: `Lista odbiorców · ${osob(l.people.length)}`,
      on: has("list", l.id),
      disabled: blocked(l) ? "Zawiera tę listę – nie można" : shared && !l.shared && !has("list", l.id) ? "Prywatna – nie pasuje do wspólnej" : undefined,
      toggle: () => toggle({ kind: "list", id: l.id, name: l.name }),
    }));
  // osoby: najpierw te już w liście (zawsze widoczne), potem wyniki wyszukiwania
  const found = (people.data ?? []).slice(0, 12).map((p) => ({ kind: "person" as const, id: p.employee_id, name: p.name, number: p.number }));
  const personRows = [...members.filter((m) => m.kind === "person" && (!sq || m.name.toLowerCase().includes(sq))), ...found.filter((p) => !has("person", p.id))];
  const personItems: PickItem[] = personRows.map((p) => ({ key: `p${p.id}`, name: p.name, sub: p.number ? `nr ${p.number}` : "", on: has("person", p.id), toggle: () => toggle(p) }));
  const total = new Set<number>([...members.filter((m) => m.kind === "person").map((m) => m.id), ...members.filter((m) => m.kind === "list").flatMap((m) => lists.find((l) => l.id === m.id)?.people.map((p) => p.employee_id) ?? [])]);
  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), shared, employee_ids: members.filter((m) => m.kind === "person").map((m) => m.id), list_ids: members.filter((m) => m.kind === "list").map((m) => m.id) };
      return list ? api<RecipientList>(`/recipient-lists/${list.id}`, { method: "PUT", body }) : api<RecipientList>("/recipient-lists", { method: "POST", body });
    },
    onSuccess: (l) => {
      qc.invalidateQueries({ queryKey: ["recipient-lists"] });
      notifications.show({ color: "green", message: `Zapisano listę „${l.name}”.` });
      onDone(l.id);
    },
    onError: (e) => setError(errorText(e)),
  });
  const can = !!name.trim() && members.length > 0;
  const fields = (
    <>
      {error && <Alert color="red">{error}</Alert>}
      <NameShared name={name} setName={setName} shared={shared} setShared={setShared} phone={phone} lockedBy={list && !list.mine ? list.owner_name : undefined} />
      <TextInput size={phone ? "md" : "sm"} label="Skład" placeholder="Szukaj osoby lub listy" leftSection={<IconSearch size={16} />} value={search} onChange={(e) => setSearch(e.currentTarget.value)} />
    </>
  );
  const summary = `Dostanie: ${osob(total.size)}`;
  if (phone) {
    const row = (x: PickItem, icon: ReactNode) => (
      <ListRow key={x.key} pressed={!!x.on} muted={!!x.disabled} onClick={x.disabled ? undefined : x.toggle} leading={<span style={{ display: "flex", alignItems: "center", gap: 12 }}><span className="ui-check" data-on={x.on || undefined} aria-hidden>{x.on && <IconCheck size={16} stroke={3} />}</span>{icon}</span>} title={x.name} description={x.disabled ?? x.sub} />
    );
    return (
      <div className="ui-inpage">
        <div className="ui-chat-body ui-form-body">
          {fields}
          {listItems.length > 0 && (
            <Section title="Listy">
              <div className="ui-group">{listItems.map((x) => row(x, <span className="ui-thread-avatar" aria-hidden><IconList size={20} /></span>))}</div>
            </Section>
          )}
          {personItems.length > 0 && (
            <Section title="Osoby">
              <div className="ui-group">{personItems.map((x) => row(x, <span className="ui-thread-avatar" aria-hidden>{initials(x.name)}</span>))}</div>
            </Section>
          )}
        </div>
        <div className="ui-chat-compose">
          <Button size="lg" fullWidth radius="md" loading={save.isPending} disabled={!can} onClick={() => save.mutate()}>
            {members.length ? `Zapisz · ${total.size} os.` : "Zapisz"}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <Stack gap={0} h="100%" style={{ minHeight: 0 }}>
      <div className="ui-dchat-head">
        <span style={{ flex: 1, minWidth: 0 }}>
          <Text fw={600}>{list ? "Edytuj listę" : "Nowa lista odbiorców"}</Text>
          {list && (
            <Text size="xs" c="dimmed">
              {list.name}
            </Text>
          )}
        </span>
      </div>
      <div className="ui-nw-pick ui-cl-paper">
        <Stack gap="md">
          {fields}
          <PickList
            groups={[
              ["Listy", listItems],
              ["Osoby", personItems],
            ]}
          />
        </Stack>
      </div>
      <div className="ui-tpe-save">
        <Text size="sm" c="dimmed">
          {summary}
        </Text>
        <Group gap="xs" wrap="nowrap">
          <Button variant="default" onClick={() => onDone(list?.id)}>
            Anuluj
          </Button>
          <Button loading={save.isPending} disabled={!can} onClick={() => save.mutate()}>
            Zapisz
          </Button>
        </Group>
      </div>
    </Stack>
  );
}
