import { notifications } from "@mantine/notifications";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useConfirm } from "../lib/confirm";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  CopyButton,
  Group,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import {
  IconCheck,
  IconPlus,
  IconPrinter,
  IconSearch,
} from "@tabler/icons-react";
import qrcode from "qrcode-generator";

import { api, errorText, formatDate, formatDateTime } from "../api";
import { EmptyState, ErrorState, Loading } from "../components/States";
import {
  ActionSheet,
  CompactEmpty,
  FormDialog,
  GroupLabel,
  ListRow,
  PageHead,
  PageTitle,
  Segments,
  StatusBadge,
  SwipePager,
  WrapRow,
} from "../components/Mobile";
import { GroupedList, GroupedListSkeleton } from "../components/GroupedList";
import { useIsPhone } from "../lib/device";

type Status = "none" | "pending" | "active" | "disabled";
interface Row {
  employee_id: number;
  number: string;
  name: string;
  username: string | null;
  status: Status;
  has_passkey: boolean;
  invite_pending: boolean;
  invite_expires_at: string | null;
  last_login_at: string | null;
  department: string | null;
  has_email: boolean;
}
interface Sent {
  employee_id: number;
  name: string;
  link: string | null;
  sent: boolean;
  email: string | null;
  error: string | null;
}

const ORDER: Status[] = ["none", "pending", "active", "disabled"];
const GROUP: Record<Status, string> = {
  none: "Bez konta",
  pending: "Czekają na aktywację",
  active: "Aktywne",
  disabled: "Wyłączone",
};
const people = (n: number) =>
  n === 1
    ? "osoba"
    : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
      ? "osoby"
      : "osób";
const DAY = 24 * 3600 * 1000;

