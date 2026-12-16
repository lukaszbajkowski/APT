/*
 * Oprowadzenie po aplikacji: przy pierwszym wejściu na konto kolejne pozycje menu tej roli z krótkim opisem.
 * Komputer – dymek przy pozycji menu, reszta przyciemniona; telefon – arkusz od dołu i podświetlona zakładka.
 * Koniec albo „Pomiń” zapisuje się na koncie (nie wraca na innym urządzeniu); ponownie – menu konta.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { Button, Group, Portal, Text, UnstyledButton } from "@mantine/core";

import { api } from "../api";
import { useAuth } from "../auth";
import { useLocation, useNavigate } from "react-router-dom";
import { useT } from "../lib/i18n";
import { inPreview, useIsPhone } from "../lib/device";
import type { NavPref, NavSide } from "./AppLayout";

type Part = {
  sel: string;
  title: string;
  text: string;
  only?: "phone" | "desktop";
  has?: string; // z kilku pasujących – ten z tym tekstem
  prep?: "scan"; // przed krokiem: przykładowe sprawdzenie karty (pierwsza aktywna osoba)
  show?: Act[]; // po podświetleniu: pokaz na żywo w tej części (i powrót do stanu wyjściowego)
  act?: Act[]; // przed krokiem: pokaz na żywo – kliknięcie, wpisanie (tylko rzeczy bez skutków w danych)
};
type Act = {
  click?: string;
  has?: string;
  type?: string;
  from?: string;
  clear?: string;
  text?: string;
  wait?: number;
};
type Step = {
  act?: Act[];
  show?: Act[];
  to?: string;
  sel?: string;
  has?: string;
  prep?: "scan";
  title: string;
  text: string;
  /** pierwszy krok: wybór układu menu (komputer, tablet) */
  layout?: boolean;
  greet?: boolean;
};

