# Pilot na jednej agencji

Cel: przed uruchomieniem dla wszystkich sprawdzić APT iD na prawdziwych danych jednej agencji, w jednym
wydziale, przez 3 tygodnie. Pilot ma odpowiedzieć na trzy pytania:

1. Czy kadry i kierownik szybciej robią to, co dziś robią w arkuszach i na papierze (karty, dokumenty, braki)?
2. Czy pracownicy zakładają konto na telefonie i z niego korzystają (wiadomości, komunikaty, dokumenty do podpisu)?
3. Czy system jest stabilny: kopie, poczta, brak błędów w „Stan systemu → Błędy aplikacji”?

## Zakres

| | Pilot |
|---|---|
| Agencja | jedna (najlepiej ta, z którą jest najlepszy kontakt i najwięcej osób w jednym wydziale) |
| Pracownicy | 20–50 osób z jednego wydziału, w tym kilka osób bez polskiego obywatelstwa (tłumaczenia, dokumenty pobytowe) |
| Konta personelu | 1–2 osoby z kadr, 1 kierownik wydziału, 1 osoba z agencji (portal agencji) |
| Czas | 3 tygodnie + tydzień przygotowań |
| Poza zakresem | pozostałe agencje i wydziały – działają jak dotąd; nic nie jest wyłączane |

## Tydzień 0 – przygotowanie

**Serwer i bezpieczeństwo (administrator)**

- [ ] Aktualna wersja wdrożona (`aptid-aktualizuj`), na ekranie „Stan systemu” wszystko zielone.
- [ ] Kopia zapasowa na serwerze i poza serwerem: wykonana dziś; test odtwarzania z ostatnich 7 dni – OK.
- [ ] Monitoring działa (`/opt/apt/deploy/monitor.sh status`), dodatkowo zewnętrzny (np. UptimeRobot na `/api/health`).
- [ ] Wysyłka e-mail włączona i sprawdzona (e-mail testowy dochodzi, nie trafia do spamu).
- [ ] 2FA włączone dla wszystkich kont personelu.
- [ ] „Błędy aplikacji” w „Stan systemu” – lista pusta (stare wpisy oznaczone jako rozwiązane).
- [ ] Rozmowy głosowe: TURN działa (`docker compose ps turn turn-tls` – „Up” od minut), porty 3478 UDP/TCP,
      49160–49200 UDP i 5349 TCP otwarte także w panelu dostawcy. Próbna rozmowa kadry → pracownik na telefonie
      **na danych komórkowych, bez Wi-Fi**: dźwięk w obie strony, ten sam „Kod rozmowy” u obu osób.

**Formalności (RODO) – do potwierdzenia z agencją, nie przez aplikację**

- [ ] Umowa powierzenia przetwarzania danych z agencją obejmuje APT iD.
- [ ] Informacja dla pracowników o przetwarzaniu danych (strona „Prywatność” w aplikacji jest aktualna).
- [ ] W tej informacji są rozmowy głosowe: bez nagrywania; zapisywane są tylko kto, do kogo, kiedy, jak długo
      i notatka osoby dzwoniącej (pracownik notatki nie widzi).
- [ ] Ustalone, kto po stronie agencji ma dostęp i w jakim zakresie (rola „agencja” widzi tylko swoich ludzi).

**Dane**

- [ ] Słowniki: agencja, wydział, stanowiska – uzupełnione.
- [ ] Import pracowników z arkusza (Pracownicy → Import); błędy z podglądu importu poprawione przed zapisem.
- [ ] Zdjęcia do kart w aplikacji: kto robi i kiedy (braki widać w kolumnie „Wymaga uwagi”).
- [ ] Szablony dokumentów potrzebnych w pilocie wgrane i sprawdzone na jednym pracowniku (podgląd „Tak zobaczy to
      użytkownik przy »Nowy dokument«”).
- [ ] Szablony, które pracownik ma podpisać w aplikacji, mają w Wordzie znaczniki `{{ podpis_pracownika }}`
      i `{{ data_podpisu_pracownika }}` – bez nich zostaje tylko skan podpisanego papieru (szablon demo ich nie ma).
- [ ] Checklisty: przy zadaniach „dokument X” ustawione „Odhacz automatycznie, gdy: Dokument: X” (albo „Podpisany przez
      pracownika: X”), potem „Zastosuj do trwających checklist” – inaczej trzeba je odhaczać ręcznie.
- [ ] Wymagane szkolenia stanowisk i dokumenty pobytowe uzupełnione dla osób w pilocie.

**Konta**

- [ ] Konta personelu założone (kadry, kierownik z przypisanym wydziałem, agencja).
- [ ] Zaproszenia do kont pracowników wysłane (karta pracownika → „Konto pracownika”), albo link przekazany na miejscu.
- [ ] Kadry: w Ustawieniach ustawione „Godziny ciszy” (bez powiadomień po pracy) i notatki po rozmowie wg uznania.

## Szkolenie (30 minut, na miejscu)

Kadry i kierownik – na komputerze i telefonie:

1. Lista pracowników: filtry, „Wymaga uwagi”, zapisane widoki.
2. Karta pracownika: dane, zdjęcie, „Nowy dokument”; druk karty tylko jako zapas (w „⋯”) dla osoby bez telefonu.
3. Wiadomości i komunikaty (z potwierdzeniem przeczytania i przypomnieniem).
4. Na telefonie: przesunięcie wiersza w lewo (szybkie akcje), przytrzymanie (menu), arkusze zamykane ruchem w dół.
5. Rozmowa głosowa: „Zadzwoń” na karcie pracownika, blok / kapsuła rozmowy, porównanie „Kodu rozmowy” na głos,
   notatka po rozmowie.
6. Ustawienia (menu konta): ekran startowy, układ menu (z boku / pasek u dołu), przypięte pozycje, gęstość list,
   kolumny listy Pracownicy, dźwięki, godziny ciszy.
7. Gdzie zgłaszać uwagi (niżej).

Pracownicy – 5 minut na miejscu: założenie konta na telefonie, otwarcie „Moja karta” i próbne zeskanowanie kodu (klucz dostępu / odcisk palca),
dodanie aplikacji do ekranu głównego, gdzie są wiadomości i dokumenty do podpisu, zgoda na powiadomienia
(bez niej nie zadzwoni telefon przy rozmowie od kadr, gdy aplikacja jest zamknięta).

## Tydzień 1–3 – przebieg

| Tydzień | Co robimy | Na co patrzymy |
|---|---|---|
| 1 | konta pracowników i karty w aplikacji, pierwsze dokumenty | ile kont założonych, ile kart w aplikacji zeskanowanych, pytania na miejscu |
| 2 | codzienna praca: dokumenty, wiadomości, komunikat do całego wydziału | czy kadry wracają do arkusza; czas odpowiedzi na wiadomości |
| 3 | praca bez wsparcia na miejscu; podsumowanie z każdą rolą (15 min) | lista uwag, decyzja o dalszym wdrożeniu |

Codziennie (administrator, 5 minut): „Stan systemu” – kopie, dysk, poczta, **Błędy aplikacji**.
Każdy nowy błąd: sprawdzić, poprawić, oznaczyć jako rozwiązany.

## Mierniki (po 3 tygodniach)

| Miernik | Cel |
|---|---|
| Pracownicy pilotu z kartą w aplikacji zeskanowaną choć raz | ≥ 60% |
| Pracownicy z założonym kontem | ≥ 60% |
| Komunikat: przeczytało (bez przypomnienia / z przypomnieniem) | ≥ 50% / ≥ 80% |
| Dokumenty z szablonów zamiast ręcznie | wszystkie, dla których jest szablon |
| Braki danych w wydziale („Wymaga uwagi”) | mniej niż na starcie |
| Błędy aplikacji niewyjaśnione dłużej niż 2 dni | 0 |
| Przerwy w działaniu (monitoring) | 0 poza zapowiedzianymi pracami |
| Wiadomości od pracowników z odpowiedzią tego samego dnia roboczego | ≥ 80% |
| Rozmowy głosowe odebrane (z wykonanych przez personel) | ≥ 60%; nieudane połączenia techniczne – 0 |

Liczby bierzemy z ekranu **„Pilot”** (administrator; wybór agencji i wydziału) – zbiera wszystkie mierniki w jednym
miejscu. Bez niego – z poszczególnych ekranów (filtr wydziału i agencji pilotu):

- karty – Skaner kart: odczyty kodu z telefonu (w „Pilot” – „Karta w aplikacji użyta”),
- konta – Konta pracowników: liczniki „Aktywne / Czekają” przy przełączniku i w nagłówku,
- komunikaty – „Przeczytało x z y” przy komunikacie, braki – „Wymaga uwagi” na liście, błędy i przerwy – Stan systemu.

## Zbieranie uwag

- Personel: wiadomość do administratora albo krótka lista na koniec każdego tygodnia – co przeszkadza, czego brakuje.
- Pracownicy: przez Wiadomości w aplikacji („Masz pytanie do kadr?”).
- Każda uwaga z datą i ekranem (na telefonie czy komputerze) – trafia do listy zmian po pilocie.

## Kiedy przerwać pilot

- Utrata danych albo kopia zapasowa nie działa przez 2 dni z rzędu.
- Ten sam błąd blokuje pracę (np. karta w aplikacji, skaner, dokumenty) dłużej niż 1 dzień roboczy.
- Agencja albo pracownicy zgłaszają problem z ochroną danych.

Wtedy: komunikat techniczny w aplikacji (przerwa techniczna), praca wraca do dotychczasowego trybu,
dane zostają w systemie, decyzja o wznowieniu po usunięciu przyczyny.

## Po pilocie

1. Podsumowanie mierników i uwag (1 strona).
2. Lista poprawek: obowiązkowe przed kolejnymi agencjami / później.
3. Decyzja: kolejne wydziały tej agencji, potem kolejne agencje – z tym samym planem przygotowania.
