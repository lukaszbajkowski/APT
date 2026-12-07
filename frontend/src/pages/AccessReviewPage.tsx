import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ActionIcon,
  Alert,
  Button,
  Group,
  Menu,
  SegmentedControl,
  Stack,
  Text,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconAlertTriangle, IconDots } from "@tabler/icons-react";

import { Select } from "../components/AptSelect";
import { useAuth } from "../auth";
import { api, errorText, formatDateTime, ROLE_LABELS, type Role } from "../api";
import { EmptyState, ErrorState } from "../components/States";
import {
  ActionSheet,
  Chips,
  PageHead,
  PageTitle,
  PickSheet,
  Segments,
  StatusBadge,
  SwipePager,
  WrapRow,
} from "../components/Mobile";
import {
  GroupedList,
  GroupedListSkeleton,
  type ListGroup,
} from "../components/GroupedList";
import { useConfirm } from "../lib/confirm";
import { useIsPhone } from "../lib/device";

const PERIODS = [
  { value: "7", label: "Ostatnie 7 dni" },
  { value: "30", label: "Ostatnie 30 dni" },
  { value: "90", label: "Ostatnie 90 dni" },
  { value: "365", label: "Ostatni rok" },
];

interface UserReview {
  id: number;
  username: string;
  full_name: string;
  role: Role;
  is_active: boolean;
  email: string | null;
  last_login_at: string | null;
  days_since_login: number | null;
  mfa: boolean;
  passkeys: number;
  scope: string[];
  flags: string[];
}
interface PeselReport {
  days: number;
  total: number;
  report_views: { ts: string; username: string | null }[];
  users: {
    username: string;
    full_name: string | null;
    views: number;
    employees: number;
    last_at: string;
  }[];
  recent: {
    ts: string;
    username: string | null;
    employee_id: string | null;
    number: string | null;
    name: string | null;
  }[];
}

const accounts = (n: number) =>
  `${n} ${n === 1 ? "konto" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "konta" : "kont"}`;
const people = (n: number) =>
  `${n} ${n === 1 ? "osoba" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "osoby" : "osób"}`;
const times = (n: number) =>
  `${n} ${n === 1 ? "odsłonięcie" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "odsłonięcia" : "odsłonięć"}`;

const unused = (r: UserReview) =>
  r.flags.some(
    (f) => f.startsWith("nigdy") || f.startsWith("brak logowania od"),
  );
const noMfa = (r: UserReview) =>
  r.flags.includes("brak logowania dwuetapowego");
const noScope = (r: UserReview) => r.flags.includes("brak wydziałów");

type Key = "unused" | "mfa" | "scope" | "ok" | "off";
const GROUPS: { key: Key; label: string; hint: string }[] = [
  {
    key: "unused",
    label: "Nieużywane",
    hint: "nie logowały się albo dawno nie",
  },
  {
    key: "mfa",
    label: "Bez logowania dwuetapowego",
    hint: "dostęp do danych osobowych",
  },
  {
    key: "scope",
    label: "Kierownik bez wydziałów",
    hint: "loguje się, ale nic nie widzi",
  },
  { key: "ok", label: "W porządku", hint: "" },
  { key: "off", label: "Wyłączone", hint: "" },
];
const groupOf = (r: UserReview): Key =>
  !r.is_active
    ? "off"
    : unused(r)
      ? "unused"
      : noMfa(r)
        ? "mfa"
        : noScope(r)
          ? "scope"
          : "ok";
const FOLDED: Key[] = ["ok", "off"];
const LIMIT = 5;

function meta(r: UserReview) {
  const seen = r.last_login_at
    ? `ostatnio ${formatDateTime(r.last_login_at)}`
    : "nigdy się nie logował(\u2060-\u2060a)";
  const where =
    r.role === "manager"
      ? r.scope.length
        ? r.scope.join(", ")
        : "bez wydziałów"
      : r.role === "agency"
        ? r.scope.join(", ")
        : r.role === "admin"
          ? "pełne uprawnienia"
          : null;
  return [ROLE_LABELS[r.role] ?? r.role, r.username, where, seen]
    .filter(Boolean)
    .join(" · ");
}

