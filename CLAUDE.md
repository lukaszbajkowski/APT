# APT iD – wskazówki dla agenta

## Przegląd interfejsu (skill `web-design-guidelines`)

Zasady Vercela są pisane pod interfejs angielski. W APT obowiązują wyjątki – te reguły pomijaj albo stosuj w polskiej wersji:

- **Wielkie litery**: zdania, nie Title Case („Dodaj pracownika”, nie „Dodaj Pracownika”).
- **Cudzysłowy**: polskie „…” (otwierający dolny), nie “…”.
- **Teksty**: przez `t()` / `T()` – tłumaczenia są o 30–40% dłuższe, więc etykiet nie ucinamy, tylko zawijamy.
- **Daty i liczby**: helpery z `frontend/src/api.ts` (`formatDate`, `formatDateTime`) zamiast surowych `toLocaleString`.
- **Spójność ponad nowość**: najpierw gotowe bloki z `frontend/src/components/Mobile.tsx` i istniejące klasy `.ui-*`.
- **Zawsze zaakceptowane elementy** (zasada właściciela): gdy w aplikacji jest już sprawdzony wzór tej samej rzeczy (wiersz
  listy, pole zaznaczenia, wybór, grupa, panel, arkusz, pasek zapisu…), użyj dokładnie jego – tych samych klas i znaczników
  (np. wiersz zadania = `.ui-cl-row` / `.ui-cl-pick` / `.ui-cl-cb` / `.ui-cl-chip` z Checklist; lista do zaznaczania na
  komputerze = wpis „Lista do zaznaczania” we Wzorniku – te same klasy, zaznaczony kwadrat `.ui-cl-cb[data-on]`, na telefonie
  `.ui-check` z „Zaznacz kilka osób”; wzór dobieraj po rodzaju rzeczy, nie po tym, co stoi obok), bez własnych odmian
  i nowych klas wyglądu. Nowy element tylko wtedy, gdy wzoru nie ma – i wtedy najpierw makieta. Po zrobieniu zmierz
  i porównaj z wzorem (położenie, wysokość, odstępy).

Pozostałe reguły (dostępność, fokus, formularze, animacje i `prefers-reduced-motion`, stany hover, motyw ciemny) stosuj w całości.

## Skill ui-ux-pro-max

Przy każdej zmianie wyglądu lub zachowania interfejsu korzystaj ze skilla `ui-ux-pro-max` (`.claude/skills/ui-ux-pro-max`) –
bez czekania na komendę `/ui-ux-pro-max`. Jego wyniki to rekomendacje: reguły z tego pliku (skala, kolory, polski) mają pierwszeństwo.

## Fundamenty wyglądu (etap 1 przeprojektowania na komputer)

- Krój **Golos Text** (`@fontsource/golos-text`, z naszego serwera); numery kart i PESEL – krój o stałej szerokości.
- Tekst: 6 stopni – tytuł 26/32, sekcja 18/24, wyróżnienie 15/22 · 600, treść 15/22, tabela 14/20, opis 13/18
  (Mantine: xl / lg / md / sm / xs; nagłówki h1–h2 tytuł, h3–h4 sekcja). Nie dodawaj nowych rozmiarów.
  Jedyny wyjątek: pola tekstowe na telefonie mogą mieć 16 px (iOS powiększa stronę przy wpisywaniu w mniejsze pole).
- Odstępy co 4 px: 4 · 8 · 12 · 16 · 24 · 32 · 48 (zmienne `--s-1`…`--s-7`).
- Szerokość: listy i tabele do 1760 px, tekst do czytania ≤ 72 znaki; margines strony 32 px, ≥ 1600 px – 48.
- Powierzchnie: sekcje na tle (nagłówek + odstęp), ramka tylko wokół listy / tabeli / „rzeczy”; bez kart w kartach.
- Kolory: orzech = główna akcja i wybór, bursztyn = wymaga działania, czerwień = błąd / usuwanie,
  szałwia = potwierdzenie po akcji; reszta szarym lub zwykłym tekstem. Paleta bez zmian.