// każda strona: opis przy pozycji menu, potem jej części na samej stronie (brak części na ekranie = krok pominięty)
const ABOUT: Record<string, { title: string; text: string; parts?: Part[] }> = {
  "/": {
    title: "Dziś",
    text: "Strona startowa: wszystko, co dziś wymaga działania. Sprawa znika z listy, gdy ją załatwisz.",
    parts: [
      {
        show: [
          { click: "label, button, [role=tab]", has: "Odpowiedz" },
          { wait: 1500 },
          { click: "label, button, [role=tab]", has: "Zadania" },
          { wait: 1500 },
          { click: "label, button, [role=tab]", has: "Odnów" },
          { wait: 1500 },
          { click: "label, button, [role=tab]", has: "Wszystko" },
        ],
        sel: ".ui-today-bar",
        title: "Rodzaje spraw",
        text: "Odpowiedz, Zadania, Odnów, Uzupełnij dane – kliknięcie zostawia tylko jeden rodzaj spraw. Patrz, jak lista się zmienia. Liczby mówią, ile czeka.",
        only: "desktop",
      },
      {
        show: [
          { click: "label, button, [role=tab]", has: "Po osobach" },
          { wait: 2200 },
          { click: "label, button, [role=tab]", has: "Po sprawach" },
        ],
        has: "Po osobach",
        sel: ".ui-today-bar .mantine-SegmentedControl-root",
        title: "Po sprawach albo po osobach",
        text: "Ta sama lista ułożona według osoby – wszystkie sprawy jednego pracownika razem – albo według rodzaju sprawy.",
        only: "desktop",
      },
      {
        sel: ".ui-case-groups, .ui-cases",
        title: "Lista spraw",
        text: "Każdy wiersz to jedna sprawa z terminem. Przycisk po prawej od razu ją załatwia: odpowiedz, odhacz, wpisz nowe badanie.",
        only: "desktop",
      },
      {
        sel: ".ui-home-extras .ui-dsec, .ui-home-extras > :first-child",
        has: "Najbliższe",
        title: "Najbliższe dni",
        text: "Pierwsze dni pracy, końce umów i inne terminy z najbliższych dwóch tygodni.",
        only: "desktop",
      },
      {
        show: [
          { type: "input", from: ".ui-case-name, .ui-row-title" },
          { wait: 2200 },
          { clear: "input" },
        ],
        sel: '.ui-home-search, input[placeholder^="Szukaj: nazwisko"]',
        title: "Szybkie szukanie",
        text: "Wpisz nazwisko albo numer karty – wyniki pojawiają się od razu, bez przechodzenia na listę.",
      },
      {
        sel: ".ui-section .ui-row",
        title: "Do zrobienia",
        text: "Każdy wiersz to sprawa, która czeka: brakujące zdjęcia, kończące się badania, zadania. Dotknij, żeby załatwić.",
        only: "phone",
      },
    ],
  },
  "/pracownicy": {
    title: "Pracownicy",
    text: "Kartoteka osób, które widzisz – z danymi, badaniami, szkoleniami i dokumentami.",
    parts: [
      {
        has: "Dodaj",
        sel: ".ui-page-title",
        title: "Dodawanie osób",
        text: "Po prawej: dodaj jedną osobę albo zaimportuj wiele z arkusza.",
        only: "desktop",
      },
      {
        show: [
          { type: "input", from: ".ui-emp-table tbody tr" },
          { wait: 2000 },
          { clear: "input" },
          { wait: 600 },
          { click: "label, button, [role=tab]", has: "Archiwum" },
          { wait: 1800 },
          { click: "label, button, [role=tab]", has: "Aktywni" },
        ],
        sel: ".ui-emp-search-row",
        title: "Szukaj i przełączaj",
        text: "Szukaj po nazwisku, imieniu lub numerze karty – lista zawęża się od razu. Obok: Aktywni, Archiwum (osoby po odejściu) albo wszyscy.",
        only: "desktop",
      },
      {
        sel: ".ui-filterbar",
        title: "Filtry",
        text: "Zawęź listę do agencji, wydziału, stanowiska albo braków w danych. Często używane filtry zapiszesz pod nazwą.",
        only: "desktop",
      },
      {
        sel: ".ui-emp-table",
        title: "Lista osób",
        text: "Kliknij osobę, żeby otworzyć jej kartę. Kolumna „Wymaga uwagi” pokazuje, czego brakuje – np. zdjęcia albo badań.",
        only: "desktop",
      },
      {
        sel: '.ui-head-action[aria-label*="Dodaj"], .ui-head-action[aria-label*="Nowa"]',
        title: "Dodaj osobę",
        text: "Plus u góry dodaje nową osobę.",
        only: "phone",
      },
      {
        show: [
          { type: "input", from: ".ui-row-title" },
          { wait: 2000 },
          { clear: "input" },
        ],
        sel: 'input[placeholder^="Nazwisko"]',
        title: "Szukaj",
        text: "Po nazwisku, imieniu lub numerze karty.",
        only: "phone",
      },
      {
        sel: ".ui-chips",
        title: "Filtry",
        text: "Aktywni, z brakami, agencja… Dotknij, żeby zawęzić listę. Często używane filtry zapiszesz.",
        only: "phone",
      },
      {
        sel: ".ui-swipe",
        title: "Osoba",
        text: "Dotknij, żeby otworzyć kartę. Przesuń w lewo: Napisz albo Drukuj kartę.",
        only: "phone",
      },
    ],
  },
  "/skaner": {
    title: "Skaner kart",
    text: "Sprawdzanie karty identyfikacyjnej – na bramie, przy wejściu, na zmianie.",
    parts: [
      {
        sel: ".ui-scan-manual",
        title: "Numer z karty",
        text: "Wpisz numer albo zeskanuj kod czytnikiem lub aparatem telefonu.",
      },
      {
        prep: "scan",
        sel: ".ui-scan-desk .ui-dsec",
        title: "Wynik",
        text: "Zdjęcie, nazwisko i czy osoba jest aktywnym pracownikiem – od razu widać, czy można ją wpuścić.",
      },
    ],
  },
  "/wiadomosci": {
    title: "Wiadomości",
    text: "Rozmowy z pracownikami. Aplikacja tłumaczy je na język pracownika i z powrotem.",
    parts: [
      {
        sel: ".ui-inbox-head",
        title: "Nowa wiadomość",
        text: "Napisz do jednej osoby albo do grupy.",
        only: "desktop",
      },
      {
        show: [
          { click: "label, button, [role=tab]", has: "W toku" },
          { wait: 1500 },
          { click: "label, button, [role=tab]", has: "Zakończone" },
          { wait: 1500 },
          { click: "label, button, [role=tab]", has: "Nowe" },
        ],
        sel: ".ui-inbox-tools",
        title: "Stan rozmów",
        text: "Nowe czekają na odpowiedź, W toku – trwają, Zakończone i Archiwum – załatwione. Patrz, jak przełącza się lista.",
        only: "desktop",
      },
      {
        sel: ".ui-inrow",
        title: "Rozmowa",
        text: "Kliknij, żeby przeczytać i odpowiedzieć. Po prawej zobaczysz treść w obu językach.",
        only: "desktop",
      },
      {
        sel: ".ui-head-action:last-child",
        title: "Nowa wiadomość",
        text: "Ołówek u góry – napisz do jednej osoby albo do grupy.",
        only: "phone",
      },
      {
        show: [
          { click: "label, button, [role=tab]", has: "Archiwum" },
          { wait: 1500 },
          { click: "label, button, [role=tab]", has: "Wszystkie" },
        ],
        sel: ".ui-seg",
        title: "Stan rozmów",
        text: "Wszystkie, nowe (czekają na odpowiedź) albo archiwum.",
        only: "phone",
      },
      {
        sel: ".ui-swipe",
        title: "Rozmowa",
        text: "Dotknij, żeby przeczytać i odpowiedzieć. Przesuń w lewo, żeby zakończyć.",
        only: "phone",
      },
    ],
  },
  "/komunikaty": {
    title: "Komunikaty",
    text: "Ogłoszenia do wybranych osób, wydziałów albo list odbiorców – także dokumenty do zapoznania.",
    parts: [
      {
        sel: ".ui-inbox-tools",
        show: [
          { click: "label, button, [role=tab]", has: "Zakończone" },
          { wait: 1500 },
          { click: "label, button, [role=tab]", has: "Archiwum" },
          { wait: 1500 },
          { click: "label, button, [role=tab]", has: "W toku" },
        ],
        title: "W toku, zakończone, archiwum",
        text: "W toku – komunikaty, które ludzie jeszcze czytają. Zakończone – wszyscy przeczytali albo minął termin. Patrz, jak przełącza się lista.",
        only: "desktop",
      },
      {
        sel: ".ui-seg",
        show: [
          { click: "label, button, [role=tab]", has: "Zakończone" },
          { wait: 1800 },
          { click: "label, button, [role=tab]", has: "W toku" },
        ],
        title: "W toku i zakończone",
        text: "Dotknij zakładki albo przesuń palcem po liście.",
        only: "phone",
      },
      {
        sel: ".ui-inbox-head",
        title: "Nowy komunikat",
        text: "Wybierz odbiorców, wpisz treść i dołącz plik. Pracownik dostaje go w swoim języku.",
        only: "desktop",
      },
      {
        sel: ".ui-inrow",
        title: "Kto przeczytał",
        text: "Przy każdym komunikacie licznik „przeczytało X z Y”. W środku możesz przypomnieć tym, którzy jeszcze nie przeczytali.",
        only: "desktop",
      },
      {
        sel: ".ui-head-action:last-child",
        title: "Nowy komunikat",
        text: "Przycisk u góry – wybierz odbiorców, wpisz treść, dołącz plik.",
        only: "phone",
      },
      {
        sel: ".ui-bc",
        title: "Kto przeczytał",
        text: "Pasek „Przeczytało X z Y”. Przesuń w lewo, żeby przypomnieć tym, którzy nie przeczytali.",
        only: "phone",
      },
    ],
  },
  "/zadania": {
    title: "Zadania",
    text: "Checklisty wdrożenia i odejścia – co trzeba zrobić przy przyjęciu i zwolnieniu osoby.",
    parts: [
      {
        sel: ".ui-page-title",
        title: "Moje albo wszystkie",
        text: "Zadania przypisane Twojej roli albo wszystkie w firmie.",
      },
      {
        show: [
          { click: "label, button, [role=tab]", has: "Odejście" },
          { wait: 1500 },
          { click: "label, button, [role=tab]", has: "Wdrożenie" },
          { wait: 1500 },
          { click: "label, button, [role=tab]", has: "Wszystkie" },
        ],
        sel: ".ui-emp-search-row",
        title: "Szukaj i filtruj",
        text: "Po zadaniu, nazwisku albo numerze karty; tylko wdrożenia albo tylko odejścia.",
      },
      {
        sel: ".ui-cl-row",
        title: "Zadanie",
        text: "Kwadrat po lewej odhacza zadanie. Kliknięcie w nazwę pokazuje szczegóły obok.",
      },
      {
        sel: ".ui-cl-side",
        act: [{ click: ".ui-cl-pick" }],
        title: "Szczegóły zadania",
        text: "Otworzyliśmy pierwsze zadanie: kto odpowiada, termin, osoba i notatki. Tu też możesz je odhaczyć.",
        only: "desktop",
      },
      {
        sel: ".ui-seg",
        title: "Moje albo wszystkie",
        text: "Zadania Twojej roli albo wszystkie w firmie.",
        only: "phone",
      },
    ],
  },
  "/szkolenia": {
    title: "Szkolenia",
    text: "Szkolenia i uprawnienia wszystkich osób – co się kończy, co trwa, kto ma które szkolenie.",
    parts: [
      {
        sel: ".ui-under-title",
        show: [
          { click: "label, button, [role=tab]", has: "W trakcie" },
          { wait: 1500 },
          { click: "label, button, [role=tab]", has: "Matryca" },
          { wait: 1800 },
          { click: "label, button, [role=tab]", has: "Raport" },
          { wait: 1800 },
          { click: "label, button, [role=tab]", has: "Kończące się" },
        ],
        title: "Widoki szkoleń",
        text: "Kończące się – do odnowienia. W trakcie – zaczęte. Matryca – kto ma które szkolenie. Raport – wszystkie wpisy. Patrz, jak przełączają się widoki.",
        only: "desktop",
      },
      {
        sel: ".ui-seg",
        show: [
          { click: "label, button, [role=tab]", has: "Matryca" },
          { wait: 1800 },
          { click: "label, button, [role=tab]", has: "Terminy" },
        ],
        title: "Terminy i matryca",
        text: "Terminy – co się kończy i co trwa. Matryca – kto ma które szkolenie. Przesuń palcem albo dotknij zakładki.",
        only: "phone",
      },
    ],
  },
  "/dokumenty-pobytowe": {
    title: "Dokumenty pobytowe",
    text: "Karty pobytu, wizy i zezwolenia na pracę – nieważne i kończące się w ciągu 60 dni.",
    parts: [
      {
        sel: ".ui-emp-table, .ui-group > :first-child",
        title: "Do odnowienia",
        text: "Kto, jaki dokument, ważny do kiedy i stan. Kliknij osobę, żeby wpisać nowy dokument na jej karcie.",
      },
      {
        sel: ".ui-page-title",
        show: [
          { click: "label", has: "Pokaż także ważne" },
          { wait: 2000 },
          { click: "label", has: "Pokaż także ważne" },
        ],
        title: "Pokaż także ważne",
        text: "Przełącznik pokazuje wszystkie dokumenty, także te ważne jeszcze długo – i wraca do samych pilnych.",
        only: "desktop",
      },
    ],
  },
  "/raporty": {
    title: "Raporty",
    text: "Zestawienia zatrudnienia, badań i szkoleń – na ekranie i do pobrania.",
    parts: [
      {
        sel: ".ui-page-title",
        title: "Pobieranie",
        text: "Raport do PDF lub arkusza – przyciski po prawej.",
      },
      {
        sel: ".ui-facts",
        title: "W skrócie",
        text: "Najważniejsze liczby na dziś: aktywni, archiwum, braki.",
      },
      {
        show: [
          { click: ".ui-month:nth-last-child(3)" },
          { wait: 1200 },
          { click: ".ui-month:nth-last-child(2)" },
          { wait: 1200 },
          { click: ".ui-month:last-child" },
        ],
        sel: ".ui-months-wrap, .ui-chart-wrap",
        title: "Miesiąc po miesiącu",
        text: "Przyjęcia i odejścia w każdym miesiącu – kliknięcie miesiąca podświetla go na wykresie. Patrz: przechodzimy po ostatnich miesiącach.",
        only: "desktop",
      },
    ],
  },
  "/uzytkownicy": {
    title: "Użytkownicy",
    text: "Konta personelu: kadry, kierownicy, agencje. W grupie „Administracja” są też słowniki, szablony i checklisty.",
    parts: [
      {
        sel: ".ui-page-title",
        title: "Dodaj użytkownika",
        text: "Nowe konto z rolą i zakresem: które agencje lub wydziały ta osoba widzi.",
      },
      {
        show: [
          { click: "label, button, [role=tab]", has: "Wyłączeni" },
          { wait: 1800 },
          { click: "label, button, [role=tab]", has: "Aktywni" },
        ],
        sel: ".ui-emp-table",
        title: "Konta",
        text: "Rola, zakres i ostatnie logowanie. W „⋯” zmienisz uprawnienia, zablokujesz konto albo zresetujesz hasło.",
      },
    ],
  },
  "/stan-systemu": {
    title: "Stan systemu",
    text: "Czy wszystko działa: kopie zapasowe, błędy aplikacji, miejsce na dysku.",
    parts: [
      {
        sel: ".ui-facts",
        title: "Co wymaga uwagi",
        text: "Krótko: co trzeba sprawdzić. Gdy wszystko w porządku – nic tu nie ma.",
      },
      {
        show: [
          { click: "label, button, [role=tab]", has: "Rozwiązane" },
          { wait: 1800 },
          { click: "label, button, [role=tab]", has: "Bieżące" },
        ],
        sel: ".ui-dsec",
        title: "Szczegóły",
        text: "Błędy aplikacji, kopie zapasowe, dysk i poczta – każda część z datą ostatniego sprawdzenia.",
      },
    ],
  },
  "/zgloszenia": {
    title: "Zgłoszenia nowych osób",
    text: "Agencja zgłasza nową osobę, kadry sprawdzają i przyjmują ją do kartoteki.",
    parts: [
      {
        sel: ".ui-page-title",
        title: "Oczekujące i wszystkie",
        text: "Oczekujące czekają na decyzję kadr. Agencja zgłasza nową osobę przyciskiem po prawej.",
      },
    ],
  },
  "/zestawienia": {
    title: "Zestawienia dla agencji",
    text: "Osoby z agencji, które w danym miesiącu pracowały choć jeden dzień.",
    parts: [
      {
        sel: ".ui-page-title",
        title: "Zestawienia dla agencji",
        text: "Wybierz agencję i miesiąc – lista osób, które w tym czasie pracowały, do pobrania.",
        only: "desktop",
      },
      {
        sel: ".ui-emp-table",
        title: "Zestawienie",
        text: "Wybierz agencję i miesiąc; listę pobierzesz do arkusza.",
      },
    ],
  },
  "/moje-konto": {
    title: "Start",
    text: "Co czeka na Ciebie i skróty do najważniejszych spraw.",
  },
  "/moje-konto/do-podpisu": {
    title: "Do podpisu",
    text: "Dokumenty do przeczytania i podpisania. Otwórz dokument, przeczytaj i podpisz palcem albo kluczem.",
  },
  "/moje-konto/komunikaty": {
    title: "Komunikaty",
    text: "Ogłoszenia od firmy. Otwórz, żeby kadry wiedziały, że przeczytane.",
  },
  "/moje-konto/wiadomosci": {
    title: "Wiadomości",
    text: "Napisz w swoim języku – kadry dostaną tłumaczenie, a Ty odpowiedź po swojemu.",
  },
  "/moje-konto/klucze": {
    title: "Logowanie i powiadomienia",
    text: "Klucze dostępu na Twoich urządzeniach, powiadomienia i język aplikacji.",
  },
};

