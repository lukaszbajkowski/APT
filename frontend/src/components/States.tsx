import { useLocation } from "react-router-dom";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  Alert,
  Box,
  Button,
  Group,
  Progress,
  Skeleton,
  Stack,
  Text,
  ThemeIcon,
} from "@mantine/core";
import {
  IconAlertTriangle,
  IconInbox,
  IconSearch,
  IconWifiOff,
} from "@tabler/icons-react";

import { ApiError, slowStore } from "../api";

/** Pusty ekran: dlaczego jest pusty + jeden następny krok. */
export function EmptyState({
  title,
  text,
  action,
  secondary,
  icon,
  search,
  compact,
}: {
  title: string;
  text?: string;
  action?: { label: string; onClick: () => void };
  secondary?: { label: string; onClick: () => void };
  icon?: ReactNode;
  search?: boolean;
  compact?: boolean;
}) {
  if (compact && !action && !secondary)
    return (
      <Stack gap={4} py="xs" role="status">
        <Text size="sm" fw={600}>
          {title}
        </Text>
        {text && (
          <Text size="sm" c="dimmed">
            {text}
          </Text>
        )}
      </Stack>
    );
  return (
    <Stack
      align="center"
      gap="xs"
      p={compact ? "md" : "xl"}
      ta="center"
      role="status"
    >
      <ThemeIcon size={compact ? 40 : 56} radius="xl" variant="light">
        {icon ?? (search ? <IconSearch size={26} /> : <IconInbox size={26} />)}
      </ThemeIcon>
      <Text fw={600}>{title}</Text>
      {text && (
        <Text size="sm" c="dimmed" maw={360}>
          {text}
        </Text>
      )}
      {(action || secondary) && (
        <Group gap="xs" justify="center" mt={4}>
          {action && <Button onClick={action.onClick}>{action.label}</Button>}
          {secondary && (
            <Button variant="default" onClick={secondary.onClick}>
              {secondary.label}
            </Button>
          )}
        </Group>
      )}
    </Stack>
  );
}

/** Ładowanie: kształt tego, co nadchodzi (zamiast kółka). */
export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <Stack gap="sm" py="xs" aria-busy="true" aria-label="Ładowanie">
      {Array.from({ length: rows }, (_, i) => (
        <Group key={i} wrap="nowrap">
          <Skeleton height={36} circle />
          <Box style={{ flex: 1 }}>
            <Skeleton height={10} width={`${70 - (i % 3) * 15}%`} mb={8} />
            <Skeleton height={8} width="40%" />
          </Box>
        </Group>
      ))}
    </Stack>
  );
}

/** Błąd: co się stało, czyja to wina i co zrobić. */
export function ErrorState({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  const e = error instanceof ApiError ? error : null;
  let title = "Nie udało się wczytać danych";
  let text =
    "To nie wygląda na Twój błąd. Spróbuj ponownie; jeśli się powtarza, zgłoś to administratorowi.";
  if (e?.status === 0) {
    title = "Brak połączenia z serwerem";
    text =
      "Problem jest po stronie sieci. Nic nie zostało zmienione. Sprawdź internet i spróbuj ponownie.";
  } else if (e?.status === 403) {
    title = "Brak uprawnień";
    text =
      "Twoje konto nie ma dostępu do tych danych. Jeśli powinno, poproś administratora o nadanie uprawnień.";
  } else if (e && e.status >= 400 && e.status < 500) {
    title = "Nie udało się wczytać danych";
    text = e.message;
  }
  return (
    <Alert color="red" icon={<IconAlertTriangle size={18} />} title={title}>
      <Stack gap="xs" align="flex-start">
        <Text size="sm">{text}</Text>
        {onRetry && (
          <Button size="xs" variant="light" color="red" onClick={onRetry}>
            Spróbuj ponownie
          </Button>
        )}
      </Stack>
    </Alert>
  );
}

export function useOnline(): boolean {
  const [on, setOn] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  useEffect(() => {
    const up = () => setOn(true);
    const down = () => setOn(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return on;
}

/** Offline: zostają dane z ostatniej wizyty, informujemy co działa; wolne łącze: pasek postępu zamiast pustki. */
// otwarta rozmowa ma własny pasek „Brak sieci” (wiadomości czekają w kolejce) – wtedy bez ogólnego komunikatu
let chatBars = 0;
const chatSubs = new Set<() => void>();
const chatStore = {
  subscribe: (f: () => void) => {
    chatSubs.add(f);
    return () => chatSubs.delete(f);
  },
  get: () => chatBars,
};
export function useChatOfflineBar() {
  useEffect(() => {
    chatBars++;
    chatSubs.forEach((f) => f());
    return () => {
      chatBars--;
      chatSubs.forEach((f) => f());
    };
  }, []);
}

export function NetworkBanner() {
  const online = useOnline();
  const slow = useSyncExternalStore(slowStore.subscribe, slowStore.get);
  const chat = useSyncExternalStore(chatStore.subscribe, chatStore.get);
  // „Moja karta” ma własny stan sieci (plakietka i pasek pod kodem) – bez ogólnego komunikatu nad kartą
  const card = useLocation().pathname.startsWith("/moje-konto/karta");
  if (card || (!online && chat > 0)) return null;
  if (!online) {
    return (
      <Alert
        color="yellow"
        variant="light"
        icon={<IconWifiOff size={18} />}
        py={8}
        mb="xs"
        role="status"
        aria-live="polite"
      >
        Jesteś offline. Pokazujemy dane z ostatniej wizyty. Zmiany i wysyłka
        zadziałają po odzyskaniu połączenia.
      </Alert>
    );
  }
  if (slow) {
    return (
      <Box mb="xs" role="status" aria-live="polite">
        <Text size="xs" c="dimmed" mb={4}>
          Wolne połączenie – wczytywanie trwa dłużej niż zwykle. Nie odświeżaj
          strony.
        </Text>
        <Progress value={100} animated size="xs" />
      </Box>
    );
  }
  return null;
}

/** Szkielet wierszy w grupie (`Section` + `ListRow`): ikona, tytuł i opis – ten sam kształt co gotowe wiersze. */
export function GroupRowsSkeleton({ rows = 2, icon = true }: { rows?: number; icon?: boolean }) {
  return (
    <>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="ui-row" aria-hidden>
          {icon && (
            <span className="ui-row-leading">
              <Skeleton width={44} height={44} radius="md" />
            </span>
          )}
          <span className="ui-row-text">
            <Skeleton height={14} width={i % 2 ? "40%" : "55%"} mb={6} />
            <Skeleton height={11} width="35%" />
          </span>
        </div>
      ))}
    </>
  );
}

/** Szkielet listy w ramce (wzorzec karty): wiersze z tytułem i opisem, po prawej miejsce na stan/przyciski. */
export function RowsSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div className="ui-dlist" aria-busy="true" aria-label="Ładowanie">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="ui-drow">
          <Box style={{ flex: 1 }}>
            <Skeleton height={12} width={`${55 - (i % 2) * 15}%`} mb={8} />
            <Skeleton height={9} width="35%" />
          </Box>
          <Skeleton height={28} width={90} radius="sm" />
        </div>
      ))}
    </div>
  );
}