- Akcje: jedna pełna akcja główna na widok, reszta obramowana / tekstowa, rzadkie i niebezpieczne w „⋯”.
- Nagłówek strony: zawsze `PageTitle` z `components/Mobile.tsx` (wzór: lista Pracownicy) – tytuł i licznik
  po lewej, akcje po prawej w tej samej linii, opis pod spodem (≤ 72 znaki szerokości). Bez własnych układów nagłówka.
  Zaakceptowany wyjątek (decyzja właściciela): nagłówek karty pracownika (zdjęcie, nazwisko, opis) zostaje jak jest.
  Licznik obok tytułu: każdy fragment po „·” od wielkiej litery („Wersja 0.1.0 · Migracja 0047”), ta sama treść co na telefonie.
  Zawinięty nagłówek na całą szerokość: gdy akcje zejdą pod tytuł (wąskie okno), przyciski z napisem i pole szukania
  dzielą wiersz po równo, „⋯” zostaje kwadratowy; przełącznik pod tytułem (klasa `.ui-under-title` na wierszu) i przełącznik
  na kartce (`WrapRow` / `.ui-paper-headrow`) – na całą szerokość, części po równo. Zawinięcie wykrywa `useWrapFlag`
  (`data-wrapped`), bez progów szerokości. Wyjątek: Checklisty i edycja szablonu przechodzą razem, przy jednym progu
  (obszar ≤ 769 px – chwila, w której akcje schodzą pod tytuł w edycji szablonu, najwcześniej z tych dwóch ekranów;
  `@container cl` / `tpe` w `app.css`).
  Nazwa i licznik: gdy razem nie mieszczą się w linii, licznik schodzi pod nazwę (nazwa nie łamie się obok licznika).
  Rozciągnięte przyciski nigdy nie ucinają napisu – zawijają się do nowej linii, „⋯” trzyma się końca.
  Pary „etykieta – wartość” (np. Język polski) zostają w jednej linii, dopóki się mieszczą; pod siebie dopiero przy bardzo
  wąskim miejscu.
- Menu boczne „Automatycznie” zwija się do ikon poniżej 1440 px okna. Próg układu ekranu liczony od szerokości obszaru
  (container query, `useElementSize`) nie może przekraczać ~1120 px obszaru (1440 − menu 256 − marginesy 64) – inaczej
  zwinięcie menu poszerza treść i ekran przeskakuje szeroki → wąski → szeroki → wąski. Sprawdzenie: przesuwanie
  szerokości okna przy menu „Automatycznie”.
- Interfejs wybiera **rodzaj urządzenia**, nie szerokość okna (`lib/device.ts`): telefon (dotyk, krótszy bok < 600 px)
  dostaje interfejs telefonu także w poziomie; tablet i komputer – komputerowy (wąskie okno komputera = ten sam
  interfejs, węższy). W komponentach `useIsPhone()`, w CSS `:where(:root[data-device="phone"])`, klasy
  `.ui-phone-only` / `.ui-desktop-only`. Nie używaj `max-width: 48em` ani `visibleFrom` / `hiddenFrom` do wyboru układu.
  Podgląd na komputerze: `?urzadzenie=telefon` (powrót: `?urzadzenie=auto`).
- Gesty na telefonie (styl iOS, opis i przykłady we Wzorniku): szybki ruch = prędkość ≥ 0,5 px/ms w chwili puszczenia
  (próbki z ostatnich 100 ms, `e.timeStamp`), nie przebyta droga. Arkusze od dołu: `SheetHandle` (zamykanie ruchem w dół,
  także za treść przewiniętą do góry); arkusz zmieniający wysokość – `useSheetResize` (35 / 60 / 92%, powoli nigdy nie zamyka).
  Wiersze list na telefonie: `SwipeRow` (akcje po przesunięciu w lewo, menu po przytrzymaniu); akcje nieodwracalne nie pod
  gestem. Każdy gest ma drugą drogę bez gestu (przycisk, „⋯”, klawiatura). Nowe gesty sprawdzaj symulacją dotyku (CDP)
  na telefonie w pionie, w poziomie i dużym w poziomie.
- **Bez przewijania w przewijaniu**: na przewijanej stronie żadna sekcja, lista, tabela ani panel nie ma własnego
  przewijania w pionie (`max-height` + `overflow: auto`, `ScrollArea` z wysokością) – treść ma pełną wysokość i przewija się
  razem ze stroną; długą listę skraca się wyszukiwaniem, filtrem albo „Pokaż więcej”. Wyjątki: warstwy nad stroną
  (arkusz od dołu, okno, szuflada, menu, lista wyboru – przewija się ich treść), układy na całą wysokość okna, w których
  sama strona się nie przewija (Wiadomości, Komunikaty, lista + szczegóły w `MasterDetail`), oraz poziome przewijanie
  szerokiej tabeli.
- **Edytor listy** (lista w grupach z przeciąganiem + panel / arkusz wybranej pozycji – edycja szablonu, Słowniki,
  Checklisty): wymiary i zasady w `docs/wzorzec-edytor-listy.md`. Przy tworzeniu nowego takiego ekranu albo przeróbce
  istniejącego najpierw zapytaj właściciela, czy robimy go jak edycję szablonu; po zgodzie trzymaj się pliku co do piksela.