function badges(r: UserReview, g: Key): ReactNode {
  const out: ReactNode[] = [];
  if (g === "off") return <StatusBadge tone="neutral">Wyłączone</StatusBadge>;
  if (g !== "unused" && unused(r))
    out.push(
      <StatusBadge key="u" tone="warn">
        Nieużywane
      </StatusBadge>,
    );
  if (noMfa(r))
    out.push(
      <StatusBadge key="m" tone="warn">
        Brak 2FA
      </StatusBadge>,
    );
  else if (r.mfa || r.passkeys)
    out.push(
      <StatusBadge key="m" tone="ok">
        2FA włączone
      </StatusBadge>,
    );
  if (noScope(r))
    out.push(
      <StatusBadge key="s" tone="warn">
        Bez wydziałów
      </StatusBadge>,
    );
  return out.length ? (
    <Stack gap={4} align="flex-start">
      {out}
    </Stack>
  ) : undefined;
}

function UsersTab({ phone }: { phone: boolean }) {
  const qc = useQueryClient();
  const { me } = useAuth();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const q = useQuery({
    queryKey: ["access-users"],
    queryFn: () => api<UserReview[]>("/access-review/users"),
  });
  const [open, setOpen] = useState<Key[]>([]);
  const [sel, setSel] = useState<UserReview | null>(null);
  const setActive = useMutation({
    mutationFn: async ({ ids, active }: { ids: number[]; active: boolean }) => {
      for (const id of ids)
        await api(`/users/${id}`, {
          method: "PATCH",
          body: { is_active: active },
        });
      return { n: ids.length, active };
    },
    onSuccess: ({ n, active }) => {
      void qc.invalidateQueries({ queryKey: ["access-users"] });
      void qc.invalidateQueries({ queryKey: ["users"] });
      notifications.show({
        color: "green",
        message: active
          ? "Konto włączone."
          : n === 1
            ? "Konto wyłączone."
            : `Wyłączono ${accounts(n)}.`,
      });
    },
    onError: (e) => notifications.show({ color: "red", message: errorText(e) }),
  });
  if (q.isLoading) return <GroupedListSkeleton groups={[5, 2]} phone={phone} />;
  if (q.error)
    return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const rows = q.data ?? [];
  const isMe = (r: UserReview) => r.id === me?.user.id;
  const stale = rows.filter((r) => r.is_active && unused(r) && !isMe(r));

  const disableOne = (r: UserReview) =>
    confirm({
      title: "Wyłączyć konto?",
      message: `${r.full_name} (${r.username}) nie zaloguje się, dopóki nie włączysz konta ponownie.`,
      confirmLabel: "Wyłącz konto",
      danger: true,
    }).then((ok) => ok && setActive.mutate({ ids: [r.id], active: false }));
  const disableStale = () =>
    confirm({
      title: `Wyłączyć ${accounts(stale.length)}?`,
      message: `${stale.map((r) => r.full_name).join(", ")}. Te osoby nie zalogują się, dopóki nie włączysz kont ponownie (w „Użytkownikach” albo tutaj, w grupie „Wyłączone”).`,
      confirmLabel: `Wyłącz (${stale.length})`,
      danger: true,
    }).then(
      (ok) =>
        ok && setActive.mutate({ ids: stale.map((r) => r.id), active: false }),
    );

  const actions = (r: UserReview) => [
    {
      label: "Edytuj w Użytkownikach",
      description: "Rola, wydziały, hasło, logowanie dwuetapowe",
      onClick: () =>
        navigate(r.is_active ? "/uzytkownicy" : "/uzytkownicy/wylaczeni"),
    },
    ...(isMe(r)
      ? []
      : r.is_active
        ? [
            {
              label: "Wyłącz konto",
              description: "Nie zaloguje się, dopóki go nie włączysz",
              danger: true,
              onClick: () => disableOne(r),
            },
          ]
        : [
            {
              label: "Włącz konto",
              description: "Znów będzie mógł się zalogować",
              onClick: () => setActive.mutate({ ids: [r.id], active: true }),
            },
          ]),
  ];

  const groups: ListGroup[] = GROUPS.map((g) => ({
    g,
    list: rows.filter((r) => groupOf(r) === g.key),
  }))
    .filter(({ list }) => list.length)
    .map(({ g, list }) => {
      const folded = !open.includes(g.key);
      const shown =
        FOLDED.includes(g.key) && folded
          ? []
          : g.key === "unused" && folded && list.length > LIMIT
            ? list.slice(0, LIMIT)
            : list;
      const hidden = list.length - shown.length;
      return {
        key: g.key,
        label: g.label,
        count: [accounts(list.length), g.hint].filter(Boolean).join(" – "),
        more: hidden ? (
          <Button
            variant="subtle"
            size="compact-sm"
            onClick={() => setOpen((o) => [...o, g.key])}
          >
            {shown.length
              ? `Pokaż wszystkie (${list.length})`
              : `Pokaż (${list.length})`}
          </Button>
        ) : undefined,
        rows: shown.map((r) => ({
          key: r.id,
          label: phone ? `Akcje: ${r.full_name}` : undefined,
          onClick: phone
            ? () => setSel(r)
            : () =>
                navigate(
                  r.is_active ? "/uzytkownicy" : "/uzytkownicy/wylaczeni",
                ),
          name: r.full_name,
          meta: meta(r),
          end: badges(r, g.key),
          menu: phone ? undefined : (
            <Menu position="bottom-end">
              <Menu.Target>
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  aria-label={`Akcje: ${r.full_name}`}
                >
                  <IconDots size={16} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                {actions(r).map((a) => (
                  <Menu.Item
                    key={a.label}
                    color={"danger" in a && a.danger ? "red" : undefined}
                    onClick={a.onClick}
                  >
                    {a.label}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
          ),
        })),
      };
    });

  return (
    <Stack gap={16}>
      {stale.length > 0 && (
        <Alert
          color="orange"
          icon={<IconAlertTriangle size={18} />}
          title={`${accounts(stale.length)} nikt nie używa`}
        >
          <Stack gap={8} align="flex-start">
            <Text size="sm">
              Nie logowały się albo dawno nie. Wyłącz je, jeśli nie są już
              potrzebne – można je włączyć ponownie.
            </Text>
            <Button
              variant="default"
              size="xs"
              fullWidth={phone}
              loading={setActive.isPending}
              onClick={disableStale}
            >
              Wyłącz nieużywane ({stale.length})
            </Button>
          </Stack>
        </Alert>
      )}
      {rows.length === 0 ? (
        <EmptyState
          compact
          title="Brak kont"
          text="Konta dodasz w „Użytkownikach”."
        />
      ) : (
        <GroupedList phone={phone} label="Konta systemu" groups={groups} />
      )}
      <ActionSheet
        opened={!!sel}
        onClose={() => setSel(null)}
        title={sel?.full_name ?? ""}
        subtitle={sel ? meta(sel) : undefined}
        actions={
          sel
            ? actions(sel).map((a) => ({
                ...a,
                onClick: () => {
                  setSel(null);
                  a.onClick();
                },
              }))
            : []
        }
      />
    </Stack>
  );
}

function PeselTab({ days, phone }: { days: string; phone: boolean }) {
  const q = useQuery({
    queryKey: ["access-pesel", days],
    queryFn: () => api<PeselReport>(`/access-review/pesel?days=${days}`),
  });
  const [open, setOpen] = useState<string[]>([]);
  if (q.isLoading)
    return <GroupedListSkeleton groups={[2, 5]} phone={phone} end={false} />;
  if (q.error)
    return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  if (!d) return null;
  const fold = <T,>(key: string, list: T[]) => {
    const all = open.includes(key) || list.length <= LIMIT;
    return {
      shown: all ? list : list.slice(0, LIMIT),
      more: all ? undefined : (
        <Button
          variant="subtle"
          size="compact-sm"
          onClick={() => setOpen((o) => [...o, key])}
        >
          Pokaż wszystkie ({list.length})
        </Button>
      ),
    };
  };
  const rec = fold("recent", d.recent);
  const vw = fold("views", d.report_views);
  const groups: ListGroup[] = [
    {
      key: "users",
      label: "Kto odsłaniał PESEL",
      count: d.users.length ? people(d.users.length) : "nikt w tym okresie",
      rows: d.users.map((u) => ({
        key: u.username,
        name: u.full_name ?? u.username,
        meta: [
          u.full_name ? u.username : null,
          times(u.views),
          `pracowników: ${u.employees}`,
          `ostatnio ${formatDateTime(u.last_at)}`,
        ]
          .filter(Boolean)
          .join(" · "),
      })),
    },
    ...(d.recent.length
      ? [
          {
            key: "recent",
            label: "Ostatnie odsłonięcia",
            count: times(d.recent.length),
            more: rec.more,
            rows: rec.shown.map((e, i) => ({
              key: `r${i}`,
              name: e.name ?? `Pracownik nr ${e.number ?? e.employee_id}`,
              meta: [
                e.number ? `nr ${e.number}` : null,
                e.username,
                formatDateTime(e.ts),
              ]
                .filter(Boolean)
                .join(" · "),
            })),
          },
        ]
      : []),
    {
      key: "views",
      label: "Kto oglądał ten raport",
      count: `${d.report_views.length} ${d.report_views.length === 1 ? "wejście" : "wejść"}`,
      more: vw.more,
      rows: vw.shown.map((v, i) => ({
        key: `v${i}`,
        name: v.username ?? "—",
        meta: formatDateTime(v.ts),
      })),
    },
  ];
  return (
    <Stack gap={16}>
      <Text size="xs" c="dimmed">
        Każde odsłonięcie pełnego PESEL i każde wejście w ten raport trafia do
        dziennika zdarzeń.
      </Text>
      <GroupedList phone={phone} label="Dostęp do PESEL" groups={groups} />
    </Stack>
  );
}

export function AccessReviewPage() {
  const [tab, setTab] = useState("users");
  const [days, setDays] = useState("30");
  const [pick, setPick] = useState(false);
  const phone = useIsPhone();
  const users = useQuery({
    queryKey: ["access-users"],
    queryFn: () => api<UserReview[]>("/access-review/users"),
  });
  const attn = users.data?.filter(
    (r) => r.is_active && groupOf(r) !== "ok",
  ).length;
  const meta = users.data
    ? `${accounts(users.data.length)} · Wymaga uwagi ${attn}`
    : undefined;
  const tabs = [
    { value: "users", label: "Uprawnienia kont" },
    { value: "pesel", label: "Dostęp do PESEL" },
  ];
  const period = PERIODS.find((p) => p.value === days)?.label ?? days;
  if (phone)
    return (
      <Stack gap={16}>
        <PageHead
          title="Przegląd dostępu"
          subtitle={meta ?? "Konta systemu i dostęp do PESEL"}
        />
        <Segments value={tab} onChange={setTab} items={tabs} />
        {tab === "pesel" && (
          <Chips
            items={[
              {
                label: period,
                active: true,
                menu: true,
                onClick: () => setPick(true),
              },
            ]}
          />
        )}
        <SwipePager
          index={tabs.findIndex((x) => x.value === tab)}
          onIndex={(i) => setTab(tabs[i].value)}
        >
          {[<UsersTab key="u" phone />, <PeselTab key="p" days={days} phone />]}
        </SwipePager>
        <PickSheet
          opened={pick}
          onClose={() => setPick(false)}
          title="Okres"
          options={PERIODS}
          value={[days]}
          onChange={(v) => v[0] && setDays(v[0])}
        />
      </Stack>
    );
  return (
    <Stack>
      <PageTitle title="Przegląd dostępu" meta={meta} />
      <WrapRow className="ui-search-row">
        <SegmentedControl
          value={tab}
          onChange={setTab}
          aria-label="Widok"
          data={tabs}
        />
        {tab === "pesel" && (
          <Group gap={8} ml="auto">
            <Select
              aria-label="Okres"
              w={200}
              allowDeselect={false}
              value={days}
              onChange={(v) => v && setDays(v)}
              data={PERIODS}
            />
          </Group>
        )}
      </WrapRow>
      {tab === "users" ? (
        <UsersTab phone={false} />
      ) : (
        <PeselTab days={days} phone={false} />
      )}
    </Stack>
  );
}
