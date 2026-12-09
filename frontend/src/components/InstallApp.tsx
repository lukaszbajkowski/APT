import { useEffect, useState } from "react";
import { Button, Card, Group, List, Modal, Text } from "@mantine/core";
import { IconDeviceMobile, IconDownload } from "@tabler/icons-react";

import { useT } from "../lib/i18n";
import { ListRow, Section, StatusBadge } from "./Mobile";
import {
  clearInstallPrompt,
  getInstallPrompt,
  isIos,
  isMobile,
  isStandalone,
  onInstallChange,
} from "../lib/install";

/**
 * Instalacja aplikacji na telefonie lub komputerze. Chrome / Edge / Android: przycisk uruchamia systemowe okno
 * instalacji. iPhone i inne przeglądarki nie mają takiego okna – pokazujemy krótką instrukcję.
 */
function helpBody(t: (s: string) => string) {
  return (
    <>
      {isIos() ? (
        <List type="ordered" spacing="xs" size="sm">
          <List.Item>
            {t(
              "Otwórz tę stronę w przeglądarce Safari (nie w innej aplikacji).",
            )}
          </List.Item>
          <List.Item>
            {t(
              "Dotknij przycisku „Udostępnij” (kwadrat ze strzałką) na dolnym pasku.",
            )}
          </List.Item>
          <List.Item>
            {t("Wybierz „Dodaj do ekranu początkowego”, a potem „Dodaj”.")}
          </List.Item>
          <List.Item>
            {t("Otwórz aplikację z nowej ikony „APT” na ekranie głównym.")}
          </List.Item>
        </List>
      ) : (
        <List type="ordered" spacing="xs" size="sm">
          <List.Item>
            {t("Otwórz menu przeglądarki (trzy kropki lub ikona menu).")}
          </List.Item>
          <List.Item>
            {t(
              "Wybierz „Zainstaluj aplikację” albo „Dodaj do ekranu głównego”.",
            )}
          </List.Item>
          <List.Item>
            {t(
              "Potwierdź. Aplikacja pojawi się na ekranie głównym lub w menu aplikacji.",
            )}
          </List.Item>
        </List>
      )}
      <Text size="xs" c="dimmed" mt="sm">
        {t(
          "Jeśli nie widzisz takiej opcji, ta przeglądarka może nie obsługiwać instalacji – spróbuj w Chrome (Android) lub Safari (iPhone).",
        )}
      </Text>
    </>
  );
}

/** Wiersz „Zainstaluj aplikację” z instrukcją – też w sekcji Powiadomienia na iPhonie (tam bez aplikacji nie działają). */
export function InstallRow({ description }: { description: string }) {
  const t = useT();
  const [help, setHelp] = useState(false);
  async function install() {
    const prompt = getInstallPrompt();
    if (prompt) {
      await prompt.prompt();
      await prompt.userChoice.catch(() => undefined);
      clearInstallPrompt();
    } else setHelp(true);
  }
  return (
    <>
      <ListRow
        leading={
          <span className="ui-row-icon" aria-hidden>
            <IconDownload size={22} />
          </span>
        }
        title={t("Zainstaluj aplikację")}
        description={description}
        onClick={install}
      />
      <Modal
        opened={help}
        onClose={() => setHelp(false)}
        title={t("Jak dodać aplikację do ekranu głównego")}
        size="md"
      >
        {helpBody(t)}
      </Modal>
    </>
  );
}

export function InstallApp({
  compact = false,
  rows = false,
}: {
  compact?: boolean;
  rows?: boolean;
}) {
  const t = useT();
  const [, force] = useState(0);
  const [help, setHelp] = useState(false);
  useEffect(() => onInstallChange(() => force((n) => n + 1)), []);

  if (!isMobile() && !isStandalone()) return null; // na komputerze nie ma „ekranu głównego”
  if (compact && isStandalone()) return null;
  // iPhone bez zainstalowanej aplikacji: wiersz instalacji jest już w sekcji Powiadomienia
  if (rows && isIos() && !isStandalone()) return null;
  if (rows && isStandalone())
    return (
      <Section title={t("Aplikacja")}>
        <ListRow
          leading={
            <span className="ui-row-icon" aria-hidden>
              <IconDeviceMobile size={22} />
            </span>
          }
          title={t("Aplikacja zainstalowana")}
          trailing={<StatusBadge tone="ok">{t("Gotowe")}</StatusBadge>}
        />
      </Section>
    );
  if (isStandalone()) {
    return (
      <Card withBorder padding="md">
        <Group gap="xs">
          <IconDeviceMobile size={18} />
          <Text size="sm">
            {t("Aplikacja jest zainstalowana na tym urządzeniu.")}
          </Text>
        </Group>
      </Card>
    );
  }

  const prompt = getInstallPrompt();
  async function install() {
    if (prompt) {
      await prompt.prompt();
      await prompt.userChoice.catch(() => undefined);
      clearInstallPrompt();
    } else {
      setHelp(true);
    }
  }

  const modal = (
    <Modal
      opened={help}
      onClose={() => setHelp(false)}
      title={t("Jak dodać aplikację do ekranu głównego")}
      size="md"
    >
      {helpBody(t)}
    </Modal>
  );
  if (rows) {
    return (
      <Section title={t("Aplikacja")}>
        <ListRow
          leading={
            <span className="ui-row-icon" aria-hidden>
              <IconDownload size={22} />
            </span>
          }
          title={t("Zainstaluj aplikację")}
          description={t(
            "Otworzy się jak zwykła aplikacja i wyśle powiadomienia.",
          )}
          onClick={install}
        />
        {modal}
      </Section>
    );
  }
  if (compact) {
    return (
      <>
        <Button
          variant="subtle"
          size="compact-sm"
          leftSection={<IconDownload size={14} />}
          onClick={install}
        >
          {t("Zainstaluj aplikację na telefonie")}
        </Button>
        {modal}
      </>
    );
  }

  return (
    <section className="ui-acc-sec">
      <div className="ui-acc-head">
        <h2 className="ui-dsec-title">{t("Aplikacja na telefonie")}</h2>
        <Text size="sm" c="dimmed" mb="sm">
          {t(
            "Dodaj aplikację do ekranu głównego – otworzy się na pełnym ekranie, jak zwykła aplikacja, i będzie można włączyć powiadomienia.",
          )}
        </Text>
      </div>
      <div className="ui-acc-body">
        <Button leftSection={<IconDownload size={16} />} onClick={install}>
          {t("Zainstaluj aplikację")}
        </Button>
        {modal}
      </div>
    </section>
  );
}
