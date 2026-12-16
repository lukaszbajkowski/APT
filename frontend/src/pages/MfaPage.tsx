import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Center,
  Checkbox,
  Code,
  CopyButton,
  Group,
  List,
  Paper,
  PasswordInput,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
  Skeleton,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconAlertCircle,
  IconCheck,
  IconCopy,
  IconDownload,
  IconShieldCheck,
  IconShieldLock,
} from "@tabler/icons-react";

import { useAuth } from "../auth";
import { api, errorText, type Me } from "../api";
import {
  FormDialog,
  ListRow,
  Section,
  StatusBadge,
} from "../components/Mobile";

interface SetupData {
  secret: string;
  otpauth_uri: string;
  qr_svg: string;
}

interface CodesResult {
  recovery_codes: string[];
  me: Me;
}

function downloadCodes(codes: string[], username: string) {
  const text = [
    "Identyfikacja pracowników APT – kody zapasowe logowania dwuetapowego",
    `Konto: ${username}`,
    `Wygenerowano: ${new Date().toLocaleString("pl-PL")}`,
    "",
    "Każdy kod działa tylko raz. Przechowuj je w bezpiecznym miejscu.",
    "",
    ...codes,
    "",
  ].join("\n");
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `kody-zapasowe-${username}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

function CodeInput({
  value,
  onChange,
  label = "Kod z aplikacji",
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  return (
    <TextInput
      label={label}
      placeholder="123456"
      required
      inputMode="numeric"
      autoComplete="one-time-code"
      name="otp"
      id="otp-code"
      data-form-type="other"
      autoCapitalize="off"
      autoCorrect="off"
      maxLength={7}
      value={value}
      onChange={(e) => onChange(e.currentTarget.value.replace(/[^\d ]/g, ""))}
      styles={{
        input: {
          fontFamily: "var(--mantine-font-family-monospace)",
          fontSize: "var(--mantine-font-size-lg)",
          letterSpacing: 5,
        },
      }}
      maw={220}
    />
  );
}

function RecoveryCodes({
  codes,
  username,
  onDone,
  doneLabel,
}: {
  codes: string[];
  username: string;
  onDone: () => void;
  doneLabel: string;
}) {
  const [saved, setSaved] = useState(false);
  return (
    <Stack>
      <Alert
        color="orange"
        variant="light"
        icon={<IconAlertCircle size={18} />}
        title="Zapisz kody zapasowe"
      >
        Jeśli zgubisz telefon, zalogujesz się jednym z tych kodów (każdy działa
        raz). Zapisz je teraz – później nie będzie można ich zobaczyć ponownie.
      </Alert>
      <Paper withBorder p="md">
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing={6}>
          {codes.map((c) => (
            <Code key={c} fz="md" ta="center" py={4}>
              {c}
            </Code>
          ))}
        </SimpleGrid>
      </Paper>
      <Group>
        <CopyButton value={codes.join("\n")}>
          {({ copied, copy }) => (
            <Button
              variant="default"
              leftSection={
                copied ? <IconCheck size={16} /> : <IconCopy size={16} />
              }
              onClick={copy}
            >
              {copied ? "Skopiowano" : "Kopiuj"}
            </Button>
          )}
        </CopyButton>
        <Button
          variant="default"
          leftSection={<IconDownload size={16} />}
          onClick={() => downloadCodes(codes, username)}
        >
          Pobierz plik .txt
        </Button>
      </Group>
      <Checkbox
        label="Zapisałem kody w bezpiecznym miejscu"
        checked={saved}
        onChange={(e) => setSaved(e.currentTarget.checked)}
      />
      <Group justify="flex-end">
        <Button disabled={!saved} onClick={onDone}>
          {doneLabel}
        </Button>
      </Group>
    </Stack>
  );
}

function SetupFlow({ forced }: { forced: boolean }) {
  const { me, setMe } = useAuth();
  const navigate = useNavigate();
  const [setup, setSetup] = useState<SetupData | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CodesResult | null>(null);

  async function start() {
    setError(null);
    setBusy(true);
    try {
      setSetup(await api<SetupData>("/auth/mfa/setup", { method: "POST" }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  // klucz od razu po wejściu – bez dodatkowego „Pokaż”
  useEffect(() => {
    if (!setup && !busy && !error) void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function enable(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    setBusy(true);
    try {
      setResult(
        await api<CodesResult>("/auth/mfa/enable", {
          method: "POST",
          body: { code },
        }),
      );
    } catch (err) {
      setError(errorText(err));
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <RecoveryCodes
        codes={result.recovery_codes}
        username={me?.user.username ?? "konto"}
        doneLabel={forced ? "Przejdź do aplikacji" : "Gotowe"}
        onDone={() => {
          setMe(result.me);
          notifications.show({
            color: "green",
            message: "Logowanie dwuetapowe jest włączone.",
          });
          if (forced) navigate("/", { replace: true });
        }}
      />
    );
  }

  return (
    <Stack>
      {error && (
        <Alert color="red" icon={<IconAlertCircle size={18} />}>
          {error}
        </Alert>
      )}
      <List type="ordered" spacing="xs" size="sm" className="ui-desktop-only">
        <List.Item>
          Zainstaluj w telefonie aplikację do kodów, np.{" "}
          <b>Google Authenticator</b> lub <b>Microsoft Authenticator</b> (na
          iPhonie wystarczą też wbudowane <b>Hasła</b>).
        </List.Item>
        <List.Item>Zeskanuj w niej kod QR poniżej.</List.Item>
        <List.Item>Wpisz 6-cyfrowy kod, który pokaże aplikacja.</List.Item>
      </List>
      <List type="ordered" spacing="xs" size="sm" className="ui-phone-only">
        <List.Item>Dotknij „Dodaj do aplikacji z kodami”.</List.Item>
        <List.Item>
          Wróć tutaj – 6-cyfrowy kod podpowie się nad klawiaturą albo wpisz go z
          aplikacji.
        </List.Item>
      </List>
      {!setup ? (
        error ? (
          <Group>
            <Button
              onClick={start}
              loading={busy}
              leftSection={<IconShieldLock size={16} />}
            >
              Spróbuj ponownie
            </Button>
          </Group>
        ) : (
          <Skeleton
            h={200}
            w={200}
            radius="md"
            aria-label="Przygotowanie klucza"
          />
        )
      ) : (
        <form onSubmit={enable}>
          <Stack>
            <Stack gap="xs" className="ui-phone-only">
              <Code
                fz="md"
                style={{
                  wordBreak: "break-all",
                  textAlign: "center",
                  padding: 12,
                }}
              >
                {setup.secret}
              </Code>
              <Button
                component="a"
                href={setup.otpauth_uri}
                size="md"
                h="auto"
                py="xs"
                styles={{
                  label: { whiteSpace: "normal", textAlign: "center" },
                }}
              >
                Dodaj do aplikacji z kodami
              </Button>
              <Text size="xs" c="dimmed">
                {IS_IOS
                  ? "iPhone zaproponuje dodanie kodu w Hasłach – wybierz wpis aptid.pl (wpis z hasłem). Wróć tu, a kod podpowie się sam nad klawiaturą."
                  : "Otworzy się aplikacja do kodów (np. Google Authenticator) z gotowym kluczem. Wróć tu, a kod wpisz albo wklej."}
              </Text>
              <CopyButton value={setup.secret.replace(/ /g, "")}>
                {({ copied, copy }) => (
                  <Button size="md" variant="default" onClick={copy}>
                    {copied ? "Skopiowano" : "Nie działa? Skopiuj klucz"}
                  </Button>
                )}
              </CopyButton>
            </Stack>
            <Group align="flex-start" gap="xl" className="ui-desktop-only">
              <Box
                w={200}
                h={200}
                p={4}
                bg="white"
                style={{ borderRadius: 8, border: "1px solid var(--apt-line)" }}
                role="img"
                aria-label="Kod QR do aplikacji uwierzytelniającej"
                dangerouslySetInnerHTML={{ __html: setup.qr_svg }}
              />
              <Stack gap={8} style={{ flex: 1, minWidth: 220 }}>
                <Text size="sm" c="dimmed">
                  Nie możesz zeskanować? Dodaj konto ręcznie i wpisz klucz:
                </Text>
                <Group gap={8}>
                  <Code fz="sm">{setup.secret}</Code>
                  <CopyButton value={setup.secret.replace(/ /g, "")}>
                    {({ copied, copy }) => (
                      <Button size="compact-xs" variant="subtle" onClick={copy}>
                        {copied ? "Skopiowano" : "Kopiuj"}
                      </Button>
                    )}
                  </CopyButton>
                </Group>
                <Text size="xs" c="dimmed">
                  Typ: oparty na czasie, 6 cyfr. Na telefonie z tą przeglądarką
                  możesz też{" "}
                  <a href={setup.otpauth_uri}>
                    otworzyć aplikację bezpośrednio
                  </a>
                  .
                </Text>
              </Stack>
            </Group>
            <CodeInput
              value={code}
              onChange={(v) => {
                setCode(v);
                // 6 cyfr (wpisane, wklejone albo podpowiedziane przez telefon) – włączenie bez klikania
                if (v.replace(/\D/g, "").length === 6 && !busy)
                  window.setTimeout(
                    () => document.getElementById("mfa-enable")?.click(),
                    0,
                  );
              }}
            />
            <Group>
              <Button type="submit" loading={busy} id="mfa-enable">
                Włącz logowanie dwuetapowe
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </Stack>
  );
}

function EnabledPanel() {
  const { me, setMe } = useAuth();
  const [mode, setMode] = useState<"none" | "codes" | "disable">("none");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  if (!me) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "codes") {
        const res = await api<CodesResult>("/auth/mfa/recovery-codes", {
          method: "POST",
          body: { code },
        });
        setMe(res.me);
        setCodes(res.recovery_codes);
      } else {
        setMe(
          await api<Me>("/auth/mfa/disable", {
            method: "POST",
            body: { password },
          }),
        );
        notifications.show({ message: "Wyłączono logowanie dwuetapowe." });
      }
      setMode("none");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      setCode("");
      setPassword("");
    }
  }

  if (codes) {
    return (
      <RecoveryCodes
        codes={codes}
        username={me.user.username}
        doneLabel="Gotowe"
        onDone={() => setCodes(null)}
      />
    );
  }

  return (
    <Stack>
      <Group gap="sm">
        <ThemeIcon color="green" variant="light" size="lg">
          <IconShieldCheck size={20} />
        </ThemeIcon>
        <div>
          <Text fw={600}>Logowanie dwuetapowe jest włączone</Text>
          <Text size="sm" c={me.recovery_codes_left <= 2 ? "orange" : "dimmed"}>
            Pozostałe kody zapasowe: {me.recovery_codes_left}
          </Text>
        </div>
      </Group>
      {error && (
        <Alert color="red" icon={<IconAlertCircle size={18} />}>
          {error}
        </Alert>
      )}
      {mode === "none" && (
        <Group>
          <Button variant="default" onClick={() => setMode("codes")}>
            Wygeneruj nowe kody zapasowe
          </Button>
          {!me.user.mfa_required && (
            <Button
              variant="subtle"
              color="red"
              onClick={() => setMode("disable")}
            >
              Wyłącz
            </Button>
          )}
        </Group>
      )}
      {mode !== "none" && (
        <form onSubmit={submit}>
          <Stack>
            {mode === "codes" ? (
              <>
                <Text size="sm">
                  Stare kody przestaną działać. Potwierdź kodem z aplikacji.
                </Text>
                <CodeInput value={code} onChange={setCode} />
              </>
            ) : (
              <PasswordInput
                label="Potwierdź hasłem"
                required
                value={password}
                onChange={(e) => setPassword(e.currentTarget.value)}
                maw={320}
              />
            )}
            <Group>
              <Button
                type="submit"
                loading={busy}
                color={mode === "disable" ? "red" : undefined}
              >
                {mode === "codes" ? "Wygeneruj" : "Wyłącz logowanie dwuetapowe"}
              </Button>
              <Button variant="default" onClick={() => setMode("none")}>
                Anuluj
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </Stack>
  );
}

const IS_IOS =
  typeof navigator !== "undefined" &&
  /iPhone|iPad|iPod/.test(navigator.userAgent);

export function MfaPage() {
  const { me, logout } = useAuth();
  const navigate = useNavigate();
  if (!me) return null;
  const forced = me.mfa_setup_required;

  return (
    <Center mih="100vh" className="surface-subtle" p="md">
      <Paper withBorder shadow="sm" p="xl" w="100%" maw={620}>
        <Stack>
          <div>
            {forced && (
              <Text
                size="xs"
                fw={600}
                c="var(--mantine-primary-color-text)"
                mb={4}
              >
                Ostatni krok przed wejściem do aplikacji
              </Text>
            )}
            <Group gap="xs">
              <Title order={3}>Logowanie dwuetapowe</Title>
              {me.user.mfa_required && (
                <StatusBadge tone="warn">wymagane dla Twojej roli</StatusBadge>
              )}
            </Group>
            <Text size="sm" c="dimmed">
              Przy logowaniu oprócz hasła podasz kod z aplikacji w telefonie.
              Nawet jeśli ktoś pozna Twoje hasło, nie zaloguje się bez telefonu.
            </Text>
          </div>
          {forced && !me.user.mfa_enabled && (
            <Alert
              color="blue"
              variant="light"
              title="Dlaczego to widzisz i ile to potrwa"
            >
              <Text size="sm">
                Twoje konto ma dostęp do danych osobowych pracowników (PESEL,
                zdjęcia, dokumenty), dlatego sam login i hasło nie wystarczą. To
                jednorazowa konfiguracja, około 3 minut – potem wchodzisz już
                normalnie.
              </Text>
            </Alert>
          )}
          {me.user.mfa_enabled ? (
            <EnabledPanel />
          ) : (
            <SetupFlow forced={forced} />
          )}
          <Group justify="flex-start">
            {forced ? (
              <Button
                variant="subtle"
                color="gray"
                onClick={() => logout().then(() => navigate("/login"))}
              >
                Wyloguj
              </Button>
            ) : (
              <Button
                variant="subtle"
                color="gray"
                onClick={() => navigate(-1)}
              >
                Wróć
              </Button>
            )}
          </Group>
        </Stack>
      </Paper>
    </Center>
  );
}

/** „Logowanie dwuetapowe” jako sekcja ekranu „Logowanie i powiadomienia” (personel). Komputer: ustawienie w sekcji;
 *  telefon (rows): wiersz z bieżącym stanem, ustawienie w oknie. Osobny ekran zostaje tylko na wymuszoną konfigurację. */
export function MfaSetting({ rows }: { rows?: boolean }) {
  const { me } = useAuth();
  const [open, setOpen] = useState(false);
  if (!me || me.user.role === "employee") return null;
  const on = !!me.user.mfa_enabled;
  const panel = on ? <EnabledPanel /> : <SetupFlow forced={false} />;
  const desc =
    "Przy logowaniu oprócz hasła podajesz kod z aplikacji w telefonie. Nawet jeśli ktoś pozna Twoje hasło, nie zaloguje się bez telefonu.";
  if (rows)
    return (
      <Section title="Logowanie dwuetapowe">
        <ListRow
          leading={
            <span className="ui-row-icon" aria-hidden>
              <IconShieldLock size={22} />
            </span>
          }
          title={on ? "Włączone" : "Wyłączone"}
          description={
            me.user.mfa_required
              ? "Wymagane dla Twojej roli"
              : on
                ? "Kod z aplikacji przy logowaniu"
                : "Zalecane – chroni dane pracowników"
          }
          onClick={() => setOpen(true)}
        />
        <FormDialog
          opened={open}
          onClose={() => setOpen(false)}
          title="Logowanie dwuetapowe"
          subtitle={desc}
          primary={{ label: "Gotowe", onClick: () => setOpen(false) }}
          cancel={false}
        >
          {panel}
        </FormDialog>
      </Section>
    );
  return (
    <section className="ui-acc-sec">
      <div className="ui-acc-head">
        <Group gap="xs">
          <h2 className="ui-dsec-title">Logowanie dwuetapowe</h2>
          {me.user.mfa_required && (
            <StatusBadge tone="warn">wymagane dla Twojej roli</StatusBadge>
          )}
        </Group>
        <Text size="sm" c="dimmed">
          {desc}
        </Text>
      </div>
      <div className="ui-acc-body">
        <Stack gap="sm">{panel}</Stack>
      </div>
    </section>
  );
}