// pozostałe ekrany: nagłówek (co to za ekran i co tu zrobisz) i główna lista – „?” jest na każdym ekranie z menu
const HEAD = ".ui-page-title, .ui-head, .ui-inbox-head";
const LIST =
  ".ui-emp-table, .ui-case-groups, .ui-cases, .ui-inbox-list, .ui-cl-list, .ui-group, .ui-dsec, .mantine-Table-table";
const MORE: [string, string, string, string][] = [
  [
    "/listy-odbiorcow",
    "Listy odbiorców",
    "Stałe grupy osób do komunikatów i wiadomości – np. zmiana nocna albo jeden wydział. Nową listę dodasz przyciskiem po prawej.",
    "Każda lista: nazwa, liczba osób i kto ją ostatnio zmieniał. Kliknij, żeby edytować skład.",
  ],
  [
    "/do-zrobienia",
    "Do zrobienia",
    "Wszystkie sprawy czekające na kadry, od najpilniejszych.",
    "Kliknij sprawę, żeby od razu ją załatwić.",
  ],
  [
    "/braki",
    "Braki w danych",
    "Osoby, którym brakuje zdjęcia, PESEL, badań albo szkoleń – bez tego nie wydrukujesz karty albo zestawienia.",
    "Kliknij osobę, żeby uzupełnić brakujące dane na jej karcie.",
  ],
  [
    "/konta-pracownikow",
    "Konta pracowników",
    "Kto z pracowników ma konto w aplikacji, kto czeka na aktywację i kto ma je wyłączone.",
    "Przy każdej osobie stan konta; w „⋯” zaproszenie, nowy klucz albo wyłączenie.",
  ],
  [
    "/slowniki",
    "Słowniki",
    "Wydziały, stanowiska, agencje, kraje i rodzaje dokumentów – listy, z których wybierasz w formularzach.",
    "Wybierz słownik i pozycję; zmiany od razu widać w całej aplikacji.",
  ],
  [
    "/checklisty",
    "Checklisty",
    "Szablony zadań przy przyjęciu i odejściu osoby – co, kto i w jakim terminie.",
    "Zadania w grupach; przeciągnij, żeby zmienić kolejność, kliknij, żeby edytować.",
  ],
  [
    "/szablony",
    "Szablony dokumentów",
    "Wzory umów i oświadczeń – pola wypełniają się danymi z kartoteki.",
    "Kliknij szablon, żeby zobaczyć podgląd, pola i gdzie jest używany.",
  ],
  [
    "/przeglad-dostepu",
    "Przegląd dostępu",
    "Kto ma dostęp do czego – do okresowego sprawdzenia uprawnień.",
    "Konta z rolą i zakresem; zaznacz sprawdzone albo zmień uprawnienia.",
  ],
  [
    "/retencja",
    "Retencja danych",
    "Dane osób po okresie przechowywania (RODO) – do przejrzenia i trwałego usunięcia.",
    "Lista osób do usunięcia z datą końca przechowywania.",
  ],
  [
    "/komunikaty-techniczne",
    "Komunikaty techniczne",
    "Ogłoszenia o przerwach i zmianach w aplikacji – widoczne dla wszystkich na górze ekranu.",
    "Zaplanowane i bieżące komunikaty; nowy dodasz przyciskiem po prawej.",
  ],
  [
    "/tlumaczenia",
    "Tłumaczenia",
    "Poprawki automatycznych tłumaczeń aplikacji na języki pracowników.",
    "Wybierz język i tekst, wpisz lepsze tłumaczenie.",
  ],
  [
    "/dziennik",
    "Dziennik zdarzeń",
    "Kto, co i kiedy zrobił w aplikacji – do kontroli i wyjaśniania zmian.",
    "Zdarzenia od najnowszych; filtruj po osobie, rodzaju i dacie.",
  ],
  [
    "/wzornik",
    "Wzornik",
    "Żywa dokumentacja wyglądu aplikacji – przyciski, listy i wzory gestów.",
    "Każda sekcja pokazuje gotowy element z opisem, kiedy go używać.",
  ],
  [
    "/moje-konto",
    "Start",
    "Co czeka na Ciebie i skróty do najważniejszych spraw.",
    "Tu widzisz, co czeka na Ciebie – dotknij, żeby przejść dalej.",
  ],
  [
    "/moje-konto/do-podpisu",
    "Do podpisu",
    "Dokumenty do przeczytania i podpisania.",
    "Otwórz dokument, przeczytaj go do końca i podpisz.",
  ],
  [
    "/moje-konto/komunikaty",
    "Komunikaty",
    "Ogłoszenia od firmy w Twoim języku.",
    "Otwórz komunikat – kadry zobaczą, że jest przeczytany.",
  ],
  [
    "/moje-konto/wiadomosci",
    "Wiadomości",
    "Rozmowy z kadrami – piszesz w swoim języku, kadry dostają tłumaczenie.",
    "Dotknij rozmowy, żeby przeczytać odpowiedź albo napisać.",
  ],
  [
    "/moje-konto/klucze",
    "Logowanie i powiadomienia",
    "Klucze dostępu na Twoich urządzeniach, powiadomienia i język aplikacji.",
    "Tu dodasz nowe urządzenie albo usuniesz zgubione.",
  ],
];
// telefon i pusty stan: nagłówek ekranu jako pierwszy krok tam, gdzie części są tylko na komputerze
const HEADS: [string, string, string][] = [
  [
    "/uzytkownicy",
    "Użytkownicy",
    "Konta personelu: kadry, kierownicy, agencje – z rolą i zakresem. Nowe konto dodasz przyciskiem u góry.",
  ],
  [
    "/stan-systemu",
    "Stan systemu",
    "Czy wszystko działa: kopie zapasowe, błędy aplikacji, miejsce na dysku.",
  ],
  [
    "/zgloszenia",
    "Zgłoszenia nowych osób",
    "Agencja zgłasza nową osobę, kadry sprawdzają i przyjmują ją do kartoteki. Oczekujące są na górze.",
  ],
  [
    "/zestawienia",
    "Zestawienia dla agencji",
    "Osoby z agencji, które w danym miesiącu pracowały choć jeden dzień – do pobrania.",
  ],
  [
    "/raporty",
    "Raporty",
    "Zestawienia zatrudnienia, badań i szkoleń – przewiń, żeby zobaczyć więcej; pobierzesz je w „⋯”.",
  ],
  [
    "/zadania",
    "Zadania",
    "Checklisty wdrożenia i odejścia – zadania przypisane Tobie albo wszystkie.",
  ],
];
for (const [path, title, text] of HEADS)
  ABOUT[path]?.parts?.unshift({
    sel: ".ui-head, .ui-page-title",
    title,
    text,
    only: "phone",
  });
