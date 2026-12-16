import { InstallApp } from "../components/InstallApp";
import { MfaSetting } from "./MfaPage";
import { PushCard } from "../components/PushCard";
import { TimezoneSetting } from "../components/TimezoneSetting";
import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Anchor, Button, CopyButton, Group, PasswordInput, Stack, Text, TextInput, Title } from "@mantine/core";
import { Drawer } from "../components/AptDrawer";
import { IconAlertCircle, IconDeviceMobilePlus, IconDevices, IconFingerprint, IconPencil, IconTrash } from "@tabler/icons-react";

import { api, errorText, formatDateTime, MFA_PATH, type Me } from "../api";
import { useAuth } from "../auth";
import { useT } from "../lib/i18n";
import { AuthShell } from "../components/AuthShell";
import { createPasskey, getPasskey, inAppBrowser, passkeyErrorText, passkeysSupported } from "../lib/passkey";
import { GroupRowsSkeleton, Loading } from "../components/States";
import { DateField } from "../components/DateField";
import { useConfirm } from "../lib/confirm";
import { ActionSheet, CompactEmpty, FormDialog, ListRow, PageHead, RowMenu, Section, SheetHandle, PageTitle } from "../components/Mobile";
import { notifications } from "@mantine/notifications";
import { useIsPhone } from "../lib/device";

interface Options {
  challenge_id: string;
  options: Record<string, unknown>;
}

