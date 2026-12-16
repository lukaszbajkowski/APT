import { useState } from "react";
import { Button, Group, Paper, SimpleGrid, Slider, Stack, Text, TextInput, ThemeIcon, Title, UnstyledButton } from "@mantine/core";
import { Drawer } from "../components/AptDrawer";
import { GroupedList } from "../components/GroupedList";
import { notifications } from "@mantine/notifications";
import { IconCheck, IconChevronDown, IconChevronLeft, IconDownload, IconFileTypePdf, IconX, IconEye, IconFileText, IconMessage, IconPencil, IconPlus, IconPrinter, IconSignature } from "@tabler/icons-react";

import { ReadInfo, Receipt } from "../components/HrThreads";
import { GROUP_ICONS } from "../components/GroupIcon";
import { ActionSheet, CompactEmpty, DangerAction, DangerZone, InfoRow, ListRow, Section, SheetHandle, StatusBadge, PageTitle, SwipeRow, useSheetResize, type RowAction } from "../components/Mobile";

/** Wzornik: wszystkie wspólne klocki w jednym miejscu – do sprawdzenia na telefonie (jasny i ciemny motyw). */
export function PatternsPage() {
  const [sheet, setSheet] = useState(false);
  return (
    <Stack gap="lg" maw={640}>
      <PageTitle title="Wzornik" description="Wspólne elementy ekranów. Przewiń w dół – nazwa ekranu pojawi się w pasku u góry." />

      <Foundations />

      <RecentPatterns />

      <MessagingPatterns />

      <PickListPattern />
      <IconGridPattern />
      <VirtualCardPattern />
      <SliderPattern />
      <GroupedListPattern />

      <SimpleGrid cols={2} spacing="sm">
        <Button size="md" leftSection={<IconPrinter size={18} />}>
          Główna akcja
        </Button>
        <Button size="md" variant="default" leftSection={<IconPencil size={18} />}>
          Druga akcja
        </Button>
      </SimpleGrid>

      <Group gap="xs">
        <StatusBadge tone="ok">Aktywny</StatusBadge>
        <StatusBadge tone="warn">Po terminie</StatusBadge>
        <StatusBadge tone="error">Błąd</StatusBadge>
        <StatusBadge tone="wait">Czeka</StatusBadge>
        <StatusBadge tone="neutral">Archiwum</StatusBadge>
      </Group>

      <div>
        <Section title="Dane">
          <InfoRow label="Agencja">Złoty Indyk</InfoRow>
          <InfoRow label="Wydział">Suszarnia krwi</InfoRow>
          <InfoRow label="Zatrudniony od">27.10.2026</InfoRow>
          <InfoRow label="E-mail" stacked>
            bardzo.dlugi.adres.pracownika@przykladowa-domena.com
          </InfoRow>
        </Section>

        <Section title="Dokumenty" action={{ label: "Generuj", icon: <IconPlus size={16} />, onClick: () => setSheet(true) }}>
          <ListRow
            leading={
              <ThemeIcon variant="light" size={40} radius="md">
                <IconFileText size={20} />
              </ThemeIcon>
            }
            title="Deklaracja Medicover"
            description={
              <Group gap={6} component="span">
                <StatusBadge tone="ok">Podpisany</StatusBadge> 27.10.2026, 16:35
              </Group>
            }
            onClick={() => setSheet(true)}
          />
          <ListRow title="Umowa powierzenia" description="Czeka na podpis od 3 dni" onClick={() => setSheet(true)} />
        </Section>

        <Section title="Badania i pobyt">
          <CompactEmpty title="Badania lekarskie" text="Brak wpisów" action={{ label: "Dodaj", onClick: () => undefined }} />
          <CompactEmpty title="Dokumenty pobytowe" text="Nie dotyczy – obywatelstwo polskie" />
        </Section>
      </div>

<Gestures />

      <TextInput label="Pole tekstowe (16 px – iPhone nie powiększa strony)" placeholder="Wpisz coś" size="md" />

      <DangerZone>
        <DangerAction label="Zresetuj dostęp" description="Np. po zgubieniu telefonu. Stare klucze przestaną działać." onClick={() => undefined} />
        <DangerAction label="Wyłącz konto" description="Pracownik nie zaloguje się, dane zostają w kartotece." onClick={() => undefined} />
      </DangerZone>

      <ActionSheet
        opened={sheet}
        onClose={() => setSheet(false)}
        title="Deklaracja Medicover"
        subtitle="Podpisany 27.10.2026, 16:35"
        actions={[
          { label: "Podgląd dokumentu", icon: <IconEye size={22} />, onClick: () => undefined },
          { label: "Pobierz PDF", icon: <IconDownload size={22} />, onClick: () => undefined },
          { label: "Szczegóły podpisu", icon: <IconSignature size={22} />, onClick: () => undefined },
        ]}
      />
    </Stack>
  );
}