/** Szkielet całej karty pracownika na komputerze – ten sam układ co gotowa strona, bez skoku po wczytaniu. */
/** `account`: z sekcją „Konto pracownika” (kadry i administrator widzą ją w prawej kolumnie). */
export function DetailSkeleton({
  account = false,
}: { account?: boolean } = {}) {
  const section = (rows: number, key: string) => (
    <section className="ui-dsec" key={key}>
      <Skeleton height={16} width={160} />
      <RowsSkeleton rows={rows} />
    </section>
  );
  // twoLine: wiersz z opisem pod wartością (sekcja „Kontakt”: wartość, a pod nią skąd pochodzi)
  const side = (rows: number, key: string, twoLine = false) => (
    <section className="ui-dsec" key={key}>
      <Skeleton height={16} width={140} />
      {Array.from({ length: rows }, (_, i) => (
        <Group key={i} gap="md" wrap="nowrap" align="flex-start">
          <Skeleton height={10} width={90} />
          <Box style={{ flex: 1 }}>
            <Skeleton height={10} width={`${50 - (i % 2) * 15}%`} />
            {twoLine && <Skeleton height={8} width="60%" mt={8} />}
          </Box>
        </Group>
      ))}
    </section>
  );
  return (
    <div
      className="ui-detail"
      aria-busy="true"
      aria-label="Ładowanie karty pracownika"
    >
      <Skeleton height={10} width={180} />
      <header className="ui-detail-head">
        <Skeleton height={72} width={72} radius="md" />
        <Box className="ui-detail-headtext">
          <Skeleton height={24} width="40%" mb={12} />
          <Skeleton height={10} width="60%" mb={8} />
          <Skeleton height={10} width="30%" />
        </Box>
        <Group gap={8}>
          <Skeleton height={36} width={140} radius="sm" />
          <Skeleton height={36} width={80} radius="sm" />
          <Skeleton height={36} width={110} radius="sm" />
        </Group>
      </header>
      <div className="ui-detail-cols">
        <div className="ui-detail-main">
          {[section(2, "a"), section(2, "b"), section(1, "c"), section(1, "d")]}
        </div>
        <aside className="ui-detail-side">
          {[side(4, "e"), side(4, "f"), side(3, "g", true)]}
          {account && (
            <section className="ui-dsec">
              <Skeleton height={16} width={160} />
              <div className="ui-acct">
                <Skeleton height={16} width={160} />
                <Skeleton height={10} width="80%" mt={10} />
                <Group gap={8} mt="sm" justify="flex-end">
                  <Skeleton height={30} width={190} radius="sm" />
                  <Skeleton height={30} width={30} radius="sm" />
                </Group>
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Szkielet karty pracownika na telefonie: zdjęcie i nazwisko, przyciski, zakładki, sekcja „Zatrudnienie”. */
export function PhoneDetailSkeleton({ actions = true }: { actions?: boolean }) {
  return (
    <Stack gap="md" aria-busy="true" aria-label="Ładowanie karty pracownika">
      <Group gap="md" wrap="nowrap" align="center">
        <Skeleton height={85} width={64} radius="md" style={{ flex: "none" }} />
        <Stack gap={8} style={{ flex: 1 }}>
          <Skeleton height={22} width="70%" />
          <Skeleton height={12} width="45%" />
        </Stack>
      </Group>
      {actions && (
        <Group gap="sm" wrap="nowrap">
          <Skeleton height={42} radius="md" style={{ flex: 1 }} />
          <Skeleton height={42} radius="md" style={{ flex: 1 }} />
          <Skeleton
            height={42}
            width={42}
            radius="md"
            style={{ flex: "none" }}
          />
        </Group>
      )}
      <Group
        gap="lg"
        wrap="nowrap"
        py={10}
        style={{
          borderBottom: "2px solid var(--apt-line)",
        }}
      >
        {[48, 96, 72, 80].map((w, i) => (
          <Skeleton key={i} height={14} width={w} />
        ))}
      </Group>
      <section className="ui-section">
        <div className="ui-section-head">
          <Skeleton height={18} width={140} />
        </div>
        <div className="ui-group">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="ui-info">
              <Skeleton height={12} width={90} />
              <Skeleton height={12} width={110} />
            </div>
          ))}
        </div>
      </section>
    </Stack>
  );
}