/** Strona z linku z zaproszenia: data urodzenia -> klucz dostępu (albo hasło jako zapas). */
export function InvitePage() {
  const t = useT();
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { setMe } = useAuth();
  const navigate = useNavigate();
  const [birth, setBirth] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const info = useQuery({
    queryKey: ["invite", token],
    queryFn: () => api<{ name: string; needs_birth_date: boolean; add_device?: boolean }>(`/auth/invite/${encodeURIComponent(token)}`),
    enabled: !!token,
    retry: false,
  });

  async function run(fn: () => Promise<Me>) {
    setError(null);
    setBusy(true);
    try {
      const me = await fn();
      setMe(me);
      navigate(me.mfa_setup_required ? MFA_PATH : me.user.role === "employee" ? "/moje-konto" : "/", { replace: true });
    } catch (err) {
      setError(passkeyErrorText(err) ?? errorText(err));
    } finally {
      setBusy(false);
    }
  }

  // Safari (iPhone) wymaga, by okno klucza otworzyło się od razu po dotknięciu przycisku – bez pytania serwera
  // w międzyczasie. Dlatego wyzwanie pobieramy wcześniej („Dalej”), a „Utwórz klucz” od razu otwiera okno.
  const [prepared, setPrepared] = useState<Options | null>(null);
  const prepare = async () => {
    setError(null);
    setBusy(true);
    try {
      setPrepared(await api<Options>("/auth/invite/options", { method: "POST", body: { token, birth_date: birth || null } }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const withPasskey = () =>
    run(async () => {
      if (!prepared) throw new Error("Brak wyzwania.");
      const credential = await createPasskey(prepared.options);
      return api<Me>("/auth/invite/passkey", {
        method: "POST",
        body: { token, birth_date: birth || null, challenge_id: prepared.challenge_id, credential },
      });
    });
  const needsBirth = info.data?.needs_birth_date ?? true;
  // link „dodaj urządzenie”: konto już działa, to urządzenie dostanie kolejny klucz
  const addDevice = !!info.data?.add_device;
  const ready = !needsBirth || !!birth;

  return (
    <AuthShell maw={440} title="Zaproszenie">
        <Stack>
          <Title order={3} className="brand-title">
            {addDevice ? t("Dodaj to urządzenie") : t("Załóż swoje konto")}
          </Title>
          {info.isLoading && <Loading />}
          {(info.isError || !token) && (
            <Alert color="red" icon={<IconAlertCircle size={18} />}>
              {t("Link wygasł albo został już wykorzystany. Utwórz nowy w „Dodaj inne urządzenie” albo poproś kadry.")}
            </Alert>
          )}
          {info.data && (
            <>
              <Text size="sm">
                {info.data.name},{" "}
                {addDevice
                  ? t("utworzysz klucz na tym urządzeniu. Klucze na Twoich pozostałych urządzeniach dalej działają.")
                  : t("zalogujesz się na to konto twarzą, odciskiem palca albo PIN-em telefonu – bez hasła.")}
              </Text>
              {inAppBrowser() && (
                <Alert color="yellow" title={t("Otwórz w przeglądarce")} icon={<IconAlertCircle size={18} />}>
                  <Text size="sm">
                    {t("Ta strona otworzyła się w oknie aplikacji (np. komunikatora), gdzie klucz dostępu nie działa. Skopiuj link, otwórz go w Safari lub Chrome i dokończ tam.")}
                  </Text>
                  <CopyButton value={window.location.href}>
                    {({ copied, copy }) => (
                      <Button size="xs" variant="light" mt="xs" onClick={copy}>
                        {copied ? t("Skopiowano") : t("Kopiuj link")}
                      </Button>
                    )}
                  </CopyButton>
                </Alert>
              )}
              {error && (
                <Alert color="red" icon={<IconAlertCircle size={18} />}>
                  {error}
                </Alert>
              )}
              {needsBirth && (
                <DateField
                  label={t("Data urodzenia")}
                  description={t("Potwierdzamy, że to Ty.")}
                  
                  value={birth}
                  onChange={(e) => setBirth(e.currentTarget.value)}
                />
              )}
              {!passkeysSupported() ? (
                <Alert color="orange" icon={<IconAlertCircle size={18} />}>
                  {t("To urządzenie albo przeglądarka nie obsługuje kluczy dostępu. Otwórz zaproszenie w Safari (iPhone) lub Chrome (Android) albo skontaktuj się z kadrami.")}
                </Alert>
              ) : !prepared ? (
                <Button size="md" loading={busy} disabled={!ready} onClick={prepare}>
                  {t("Dalej")}
                </Button>
              ) : (
                <Button size="md" leftSection={<IconFingerprint size={20} />} loading={busy} onClick={withPasskey}>
                  {addDevice ? t("Utwórz klucz na tym urządzeniu") : t("Utwórz klucz dostępu")}
                </Button>
              )}
            </>
          )}
          <Anchor component={Link} to="/login" size="sm" c="dimmed" ta="center">
            {t("Mam już konto – zaloguj")}
          </Anchor>
        </Stack>
    </AuthShell>
  );
}

interface Passkey {
  id: number;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

/** Panel od dołu: jak dodać klucz logowania na innym urządzeniu (bez klucza na nim). */
function OtherDeviceSheet({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const t = useT();
  const steps = [
    t("Na nowym urządzeniu (komputerze, tablecie albo innym telefonie) otwórz aptid.pl i wybierz „Użyj klucza z innego urządzenia” – pojawi się kod QR."),
    t("Jeśli zamiast kodu zobaczysz okno z wyborem, wybierz „Użyj telefonu lub tabletu” (albo „Inne urządzenie”)."),
    t("Zeskanuj kod aparatem telefonu lub tabletu, na którym masz klucz, i potwierdź twarzą lub odciskiem palca. Oba urządzenia muszą mieć włączony Bluetooth i być obok siebie."),
    t("Po zalogowaniu wejdź w „Logowanie i powiadomienia” i dotknij „Dodaj klucz” – nowe urządzenie dostanie własny klucz."),
  ];
  return (
    <Drawer opened={opened} onClose={onClose} position="bottom" size="auto" radius="lg" withCloseButton={false} classNames={{ content: "ui-sheet" }} aria-label={t("Klucz na innym urządzeniu")}>
      <SheetHandle onClose={onClose}>
        <div className="ui-sheet-head">
          <div className="ui-sheet-title">{t("Klucz na innym urządzeniu")}</div>
        </div>
      </SheetHandle>
      <Stack gap={16} px={8} pb="md">
        <Text size="sm">
          {t("Ten sam iPhone, iPad i Mac (jedno Apple ID) albo Android z tym samym kontem Google mają klucz od razu – nic nie musisz robić.")}
        </Text>
        <div>
          <Text fw={700} mb={8}>{t("Klucz na telefonie lub tablecie – logowanie na innym urządzeniu")}</Text>
          <ol className="ui-steps">
            {steps.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ol>
        </div>
        <Text size="sm">
          {t("Klucz masz tylko na komputerze? Zaloguj się na nim i wybierz „Dodaj inne urządzenie” – dostaniesz kod QR i link dla nowego urządzenia.")}
        </Text>
        <Text size="sm" c="dimmed">
          {t("Zgubiłeś telefon i nie masz klucza na innym urządzeniu? Poproś kadry o reset dostępu – dostaniesz nowe zaproszenie.")}
        </Text>
        <Button size="lg" variant="default" fullWidth onClick={onClose}>
          {t("Rozumiem")}
        </Button>
      </Stack>
    </Drawer>
  );
}


interface DeviceLink {
  link: string;
  qr_svg: string;
  expires_at: string;
}

/**
 * „Dodaj inne urządzenie”: po potwierdzeniu, że to Ty (klucz dostępu albo hasło), aplikacja pokazuje kod QR
 * i jednorazowy link ważny 10 minut. Otwierasz go na nowym urządzeniu i zapisujesz tam klucz – bez kadr.
 */
function AddDeviceDialog({ opened, onClose, hasKey, staff, mfa }: { opened: boolean; onClose: () => void; hasKey: boolean; staff: boolean; mfa: boolean }) {
  const t = useT();
  const [pw, setPw] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DeviceLink | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // Safari: okno klucza musi otworzyć się od razu po dotknięciu – wyzwanie pobieramy przy otwarciu okna
  const [challenge, setChallenge] = useState<Options | null>(null);
  // personel może zamiast klucza potwierdzić hasłem (np. klucza nie ma pod ręką)
  const [usePassword, setUsePassword] = useState(false);
  const withKey = hasKey && !usePassword;
  const loadChallenge = () => {
    if (!withKey) return;
    api<Options>("/passkeys/device-link/options", { method: "POST" })
      .then(setChallenge)
      .catch((e) => setError(errorText(e)));
  };
  useEffect(() => {
    if (!opened) return;
    setPw("");
    setCode("");
    setError(null);
    setResult(null);
    setChallenge(null);
    setUsePassword(false);
    loadChallenge();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);
  useEffect(() => {
    if (!result) return;
    const id = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => window.clearInterval(id);
  }, [result]);

  const confirmIdentity = async () => {
    setError(null);
    setBusy(true);
    try {
      let body: Record<string, unknown>;
      if (withKey) {
        if (!challenge) throw new Error(t("Chwila – przygotowujemy potwierdzenie. Spróbuj za moment."));
        const credential = await getPasskey(challenge.options);
        body = { challenge_id: challenge.challenge_id, credential };
      } else {
        body = { password: pw, code: code || null };
      }
      setResult(await api<DeviceLink>("/passkeys/device-link", { method: "POST", body }));
      setNow(Date.now());
    } catch (e) {
      setError(passkeyErrorText(e) ?? (e instanceof Error && !(e as { status?: number }).status ? e.message : errorText(e)));
      setChallenge(null);
      loadChallenge();
    } finally {
      setBusy(false);
    }
  };

  const left = result ? Math.max(0, new Date(result.expires_at).getTime() - now) : 0;
  const expired = !!result && left === 0;
  const until = result ? new Date(result.expires_at).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" }) : "";

  return (
    <FormDialog
      opened={opened}
      onClose={onClose}
      title={t("Dodaj inne urządzenie")}
      // tylko potwierdzenie tożsamości (hasło / klucz) – nie ma czego „odrzucać”
      dirty={false}
      primary={
        result
          ? expired
            ? { label: t("Utwórz nowy kod"), onClick: () => (setResult(null), loadChallenge()) }
            : { label: t("Gotowe"), onClick: onClose }
          : {
              label: withKey ? t("Potwierdź kluczem") : t("Dalej"),
              onClick: confirmIdentity,
              loading: busy,
              disabled: withKey ? !passkeysSupported() : !pw || (mfa && !code),
            }
      }
      cancel={result && !expired ? false : t("Anuluj")}
    >
      <Stack gap="md">
        {error && (
          <Alert color="red" icon={<IconAlertCircle size={18} />}>
            {error}
          </Alert>
        )}
        {!result ? (
          <>
            <Text size="sm">
              {t("Dostaniesz kod QR i link, którym zapiszesz klucz na nowym urządzeniu (komputerze, telefonie, tablecie). Najpierw potwierdź, że to Ty.")}
            </Text>
            {withKey && staff && (
              <Anchor component="button" type="button" size="sm" onClick={() => setUsePassword(true)}>
                {t("Potwierdź hasłem zamiast klucza")}
              </Anchor>
            )}
            {!withKey && (
              <>
                <PasswordInput label={t("Obecne hasło")} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.currentTarget.value)} />
                {mfa && (
                  <TextInput label={t("Kod z aplikacji")} inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.currentTarget.value)} />
                )}
              </>
            )}
          </>
        ) : expired ? (
          <Alert color="orange" icon={<IconAlertCircle size={18} />}>
            {t("Kod wygasł. Utwórz nowy – to zajmie chwilę.")}
          </Alert>
        ) : (
          <>
            <div className="ui-qr" aria-label={t("Kod QR do otwarcia na nowym urządzeniu")} dangerouslySetInnerHTML={{ __html: result.qr_svg }} />
            <ol className="ui-steps">
              <li>{t("Zeskanuj kod aparatem nowego urządzenia. Bez aparatu? Skopiuj link i otwórz go na nim.")}</li>
              <li>{t("Na nowym urządzeniu wybierz „Utwórz klucz na tym urządzeniu”.")}</li>
            </ol>
            <CopyButton value={result.link}>
              {({ copied, copy }) => (
                <Button variant="default" fullWidth onClick={copy}>
                  {copied ? t("Skopiowano link") : t("Kopiuj link")}
                </Button>
              )}
            </CopyButton>
            <Text size="sm" c="dimmed" ta="center">
              {t("Ważny do {time}, działa raz.", { time: until })}
            </Text>
          </>
        )}
      </Stack>
    </FormDialog>
  );
}

export function MyAccountPage() {
  const t = useT();
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [pw, setPw] = useState("");
  const [code, setCode] = useState("");
  const { me } = useAuth();
  const reauth = !hasRole("employee");
  const keys = useQuery({ queryKey: ["passkeys"], queryFn: () => api<Passkey[]>("/passkeys") });

  // Safari wymaga otwarcia okna klucza od razu po dotknięciu: wyzwanie pobieramy w osobnym kroku.
  const [prepared, setPrepared] = useState<Options | null>(null);
  // telefon (kadry): hasło do potwierdzenia pojawia się dopiero po „Dodaj klucz”
  const [adding, setAdding] = useState(false);
  const [otherOpen, setOtherOpen] = useState(false);
  const [deviceOpen, setDeviceOpen] = useState(false);
  const [keySheet, setKeySheet] = useState<Passkey | null>(null);
  const prepare = useMutation({
    mutationFn: () =>
      api<Options>("/passkeys/options", { method: "POST", body: reauth ? { password: pw, code: code || null } : {} }),
    onSuccess: (o) => {
      setError(null);
      setPrepared(o);
    },
    onError: (e) => setError(errorText(e)),
  });
  const add = useMutation({
    mutationFn: async () => {
      if (!prepared) throw new Error("Brak wyzwania.");
      const credential = await createPasskey(prepared.options);
      await api("/passkeys", { method: "POST", body: { challenge_id: prepared.challenge_id, credential } });
    },
    onSettled: () => setPrepared(null),
    onSuccess: () => {
      setError(null);
      setPw("");
      setCode("");
      qc.invalidateQueries({ queryKey: ["passkeys"] });
    },
    onError: (e) => setError(passkeyErrorText(e) ?? errorText(e)),
  });
  const confirm = useConfirm();
  const remove = useMutation({
    mutationFn: (id: number) => api(`/passkeys/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setError(null);
      qc.invalidateQueries({ queryKey: ["passkeys"] });
    },
    onError: (e) => setError(errorText(e)),
  });

  const [renaming, setRenaming] = useState<Passkey | null>(null);

  const mobile = useIsPhone();
  if (!hasRole("employee") && !hasRole("admin", "hr", "manager", "viewer", "agency")) return <Navigate to="/" replace />;

  const addKey = () => (prepared ? add.mutate() : prepare.mutate());

  if (mobile)
    return (
      <Stack gap={24}>
        <PageHead title={t("Logowanie i powiadomienia")} />
        {error && (
          <Alert color="red" icon={<IconAlertCircle size={18} />}>
            {error}
          </Alert>
        )}
        <Section title={t("Klucze logowania")}>
          {keys.isLoading ? (
            <Loading rows={1} />
          ) : keys.data?.length ? (
            keys.data.map((k) => (
              <ListRow
                key={k.id}
                leading={<span className="ui-row-icon" aria-hidden><IconFingerprint size={22} /></span>}
                title={k.name}
                description={k.last_used_at ? t("Ostatnio {date}", { date: formatDateTime(k.last_used_at) }) : t("Dodany {date}", { date: formatDateTime(k.created_at) })}
                onClick={() => setKeySheet(k)}
              />
            ))
          ) : (
            <CompactEmpty title={t("Nie masz jeszcze klucza dostępu")} text={t("Dodaj klucz, żeby logować się twarzą lub odciskiem palca.")} />
          )}
        </Section>
        {reauth && adding && (
          <Stack gap={16}>
            <span className="ui-hint-warn">{t("Potwierdź, że to Ty – wpisz hasło, potem utwórz klucz.")}</span>
            <PasswordInput label={t("Obecne hasło")} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.currentTarget.value)} />
            {me?.user.mfa_enabled && (
              <TextInput label={t("Kod z aplikacji")} inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.currentTarget.value)} />
            )}
          </Stack>
        )}
        <Stack gap={8}>
          <Button
            size="lg"
            fullWidth
            leftSection={<IconFingerprint size={20} />}
            loading={add.isPending || prepare.isPending}
            disabled={!passkeysSupported() || (adding && !prepared && reauth && !pw)}
            onClick={() => (reauth && !adding ? setAdding(true) : addKey())}
          >
            {prepared ? t("Utwórz klucz na tym urządzeniu") : adding ? t("Dalej") : t("Dodaj klucz")}
          </Button>
        </Stack>
        {/* przycisk należy do listy kluczy – większy odstęp oddziela go od wierszy o innych urządzeniach */}
        <div className="ui-group" style={{ marginTop: "var(--s-4)" }}>
          <ListRow
            leading={<span className="ui-row-icon" aria-hidden><IconDeviceMobilePlus size={22} /></span>}
            title={t("Dodaj inne urządzenie")}
            description={t("Kod QR lub link dla komputera albo drugiego telefonu")}
            onClick={() => setDeviceOpen(true)}
          />
          <ListRow
            leading={<span className="ui-row-icon" aria-hidden><IconDevices size={22} /></span>}
            title={t("Klucz na innym urządzeniu")}
            description={t("Jak zalogować się na komputerze lub drugim telefonie")}
            onClick={() => setOtherOpen(true)}
          />
        </div>
        <ActionSheet
          opened={!!keySheet}
          onClose={() => setKeySheet(null)}
          title={keySheet?.name ?? ""}
          subtitle={keySheet ? t("Dodany {date}", { date: formatDateTime(keySheet.created_at) }) : undefined}
          actions={
            keySheet
              ? [
                  {
                    label: t("Zmień nazwę"),
                    description: t("Np. „Telefon służbowy” – żeby odróżnić klucze"),
                    icon: <IconPencil size={20} />,
                    onClick: () => setRenaming(keySheet),
                  },
                  {
                    label: t("Usuń klucz"),
                    description: t("Na tym urządzeniu nie zalogujesz się już tym kluczem."),
                    icon: <IconTrash size={20} />,
                    danger: true,
                    onClick: () =>
                      confirm({ title: t("Usunąć klucz?"), message: t("Na tym urządzeniu nie zalogujesz się już tym kluczem."), confirmLabel: t("Usuń"), danger: true }).then(
                        (ok) => ok && remove.mutate(keySheet.id),
                      ),
                  },
                ]
              : []
          }
        />
        <OtherDeviceSheet opened={otherOpen} onClose={() => setOtherOpen(false)} />
        <AddDeviceDialog opened={deviceOpen} onClose={() => setDeviceOpen(false)} hasKey={!!keys.data?.length} staff={!hasRole("employee")} mfa={!!me?.user.mfa_enabled} />
        <RenameKeyDialog k={renaming} onClose={() => setRenaming(null)} />
        <MfaSetting rows />
        <PushCard rows />
        <InstallApp rows />
        <TimezoneSetting rows />
      </Stack>
    );

  // komputer: sekcje jedna pod drugą – tytuł i opis po lewej, ustawienie po prawej (w wąskim obszarze jedna kolumna)
  return (
    <Stack gap="lg">
      <PageTitle title={t("Logowanie i powiadomienia")} />
      {error && (
        <Alert color="red" icon={<IconAlertCircle size={18} />}>
          {error}
        </Alert>
      )}
      <div className="ui-acc-b">
      <section className="ui-acc-sec">
        <div className="ui-acc-head">
        <h2 className="ui-dsec-title">{t("Twoje klucze")}</h2>
        <Text size="sm" c="dimmed">
          {t("Logujesz się twarzą, odciskiem palca lub PIN-em urządzenia – bez hasła. Dodaj klucz także na drugim urządzeniu (np. komputerze), żeby nie stracić dostępu po zgubieniu telefonu. Gdy mimo to stracisz dostęp, kadry zresetują go i wyślą nowe zaproszenie.")}{" "}
          <Anchor component="button" type="button" size="sm" onClick={() => setOtherOpen(true)}>
            {t("Jak dodać klucz na innym urządzeniu")}
          </Anchor>
        </Text>
      </div>
      <div className="ui-acc-body">
        <OtherDeviceSheet opened={otherOpen} onClose={() => setOtherOpen(false)} />
        <AddDeviceDialog opened={deviceOpen} onClose={() => setDeviceOpen(false)} hasKey={!!keys.data?.length} staff={!hasRole("employee")} mfa={!!me?.user.mfa_enabled} />
        {/* lista kluczy w ramce („rzeczy”); pusta – krótki opis zamiast osobnego bloku */}
        {keys.isLoading ? (
          <div className="ui-group">
            <GroupRowsSkeleton rows={1} />
          </div>
        ) : keys.data && keys.data.length > 0 ? (
          <div className="ui-group">
            {keys.data.map((k) => (
              <ListRow
                key={k.id}
                leading={<span className="ui-row-icon" aria-hidden><IconFingerprint size={22} /></span>}
                title={k.name}
                description={t("Dodany {date}", { date: formatDateTime(k.created_at) }) + (k.last_used_at ? ` · ${t("ostatnio {date}", { date: formatDateTime(k.last_used_at) })}` : "")}
                trailing={
                  <RowMenu
                    label={k.name}
                    items={[{ label: t("Zmień nazwę"), icon: <IconPencil size={16} />, onClick: () => setRenaming(k) }]}
                    danger={{
                      label: t("Usuń klucz"),
                      icon: <IconTrash size={16} />,
                      onClick: () => confirm({ title: t("Usunąć klucz?"), message: t("Usunąć ten klucz?"), confirmLabel: t("Usuń"), danger: true }).then((ok) => ok && remove.mutate(k.id)),
                    }}
                  />
                }
              />
            ))}
          </div>
        ) : keys.data ? (
          <Text size="sm">{t("Nie masz jeszcze klucza dostępu.")}</Text>
        ) : null}
        {/* potwierdzenie tożsamości przed przyciskiem, który odblokowuje */}
        {reauth && (
          <Stack gap="xs">
            <PasswordInput label={t("Obecne hasło")} description={t("Przed dodaniem klucza potwierdź tożsamość.")} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.currentTarget.value)} />
            {me?.user.mfa_enabled && (
              <TextInput label={t("Kod z aplikacji")} inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.currentTarget.value)} />
            )}
          </Stack>
        )}
        <Group gap="sm">
          <Button
            variant="default"
            leftSection={<IconFingerprint size={18} />}
            loading={add.isPending || prepare.isPending}
            disabled={!passkeysSupported() || (!prepared && reauth && !pw)}
            onClick={() => (prepared ? add.mutate() : prepare.mutate())}
          >
            {prepared ? t("Utwórz klucz na tym urządzeniu") : t("Dodaj klucz")}
          </Button>
          <Button variant="default" leftSection={<IconDeviceMobilePlus size={18} />} onClick={() => setDeviceOpen(true)}>
            {t("Dodaj inne urządzenie (kod QR)")}
          </Button>
        </Group>
        </div>
      </section>
      <MfaSetting />
      <PushCard />
      <TimezoneSetting />
      <InstallApp />
      </div>
      <RenameKeyDialog k={renaming} onClose={() => setRenaming(null)} />
    </Stack>
  );
}

/** Zmiana nazwy klucza – żeby odróżnić klucze (np. „Telefon służbowy”, „Komputer w pracy”). */
function RenameKeyDialog({ k, onClose }: { k: Passkey | null; onClose: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (k) {
      setName(k.name);
      setErr(null);
    }
  }, [k]);
  const save = useMutation({
    mutationFn: () => api(`/passkeys/${k!.id}`, { method: "PATCH", body: { name: name.trim() } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["passkeys"] });
      notifications.show({ color: "teal", message: t("Zmieniono nazwę klucza") });
      onClose();
    },
    onError: (e) => setErr(errorText(e)),
  });
  return (
    <FormDialog
      opened={!!k}
      onClose={onClose}
      title={t("Zmień nazwę klucza")}
      primary={{ label: t("Zapisz"), onClick: () => save.mutate(), disabled: !name.trim() || name.trim() === k?.name, loading: save.isPending }}
    >
      <TextInput
        label={t("Nazwa klucza")}
        description={t("Np. „Telefon służbowy” albo „Komputer w pracy”")}
        maxLength={100}
        value={name}
        error={err}
        onChange={(e) => setName(e.currentTarget.value)}
        data-autofocus
      />
    </FormDialog>
  );
}