/** Fundamenty (etap 1): skala tekstu, odstępów i role kolorów – żywa dokumentacja dla kolejnych ekranów. */
function Foundations() {
  const type: [string, string, number, number][] = [
    ["Tytuł strony", "26/32 · 700", 26, 700],
    ["Sekcja", "18/24 · 650", 18, 650],
    ["Wyróżnienie", "15/22 · 600", 15, 600],
    ["Treść", "15/22 · 400", 15, 400],
    ["Tabela", "14/20 · 400", 14, 400],
    ["Opis, etykieta", "13/18 · 400", 13, 400],
  ];
  const roles: [string, string, string][] = [
    ["Akcent", "główna akcja, zaznaczenie, link", "var(--mantine-primary-color-filled)"],
    ["Wymaga działania", "tylko gdy trzeba zareagować", "var(--mantine-color-orange-text)"],
    ["Błąd / usuwanie", "błędy i akcje nieodwracalne", "var(--mantine-color-red-text)"],
    ["Potwierdzenie", "komunikat po akcji („Zapisano”)", "var(--mantine-color-green-text)"],
  ];
  return (
    <Stack gap="lg">
      <section>
        <Title order={3}>Typografia</Title>
        <Text size="xs" c="dimmed" mb="xs">
          Golos Text, 6 stopni. Numery kart i PESEL – krój o stałej szerokości.
        </Text>
        {type.map(([name, spec, px, w]) => (
          <Group key={name} gap="md" wrap="nowrap" py={6} style={{ borderBottom: "1px solid var(--apt-line)" }}>
            <Text size="xs" c="dimmed" w={150} style={{ flex: "none" }}>
              {name} · {spec}
            </Text>
            <Text fz={px} fw={w} lh={1.3}>
              Zażółć gęślą jaźń · Їжак
            </Text>
          </Group>
        ))}
        <Group gap="md" wrap="nowrap" py={6}>
          <Text size="xs" c="dimmed" w={150} style={{ flex: "none" }}>
            Numery · mono 13
          </Text>
          <Text ff="monospace" fz={13}>
            000005 · 84030512345
          </Text>
        </Group>
      </section>
      <section>
        <Title order={3}>Odstępy</Title>
        <Text size="xs" c="dimmed" mb="xs">
          4 · 8 · 12 · 16 · 24 · 32 · 48 – blisko to, co do siebie należy; sekcje najdalej.
        </Text>
        <Group gap="md" align="flex-end">
          {[4, 8, 12, 16, 24, 32, 48].map((n) => (
            <Stack key={n} gap={4} align="center">
              <div style={{ width: n, height: n, background: "var(--mantine-primary-color-light)" }} />
              <Text size="xs" c="dimmed">
                {n}
              </Text>
            </Stack>
          ))}
        </Group>
      </section>
      <section>
        <Title order={3}>Role kolorów</Title>
        <Text size="xs" c="dimmed" mb="xs">
          Ta sama paleta, jedno znaczenie. Wszystko, co tylko informuje, jest szarym lub zwykłym tekstem.
        </Text>
        {roles.map(([name, use, c]) => (
          <Group key={name} gap="sm" py={4} wrap="nowrap">
            <div style={{ width: 16, height: 16, borderRadius: 4, background: c, flex: "none" }} />
            <Text size="sm" fw={600} w={140} style={{ flex: "none" }}>
              {name}
            </Text>
            <Text size="sm" c="dimmed">
              {use}
            </Text>
          </Group>
        ))}
      </section>
    </Stack>
  );
}

