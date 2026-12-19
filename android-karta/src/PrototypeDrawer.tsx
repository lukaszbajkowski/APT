import { useState, type ChangeEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Code,
  Divider,
  Drawer,
  Group,
  NumberInput,
  Paper,
  SegmentedControl,
  Stack,
  Switch,
  Tabs,
  Textarea,
  Text,
  TextInput,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconCheck, IconCloudDownload, IconCopy, IconNfc, IconPhoto, IconRefresh, IconScan, IconSettings, IconUser, IconX } from "@tabler/icons-react";
import {
  DEFAULT_CARD_KEY,
  DEFAULT_PROFILE,
  isValidBase64Key,
  looksLikeAptCode,
  parseAptImportJson,
  randomCardKeyBase64,
  verifyCardCode,
  type CardKey,
  type CardProfile,
} from "./cardCrypto";
import { AptNfc, isNativeAndroid, type NfcStatus, type NfcTagReadEvent } from "./nfcBridge";

export type CardAccessStatus = "valid" | "blocked" | "invalid";

interface PrototypeDrawerProps {
  appVersion?: string | null;
  paired?: boolean;
  onDisconnect?: () => void;
  updateState?: string;
  onCheckUpdate?: () => void;
  opened: boolean;
  onClose: () => void;
  profile: CardProfile;
  cardKey: CardKey;
  currentCode: string | null;
  hceEnabled: boolean;
  cardStatus: CardAccessStatus;
  forceOffline: boolean;
  nfcStatus: NfcStatus;
  lastTag: NfcTagReadEvent | null;
  onSaveProfile: (next: CardProfile) => void;
  onSaveCardKey: (next: CardKey) => void;
  onToggleHce: (enabled: boolean) => void;
  onChangeCardStatus: (status: CardAccessStatus) => void;
  onToggleForceOffline: (offline: boolean) => void;
  onRefreshNfc: () => Promise<void>;
  onResetDemo: () => void;
  onSimulateScan: (channel: "nfc" | "qr") => void;
}

async function resizePhotoToDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxW = 360;
  const maxH = 450;
  const scale = Math.min(maxW / bitmap.width, maxH / bitmap.height, 1);
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.86);
}