for (const [path, title, text, list] of MORE) {
  const a = (ABOUT[path] ??= { title, text });
  a.parts ??= [
    { sel: HEAD, title, text },
    { sel: LIST, title: "Lista", text: list },
  ];
}

// kroki każdej roli (zatwierdzona makieta) – z tego tylko pozycje, które są w menu
const ORDER: Record<string, string[]> = {
  admin: [
    "/",
    "/pracownicy",
    "/skaner",
    "/wiadomosci",
    "/komunikaty",
    "/zadania",
    "/szkolenia",
    "/dokumenty-pobytowe",
    "/raporty",
    "/uzytkownicy",
    "/stan-systemu",
  ],
  hr: [
    "/",
    "/pracownicy",
    "/skaner",
    "/wiadomosci",
    "/komunikaty",
    "/zadania",
    "/szkolenia",
    "/dokumenty-pobytowe",
    "/raporty",
  ],
  manager: [
    "/",
    "/pracownicy",
    "/skaner",
    "/zadania",
    "/szkolenia",
    "/raporty",
  ],
  viewer: ["/", "/pracownicy", "/skaner"],
  agency: ["/", "/pracownicy", "/zgloszenia", "/zestawienia"],
  employee: [
    "/moje-konto",
    "/moje-konto/do-podpisu",
    "/moje-konto/wiadomosci",
    "/moje-konto/komunikaty",
    "/moje-konto/klucze",
  ],
};