/** Gesty na telefonie (styl iOS) – działające przykłady i zasady. Te same klocki są w aplikacji:
 *  SwipeRow (lista Pracownicy), arkusz z trzema wysokościami (edycja szablonu), zamykanie arkuszy, cofanie od krawędzi. */
function Gestures() {
  const [tall, setTall] = useState(false);
  const [h, setH] = useState(60);
  const sheet = useSheetResize(() => setTall(false), setH);
  const done = (what: string) => notifications.show({ color: "green", message: `Przykład: ${what}` });
  const actions: RowAction[] = [
    { label: "Napisz", tone: "accent", icon: <IconMessage size={20} />, onClick: () => done("Napisz") },
    { label: "Drukuj", icon: <IconPrinter size={20} />, onClick: () => done("Drukuj") },
    { label: "Otwórz", icon: <IconEye size={20} />, menuOnly: true, onClick: () => done("Otwórz") },
  ];
  const rules: [string, string][] = [
    ["Szybki ruch (≥ 0,5 px/ms)", "Liczy się prędkość w chwili puszczenia (z ostatnich 100 ms, czas zdarzeń), nie przebyta droga."],
    ["Arkusz zwykły", "Idzie za palcem w dół; zamyka machnięcie albo ⅓ wysokości, inaczej wraca. Pociągnąć można też za treść przewiniętą do góry."],
    ["Arkusz z wysokościami", "35 / 60 / 92% ekranu (min. 220 px). Szybko w dół – zamyka, szybko w górę – 92%, powoli – najbliższa wysokość; powoli nigdy nie zamyka."],
    ["Wiersz listy", "W lewo – akcje (główna orzechowa, reszta szara), przytrzymanie 0,5 s – menu; akcje nieodwracalne tylko z potwierdzeniem, nie pod gestem."],
    ["Cofanie", "Od lewej krawędzi – tylko w aplikacji na ekranie głównym iOS (w Safari robi to przeglądarka)."],
    ["Bez gestu", "Każda akcja z gestu ma drugą drogę: przycisk, „⋯”, „Gotowe”, klawisz menu / strzałki."],
  ];
  return (
    <Stack gap="sm">
      <Title order={3}>Gesty na telefonie</Title>
      <Text size="sm" c="dimmed">
        Przesuń wiersz w lewo albo przytrzymaj go. Przycisk niżej otwiera arkusz z trzema wysokościami.
      </Text>
      <div className="ui-group">
        <SwipeRow actions={actions} menuTitle="Kowalska Anna" menuSubtitle={<span className="ui-mono">000123</span>}>
          <ListRow title="Kowalska Anna" description="Magazyn · Operator wózka" onClick={() => done("stuknięcie w wiersz")} />
        </SwipeRow>
        <SwipeRow actions={actions} menuTitle="Nowak Piotr" menuSubtitle={<span className="ui-mono">000124</span>}>
          <ListRow title="Nowak Piotr" description="Produkcja · Pakowacz" onClick={() => done("stuknięcie w wiersz")} />
        </SwipeRow>
      </div>
      <Button variant="default" size="md" onClick={() => setTall(true)} w="fit-content">
        Arkusz z trzema wysokościami
      </Button>
      <Stack gap="sm">
        {rules.map(([k, v]) => (
          <div key={k}>
            <Text fw={600}>{k}</Text>
            <Text size="sm" c="dimmed">
              {v}
            </Text>
          </div>
        ))}
      </Stack>
      <Drawer
        opened={tall}
        onClose={() => setTall(false)}
        position="bottom"
        size="auto"
        radius="lg"
        withCloseButton={false}
        classNames={{ content: "ui-sheet ui-tpe-fsheet ui-sheet-sized" }}
        styles={{ content: { "--sheet-h": `${h}dvh` } as React.CSSProperties }}
        aria-label="Arkusz z trzema wysokościami"
      >
        <SheetHandle onClose={() => setTall(false)} sheet={sheet}>
          <div className="ui-sheet-head">
            <div className="ui-sheet-title">Arkusz z trzema wysokościami</div>
            <div className="ui-row-desc">Teraz: {Math.round(h)}% ekranu</div>
          </div>
        </SheetHandle>
        <div className="ui-tpe-fsheet-body" ref={sheet.bodyRef}>
          <Stack gap="sm">
            {Array.from({ length: 12 }, (_, i) => (
              <Text key={i}>Wiersz treści {i + 1} – przewiń treść; u góry ruch w dół należy do arkusza.</Text>
            ))}
          </Stack>
        </div>
        <Button size="md" fullWidth mt="sm" className="ui-tpe-fsheet-done" onClick={() => setTall(false)}>
          Gotowe
        </Button>
      </Drawer>
    </Stack>
  );
}