- **Szkielet razem z ekranem** (prośba właściciela): każda zaakceptowana zmiana układu ekranu, listy albo sekcji od razu
  zmienia też jej szkielet ładowania – ten sam kształt co gotowa treść (dla „Listy w grupach” `GroupedListSkeleton`
  z tymi samymi klasami), bez ogólnego `Loading` i bez stanu „pusto” / „brak” w trakcie ładowania. Sprawdzenie: zrzuty
  „ładowanie” z `ui-check` – treść po wczytaniu w tym samym miejscu.
- Paski telefonu (górny i dolny) półprzezroczyste z rozmyciem jak w iOS – zaakceptowany wyjątek od zasady „rozmycie tylko
  z wyraźną ramką” (decyzja właściciela, 12.2026); pełne tło zostaje dla „Zmniejsz przezroczystość” i bez obsługi rozmycia.
- „Moja karta” (`pages/MyCardPage.tsx`, klasy `.pv-*`, strona `public/karta.html`) – zaakceptowany wyjątek (decyzja właściciela,
  12.2026): wygląd, animacje i rozmiary tekstu 1:1 z prototypu „Portret + Arkusz”, tylko kolory z palety APT. Uwag skryptu stylu
  o rozmiarach w tych klasach nie poprawiaj.
- Żywa dokumentacja: ekran „Wzornik” (`/wzornik`).

## Samodzielna praca (prośba właściciela)

Gdy na końcu pracy zostaje oczywisty następny krok – poprawka znaleziona przy sprawdzaniu, brakujące sprawdzenie
(urządzenie, rola, przeciąganie, `ui-check`), dopasowanie do tego samego wzorca w innym miejscu – nie pytaj „poprawić?”,
tylko zrób go od razu, sprawdź i opisz w odpowiedzi. Pytaj tylko, gdy:
- trzeba wybrać między różnymi kierunkami wyglądu albo zachowania (wtedy najpierw makieta),
- zmiana dotyka danych, serwera produkcyjnego, wdrożenia, sekretów lub czegoś nieodwracalnego,
- powstaje nowy ekran typu „edytor listy” (pytanie z `docs/wzorzec-edytor-listy.md` zostaje).

## Sprawdzenie przed oddaniem (obowiązkowe przy każdej zmianie wyglądu lub zachowania)

Nie pisz „gotowe”, dopóki nie przejdziesz tej listy dla każdego zmienionego ekranu:

1. **Styl:** `cd frontend && node scripts/check-style.mjs origin/main` – rozmiary tekstu i odstępy ze skali,
   polskie cudzysłowy, kolory przez zmienne (bez `yellow.8` / `#…` na sztywno), teksty od wielkiej litery.
2. **Przegląd ekranu:** `APT_UI_PASSWORD=… node scripts/ui-check.mjs /ścieżka [/inna]` (tylko lokalne demo –
   klika przyciski i zmienia dane). Robi zrzuty dla każdej roli (admin, kierownik, agencja; ekrany pracownika `/moje-konto…` –
   `--users pracownik`, logowanie wirtualnym kluczem, konto pracownika w demo jest resetowane) × jasny/ciemny ×
   **każde urządzenie**: komputer 1440 i 800 px, telefon w pionie i w poziomie (także duży – szerszy niż 900 px), tablet w pionie i w poziomie –
   w trakcie ładowania (opóźnione API) i po nim, klika przyciski i zgłasza błędy JS, odpowiedzi API ≥ 400,
   czerwone powiadomienia i uwagi dostępności (axe-core, WCAG 2.2 AA: kontrast, nazwy, role, nagłówki).
   Okno lub arkusz z `aria-label` zamiast widocznego tytułu: `Drawer` / `Modal` z `components/AptDrawer.tsx`
   (Mantine gubi tę nazwę); nagłówki bez przeskoków – wygląd mniejszy przez `size`, nie przez niższy poziom.
3. **Obejrzyj zrzuty** – skrypt nie oceni wyglądu: ciemny motyw (kontrast bursztynu), wąskie okno (nic nie
   ucięte, brak przewijania w bok), szkielet w kształcie treści i bez przeskoku po załadowaniu (treść w tym
   samym miejscu), jedna pełna akcja główna, brak kart w kartach.
   **Zawsze na wszystkim** (prośba właściciela): każdą zmianę wyglądu lub zachowania sprawdzaj od razu na
   wszystkich urządzeniach z punktu 2 – także gdy prośba wymienia tylko jedno urządzenie i także gdy wydaje się,
   że zmiana dotyczy tylko jednego układu (np. „to tylko komputer”) – nie zawężaj listy własnym przypuszczeniem,
   sprawdź i napisz wynik dla każdego urządzenia. Interakcje dotykowe
   (przytrzymanie, przeciąganie, arkusze od dołu) sprawdzaj na telefonie i tablecie.
   **Funkcje serwera – jedno urządzenie** (prośba właściciela): sprawdzanie działania po stronie serwera (wysyłka
   e-maili, linki, uprawnienia, zapisy) rób raz, na jednym urządzeniu – wynik nie zależy od ekranu. Wszystkie urządzenia
   tylko wtedy, gdy zmienia się to, co widać albo jak się tego używa.
   **Oba motywy tylko przy kolorach**: jasny i ciemny sprawdzaj, gdy zmiana dotyka tego, co zależy od motywu
   (kolory, tła, obramowania, cienie, kontrast, nowe elementy na ekranie). Zmiany niezależne od kolorystyki
   (ruch, kąty, odstępy, układ, logika) – jeden motyw (`--schemes light`), wszystkie urządzenia.
