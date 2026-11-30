/*
 * Tryb demo (piaskownica z własną bazą – osobny adres, tylko administrator):
 * pasek nad treścią, „Otwórz tryb demo” w menu konta, pytanie o losowe dane w formularzu, ekran logowania piaskownicy.
 */
import { useRef, useState } from "react";
import { Alert, Anchor, Button, Group, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { Link } from "react-router-dom";

import { useAuth } from "../auth";
import { api, errorText } from "../api";

/** Pasek na każdym ekranie piaskownicy – od razu widać, że to nie prawdziwe dane. */
export function DemoBanner() {
  const { me } = useAuth();
  if (!me?.demo) return null;
  const admin = me.real_role === "admin" && !me.sim_role;
  return (
    <Alert color="orange" variant="light" radius={0} py={8} mb="md" className="ui-demo-bar">
      <Group justify="space-between" gap="xs" wrap="wrap">
        <Text size="sm">
          <b>Tryb demo</b> · Dane testowe – czyszczone co noc. E-maile, SMS-y i powiadomienia nie są wysyłane.
        </Text>
        <Group gap="md" wrap="nowrap">
          <Anchor component={Link} to="/cwiczenia" size="sm" c="inherit" underline="always">
            Ćwiczenia
          </Anchor>
          {admin && (
            <Anchor component={Link} to="/dane-demo" size="sm" c="inherit" underline="always">
              Dane demo
            </Anchor>
          )}
          {me.demo_home_url && me.real_role === "admin" && (
            <Anchor href={me.demo_home_url} size="sm" c="inherit" underline="always">
              Wróć do aplikacji
            </Anchor>
          )}
        </Group>
      </Group>
    </Alert>
  );
}

/** Wejście do piaskownicy – celowo dyskretne: mały link na dole „Stanu systemu” (tylko administrator, tylko gdy
 *  demo jest włączone na serwerze). Karta otwierana od razu, adres z przepustką – gdy przyjdzie z serwera. */
export function OpenDemoLink() {
  const { me } = useAuth();
  if (!me?.demo_url) return null;
  const open = () => {
    const w = window.open("about:blank", "_blank");
    api<{ url: string }>("/demo/handoff", { method: "POST" })
      .then(({ url }) => {
        if (w) {
          w.opener = null;
          w.location.href = url;
        } else window.location.href = url;
      })
      .catch((e) => {
        w?.close();
        notifications.show({ color: "red", message: errorText(e) });
      });
  };
  return (
    <Text size="xs" c="dimmed">
      <Anchor component="button" type="button" size="xs" c="dimmed" underline="always" onClick={open}>
        Tryb demo (piaskownica)
      </Anchor>{" "}
      – osobne dane testowe, otwiera się w nowej karcie.
    </Text>
  );
}

/** Pytanie na górze formularza dodawania (tylko piaskownica): wypełnić losowymi, poprawnymi danymi? */
export function DemoFillPrompt({ what = "Losowa osoba", onFill }: { what?: string; onFill: () => Promise<void> }) {
  const { me } = useAuth();
  const [state, setState] = useState<"ask" | "filled" | "no">("ask");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  if (!me?.demo || state === "no") return null;
  const fill = async () => {
    setBusy(true);
    try {
      await onFill();
      setState("filled");
      // krótkie podświetlenie wypełnionych pól (jak w makiecie)
      const form = box.current?.closest("form, .mantine-Modal-content, .ui-ef") as HTMLElement | null;
      if (form) {
        form.removeAttribute("data-demo-filled");
        requestAnimationFrame(() => form.setAttribute("data-demo-filled", ""));
        window.setTimeout(() => form.removeAttribute("data-demo-filled"), 1000);
      }
    } catch (e) {
      notifications.show({ color: "red", message: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Alert ref={box} color="orange" variant="light">
      <Group justify="space-between" gap="sm" wrap="wrap">
        <div style={{ flex: "1 1 260px" }}>
          <Text fw={600}>{state === "ask" ? "Wypełnić formularz przykładowymi danymi?" : "Wypełniono przykładowymi danymi."}</Text>
          <Text size="sm">{state === "ask" ? `${what} – możesz wszystko zmienić przed zapisem.` : "Sprawdź i zapisz albo wylosuj ponownie."}</Text>
        </div>
        <Group gap="xs" wrap="nowrap">
          {state === "ask" && (
            <Button variant="subtle" color="gray" onClick={() => setState("no")}>
              Nie, wpiszę sam
            </Button>
          )}
          {/* bez pełnego wypełnienia – akcją główną formularza zostaje „Zapisz” */}
          <Button variant="default" loading={busy} onClick={fill}>
            {state === "ask" ? "Wypełnij" : "Wylosuj ponownie"}
          </Button>
        </Group>
      </Group>
    </Alert>
  );
}

/** Ekran logowania piaskownicy: bez hasła – wejście tylko z aplikacji. */
export function DemoLogin({ homeUrl, expired }: { homeUrl: string | null; expired: boolean }) {
  return (
    <Alert color="orange" variant="light" title={expired ? "Link do trybu demo wygasł" : "To jest tryb demo"}>
      <Text size="sm" mb="sm">
        Tryb demo otwiera administrator z aplikacji: menu konta → „Otwórz tryb demo”. Link działa jednorazowo przez minutę.
      </Text>
      {homeUrl && (
        <Button component="a" href={homeUrl}>
          Przejdź do aplikacji
        </Button>
      )}
    </Alert>
  );
}