/** Wzorce z ostatnich ekranów: zwijana grupa (Zadania, telefon), wynik akcji pod wierszem (Stan systemu),
 *  przycisk powrotu na obrazie aparatu (Skaner, telefon w poziomie). */
function RecentPatterns() {
  const [closed, setClosed] = useState<Record<string, boolean>>({ b: true });
  const [res, setRes] = useState<null | boolean>(null);
  const groups: [string, string, string, string[]][] = [
    ["a", "Kovalenko Olena", "3 zadania · 1 po terminie", ["Szkolenie BHP wstępne", "Wydanie odzieży roboczej"]],
    ["b", "Nowak Piotr", "2 zadania", ["Badania lekarskie wstępne"]],
  ];
  return (
    <Stack gap="sm">
      <Title order={3}>Zwijana grupa na liście</Title>
      <Text size="sm" c="dimmed">
        Nagłówek grupy to przycisk ze strzałką (aria-expanded). Na start rozwinięta pierwsza grupa, stan zapamiętany na
        urządzeniu. Wzór: Zadania na telefonie, „Po osobach”.
      </Text>
      <div className="ui-cl ui-cl-phone">
        <div className="ui-tpe-paper ui-cl-phpaper">
          <div className="ui-cl-list" role="group" aria-label="Przykład zwijanych grup">
            {groups.flatMap(([k, name, sub, rows]) => {
              const c = !!closed[k];
              return [
                <UnstyledButton
                  key={`g:${k}`}
                  className="ui-cl-glabel ui-tk-fold"
                  data-closed={c || undefined}
                  aria-expanded={!c}
                  onClick={() => setClosed((o) => ({ ...o, [k]: !c }))}
                >
                  <span className="ui-tk-foldtext">
                    {name}
                    <small>{sub}</small>
                  </span>
                  <IconChevronDown size={20} className="ui-tk-foldch" aria-hidden />
                </UnstyledButton>,
                ...(c ? [] : rows).map((r, i) => (
                  <div key={`${k}:${r}`} className="ui-cl-row ui-tk-row" data-glast={i === rows.length - 1 || undefined}>
                    <span className="ui-cl-pick">
                      <span className="ui-cl-text">
                        <span className="ui-cl-name">{r}</span>
                        <span className="ui-cl-meta">Wdrożenie · HR</span>
                      </span>
                    </span>
                  </div>
                )),
              ];
            })}
          </div>
        </div>
      </div>

      <Title order={3}>Wynik akcji pod wierszem</Title>
      <Text size="sm" c="dimmed">
        Akcja sprawdzająca w wierszu (przycisk obramowany), wynik pod wierszem na całą szerokość: potwierdzenie szałwią,
        błąd czerwienią z podpowiedzią, co sprawdzić. Na telefonie wiersz otwiera arkusz, wynik w powiadomieniu. Wzór:
        Stan systemu → „Wyślij testowy e-mail”.
      </Text>
      <div className="ui-group ui-phone-only">
        <ListRow
          title="Wysyłka e-mail"
          description="Włączona · nadawca apt@firma.pl"
          onClick={() => notifications.show({ color: "green", message: "Wysłano testowy e-mail na a.nowak@firma.pl" })}
        />
      </div>
      <Paper withBorder radius="md" className="ui-cases ui-desktop-only">
        <div className="ui-st-row">
          <span>Wysyłka e-mail</span>
          <span />
          <span className="ui-st-mailact">
            <Button size="xs" variant="default" onClick={() => setRes((r) => !r)}>
              Wyślij testowy e-mail
            </Button>
            <StatusBadge tone="ok">Włączona</StatusBadge>
          </span>
          {res !== null && (
            <Text size="xs" className={res ? "ui-st-mailres ui-ok-text" : "ui-st-mailres ui-st-mailerr"} role="status">
              {res
                ? "Wysłano na a.nowak@firma.pl – sprawdź skrzynkę, także spam."
                : "Serwer poczty odrzucił logowanie (535). Sprawdź APT_SMTP_USER i APT_SMTP_PASSWORD w pliku .env."}
            </Text>
          )}
        </div>
      </Paper>

      <Title order={3}>Powrót na obrazie aparatu</Title>
      <Text size="sm" c="dimmed">
        Telefon w poziomie, aparat na cały ekran (paski menu schowane): okrągły przycisk 44 px w lewym górnym rogu,
        białe „‹” na półprzezroczystym tle, opis „Wróć – wyłącz aparat”. Drugą drogą jest przycisk wstecz systemu.
      </Text>
      <Group gap="sm" align="center">
        <span className="ui-pat-cam" aria-hidden>
          <span className="ui-pat-back">
            <IconChevronLeft size={22} />
          </span>
        </span>
        <Text size="sm">Wzór: Skaner kart.</Text>
      </Group>
    </Stack>
  );
}