// tryby: „full” – pełne oprowadzenie po stronach (komputer), „page” – instruktaż jednego ekranu („?”),
// „cards” – karty startowe (telefon); sterowanie z menu konta, „?” i podpowiedzi pierwszej wizyty
type Mode = null | "full" | "page" | "cards";
let mode: Mode = null;
let pagePath = "";
const subs = new Set<() => void>();
let ver = 0; // zmienia się przy każdej zmianie (podpowiedź ukryta, start, koniec) – odświeża „?” i podpowiedź
const emit = () => {
  ver++;
  subs.forEach((f) => f());
};
// numer kroku poza komponentem – przejście na inną stronę nie zaczyna od nowa
let stepNow = 0;
let autoStarted = false; // tylko raz na wizytę, nie przy każdym przejściu na inną stronę
const isPhoneNow = () => document.documentElement.dataset.device === "phone";
/** Oprowadzenie po aplikacji: telefon – karty startowe, komputer – pełne oprowadzenie po stronach. */
export function startTour() {
  if (inPreview) return;
  mode = isPhoneNow() ? "cards" : "full";
  stepNow = 0;
  emit();
}
// część jest teraz na ekranie (widoczna); części z pokazem na żywo (act/prep) pojawiają się dopiero w trakcie – liczą się zawsze
function present(x: Part) {
  if (x.act || x.prep) return true;
  const main = document.querySelector(".mantine-AppShell-main");
  if (!main) return false;
  return x.sel
    .split(", ")
    .some((sel) =>
      [...main.querySelectorAll<HTMLElement>(sel)].some(
        (e) =>
          e.getClientRects().length &&
          (!x.has || (e.textContent ?? "").includes(x.has)),
      ),
    );
}
let pageKeep: Set<string> = new Set(); // części obecne przy starcie instruktażu ekranu
/** Instruktaż jednego ekranu (przycisk „?” i podpowiedź przy pierwszej wizycie). */
export function startPageTour(path: string) {
  const phone = isPhoneNow();
  pageKeep = new Set(
    (ABOUT[aboutKey(path)]?.parts ?? [])
      .filter((x) => (!x.only || (x.only === "phone") === phone) && present(x))
      .map((x) => x.title),
  );
  if (!pageKeep.size) return;
  mode = "page";
  pagePath = path;
  stepNow = 0;
  markPageSeen(path);
  emit();
}
const close = () => {
  mode = null;
  document.querySelectorAll(".ui-tour-spacer").forEach((x) => x.remove());
  emit();
};
export const closeTour = () => close();
export const useTourVersion = () =>
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => ver,
  );
export const useTourMode = () =>
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => mode,
  );

// ekran → wpis z opisem („/dzis” w demo to ta sama „Dziś”)
const aboutKey = (path: string) => (path === "/dzis" ? "/" : path);
// tylko podczas tworzenia: lista części ekranu do automatycznego audytu
if (import.meta.env.DEV)
  (window as unknown as { __aptTour: unknown }).__aptTour = (
    path: string,
    phone: boolean,
  ) =>
    (ABOUT[aboutKey(path)]?.parts ?? [])
      .filter((x) => !x.only || (x.only === "phone") === phone)
      .map((x) => ({
        sel: x.sel,
        has: x.has,
        title: x.title,
        act: !!x.act || !!x.prep,
      }));
/** Ile kroków ma instruktaż tego ekranu na tym urządzeniu (0 – brak „?” i podpowiedzi). */
/** Czy ekran ma opisane oprowadzanie – bez czekania na treść (przycisk „?” stoi od razu, razem z nagłówkiem). */
export function pageHasTour(path: string, phone: boolean) {
  return (ABOUT[aboutKey(path)]?.parts ?? []).some(
    (x) => !x.only || (x.only === "phone") === phone,
  );
}
export function pageTourCount(path: string, phone: boolean) {
  return (ABOUT[aboutKey(path)]?.parts ?? []).filter(
    (x) => (!x.only || (x.only === "phone") === phone) && present(x),
  ).length;
}
const seenKey = (path: string) => `apt-tour-seen:${aboutKey(path)}`;
// zapamiętane na koncie (serwer), osobno dla telefonu i komputera – nie wraca po zmianie przeglądarki
const hintKey = (path: string) =>
  `${isPhoneNow() ? "phone" : "desktop"}:${aboutKey(path)}`;
let serverSeen = new Set<string>();
export function setServerSeen(keys: string[] | undefined) {
  serverSeen = new Set(keys ?? []);
  emit();
}
export function pageSeen(path: string) {
  if (serverSeen.has(hintKey(path))) return true;
  try {
    return localStorage.getItem(seenKey(path)) === "1";
  } catch {
    return false;
  }
}
export function markPageSeen(path: string) {
  const key = hintKey(path);
  if (!serverSeen.has(key)) {
    serverSeen.add(key);
    void api("/auth/hint-seen", { method: "POST", body: { key } }).catch(
      () => undefined,
    );
  }
  try {
    localStorage.setItem(seenKey(path), "1");
  } catch {
    /* zapamiętane na koncie */
  }
  emit();
}
/** Karty startowe (telefon): tytuł i opis każdej sekcji tej roli, w kolejności z menu. */
// karty startowe – najważniejsze sekcje (reszta wyjaśnia się przy pierwszej wizycie i pod „?”)
const CARDS: Record<string, string[]> = {
  admin: [
    "/",
    "/pracownicy",
    "/skaner",
    "/wiadomosci",
    "/zadania",
    "/raporty",
    "/uzytkownicy",
  ],
  hr: ["/", "/pracownicy", "/skaner", "/wiadomosci", "/komunikaty", "/zadania"],
};
export function tourSections(role: string, paths: string[]) {
  return (CARDS[role] ?? ORDER[role] ?? []).flatMap((p0) => {
    const p =
      p0 === "/" && !paths.includes("/") && paths.includes("/dzis")
        ? "/dzis"
        : p0;
    const a = ABOUT[p0];
    return paths.includes(p) && a
      ? [{ path: p0, title: a.title, text: a.text }]
      : [];
  });
}

function target(step: Step, phone: boolean): HTMLElement | null {
  if (step.sel) {
    const main = document.querySelector(".mantine-AppShell-main") ?? document;
    for (const sel of step.sel.split(", ")) {
      const el = [...main.querySelectorAll<HTMLElement>(sel)].find(
        (x) =>
          x.getClientRects().length &&
          (!step.has || (x.textContent ?? "").includes(step.has)),
      );
      if (el) return el;
    }
    return null;
  }
  if (!step.to) return null;
  const root = document.querySelector(
    phone ? ".tabbar" : ".mantine-AppShell-navbar",
  );
  const el = root?.querySelector<HTMLElement>(`a[href="${step.to}"]`);
  if (el) return el;
  // na telefonie pozycje spoza dolnego paska są w „Więcej”
  return phone
    ? (root?.querySelector<HTMLElement>(".tabbar-item:last-child") ?? null)
    : null;
}

// strona wczytana: jest tytuł i nie ma już szkieletów ładowania
const pageReady = () => {
  const m = document.querySelector(".mantine-AppShell-main");
  return (
    !!m?.querySelector("h1") &&
    !m.querySelector(".mantine-Skeleton-root, .mantine-Loader-root")
  );
};