function meta(r: Row) {
  const where = [`nr ${r.number}`, r.department];
  if (r.status === "pending")
    return [
      ...where,
      r.invite_expires_at
        ? `link ważny do ${formatDate(r.invite_expires_at.slice(0, 10))}`
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
  if (r.status === "active" || r.status === "disabled")
    return [
      ...where,
      r.last_login_at
        ? `ostatnio ${formatDateTime(r.last_login_at)}`
        : "nie logował się",
    ]
      .filter(Boolean)
      .join(" · ");
  return where.filter(Boolean).join(" · ");
}

function badge(r: Row) {
  if (r.status === "none")
    return r.has_email ? (
      <StatusBadge tone="neutral">Bez konta</StatusBadge>
    ) : (
      <StatusBadge tone="warn">Brak e-maila</StatusBadge>
    );
  if (r.status === "pending") {
    if (!r.invite_expires_at)
      return <StatusBadge tone="warn">Link wygasł</StatusBadge>;
    const left = new Date(r.invite_expires_at).getTime() - Date.now();
    return left < DAY ? (
      <StatusBadge tone="warn">Link wygasa wkrótce</StatusBadge>
    ) : (
      <StatusBadge tone="wait">Czeka</StatusBadge>
    );
  }
  if (r.status === "active")
    return <StatusBadge tone="ok">Klucz dostępu</StatusBadge>;
  return <StatusBadge tone="neutral">Wyłączone</StatusBadge>;
}

const canInvite = (r: Row) => r.status === "none" || r.status === "pending";
const inviteLabel = (r: Row) =>
  r.status === "pending" ? "Wyślij ponownie" : "Zaproś";

/** Wydruk: na każdej osobie bez e-maila kod QR z linkiem zaproszenia (pracownik skanuje go telefonem). */
function printQr(rows: Sent[]) {
  const esc = (s: string) =>
    s.replace(
      /[&<>"]/g,
      (c) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[
          c
        ] as string,
    );
  const cards = rows
    .filter((r) => r.link)
    .map((r) => {
      const qr = qrcode(0, "M");
      qr.addData(r.link as string);
      qr.make();
      return `<section><h2>${esc(r.name)}</h2><p>Zeskanuj kod telefonem, który będzie Twoim kluczem, i załóż konto w aplikacji APT iD. Kod jest ważny 7 dni i działa tylko raz.</p>${qr.createSvgTag({ cellSize: 5, margin: 4, scalable: true })}<small>${esc(r.link as string)}</small></section>`;
    })
    .join("");
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(
    `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Zaproszenia do konta</title><style>body{font-family:system-ui,sans-serif;margin:0}section{page-break-after:always;padding:48px;max-width:560px}h2{font-size:26px;margin:0 0 12px}p{font-size:15px;line-height:22px}svg{width:272px;height:272px;margin:8px 0 8px -16px;display:block}small{font-size:13px;word-break:break-all;color:#555}</style></head><body>${cards}</body></html>`,
  );
  w.document.close();
  w.focus();
  w.print();
}

export function EmployeeAccountsPage() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [pickOpen, setPickOpen] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [result, setResult] = useState<Sent[] | null>(null);
  const [sheet, setSheet] = useState<Row | null>(null);
  const mobile = useIsPhone();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const cancel = useMutation({
    mutationFn: (id: number) =>
      api(`/employees/${id}/account/invite/cancel`, { method: "POST" }),
    onSuccess: () => {
      notifications.show({ color: "green", message: "Zaproszenie wycofane." });
      void qc.invalidateQueries({ queryKey: ["employee-accounts"] });
    },
    onError: (e) => notifications.show({ color: "red", message: errorText(e) }),
  });
  const rowCancel = (r: Row) =>
    confirm({
      title: "Wycofać zaproszenie?",
      message: r.last_login_at
        ? `Wysłany link przestanie działać. Zaprosić można ponownie w każdej chwili.`
        : `Wysłany link przestanie działać, a ${r.name} wróci do „Bez konta”. Zaprosić można ponownie w każdej chwili.`,
      confirmLabel: "Wycofaj zaproszenie",
      danger: true,
    }).then((ok) => ok && cancel.mutate(r.employee_id));

  const all = useQuery({
    queryKey: ["employee-accounts", q, "all"],
    queryFn: () =>
      api<Row[]>(
        `/employee-accounts?${new URLSearchParams(q.trim() ? { q: q.trim() } : {}).toString()}`,
      ),
  });
  // lista do zaproszeń – zawsze bez wyszukiwania, żeby okno pokazywało wszystkich bez konta
  const everyone = useQuery({
    enabled: pickOpen,
    queryKey: ["employee-accounts", "", "all"],
    queryFn: () => api<Row[]>(`/employee-accounts`),
  });
  const n = (v: string) =>
    all.data ? all.data.filter((r) => !v || r.status === v).length : undefined;

  const invite = useMutation({
    mutationFn: (ids: number[]) =>
      api<Sent[]>(`/employee-accounts/invite`, {
        method: "POST",
        body: { employee_ids: ids },
      }),
    onSuccess: (out) => {
      setPickOpen(false);
      setResult(out);
      void qc.invalidateQueries({ queryKey: ["employee-accounts"] });
    },
  });

  const candidates = useMemo(
    () => (everyone.data ?? []).filter(canInvite),
    [everyone.data],
  );
  const openPick = () => {
    invite.reset();
    setPicked([]);
    setPickOpen(true);
  };
  // domyślnie zaznaczeni wszyscy bez konta (po załadowaniu listy)
  const [seeded, setSeeded] = useState(false);
  if (pickOpen && !seeded && everyone.data) {
    setSeeded(true);
    setPicked(
      everyone.data
        .filter((r) => r.status === "none")
        .map((r) => r.employee_id),
    );
  }
  if (!pickOpen && seeded) setSeeded(false);

  const toggle = (id: number) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const pickedRows = candidates.filter((r) => picked.includes(r.employee_id));
  const byMail = pickedRows.filter((r) => r.has_email).length;

  const meta2 = all.data
    ? `Aktywne ${n("active")} · Czekają ${n("pending")} · Bez konta ${n("none")}`
    : undefined;

  const groupsOf = (rows: Row[]) =>
    ORDER.map((s) => ({ s, list: rows.filter((r) => r.status === s) })).filter(
      (g) => g.list.length,
    );

  /* ——— okno „Zaproś pracowników” ——— */
  const pickGroups = groupsOf(candidates);
  const pickList = mobile ? (
    <Stack gap={16}>
      {pickGroups.map((g) => (
        <div key={g.s}>
          <GroupLabel>{`${GROUP[g.s]} · ${g.list.length}`}</GroupLabel>
          <div className="ui-group" role="group" aria-label={GROUP[g.s]}>
            {g.list.map((r) => {
              const on = picked.includes(r.employee_id);
              return (
                <ListRow
                  key={r.employee_id}
                  onClick={() => toggle(r.employee_id)}
                  pressed={on}
                  leading={
                    <span
                      className="ui-check"
                      data-on={on || undefined}
                      aria-hidden
                    >
                      {on && <IconCheck size={16} stroke={3} aria-hidden />}
                    </span>
                  }
                  title={r.name}
                  description={`nr ${r.number} · ${r.has_email ? "e-mailem" : "linkiem"}`}
                  trailing={<span />}
                />
              );
            })}
          </div>
        </div>
      ))}
    </Stack>
  ) : (
    // w oknie, które ma już ramkę – lista bez drugiej ramki (Wzornik: „Lista do zaznaczania”)
    <div className="ui-cl-paper ui-cl-bare">
      <div
        className="ui-cl-list"
        role="group"
        aria-label="Pracownicy do zaproszenia"
      >
        {pickGroups.flatMap((g) => {
          const k = g.list.filter((r) => picked.includes(r.employee_id)).length;
          return [
            <div key={`g:${g.s}`} className="ui-cl-glabel">
              {GROUP[g.s]}
              <small>
                {k
                  ? `Zaznaczone: ${k} z ${g.list.length}`
                  : `${g.list.length} ${people(g.list.length)}`}
              </small>
            </div>,
            ...g.list.map((r, i) => {
              const on = picked.includes(r.employee_id);
              return (
                <div
                  key={r.employee_id}
                  className="ui-cl-row"
                  data-glast={i === g.list.length - 1 || undefined}
                >
                  <button
                    type="button"
                    className="ui-cl-pick"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggle(r.employee_id)}
                  >
                    <span
                      className="ui-cl-cb"
                      data-on={on || undefined}
                      aria-hidden
                    >
                      {on && <IconCheck size={14} stroke={3} />}
                    </span>
                    <span className="ui-cl-text">
                      <span className="ui-cl-name">{r.name}</span>
                      <span className="ui-cl-meta">
                        {[
                          `nr ${r.number}`,
                          r.department,
                          r.has_email
                            ? "zaproszenie e-mailem"
                            : "bez e-maila – dostaniesz link",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </button>
                </div>
              );
            }),
          ];
        })}
      </div>
    </div>
  );

  const pickDialog = (
    <FormDialog
      opened={pickOpen}
      onClose={() => setPickOpen(false)}
      title="Zaproś pracowników"
      subtitle={
        mobile
          ? "Pracownik zakłada konto sam"
          : "Pracownik zakłada konto sam – z linku, kluczem dostępu w telefonie"
      }
      size="lg"
      dirty={false}
      primary={{
        label: picked.length
          ? `Wyślij zaproszenia (${picked.length})`
          : "Wyślij zaproszenia",
        disabled: !picked.length,
        loading: invite.isPending,
        onClick: () => invite.mutate(picked),
      }}
    >
      <Stack gap={16}>
        {invite.isError && <Alert color="red">{errorText(invite.error)}</Alert>}
        {everyone.isLoading && <Loading />}
        {everyone.isError && (
          <ErrorState
            error={everyone.error}
            onRetry={() => everyone.refetch()}
          />
        )}
        {everyone.data && candidates.length === 0 && (
          <EmptyState
            compact
            title="Wszyscy mają konto"
            text="Nowi pracownicy pojawią się tutaj po dodaniu do kartoteki."
          />
        )}
        {candidates.length > 0 && (
          <>
            <Group justify="space-between" wrap="wrap" gap={8}>
              <Text size="sm" c="dimmed">
                {picked.length
                  ? `Zaznaczone: ${picked.length} · e-mailem ${byMail} · linkiem ${picked.length - byMail}`
                  : "Zaznacz osoby do zaproszenia"}
              </Text>
              <Button
                variant="subtle"
                size="compact-sm"
                onClick={() =>
                  setPicked(
                    picked.length === candidates.length
                      ? []
                      : candidates.map((r) => r.employee_id),
                  )
                }
              >
                {picked.length === candidates.length
                  ? "Odznacz wszystkie"
                  : "Zaznacz wszystkie"}
              </Button>
            </Group>
            {pickList}
          </>
        )}
      </Stack>
    </FormDialog>
  );

  /* ——— wynik ——— */
  const okN = result?.filter((r) => r.sent).length ?? 0;
  const linkRows = result?.filter((r) => r.link && !r.sent) ?? [];
  const errN = result?.filter((r) => r.error).length ?? 0;
  const single = result?.length === 1 ? result[0] : null;
  const qrButton = (
    <Button
      variant="default"
      size="compact-sm"
      leftSection={<IconPrinter size={16} />}
      onClick={() => printQr(linkRows)}
    >
      {linkRows.length === 1
        ? "Drukuj kod QR"
        : `Drukuj kody QR (${linkRows.length})`}
    </Button>
  );
  const copyLink = (r: Sent) =>
    r.link ? (
      <CopyButton value={r.link}>
        {({ copied, copy }) => (
          <Button
            variant="default"
            size="compact-sm"
            onClick={copy}
            aria-label={`Kopiuj link: ${r.name}`}
          >
            {copied ? "Skopiowano" : "Kopiuj link"}
          </Button>
        )}
      </CopyButton>
    ) : undefined;
  const resultDialog = (
    <FormDialog
      opened={!!result}
      onClose={() => setResult(null)}
      title={
        single
          ? single.sent
            ? "Zaproszenie wysłane"
            : single.error
              ? "Nie wysłano zaproszenia"
              : "Zaproszenie gotowe"
          : okN
            ? "Zaproszenia wysłane"
            : "Zaproszenia gotowe"
      }
      subtitle={
        single
          ? undefined
          : [
              okN ? `E-mailem ${okN}` : null,
              linkRows.length ? `Do przekazania ${linkRows.length}` : null,
              errN ? `Nie wysłane ${errN}` : null,
            ]
              .filter(Boolean)
              .join(" · ")
      }
      size={single ? "md" : "lg"}
      cancel={false}
      dirty={false}
      primary={{ label: "Gotowe", onClick: () => setResult(null) }}
    >
      {single ? (
        single.sent ? (
          <Text>
            {single.name} dostanie e-mail na {single.email}. Link jest ważny 7
            dni i działa tylko raz.
          </Text>
        ) : single.error ? (
          <Text>
            {single.name}: {single.error}
          </Text>
        ) : (
          <Stack gap={12}>
            <Text>
              {single.name} nie ma e-maila – przekaż link albo wydrukuj kartkę z
              kodem QR. Link jest ważny 7 dni i działa tylko raz.
            </Text>
            <Group gap={8}>
              {copyLink(single)}
              {qrButton}
            </Group>
          </Stack>
        )
      ) : (
        <GroupedList
          phone={mobile}
          bare={!mobile}
          label="Wynik zaproszeń"
          groups={[
            {
              key: "link",
              label: "Do przekazania",
              hint: "link ważny 7 dni",
              rows: linkRows,
              action: qrButton,
            },
            {
              key: "err",
              label: "Nie wysłane",
              hint: "",
              rows: result?.filter((r) => r.error) ?? [],
            },
            {
              key: "sent",
              label: "Wysłane e-mailem",
              hint: "",
              rows: result?.filter((r) => r.sent) ?? [],
            },
          ]
            .filter((g) => g.rows.length)
            .map((g) => ({
              key: g.key,
              label: g.label,
              count: [`${g.rows.length} ${people(g.rows.length)}`, g.hint]
                .filter(Boolean)
                .join(" · "),
              action: g.action,
              rows: g.rows.map((r) => ({
                key: r.employee_id,
                name: r.name,
                meta: r.error ?? (r.sent ? r.email : undefined),
                end: r.error ? (
                  <StatusBadge tone="error">Błąd</StatusBadge>
                ) : undefined,
                menu: r.link && !r.sent ? copyLink(r) : undefined,
              })),
            }))}
        />
      )}
    </FormDialog>
  );

  const rowInvite = (r: Row) => invite.mutate([r.employee_id]);
  const card = (r: Row) => navigate(`/pracownicy/${r.employee_id}?tab=konto`);
  const emptyTitle = (v: string) =>
    q.trim()
      ? `Brak wyników dla „${q.trim()}”`
      : v === "none"
        ? "Wszyscy mają konto"
        : v
          ? `Brak kont: ${GROUP[v as Status].toLowerCase()}`
          : "Brak pracowników";
  const emptyText = q.trim()
    ? "Sprawdź pisownię albo wybierz „Wszystkie”."
    : "Zaproszenie wyślesz przyciskiem „Zaproś pracowników”.";

  if (mobile) {
    const TABS = [
      { value: "", label: "Wszystkie" },
      { value: "none", label: "Bez konta" },
      { value: "pending", label: "Czekają" },
      { value: "active", label: "Aktywne" },
    ];
    return (
      <Stack gap={16}>
        <PageHead
          title="Konta pracowników"
          subtitle={meta2 ?? "Zaproszenia i dostęp pracowników"}
          action={{
            label: "Zaproś pracowników",
            icon: <IconPlus size={22} />,
            onClick: openPick,
          }}
        />
        <TextInput
          aria-label="Szukaj konta"
          placeholder="Nazwisko, imię lub login"
          leftSection={<IconSearch size={18} aria-hidden />}
          size="md"
          value={q}
          onChange={(e) => setQ(e.currentTarget.value)}
        />
        <Segments value={status} onChange={setStatus} items={TABS} />
        {invite.isError && !pickOpen && (
          <Alert color="red">{errorText(invite.error)}</Alert>
        )}
        {all.isError && (
          <ErrorState error={all.error} onRetry={() => all.refetch()} />
        )}
        {all.isLoading && <GroupedListSkeleton groups={[3, 5]} phone={true} />}
        {all.data && (
          <SwipePager
            index={TABS.findIndex((t) => t.value === status)}
            onIndex={(i) => setStatus(TABS[i].value)}
          >
            {TABS.map((tab) => {
              const rows = all.data.filter(
                (r) => !tab.value || r.status === tab.value,
              );
              return rows.length === 0 ? (
                <CompactEmpty
                  key={tab.value}
                  title={emptyTitle(tab.value)}
                  text={emptyText}
                />
              ) : (
                <GroupedList
                  key={tab.value}
                  phone
                  label="Konta pracowników"
                  groups={groupsOf(rows).map((g) => ({
                    key: g.s,
                    label: GROUP[g.s],
                    count: `${g.list.length} ${people(g.list.length)}`,
                    rows: g.list.map((r) => ({
                      key: r.employee_id,
                      label: `Akcje: ${r.name}`,
                      onClick: () => setSheet(r),
                      name: r.name,
                      meta: meta(r),
                      end: badge(r),
                    })),
                  }))}
                />
              );
            })}
          </SwipePager>
        )}
        <ActionSheet
          opened={!!sheet}
          onClose={() => setSheet(null)}
          title={sheet?.name ?? ""}
          subtitle={sheet ? meta(sheet) : undefined}
          actions={
            sheet
              ? [
                  ...(canInvite(sheet)
                    ? [
                        {
                          label: inviteLabel(sheet),
                          description: sheet.has_email
                            ? "E-mailem na adres z karty"
                            : "Dostaniesz link do przekazania",
                          onClick: () => {
                            const r = sheet;
                            setSheet(null);
                            rowInvite(r);
                          },
                        },
                      ]
                    : []),
                  ...(sheet.status === "pending"
                    ? [
                        {
                          label: "Wycofaj zaproszenie",
                          description: "Link przestanie działać",
                          danger: true,
                          onClick: () => {
                            const r = sheet;
                            setSheet(null);
                            void rowCancel(r);
                          },
                        },
                      ]
                    : []),
                  {
                    label: "Otwórz konto w karcie pracownika",
                    onClick: () => card(sheet),
                  },
                ]
              : []
          }
        />
        {pickDialog}
        {resultDialog}
      </Stack>
    );
  }

  const SEG = [
    { value: "", label: "Wszystkie" },
    { value: "none", label: "Bez konta" },
    { value: "pending", label: "Czekają" },
    { value: "active", label: "Aktywne" },
    { value: "disabled", label: "Wyłączone" },
  ];
  const shown = (all.data ?? []).filter((r) => !status || r.status === status);
  return (
    <Stack className="ui-emp">
      <PageTitle
        title="Konta pracowników"
        meta={meta2}
        actions={
          <Button leftSection={<IconPlus size={16} />} onClick={openPick}>
            Zaproś pracowników
          </Button>
        }
      />
      <WrapRow className="ui-search-row">
        <TextInput
          aria-label="Szukaj konta"
          placeholder="Nazwisko, imię lub login"
          leftSection={<IconSearch size={16} aria-hidden />}
          value={q}
          onChange={(e) => setQ(e.currentTarget.value)}
        />
        <SegmentedControl
          value={status}
          onChange={setStatus}
          aria-label="Stan konta"
          data={SEG.map((s) => ({
            value: s.value,
            label:
              n(s.value) !== undefined ? `${s.label} ${n(s.value)}` : s.label,
          }))}
        />
      </WrapRow>
      {invite.isError && !pickOpen && (
        <Alert color="red">{errorText(invite.error)}</Alert>
      )}
      {all.isError && (
        <ErrorState error={all.error} onRetry={() => all.refetch()} />
      )}
      {all.isLoading && <GroupedListSkeleton groups={[3, 5]} />}
      {all.data && shown.length === 0 && (
        <EmptyState compact title={emptyTitle(status)} text={emptyText} />
      )}
      {all.data && shown.length > 0 && (
        <GroupedList
          label="Konta pracowników"
          groups={groupsOf(shown).map((g) => ({
            key: g.s,
            label: GROUP[g.s],
            count: `${g.list.length} ${people(g.list.length)}`,
            rows: g.list.map((r) => ({
              key: r.employee_id,
              label: `Otwórz konto: ${r.name}`,
              onClick: () => card(r),
              name: r.name,
              meta: meta(r),
              end: badge(r),
              menu:
                r.status === "pending" ? (
                  <Button
                    variant="default"
                    size="compact-sm"
                    loading={
                      cancel.isPending && cancel.variables === r.employee_id
                    }
                    onClick={() => void rowCancel(r)}
                    aria-label={`Wycofaj zaproszenie: ${r.name}`}
                  >
                    Wycofaj
                  </Button>
                ) : canInvite(r) ? (
                  <Button
                    variant="default"
                    size="compact-sm"
                    loading={
                      invite.isPending &&
                      invite.variables?.length === 1 &&
                      invite.variables[0] === r.employee_id
                    }
                    onClick={() => rowInvite(r)}
                    aria-label={`${inviteLabel(r)}: ${r.name}`}
                  >
                    {inviteLabel(r)}
                  </Button>
                ) : undefined,
            })),
          }))}
        />
      )}
      {pickDialog}
      {resultDialog}
    </Stack>
  );
}