/** Wiadomości i pliki (11.2026): stan wiadomości, „kto przeczytał” w grupie, odbiorcy i listy w „Do”,
 *  otwieranie podglądu pliku i wczytywanie z wyprzedzeniem, wczytywanie ekranów. */
function MessagingPatterns() {
  const [st, setSt] = useState<"sending" | "sent" | "read">("sent");
  const [pop, setPop] = useState(false);
  const next = () => {
    setSt((x) => (x === "sending" ? "sent" : x === "sent" ? "read" : "sending"));
    setPop(true);
  };
  // przykładowa rozmowa grupowa: 1 z 3 osób przeczytała
  const now = new Date();
  const ago = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
  const thread = {
    hr_seen_at: null,
    members: [
      { name: "Kovalenko Olena", seen_at: ago(2), me: false },
      { name: "Nowak Piotr", seen_at: null, me: false },
      { name: "Wiśniewski Jan", seen_at: ago(90), me: false },
    ],
  } as unknown as Parameters<typeof ReadInfo>[0]["t"];
  const rules: [string, string][] = [
    ["Zdjęcie", "Leci z miniatury na środek (0,3 s), pasek i tło przenikają. Okno od razu ma pełny rozmiar – nic się nie skaluje ani nie przewija."],
    ["PDF, Word, prezentacja", "Samo przenikanie (0,2 s). Szkielet strony A4 tylko wtedy, gdy strona jeszcze się nie wczytała."],
    ["Wczytywanie z wyprzedzeniem", "Gdy dymek z plikiem pojawi się na ekranie – zdjęcie i 1. strona. Przy „oszczędzaniu danych” dopiero przy dotknięciu (na komputerze – najechaniu)."],
    ["Strony ze znakiem wodnym", "Komunikaty: przeglądarka ich nie zapamiętuje, trzymamy je tylko w pamięci otwartej karty (najwyżej 40 stron)."],
    ["Zamykanie", "Przenikanie 0,15 s. Przy „ograniczonym ruchu” w systemie – bez animacji."],
    ["Bez sieci", "Wiadomość zostaje w rozmowie jako przygaszony dymek z zegarem i „Czeka na sieć” (bursztyn), nad rozmową pasek „Brak sieci”. Wysyła się sama po kolei, także po zamknięciu aplikacji (kolejka na urządzeniu, lib/outbox.ts). Odrzucona przez serwer – „Nie wysłano” (czerwień) z „Spróbuj ponownie” i „Usuń”."],
  ];
  return (
    <Stack gap="sm">
      <Title order={3}>Stan wiadomości</Title>
      <Text size="sm" c="dimmed">
        Jak w komunikatorach: zegar – wysyłanie, ✓ – wysłano, ✓✓ – przeczytano (w grupie dopiero, gdy przeczytają wszyscy).
        Znaczek „wskakuje” przy zmianie. Opis w podpowiedzi i dla czytnika ekranu. Wzór: Wiadomości.
      </Text>
      <Group gap="md" align="center">
        <div className="ui-chat-msg" data-mine>
          <div className="ui-chat-bubble">Grafik na grudzień jest w załączniku.</div>
          <span className="ui-chat-meta">
            12:04 <Receipt key={st} state={st} pop={pop} group />
          </span>
        </div>
        <Button size="xs" variant="default" onClick={next}>
          Następny stan
        </Button>
      </Group>

      <Title order={3}>Kto przeczytał (rozmowa grupowa)</Title>
      <Text size="sm" c="dimmed">
        Pod każdą moją wiadomością w grupie „Przeczytało X z Y”. Kliknięcie: komputer – okienko przy liczniku, telefon –
        arkusz od dołu; najpierw „Przeczytali” z godziną ostatniego otwarcia rozmowy, potem „Jeszcze nie”.
      </Text>
      <div className="ui-chat-msg" data-mine>
        <div className="ui-chat-bubble">Proszę o potwierdzenie godzin.</div>
        <span className="ui-chat-meta">
          12:04 <Receipt state="sent" group />
        </span>
        <ReadInfo t={thread} m={{ created_at: ago(30) }} staff />
      </div>

      <Title order={3}>Odbiorcy w „Do”</Title>
      <Text size="sm" c="dimmed">
        Osoba – kafelek z nazwiskiem i numerem; lista, wydział, agencja – jeden kafelek „nazwa · N os.” (najechanie lub
        dotknięcie pokazuje, kto jest w środku). „×” usuwa, pole obok dopisuje kolejnych. Lista może zawierać inne listy,
        ale nigdy siebie (także pośrednio); wspólna lista – tylko listy wspólne. Bez fokusu na „Do” przy otwarciu.
      </Text>
      <div className="ui-nw-to">
        <span className="ui-nw-chip" tabIndex={0}>
          Magazyn – zmiana A · 12 os.
          <UnstyledButton className="ui-nw-chipx" aria-label="Usuń grupę – Magazyn – zmiana A">
            <IconX size={14} />
          </UnstyledButton>
        </span>
        <span className="ui-nw-chip">
          Kovalenko Olena
          <span className="ui-mono ui-nw-no">000001</span>
          <UnstyledButton className="ui-nw-chipx" aria-label="Usuń odbiorcę – Kovalenko Olena">
            <IconX size={14} />
          </UnstyledButton>
        </span>
      </div>

      <Title order={3}>Plik w wiadomości i jego podgląd</Title>
      <Text size="sm" c="dimmed">
        Zdjęcie – jako obraz w dymku; inne pliki – kafelek z ikoną typu, nazwą, rodzajem i rozmiarem. Dotknięcie otwiera
        podgląd na pełnym ekranie (bez przewijania okna).
      </Text>
      <div className="ui-chat-msg" data-mine>
        <div className="ui-mf">
          <UnstyledButton className="ui-mf-file" aria-label="Przykład: grafik-grudzien.pdf">
            <span className="ui-mf-ic" data-tone="red" aria-hidden>
              <IconFileTypePdf size={20} />
            </span>
            <span className="ui-mf-txt">
              <span className="ui-mf-name">grafik-grudzien.pdf</span>
              <span className="ui-mf-size">PDF · 59 KB</span>
            </span>
          </UnstyledButton>
        </div>
      </div>
      <Stack gap="sm">
        {rules.map(([k, v]) => (
          <div key={k}>
            <Text fw={600}>{k}</Text>
            <Text size="sm" c="dimmed">
              {v}
            </Text>
          </div>
        ))}
      </Stack>

      <Title order={3}>Wczytywanie ekranu</Title>
      <Text size="sm" c="dimmed">
        Ekrany pobierają się przy pierwszym wejściu: menu zostaje, w miejscu treści szkielet. Ekran z adresu pobiera się
        równolegle ze sprawdzeniem logowania, pozostałe – w tle 3 s po wczytaniu strony (nie przy oszczędzaniu danych i 2G).
        Po wdrożeniu nowej wersji brak starego pliku ekranu = jedno przeładowanie, bez komunikatu o błędzie.
      </Text>
    </Stack>
  );
}