4. **Globalnie:** zmiana na komputerze dotyczy wszystkich ról personelu, nie tylko kadr – sprawdź, co widzi
   każda rola i czy nie widzi akcji, do której serwer jej nie dopuści.
5. **Testy:** `pytest` (backend), `npx tsc --noEmit` i `npx vite build` (frontend). Przed każdym commitem (nie tylko
   przy zmianach backendu) to samo co CI: `cd backend && ruff check . && ruff format --check .` – CI odrzuca każdy push na
   main, gdy w backendzie jest choć jedna uwaga.

W odpowiedzi napisz, co sprawdzone, a czego nie (np. „telefon nieoglądany”). Nie wymieniaj jako „niesprawdzone” rzeczy,
których te zasady nie wymagają (np. ciemny motyw przy zmianie odstępów, układu czy logiki) i nie proponuj ich sprawdzenia –
po prostu je pomijaj. Tego samego nie proponuj w podpowiedziach ani proponowanych kolejnych poleceniach. Sprawdzenie,
które zasady wymagają, zrób sam od razu, zamiast wypisywać je jako „nieobejrzane” do zlecenia.

## Na później (zapisane na prośbę właściciela)

- **Lepszy silnik tłumaczeń** – model językowy z kontekstem („aplikacja kadrowa, to etykieta przycisku”) zamiast
  Google Translate dla stałych tekstów. Wymaga klucza API (właściciel wpisuje go sam w `.env`, nie prosić o niego)
  i dopisania dostawcy jako podmiotu przetwarzającego w informacji RODO. Dziś jakość poprawiają: słownik
  `backend/app/i18n_glossary.py` (uk, ru, en) i ekran administratora „Tłumaczenia” (`/tlumaczenia`).
- **Podgląd roli „Pracownik”** w „Symuluj uprawnienia” (prośba właściciela, 11.2026): admin wybiera osobę i widzi jej
  ekrany `/moje-konto` tylko do odczytu – bez podpisywania i wysyłania w jej imieniu.
- **Szyfrowanie rozmów głosowych** (zrobione 12.2026): kod rozmowy z odcisków kluczy DTLS obu stron (`securityCode` w
  `lib/call.ts`) – porównany na głos wykrywa podstawione klucze; TURN po TLS jako profil `rozmowy-tls` w `docker-compose.yml`
  (port 5349, certyfikat z Caddy, ustawienia w `.env.example`).
- **Karta w portfelu telefonu** (12.2026): „Dodaj do Portfela Google” – Google Wallet obsługuje kod zmieniany co chwilę
  (rotating barcode, TOTP), więc pasuje do „Moja karta”; potrzebne konto wydawcy Google Pay & Wallet i klucz konta usługi
  (właściciel wpisuje sam w `.env`), skaner musi przyjmować format TOTP, Google dopisać w informacji RODO. Apple Wallet –
  tylko kod stały (bez zmiany co minutę), płatne konto Apple Developer i certyfikat; najpierw decyzja, czy stały kod wystarczy.
- **Słownik dla kolejnych języków** (be, ka, hi…) – tylko z tłumaczeniem sprawdzonym przez osobę znającą język.
- Z listy „przed startem”: pilot na jednej agencji – plan i lista kontrolna w `docs/08-pilot.md`. Test obciążenia podglądu PDF zrobiony (11.2026,
  `backend/scripts/pdf_load.py`, jeden proces uvicorn): pdfium (po kolei) to tylko ~20 ms na stronę; czas zjadały znak
  wodny i PNG `optimize` – po poprawce 20 osób naraz: strona p50 0,6 s, dokument ≤ 1,8 s; 40 osób: p50 1,1 s,
  reszta aplikacji odpowiada < 1 s, bez błędów. Zbieranie błędów jest gotowe: „Stan systemu → Błędy aplikacji” (`app/errors.py`,
  `lib/errorReport.ts`) – bez danych osobowych (szablon trasy, wycięte cyfry, e-maile i parametry adresu).