export function Tour({ role, paths, nav }: { role: string; paths: string[]; nav?: NavPref }) {
  const { me, setMe } = useAuth();
  const t = useT();
  const phone = useIsPhone();
  const tmode = useTourMode();
  const open = tmode === "full" || tmode === "page";
  const [i, setIState] = useState(stepNow);
  const setI = (v: number | ((x: number) => number)) =>
    setIState((x) => (stepNow = typeof v === "function" ? v(x) : v));
  const [rect, setRect] = useState<DOMRect | null>(null);

  // samo przy pierwszym wejściu (nie w symulacji ról, nie przy zmianie hasła / logowaniu dwuetapowym)
  useEffect(() => {
    if (
      me?.tour_pending &&
      !me.sim_role &&
      !me.mfa_pending &&
      !me.user.must_change_password
    ) {
      if (!autoStarted) startTour();
      autoStarted = true;
    }
  }, [
    me?.tour_pending,
    me?.sim_role,
    me?.mfa_pending,
    me?.user.must_change_password,
  ]);
  useEffect(() => {
    if (open) setIState(stepNow);
  }, [open]);

  const first = me?.user.full_name.split(" ")[0] ?? "";
  const partSteps = (p: string, key: string) =>
    (ABOUT[key]?.parts ?? [])
      .filter(
        (x) =>
          (!x.only || (x.only === "phone") === phone) &&
          (tmode !== "page" || pageKeep.has(x.title)),
      )
      .map((x) => ({
        to: p,
        sel: x.sel,
        has: x.has,
        prep: x.prep,
        act: x.act,
        show: x.show,
        title: t(x.title),
        text: t(x.text),
      }));
  const steps: Step[] =
    tmode === "page"
      ? partSteps(pagePath, aboutKey(pagePath))
      : ([] = [
          ...(nav && !phone
            ? [
                {
                  layout: true,
                  title: t("Wybierz układ menu"),
                  text: t("Gdzie ma być menu? Możesz to zmienić później w Ustawieniach."),
                },
              ]
            : []),
          {
            greet: true,
            title: t("Witaj w aplikacji"),
            text: t(
              "Pokażemy Ci w kilku krokach, co tu znajdziesz. Możesz w każdej chwili pominąć.",
            ),
          },
          ...(ORDER[role] ?? []).flatMap((p0) => {
            const p =
              p0 === "/" && !paths.includes("/") && paths.includes("/dzis")
                ? "/dzis"
                : p0;
            const a = ABOUT[p0];
            if (!paths.includes(p) || !a) return [];
            return [
              { to: p, title: t(a.title), text: t(a.text) },
              ...partSteps(p, p0),
            ];
          }),
          {
            title: t("To wszystko"),
            text: t(
              "Oprowadzenie możesz włączyć ponownie w menu konta: „Oprowadzenie po aplikacji”.",
            ),
          },
        ]);
  const step = steps[Math.min(i, steps.length - 1)];

  const finish = useCallback(() => {
    const wasPage = mode === "page";
    close();
    if (!wasPage && me?.tour_pending) {
      setMe({ ...me, tour_pending: false });
      api("/auth/tour", { method: "POST", body: { done: true } }).catch(
        () => undefined,
      );
    }
  }, [me, setMe]);

  // przejście na stronę omawianego kroku; część strony szukana do 2,5 s (dane się ładują), brak – krok pominięty
  const navigate = useNavigate();
  const location = useLocation();
  const [dir, setDir] = useState(1);
  const go = (n: number) => {
    setDir(n >= i ? 1 : -1);
    setI(Math.max(0, Math.min(n, steps.length - 1)));
  };
  useEffect(() => {
    if (open && step.to && location.pathname !== step.to) navigate(step.to);
  }, [open, step.to, location.pathname, navigate]);
  useLayoutEffect(() => {
    if (!open) return;
    let el: HTMLElement | null = null;
    let tries = 0;
    let timer = 0;
    const upd = () => setRect(el?.getBoundingClientRect() ?? null);
    let cancelled = false;
    // część niewidoczna na tym ekranie: następny krok; za ostatnim (albo przed pierwszym) – koniec, nie puste tło
    const skip = () => {
      const n = i + dir;
      if (n < 0 || n >= steps.length) finish();
      else setI(n);
    };
    let restore = () => {};
    const typed: HTMLElement[] = []; // pola wpisane w pokazie – czyszczone przy wyjściu z kroku
    // pokaz na żywo: kliknięcia, wpisywanie litera po literze, pauzy – po kolei; kliknięcia najpierw w podświetlonej części
    const pick = (sel: string, has?: string, scope?: ParentNode | null) => {
      const roots = [
        scope,
        document.querySelector(".mantine-AppShell-main") ?? document,
      ].filter(Boolean) as ParentNode[];
      for (const r of roots) {
        const x = [...r.querySelectorAll<HTMLElement>(sel)].find(
          (y) =>
            y.getClientRects().length &&
            (!has || (y.textContent ?? "").includes(has)),
        );
        if (x) return x;
      }
      return undefined;
    };
    const setVal = (inp: HTMLElement | undefined, v: string) => {
      if (!(inp instanceof HTMLInputElement)) return;
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(inp, v);
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const run = (acts: Act[], done: () => void, scope?: HTMLElement | null) => {
      let k = 0;
      let waitFor = 0;
      const next = () => {
        if (cancelled) return;
        const a = acts[k];
        if (!a) return done();
        const sel = a.click ?? a.type ?? a.clear;
        if (sel && !pick(sel, a.has, scope) && waitFor++ < 30)
          return void (timer = window.setTimeout(next, 50));
        waitFor = 0;
        k++;
        if (a.click) {
          const b = pick(a.click, a.has, scope);
          b?.click();
          b?.blur(); // bez obwódki fokusu po „kliknięciu” pokazu
        }
        if (a.clear) setVal(pick(a.clear, undefined, scope), "");
        if (a.type) {
          const src = a.from ? pick(a.from) : undefined;
          const word =
            a.text ??
            (src?.innerText ?? "")
              .match(/[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż]{3,}/)?.[0]
              ?.slice(0, 4);
          const inp = pick(a.type, undefined, scope);
          if (inp) typed.push(inp);
          if (word && inp) {
            let n = 0;
            const tick = () => {
              if (cancelled) return;
              setVal(inp, word.slice(0, ++n));
              if (n < word.length) timer = window.setTimeout(tick, 140);
              else timer = window.setTimeout(next, 400);
            };
            return tick();
          }
        }
        timer = window.setTimeout(() => {
          upd();
          next();
        }, a.wait ?? 450);
      };
      next();
    };
    const find = () => {
      el = target(step, phone);
      if (el) {
        if (step.sel) {
          // telefon: zapas pod treścią – krótką stronę też da się przewinąć tak, żeby omawiana część była nad dymkiem
          const m = document.querySelector<HTMLElement>(
            ".mantine-AppShell-main",
          );
          if (m && phone && !m.querySelector(".ui-tour-spacer")) {
            const sp = document.createElement("div");
            sp.className = "ui-tour-spacer";
            sp.style.height = "70vh";
            m.appendChild(sp);
          }
          // odstęp od góry = prawdziwy dół górnego paska (na iPhonie z paskiem stanu – wyraźnie więcej niż 56 px)
          const barBottom =
            document
              .querySelector(".mantine-AppShell-header")
              ?.getBoundingClientRect().bottom ?? 0;
          el.style.scrollMarginTop = `${Math.max(barBottom, 56) + 16}px`;
          el.style.scrollMarginBottom = "24px";
          el.scrollIntoView({
            block:
              phone || el.offsetHeight > window.innerHeight * 0.6
                ? "start"
                : "center",
          });
        } else el.scrollIntoView({ block: "nearest" });
        upd();
        if (step.show?.length)
          timer = window.setTimeout(() => {
            // zapamiętane wybory (zakładki, przełączniki) – po pokazie wracają dokładnie do tego, co było
            const roots = [
              el,
              document.querySelector(".mantine-AppShell-main"),
            ].filter(Boolean) as ParentNode[];
            // wybrane zakładki (SegmentedControl: data-active na kontrolce) – po pokazie klik w etykietę, jak użytkownik
            const before = roots.flatMap((r) => [
              ...r.querySelectorAll<HTMLElement>(
                ".mantine-SegmentedControl-control[data-active]",
              ),
            ]);
            // zakładki telefonu (.ui-seg-item) – ten sam powrót
            const segs = roots.flatMap((r) => [
              ...r.querySelectorAll<HTMLElement>(".ui-seg-item[data-active]"),
            ]);
            restore = () => {
              segs.forEach((b) => {
                if (b.isConnected && !b.hasAttribute("data-active"))
                  window.setTimeout(() => b.click(), 0);
              });
              before.forEach((ctl) => {
                if (ctl.isConnected && !ctl.hasAttribute("data-active"))
                  window.setTimeout(
                    () => ctl.querySelector<HTMLElement>("label")?.click(),
                    0,
                  );
              });
            };
            run(
              step.show!,
              () => {
                restore();
                upd();
              },
              el,
            );
          }, 500);
      } else if (step.sel && tries++ < (pageReady() ? 30 : 60))
        timer = window.setTimeout(find, 50);
      else if (step.sel) skip();
      else setRect(null);
    };
    setRect(null);
    if (step.act?.length)
      run(step.act, () => (timer = window.setTimeout(find, 250)));
    else if (step.prep === "scan") {
      // przykład w skanerze: numer pierwszej aktywnej osoby wpisany i sprawdzony jak przez użytkownika
      api<{ items: { number_display: string }[] }>(
        "/employees?status=active&limit=1",
      )
        .then((r) => {
          const input = document.querySelector<HTMLInputElement>(
            ".ui-scan-manual input",
          );
          const num = r.items?.[0]?.number_display;
          if (input && num) {
            Object.getOwnPropertyDescriptor(
              HTMLInputElement.prototype,
              "value",
            )?.set?.call(input, num);
            input.dispatchEvent(new Event("input", { bubbles: true }));
            window.setTimeout(() => input.form?.requestSubmit(), 50);
          }
        })
        .catch(() => undefined)
        .finally(() => (timer = window.setTimeout(find, 350)));
    } else find();
    // obrót telefonu / zmiana okna: omawiana część z powrotem w widoku, dymek przeliczony
    const settle = () => {
      if (!el) return;
      if (step.sel) {
        const barBottom =
          document
            .querySelector(".mantine-AppShell-header")
            ?.getBoundingClientRect().bottom ?? 0;
        el.style.scrollMarginTop = `${Math.max(barBottom, 56) + 16}px`;
        el.scrollIntoView({
          block:
            phone || el.offsetHeight > window.innerHeight * 0.6
              ? "start"
              : "center",
        });
      }
      upd();
    };
    // obrót telefonu: układ (pasek adresu, animacja obrotu) ustala się z opóźnieniem – przeliczenie kilka razy
    const rot: number[] = [];
    const onResize = () => {
      rot.forEach((x) => window.clearTimeout(x));
      rot.length = 0;
      settle();
      [80, 200, 400, 700, 1000].forEach((ms) =>
        rot.push(window.setTimeout(settle, ms)),
      );
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    // stałe śledzenie: przełączona zakładka, doczytana lista, przesunięty układ – ramka i dymek idą za częścią
    const follow = window.setInterval(() => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      setRect((o) =>
        o &&
        Math.abs(o.top - r.top) < 1 &&
        Math.abs(o.height - r.height) < 1 &&
        Math.abs(o.left - r.left) < 1
          ? o
          : r,
      );
    }, 200);
    window.visualViewport?.addEventListener("resize", onResize);
    window.addEventListener("scroll", upd, true);
    return () => {
      cancelled = true;
      restore(); // „Dalej” w trakcie pokazu – strona i tak wraca do stanu sprzed pokazu
      window.setTimeout(
        () =>
          typed.forEach((x) => (x as HTMLInputElement).value && setVal(x, "")),
        0,
      );
      window.clearTimeout(timer);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      window.clearInterval(follow);
      window.visualViewport?.removeEventListener("resize", onResize);
      rot.forEach((x) => window.clearTimeout(x));
      window.removeEventListener("scroll", upd, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, i, phone]);

  // bez ucieczki z oprowadzenia: fokus zawsze w dymku (Tab krąży po jego przyciskach), klik i przewijanie strony
  // pod spodem blokuje warstwa; wyjść można tylko „Pomiń oprowadzenie” albo Esc
  useEffect(() => {
    if (!open) return;
    const card = () => document.querySelector<HTMLElement>(".ui-tour-card");
    const back = () =>
      card()?.querySelector<HTMLElement>("[data-autofocus]") ??
      card()?.querySelector<HTMLElement>("button") ??
      null;
    const onFocus = (e: FocusEvent) => {
      if (!(e.target as HTMLElement)?.closest?.(".ui-tour"))
        back()?.focus({ preventScroll: true });
    };
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const btns = [...(card()?.querySelectorAll<HTMLElement>("button") ?? [])];
      if (!btns.length) return e.preventDefault();
      const at = btns.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      btns[(at + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus();
    };
    const stopWheel = (e: WheelEvent | TouchEvent) => {
      if (!(e.target as HTMLElement)?.closest?.(".ui-tour-card"))
        e.preventDefault();
    };
    // klik w przyciemnione tło: nic się nie dzieje, fokus zostaje w dymku
    const stopDown = (e: Event) => {
      if (!(e.target as HTMLElement)?.closest?.(".ui-tour-card"))
        e.preventDefault();
    };
    // „wstecz” w przeglądarce: zostajemy na kroku (wpis-strażnik w historii, odnawiany po każdym cofnięciu)
    const guard = () =>
      window.history.pushState({ aptTour: true }, "", window.location.href);
    if (!(window.history.state as { aptTour?: boolean } | null)?.aptTour)
      guard();
    const onPop = () => guard();
    // przewijanie strony wyłączone (pasek, klawisze, gładzik, palec); oprowadzenie samo przewija do omawianej części
    const html = document.documentElement;
    const prevOverflow = html.style.overflow;

    const prevGutter = html.style.scrollbarGutter;
    if (html.scrollHeight > html.clientHeight)
      html.style.scrollbarGutter = "stable"; // bez przeskoku treści w bok
    html.style.overflow = "hidden";
    const stopKeys = (e: KeyboardEvent) => {
      if (
        ["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown"].includes(
          e.key,
        )
      )
        e.preventDefault();
      if (
        e.key === " " &&
        !(e.target as HTMLElement)?.closest?.(".ui-tour-card")
      )
        e.preventDefault();
    };
    const opts = { passive: false, capture: true } as const;
    window.addEventListener("popstate", onPop);
    document.addEventListener("focusin", onFocus);
    window.addEventListener("keydown", onTab, true);
    window.addEventListener("keydown", stopKeys, true);
    document.addEventListener("wheel", stopWheel, opts);
    document.addEventListener("touchmove", stopWheel, opts);
    document.addEventListener("pointerdown", stopDown, true);
    document.addEventListener("mousedown", stopDown, true);
    return () => {
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("focusin", onFocus);
      window.removeEventListener("keydown", onTab, true);
      window.removeEventListener("keydown", stopKeys, true);
      document.removeEventListener("wheel", stopWheel, true);
      document.removeEventListener("touchmove", stopWheel, true);
      document.removeEventListener("pointerdown", stopDown, true);
      document.removeEventListener("mousedown", stopDown, true);
      html.style.overflow = prevOverflow;
      html.style.scrollbarGutter = prevGutter;
    };
  }, [open, i]);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      if (e.key === "ArrowRight") go(i + 1);
      if (e.key === "ArrowLeft") go(i - 1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, finish, i, steps.length]);

  if (!open) return null;
  // część strony jeszcze szukana (ładowanie) – tylko przyciemnienie, bez dymka z opisem nie tego miejsca
  const waiting = !!step.sel && !rect;
  const last = i >= steps.length - 1;
  const counter = `${t("Krok")} ${i + 1} ${t("z")} ${steps.length}`;
  // dymek obok pozycji menu; bez celu (powitanie, koniec) – na środku
  // dymek: obok (po prawej), pod, nad – gdzie się mieści; inaczej w prawym dolnym rogu
  const W = 360,
    H = 280,
    vw = window.innerWidth,
    vh = window.innerHeight;
  let cardStyle: React.CSSProperties | undefined;
  if (!phone && rect) {
    const top = Math.max(16, Math.min(rect.top - 12, vh - H));
    const left = Math.max(16, Math.min(rect.left, vw - W - 16));
    if (rect.right + 16 + W <= vw - 16)
      cardStyle = { left: rect.right + 16, top };
    else if (rect.bottom + 12 + H <= vh)
      cardStyle = { left, top: rect.bottom + 12 };
    else if (rect.top - 12 - H >= 0)
      cardStyle = { left, top: rect.top - 12 - H };
    else cardStyle = { right: 24, bottom: 24 };
  }
  // telefon: mały dymek tuż pod albo nad omawianą częścią; gdy się nie mieści – nad dolnym menu
  // telefon w poziomie: mało wysokości – niski dymek w jednym rzędzie tuż nad dolnym menu, część przewinięta pod górny pasek
  const flat = phone && vw > vh;
  const tabTop =
    document.querySelector(".tabbar")?.getBoundingClientRect().top ?? vh;
  if (phone && rect) {
    const PH = flat ? 96 : 220;
    if (flat) {
      // ekran bez przewijania (np. Wiadomości): część zostaje nisko – wtedy dymek u góry, pod nagłówkiem
      const headBottom =
        document
          .querySelector(".mantine-AppShell-header")
          ?.getBoundingClientRect().bottom ?? 0;
      // nad dolnym menu, gdy się mieści; inaczej pod nagłówkiem; w ostateczności na nagłówku (w oprowadzeniu i tak nieczynny)
      if (tabTop - rect.bottom >= PH + 16)
        cardStyle = { bottom: vh - tabTop + 8 };
      else if (rect.top - headBottom >= PH + 16)
        cardStyle = { top: headBottom + 8 };
      else if (rect.top >= PH + 16) cardStyle = { top: 8 };
      else cardStyle = { bottom: vh - tabTop + 8 };
    } else if (rect.bottom + 12 + PH <= tabTop)
      cardStyle = { top: rect.bottom + 12 };
    else if (rect.top - 12 - PH >= 60)
      cardStyle = { bottom: vh - rect.top + 12 };
    else cardStyle = { bottom: vh - tabTop + 12 };
  }
  const hole = rect && {
    left: Math.max(rect.left - 4, 2),
    top: Math.max(rect.top - 4, 2),
    width: Math.min(rect.width + 8, vw - 4),
    height: Math.min(rect.bottom + 4, vh - 2) - Math.max(rect.top - 4, 2),
  };
  return (
    <Portal>
      <div
        className="ui-tour"
        data-phone={phone || undefined}
        data-flat={flat || undefined}
      >
        {rect ? (
          <div className="ui-tour-hole" style={hole ?? undefined} aria-hidden />
        ) : (
          <div className="ui-tour-dim" aria-hidden />
        )}
        {!waiting && (
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="ui-tour-title"
            className="ui-tour-card"
            data-centered={(!phone && !rect) || undefined}
            style={cardStyle}
          >
            <Text size="xs" c="dimmed">
              {`${tmode === "page" ? t("Jak działa ten ekran") : t("Oprowadzenie")} · ${counter.toLowerCase()}`}
            </Text>
            <Text component="h2" id="ui-tour-title" fw={600} size="lg" m={0}>
              {tmode === "full" && step.greet && first
                ? `${step.title}, ${first}`
                : step.title}
            </Text>
            <Text size="md">{step.text}</Text>
            {step.layout && nav && <LayoutPick nav={nav} />}
            <div className="ui-tour-bar" aria-hidden>
              <span style={{ width: `${((i + 1) / steps.length) * 100}%` }} />
            </div>
            <Group gap="xs" wrap="nowrap" className="ui-tour-actions">
              {!last && (
                <UnstyledButton className="ui-tour-skip" onClick={finish}>
                  {tmode === "page" || phone
                    ? t("Pomiń")
                    : t("Pomiń oprowadzenie")}
                </UnstyledButton>
              )}
              {i > 0 && (
                <Button variant="default" onClick={() => go(i - 1)}>
                  {t("Wstecz")}
                </Button>
              )}
              <Button
                onClick={() => (last ? finish() : go(i + 1))}
                data-autofocus
                autoFocus
              >
                {last ? t("Zakończ") : t("Dalej")}
              </Button>
            </Group>
          </section>
        )}
      </div>
    </Portal>
  );
}

/** Wybór układu menu w pierwszym kroku oprowadzania – zmiana od razu, ta sama co w Ustawieniach → „Menu”. */
function LayoutPick({ nav }: { nav: NavPref }) {
  const t = useT();
  const opts: [NavSide, string][] = [
    ["left", t("Po lewej")],
    ["right", t("Po prawej")],
    ["dock", t("U dołu")],
  ];
  const sketch = (k: NavSide) => {
    const bx = k === "left" ? 22 : 6;
    const bw = k === "dock" ? 68 : 52;
    return (
      <svg viewBox="0 0 80 60" aria-hidden>
        <rect x="0.5" y="0.5" width="79" height="59" rx="6" className="ui-lp-frame" />
        {k === "dock" ? (
          <rect x="18" y="48" width="44" height="8" rx="4" className="ui-lp-nav" />
        ) : (
          <rect x={k === "left" ? 4 : 62} y="4" width="14" height="52" rx="3" className="ui-lp-nav" />
        )}
        <rect x={bx} y="8" width={bw} height="6" rx="2" className="ui-lp-nav" />
        <rect x={bx} y="20" width={bw} height="24" rx="3" className="ui-lp-body" />
      </svg>
    );
  };
  return (
    <div className="ui-layout-pick" role="radiogroup" aria-label={t("Położenie menu")}>
      {opts.map(([k, l]) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={nav.side === k}
          className="ui-layout-opt"
          onClick={() => nav.onSide(k)}
        >
          {sketch(k)}
          <span>{l}</span>
        </button>
      ))}
    </div>
  );
}