/** Lista do zaznaczania (komputer): grupy i wiersze jak w Checklistach, kwadrat .ui-cl-cb z zaznaczeniem.
 *  Makieta do akceptacji przed użyciem w „Nowej wiadomości” (wybór odbiorców) i podobnych wyborach. */
function PickListPattern() {
  const [on, setOn] = useState<Record<string, boolean>>({ l1: true, p2: true });
  const groups: [string, [string, string, string][]][] = [
    ["Listy", [["l1", "Magazyn – zmiana A", "Lista odbiorców · 12 os."], ["l2", "Wózki widłowe", "Lista odbiorców · 5 os."]]],
    ["Osoby", [["p1", "Bondarenko Mykola", "nr 000003"], ["p2", "Kovalenko Olena", "nr 000001"], ["p3", "Melnyk Andrii", "nr 000007"]]],
  ];
  return (
    <Stack gap="sm">
      <Title order={3}>Lista do zaznaczania</Title>
      <Text size="sm" c="dimmed">
        Komputer: grupy i wiersze jak w Checklistach – nagłówek grupy z licznikiem, kwadrat po lewej, nazwa i opis. Kliknięcie
        w wiersz zaznacza (kwadrat wypełniony orzechem z ✓), drugie odznacza. Wewnątrz panelu, który ma już ramkę (np. „Nowa
        wiadomość”), bez drugiej ramki. Telefon: wybór jak w „Zaznacz kilka osób” (Pracownicy).
      </Text>
      <div className="ui-cl-paper">
        <div className="ui-cl-list" role="group" aria-label="Przykład listy do zaznaczania">
          {groups.flatMap(([g, rows]) => [
            <div key={`g:${g}`} className="ui-cl-glabel">
              {g}
              <small>{rows.filter(([k]) => on[k]).length ? `Zaznaczone: ${rows.filter(([k]) => on[k]).length} z ${rows.length}` : `${rows.length}`}</small>
            </div>,
            ...rows.map(([k, name, meta], i) => (
              <div key={k} className="ui-cl-row" data-glast={i === rows.length - 1 || undefined}>
                <button type="button" className="ui-cl-pick" role="checkbox" aria-checked={!!on[k]} onClick={() => setOn((o) => ({ ...o, [k]: !o[k] }))}>
                  <span className="ui-cl-cb" data-on={on[k] || undefined} aria-hidden>
                    {on[k] && <IconCheck size={14} stroke={3} />}
                  </span>
                  <span className="ui-cl-text">
                    <span className="ui-cl-name">{name}</span>
                    <span className="ui-cl-meta">{meta}</span>
                  </span>
                </button>
              </div>
            )),
          ])}
        </div>
      </div>
    </Stack>
  );
}