export function PrototypeDrawer({
  appVersion,
  paired,
  onDisconnect,
  updateState,
  onCheckUpdate,
  opened,
  onClose,
  profile,
  cardKey,
  currentCode,
  hceEnabled,
  cardStatus,
  forceOffline,
  nfcStatus,
  lastTag,
  onSaveProfile,
  onSaveCardKey,
  onToggleHce,
  onChangeCardStatus,
  onToggleForceOffline,
  onRefreshNfc,
  onResetDemo,
  onSimulateScan,
}: PrototypeDrawerProps) {
  const [tab, setTab] = useState<string | null>("nfc");
  const [verification, setVerification] = useState<{ valid: boolean; reason: string } | null>(null);

  // Import JSON z aptid.pl + opcjonalna synchronizacja z backendem APT
  const [importJson, setImportJson] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState(() => localStorage.getItem("apt-proto-url") ?? "");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const consoleSnippet = `copy(JSON.stringify({ key: JSON.parse(localStorage.getItem("apt-card-key") || "null"), who: JSON.parse(localStorage.getItem("apt-card-key-who") || "null") }))`;

  const applyImportJson = () => {
    setImportError(null);
    try {
      const { cardKey: ck, profile: prof } = parseAptImportJson(importJson);
      if (ck) {
        onSaveCardKey({ ...cardKey, ...ck });
      }
      if (prof) {
        onSaveProfile({ ...profile, ...prof });
      }
      setImportJson("");
      notifications.show({ color: "green", message: "Zaimportowano kartę z JSON." });
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Niepoprawny JSON.");
    }
  };

  const handlePhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const photoDataUrl = await resizePhotoToDataUrl(file);
      onSaveProfile({ ...profile, photoDataUrl });
      notifications.show({ color: "green", message: "Zdjęcie zostało zaktualizowane." });
    } catch {
      notifications.show({ color: "red", message: "Nie udało się wczytać zdjęcia." });
    }
  };

  const toggleReader = async () => {
    try {
      if (nfcStatus.readerActive) {
        await AptNfc.stopReader();
      } else {
        setVerification(null);
        await AptNfc.startReader();
      }
      await onRefreshNfc();
    } catch (err) {
      notifications.show({ color: "red", message: String(err) });
    }
  };

  const checkLastTag = async () => {
    const candidate = lastTag?.apduCode || lastTag?.ndefText;
    if (!candidate) return;
    const res = await verifyCardCode(cardKey, candidate);
    setVerification(res);
  };

  const syncFromServer = async () => {
    const base = serverUrl.trim().replace(/\/+$/, "");
    if (!base) {
      setSyncError("Podaj adres serwera APT (np. https://apt.twojafirma.pl).");
      return;
    }
    setSyncing(true);
    setSyncError(null);
    try {
      localStorage.setItem("apt-proto-url", base);
      const loginRes = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ username: username.trim(), password }),
      });
      if (!loginRes.ok) {
        throw new Error(`Logowanie nieudane (${loginRes.status})`);
      }
      const empRes = await fetch(`${base}/api/me/employee`, { credentials: "include" });
      if (!empRes.ok) throw new Error(`Nie udało się pobrać /api/me/employee (${empRes.status})`);
      const emp = await empRes.json();

      const keyRes = await fetch(`${base}/api/me/card-key`, { credentials: "include" });
      if (!keyRes.ok) throw new Error(`Nie udało się pobrać /api/me/card-key (${keyRes.status})`);
      const ck = await keyRes.json();

      let photoDataUrl: string | null = profile.photoDataUrl;
      if (emp.has_photo) {
        try {
          const pRes = await fetch(`${base}/api/me/photo?v=${encodeURIComponent(emp.photo_version ?? "")}`, {
            credentials: "include",
          });
          if (pRes.ok) {
            const blob = await pRes.blob();
            photoDataUrl = await new Promise<string>((resolve) => {
              const r = new FileReader();
              r.onload = () => resolve(String(r.result));
              r.readAsDataURL(blob);
            });
          }
        } catch {
          /* zdjęcie opcjonalne */
        }
      }

      onSaveProfile({
        number: emp.number ?? String(ck.number),
        first_name: emp.first_name ?? "",
        last_name: emp.last_name ?? "",
        agency: emp.agency ?? "",
        department: emp.department ?? "",
        position: emp.position ?? "",
        photoDataUrl,
      });
      onSaveCardKey({
        prefix: ck.prefix,
        number: ck.number,
        key: ck.key,
        window: ck.window,
        offset: ck.now * 1000 - Date.now(),
      });
      notifications.show({ color: "green", message: "Pobrano dane karty i klucz z serwera APT." });
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncing(false);
    }
  };

  return (
    <Drawer opened={opened} onClose={onClose} position="bottom" size="88%" title={`APT Karta + NFC · wersja ${appVersion ?? "—"}`}>
      <Group justify="space-between" wrap="nowrap" mb="md" gap="sm">
        <Text size="sm" c="dimmed">
          {updateState || "Aktualizacje sprawdzane przy starcie aplikacji"}
        </Text>
        <Group gap="xs" wrap="nowrap">
          <Button size="xs" variant="default" onClick={onCheckUpdate}>
            Sprawdź aktualizacje
          </Button>
          {paired && (
            <Button size="xs" variant="default" color="red" onClick={onDisconnect}>
              Rozłącz kartę
            </Button>
          )}
        </Group>
      </Group>
      <Tabs value={tab} onChange={setTab}>
        <Tabs.List grow mb="md">
          <Tabs.Tab value="nfc" leftSection={<IconNfc size={16} />}>
            NFC / HCE
          </Tabs.Tab>
          <Tabs.Tab value="card" leftSection={<IconUser size={16} />}>
            Dane karty
          </Tabs.Tab>
          <Tabs.Tab value="server" leftSection={<IconCloudDownload size={16} />}>
            Serwer APT
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="nfc">
          <Stack gap="sm">
            {!isNativeAndroid && (
              <Alert color="orange" title="Podgląd przeglądarkowy">
                Emulacja NFC HCE i czytnik NFC działają natywnie po zainstalowaniu pliku <Code>.apk</Code> na telefonie z Androidem.
              </Alert>
            )}

            <Paper withBorder p="sm" radius="md">
              <Stack gap="xs">
                <Group justify="space-between">
                  <Text fw={600} size="sm">
                    Emulacja karty (NFC HCE)
                  </Text>
                  <Badge color={nfcStatus.enabled && hceEnabled ? "green" : "orange"} variant="light">
                    {!isNativeAndroid
                      ? "Symulacja Web"
                      : !nfcStatus.supported
                        ? "Brak NFC"
                        : !nfcStatus.enabled
                          ? "NFC wyłączone"
                          : hceEnabled
                            ? "Gotowe do odczytu"
                            : "Wstrzymane"}
                  </Badge>
                </Group>

                <Switch
                  label="Wysyłaj aktualny kod karty przez NFC"
                  description="AID NDEF Type-4 (D2760000850101) oraz własny AID APT (F04150543243415244)"
                  checked={hceEnabled}
                  onChange={(e) => onToggleHce(e.currentTarget.checked)}
                />

                {isNativeAndroid && !nfcStatus.enabled && (
                  <Button variant="light" leftSection={<IconSettings size={16} />} onClick={() => AptNfc.openNfcSettings()}>
                    Otwórz ustawienia NFC w Androidzie
                  </Button>
                )}

                <Divider my={4} />
                <Text size="xs" c="dimmed">
                  Aktualny ładunek HCE (zmienia się co {cardKey.window} s):
                </Text>
                <Group gap="xs" wrap="nowrap">
                  <Code style={{ flex: 1 }}>{currentCode ?? "—"}</Code>
                  {currentCode && (
                    <Button
                      size="xs"
                      variant="default"
                      leftSection={<IconCopy size={14} />}
                      onClick={() => {
                        navigator.clipboard?.writeText(currentCode);
                        notifications.show({ message: "Skopiowano kod." });
                      }}
                    >
                      Kopiuj
                    </Button>
                  )}
                </Group>

                <Group justify="space-between" mt={4}>
                  <Text size="xs" c="dimmed">
                    Odczyty HCE: <b>{nfcStatus.tapCount}</b>
                  </Text>
                  <Text size="xs" c="dimmed">
                    Ostatni kontakt: <b>{nfcStatus.lastTapAt ? new Date(nfcStatus.lastTapAt).toLocaleTimeString() : "brak"}</b>
                  </Text>
                </Group>
                {nfcStatus.lastCommand && (
                  <Text size="xs" c="dimmed" className="ui-mono">
                    Ostatnie APDU: {nfcStatus.lastCommand}
                  </Text>
                )}

                <div>
                  <Text size="xs" fw={600} mb={4}>
                    Status karty (symulacja)
                  </Text>
                  <SegmentedControl
                    fullWidth
                    size="xs"
                    value={cardStatus}
                    onChange={(v) => onChangeCardStatus(v as CardAccessStatus)}
                    data={[
                      { label: "Ważna", value: "valid" },
                      { label: "Zablokowana", value: "blocked" },
                      { label: "Nieważna", value: "invalid" },
                    ]}
                  />
                  <Text size="xs" c="dimmed" mt={4}>
                    Zablokowana = urlop / wstrzymana przez kadry · Nieważna = osoba niepracująca
                  </Text>
                </div>

                <Switch
                  label="Symuluj brak internetu (Offline)"
                  description="Wymusza stan offline niezależnie od sieci Wi-Fi/LTE"
                  checked={forceOffline}
                  onChange={(e) => onToggleForceOffline(e.currentTarget.checked)}
                />

                <Group grow>
                  <Button variant="light" color="green" size="xs" leftSection={<IconCheck size={15} />} onClick={() => onSimulateScan("nfc")}>
                    Symuluj skan NFC
                  </Button>
                  <Button variant="light" color="blue" size="xs" leftSection={<IconCheck size={15} />} onClick={() => onSimulateScan("qr")}>
                    Symuluj skan QR
                  </Button>
                </Group>
              </Stack>
            </Paper>

            <Paper withBorder p="sm" radius="md">
              <Stack gap="xs">
                <Group justify="space-between">
                  <Text fw={600} size="sm">
                    Test czytnika NFC (drugi telefon / tag)
                  </Text>
                  <Badge color={nfcStatus.readerActive ? "blue" : "gray"} variant="light">
                    {nfcStatus.readerActive ? "Skanuje…" : "Wyłączony"}
                  </Badge>
                </Group>
                <Text size="xs" c="dimmed">
                  Włącz czytnik i przyłóż drugi telefon z tą aplikacją (lub dowolny tag NFC), żeby sprawdzić odczyt NDEF i APDU APT2.
                </Text>
                <Button
                  leftSection={<IconScan size={16} />}
                  variant={nfcStatus.readerActive ? "filled" : "default"}
                  color={nfcStatus.readerActive ? "red" : undefined}
                  onClick={toggleReader}
                >
                  {nfcStatus.readerActive ? "Zatrzymaj czytnik NFC" : "Włącz czytnik NFC"}
                </Button>

                {lastTag && (
                  <Paper withBorder p="xs" radius="sm" bg="var(--apt-subtle)">
                    <Stack gap={4}>
                      <Text size="xs">
                        <b>UID:</b> <span className="ui-mono">{lastTag.uid || "—"}</span>
                      </Text>
                      <Text size="xs">
                        <b>Technologie:</b> {lastTag.techs.join(", ") || "—"}
                      </Text>
                      {lastTag.ndefText && (
                        <Text size="xs">
                          <b>NDEF Text:</b> <Code>{lastTag.ndefText}</Code>
                        </Text>
                      )}
                      {lastTag.apduCode && (
                        <Text size="xs">
                          <b>APT2 APDU:</b> <Code>{lastTag.apduCode}</Code>
                        </Text>
                      )}
                      {lastTag.error && (
                        <Text size="xs" c="red">
                          {lastTag.error}
                        </Text>
                      )}
                      {(lastTag.apduCode || lastTag.ndefText) && (
                        <Button size="xs" variant="light" mt={4} onClick={checkLastTag}>
                          Zweryfikuj podpis HMAC-SHA256 z moim kluczem
                        </Button>
                      )}
                      {verification && (
                        <Group gap={6} mt={2}>
                          {verification.valid ? <IconCheck size={16} color="green" /> : <IconX size={16} color="red" />}
                          <Text size="xs" fw={600} c={verification.valid ? "green" : "red"}>
                            {verification.reason}
                          </Text>
                        </Group>
                      )}
                    </Stack>
                  </Paper>
                )}
              </Stack>
            </Paper>
          </Stack>
        </Tabs.Panel>

        <Tabs.Panel value="card">
          <Stack gap="sm">
            <Group grow>
              <TextInput
                label="Imię"
                value={profile.first_name}
                onChange={(e) => onSaveProfile({ ...profile, first_name: e.currentTarget.value })}
              />
              <TextInput
                label="Nazwisko"
                value={profile.last_name}
                onChange={(e) => onSaveProfile({ ...profile, last_name: e.currentTarget.value })}
              />
            </Group>
            <TextInput
              label="Agencja"
              value={profile.agency}
              onChange={(e) => onSaveProfile({ ...profile, agency: e.currentTarget.value })}
            />
            <Group grow>
              <TextInput
                label="Stanowisko"
                value={profile.position}
                onChange={(e) => onSaveProfile({ ...profile, position: e.currentTarget.value })}
              />
              <TextInput
                label="Wydział"
                value={profile.department}
                onChange={(e) => onSaveProfile({ ...profile, department: e.currentTarget.value })}
              />
            </Group>
            <SegmentedControl
              fullWidth
              value={cardKey.mode ?? "hmac"}
              onChange={(v) => onSaveCardKey({ ...cardKey, mode: v === "static" ? "static" : "hmac" })}
              data={[
                { label: "Rotujący HMAC (APT2)", value: "hmac" },
                { label: "Stały kod (test NFC)", value: "static" },
              ]}
            />

            {(cardKey.mode ?? "hmac") === "hmac" ? (
              <>
                <Group grow>
                  <TextInput
                    label="Nr karty (wyświetlany)"
                    value={profile.number}
                    onChange={(e) => onSaveProfile({ ...profile, number: e.currentTarget.value })}
                  />
                  <NumberInput
                    label="Numer w kodzie APT2"
                    value={cardKey.number}
                    min={1}
                    onChange={(v) => onSaveCardKey({ ...cardKey, number: Number(v) || 1 })}
                  />
                </Group>
                <TextInput
                  label="Tajny klucz karty (Base64 z apt-card-key)"
                  description="Uwaga: kod typu APT2.3.75UCQ6GH to wynik z 1 minuty, a nie klucz Base64."
                  value={cardKey.key}
                  error={
                    looksLikeAptCode(cardKey.key)
                      ? "Wklejono jednorazowy kod QR (APT2.numer.kod), a nie tajny klucz Base64. Przełącz na „Stały kod” albo wklej pole „key” z apt-card-key."
                      : !isValidBase64Key(cardKey.key)
                        ? "Nieprawidłowy klucz Base64"
                        : undefined
                  }
                  onChange={(e) => onSaveCardKey({ ...cardKey, key: e.currentTarget.value })}
                  rightSectionWidth={96}
                  rightSection={
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      onClick={() => onSaveCardKey({ ...cardKey, key: randomCardKeyBase64() })}
                    >
                      Losuj
                    </Button>
                  }
                />
              </>
            ) : (
              <TextInput
                label="Stały kod QR / NFC (testowy)"
                placeholder="np. APT2.3.75UCQ6GH"
                value={cardKey.staticCode ?? ""}
                onChange={(e) => onSaveCardKey({ ...cardKey, staticCode: e.currentTarget.value })}
              />
            )}
            <Group>
              <Button component="label" variant="default" leftSection={<IconPhoto size={16} />}>
                Wybierz zdjęcie
                <input type="file" accept="image/*" hidden onChange={handlePhoto} />
              </Button>
              {profile.photoDataUrl && (
                <Button variant="subtle" color="red" onClick={() => onSaveProfile({ ...profile, photoDataUrl: null })}>
                  Usuń zdjęcie
                </Button>
              )}
              <Button
                variant="subtle"
                leftSection={<IconRefresh size={16} />}
                onClick={() => {
                  onSaveProfile(DEFAULT_PROFILE);
                  onSaveCardKey(DEFAULT_CARD_KEY);
                  notifications.show({ message: "Przywrócono dane demo." });
                }}
              >
                Dane demo
              </Button>
              <Button variant="subtle" color="gray" onClick={onResetDemo}>
                Reset wszystkiego
              </Button>
            </Group>
          </Stack>
        </Tabs.Panel>

        <Tabs.Panel value="server">
          <Stack gap="sm">
            <Paper withBorder p="sm" radius="md">
              <Stack gap="xs">
                <Text fw={600} size="sm">
                  Import karty z aptid.pl (najprościej dla pracownika)
                </Text>
                <Text size="xs" c="dimmed">
                  Otwórz zalogowaną stronę <Code>https://aptid.pl/moje-konto/karta</Code> na komputerze, otwórz konsolę DevTools i uruchom:
                </Text>
                <Group gap="xs" wrap="nowrap">
                  <Code block style={{ flex: 1, fontSize: 11 }}>
                    {consoleSnippet}
                  </Code>
                </Group>
                <Button
                  size="xs"
                  variant="default"
                  leftSection={<IconCopy size={14} />}
                  onClick={() => {
                    navigator.clipboard?.writeText(consoleSnippet);
                    notifications.show({ message: "Skopiowano polecenie do konsoli." });
                  }}
                >
                  Kopiuj polecenie do konsoli
                </Button>
                <Textarea
                  label="Wklej wynik JSON"
                  placeholder='{"key":{"prefix":"APT2","number":3,"key":"...","window":60},"who":{...}}'
                  minRows={3}
                  value={importJson}
                  onChange={(e) => setImportJson(e.currentTarget.value)}
                />
                {importError && (
                  <Text size="xs" c="red">
                    {importError}
                  </Text>
                )}
                <Button onClick={applyImportJson} disabled={!importJson.trim()}>
                  Załaduj kartę z JSON
                </Button>
              </Stack>
            </Paper>

            <Divider label="albo logowanie personelu (hasłem)" labelPosition="center" />

            <Text size="xs" c="dimmed">
              Uwaga: konta pracowników na aptid.pl logują się wyłącznie Passkey (kluczem dostępu) — powyższy import JSON działa dla każdego pracownika.
            </Text>
            {syncError && (
              <Alert color="red" title="Błąd połączenia">
                {syncError}
              </Alert>
            )}
            <TextInput
              label="Adres serwera APT"
              placeholder="https://aptid.pl"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.currentTarget.value)}
            />
            <TextInput
              label="Login pracownika"
              value={username}
              onChange={(e) => setUsername(e.currentTarget.value)}
            />
            <TextInput
              label="Hasło"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.currentTarget.value)}
            />
            <Button loading={syncing} leftSection={<IconCloudDownload size={16} />} onClick={syncFromServer}>
              Zaloguj i pobierz kartę
            </Button>
          </Stack>
        </Tabs.Panel>
      </Tabs>
    </Drawer>
  );
}