function IconGridPattern() {
  const [on, setOn] = useState("helmet");
  return (
    <Stack gap="sm">
      <Title order={3}>Siatka ikon</Title>
      <Text size="sm" c="dimmed">
        Wybór jednej ikony (np. „Ikona rozmowy”). Nad siatką pole „Szukaj: …” bez etykiety. 6 równych kolumn, odstęp 12 px w pionie
        i w poziomie, kółka z jasnym tłem, wybrane – obwódka w orzechu. Przy szukaniu podpisy grup jak w arkuszu („Polecane”,
        „Z katalogu · 5”), brak wyników – CompactEmpty, wczytywanie – szare kółka. Komputer: w oknie formularza, odstępy okna 16 px; okno ma
        stałą wysokość (zależną od wysokości ekranu), przewija się tylko siatka, pole szukania zostaje u góry. Telefon: w arkuszu, wcięcia jak wiersze arkusza, siatka przewija się w arkuszu.
        Szerokość jak w oknie formularza.
      </Text>
      <div className="ui-gi-grid" role="radiogroup" aria-label="Przykład siatki ikon" style={{ maxWidth: 392 }}>
        {GROUP_ICONS.slice(0, 12).map(({ key, Icon, label }) => (
          <UnstyledButton key={key} className="ui-gi" role="radio" aria-checked={on === key} aria-label={label} title={label} onClick={() => setOn(key)}>
            <Icon size={22} />
          </UnstyledButton>
        ))}
      </div>
    </Stack>
  );
}

function SliderPattern() {
  const [v, setV] = useState(40);
  return (
    <Stack gap="sm" maw={520}>
      <Title order={3}>Suwak</Title>
      <Text size="sm" c="dimmed">
        Ustawienie z zakresu (np. Ustawienia → „Pasek u dołu”). Nad suwakiem nazwa i bieżąca wartość słowami po prawej, pod nim
        opisy końców (13 px, szary). Zmiana widoczna od razu, zapis po puszczeniu. Bez dymka nad uchwytem; klawiatura: strzałki.
      </Text>
      <div>
        <Group justify="space-between" wrap="nowrap" gap="sm">
          <Text size="md" id="wz-slider">
            Przezroczystość
          </Text>
          <Text size="md" c="dimmed">
            {v === 0 ? "Pełne tło" : `${v}%`}
          </Text>
        </Group>
        <Slider mt="xs" value={v} onChange={setV} label={null} thumbLabel="Przezroczystość" />
        <Group justify="space-between" mt={4}>
          <Text size="xs" c="dimmed">
            Pełne tło
          </Text>
          <Text size="xs" c="dimmed">
            Najbardziej przezroczysty
          </Text>
        </Group>
      </div>
    </Stack>
  );
}

function GroupedListPattern() {
  return (
    <Stack gap="sm">
      <Title order={3}>Lista w grupach</Title>
      <Text size="sm" c="dimmed">
        Komputer: ten sam wygląd co „Lista do zaznaczania”, ale bez pola wyboru – do przeglądania rzeczy podzielonych na grupy
        (np. Użytkownicy po roli). Nagłówek grupy z liczbą, w wierszu nazwa i opis, po prawej statusy jeden pod drugim (od
        najważniejszego) i „⋯”. Kliknięcie w wiersz otwiera edycję. Telefon: te same grupy na kartce, jak Checklisty na telefonie (GroupedList z „phone”); dotknięcie wiersza otwiera arkusz akcji.
      </Text>
      <GroupedList
        label="Przykład listy w grupach"
        groups={[
          {
            key: "hr",
            label: "Kadry",
            count: "2 konta",
            rows: [
              { key: 1, name: "Anna Nowak", meta: "anna · Widzi: Wszyscy pracownicy", end: <StatusBadge tone="ok">2FA włączone</StatusBadge> },
              { key: 2, name: "Marta Kowalska", meta: "marta.k · Jeszcze bez logowania", end: <StatusBadge tone="warn">Brak 2FA</StatusBadge> },
            ],
          },
          {
            key: "mgr",
            label: "Kierownik",
            count: "1 konto",
            rows: [{ key: 3, name: "Jan Wiśniewski", meta: "j.wisniewski · Widzi: Wydział Montażu", end: <StatusBadge tone="ok">2FA włączone</StatusBadge> }],
          },
        ]}
      />
    </Stack>
  );
}

function VirtualCardPattern() {
  const f = (k: string, v: string, mono = false) => (
    <div className="ui-vcard-f">
      <span className="ui-vcard-k">{k}</span>
      <span className={mono ? "ui-vcard-v ui-mono" : "ui-vcard-v"}>{v}</span>
    </div>
  );
  return (
    <Stack gap="sm">
      <Title order={3}>Karta w aplikacji</Title>
      <Text size="sm" c="dimmed">
        Ekran pracownika „Moja karta” i wydruk zapasowy wyglądają tak samo: nagłówek „Karta pracownika” w orzechu i agencja po prawej (zawija
        się do 2 linii), linia pod spodem, duże zdjęcie 4:5 po lewej, pola w dwóch kolumnach (podpis 13, wartość 15 · 600, długie wartości się
        zawijają). Pod kartą osobna ramka z kodem QR zmienianym co minutę – kod zawsze na białym, także w ciemnym motywie – pasek czasu
        i „Nowy kod za … s”. Na karcie nie ma kodu QR.
      </Text>
      <section className="ui-vcard" aria-label="Przykład karty" style={{ maxWidth: 560 }}>
        <div className="ui-vcard-head">
          <span className="ui-vcard-kind">Karta pracownika</span>
          <span className="ui-vcard-agency">Agencja Pracy Tymczasowej Personel Service</span>
        </div>
        <div className="ui-vcard-body">
          <div className="ui-vcard-photo">
            <span aria-hidden>AK</span>
          </div>
          <div className="ui-vcard-fields">
            {f("Nazwisko", "Konstantynowicz-Wiśniewska")}
            {f("Imię", "Aleksandra")}
            {f("Stanowisko", "Operator wózka widłowego")}
            {f("Wydział", "Magazyn centralny")}
            {f("Nr karty", "004217", true)}
          </div>
        </div>
      </section>
    </Stack>
  );
}
