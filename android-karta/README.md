# APT Karta — Prototyp Android (.apk) z NFC HCE, QR i żyroskopem

Samodzielny prototyp funkcjonalny aplikacji Android dla karty pracownika **APT** (układ **Portret + Arkusz**, rotujący kod `APT2`, emulacja karty NFC HCE, natywny żyroskop 3D, praca offline i zabezpieczenia bramkowe).

Do podglądu wizualnego wszystkich stanów i animacji w przeglądarce służy dołączony plik `makieta-portret-telefon.html`.

---

## 1. Zaimplementowane funkcje

### Ekran główny (układ „Portret + Arkusz”)
- **Stałe, zablokowane wysokości sekcji** (`src/app.css`) — zmiana stanu NFC, sieci, zdjęcia, statusu karty czy motywu nie przesuwa żadnej krawędzi.
- **Górna strefa portretowa:**
  - pełnoekranowe zdjęcie pracownika lub inicjały,
  - **natywny żyroskop 3D** (`AptMotionPlugin.java` + `src/motionBridge.ts`) z automatyczną kalibracją kąta trzymania telefonu i holograficznym odblaskiem świetlnym,
  - piguła stanu sieci (`Online` vs wyraźne bursztynowe `Brak internetu`),
  - piguła ważności karty w **3 stanach**: `Karta ważna` (zielona), `Karta zablokowana` (bursztynowa — urlop/wstrzymanie), `Karta nieważna` (czerwona — zakończenie zatrudnienia).
- **Strefa NFC:**
  - ikona `IconNfc` ze świetlistą obwódką (`Orbit`) i przelotem światła,
  - jednoznaczne komunikaty dla każdego stanu (gotowość, wyłączone NFC z przyciskiem `Włącz`, wstrzymanie, brak modułu, karta zablokowana/nieważna).
- **Strefa QR:**
  - rotujący co 60 s kod `APT2.<numer>.<base32(HMAC-SHA256)>` (`src/cardCrypto.ts`, zgodny z `APT/backend/app/vcard.py`),
  - bezramkowy pierścień kołowy odliczania sekund (zmienia kolor na bursztynowy przy `≤ 10 s`),
  - powiększenie QR na cały ekran z **Wake Lockiem** i natywnym podbiciem jasności ekranu do **100%** (`setMaxBrightness`),
  - dolny pasek **Opcji A**: `Czas zsynchronizowany` + tykający zegar `HH:MM:SS` (w trybie offline przechodzi na bursztynowy `Brak internetu — karta i NFC działają`).
- **Ekran sukcesu skanowania:**
  - pełnoekranowe potwierdzenie (`Karta zeskanowana poprawnie`) z animowanym ptaszkiem, rozchodzącymi się falami, rozbłyskiem cząsteczek, znacznikiem kanału (`Odczyt przez NFC` / `Odczyt kodu QR`), godziną i mini wizytówką pracownika,
  - natywna wibracja Androida (`VIBRATE`) i dwutonowy sygnał dźwiękowy.

### Natywne funkcje Androida (`android/app/src/main/java/pl/apt/karta/proto/`)
- `AptCardHceService.java` + `res/xml/apduservice.xml`:
  - Emulacja **NFC Forum Type-4 Tag (NDEF)** (`AID D2760000850101`) zwracającego rekord tekstowy z bieżącym kodem `APT2...`.
  - Dedykowany **AID APT** (`F04150543243415244`) obsługujący `SELECT`, `GET DATA (80 CA 00 00 00)` i `READ BINARY`.
  - `android:requireDeviceUnlock="true"` — NFC odpowiada wyłącznie przy odblokowanym telefonie.
- `AptNfcPlugin.java`:
  - Synchronizacja aktywnego kodu `APT2` do `SharedPreferences` (`AptNfcStore.java`),
  - Wykrywanie prawdziwego stanu internetu przez `ConnectivityManager` + `NetworkCallback` (`NET_CAPABILITY_INTERNET` + `NET_CAPABILITY_VALIDATED`, `ACCESS_NETWORK_STATE`),
  - Wbudowany tryb **czytnika NFC** (`enableReaderMode`) do testów między dwoma telefonami,
  - Natywne sterowanie jasnością ekranu (`setMaxBrightness`) i wibracją (`vibrateSuccess`),
  - Otwieranie ustawień NFC (`openNfcSettings`).
- `AptMotionPlugin.java`:
  - Odczyt z czujnika `TYPE_GAME_ROTATION_VECTOR` (fallback `TYPE_ROTATION_VECTOR` / `TYPE_ACCELEROMETER`), automatycznie usypiany w `onPause`.
- `AptQuickTileService.java`:
  - Kafelek **APT Karta** w szybkich ustawieniach Androida (`TileService`, obsługa `PendingIntent` dla Androida 14/15+).
- `MainActivity.java`:
  - Wymuszona orientacja pionowa (`SCREEN_ORIENTATION_PORTRAIT`),
  - `FLAG_SECURE` (blokada zrzutów ekranu i nagrywania) oraz `FLAG_KEEP_SCREEN_ON` (ekran nie gaśnie przed bramką).

### Panel prototypu i testów (`src/PrototypeDrawer.tsx`)
Dostępny pod ikoną koła zębatego (prawy górny róg):
- **NFC / HCE:** przełącznik nadawania HCE, przełącznik stanu karty (`Ważna / Zablokowana / Nieważna`), wymuszenie trybu `Offline`, przyciski symulacji skanu NFC/QR, log ostatniego APDU oraz **Czytnik NFC** z weryfikacją podpisu `HMAC-SHA256`.
- **Dane karty:** edycja pól pracownika, wybór zdjęcia z urządzenia, zmiana/losowanie klucza Base64, tryb stałego kodu testowego.
- **Serwer APT:** import karty z `aptid.pl` przez JSON z `localStorage` (`apt-card-key`, `apt-card-key-who`).

---

## 2. Wymagania i budowanie `.apk`

Wymagane na Macu: **Node.js 18+**, **JDK 17** oraz **Android SDK (API 35)**.

```bash
npm install
npm run android:apk
```

Gotowy plik APK powstaje w:
`android/app/build/outputs/apk/debug/app-debug.apk`

### Instalacja i uruchomienie na podłączonym telefonie (`adb`)
```bash
npm run adb:devices
npm run android:install
```

*(Skrypty w `package.json` zakładają ścieżki Homebrew: `JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home` oraz `ANDROID_HOME=/opt/homebrew/share/android-commandlinetools`.)*

---

## 3. Wskazówki do integracji z głównym repozytorium `APT`
1. **UI i style:** przenieść logikę z `src/App.tsx` i `src/app.css` do `APT/frontend/src/pages/MyCardPage.tsx` (zachowując pobieranie danych z `/api/me/employee`, `/api/me/card-key` i `/api/me/photo`).
2. **Reakcja telefonu na poprawne skanowanie kodu QR:**
   - W `APT/backend/app/routers/employees.py` (`get_by_card_code`) po poprawnej weryfikacji kodu `APT2` zapisać zdarzenie skanowania dla pracownika i wypchnąć powiadomienie przez `/api/live` (SSE) lub lekki endpoint dla `/moje-konto/karta`, aby otwarta aplikacja wywołała ekran sukcesu `Odczyt kodu QR`.
3. **Warstwa natywna:** włączyć Capacitor Android do `APT/frontend` z klasami z `android/app/src/main/java/pl/apt/karta/proto/`, wpisami w `AndroidManifest.xml` i `res/xml/apduservice.xml`.

## Połączenie z APT iD (test NFC)

1. Pracownik loguje się w APT iD w Chrome na Androidzie i otwiera „Moja karta”.
2. Dotyka „Połącz z aplikacją NFC” – link `aptkarta://pair?d=…` przekazuje aplikacji klucz karty, dane i zdjęcie.
3. Aplikacja liczy kod `APT2.<numer>.<hmac>` sama (także w tle i bez internetu) i nadaje go przez NFC (Type-4 / NDEF).
4. Drugi telefon z Androidem: Chrome → „Skaner kart” → „Czytaj NFC” i przyłożenie telefonów plecami.

Budowanie: `npm install && npx vite build && npx cap sync android && cd android && ./gradlew assembleDebug`
(potrzebny Android SDK w `android/local.properties`: `sdk.dir=…`).

Podpis: `android/app/apt-test.keystore` (hasło `android`, alias `androiddebugkey`) – stały **klucz testowy**, publiczny
w repozytorium. Każda kolejna .apk z tym kluczem instaluje się na poprzednią wersję (dane i sparowana karta zostają).
Do Google Play potrzebny będzie osobny klucz, trzymany poza repozytorium.

## Aktualizacje (bez sklepu)

1. Zbuduj nową .apk z wyższym `versionCode` w `android/app/build.gradle` (podpis tym samym kluczem testowym).
2. Najprościej: skopiuj ją do `backend/release/apt-karta.apk` i wyślij na `main` – trafi na serwer przy zwykłej
   aktualizacji (`update.sh`), a serwer udostępni nowszą z wersji: z repozytorium albo wgraną ręcznie.
   Zapasowo administrator wgrywa ją w APT iD: „Stan systemu” → „Aplikacja APT Karta (Android)” → „Wgraj nową .apk”
   (serwer sam odczyta wersję; plik leży w katalogu danych, `data/apk`).
3. Aplikacja na telefonie sprawdza wersję przy starcie, po powrocie na ekran i co 6 godzin; pokazuje „Dostępna aktualizacja”
   → „Zaktualizuj” → systemowe okno instalacji (za pierwszym razem zgoda na instalowanie aplikacji).

Wersje na serwerze: „Stan systemu” → „Aplikacja APT Karta (Android)” → „Wersje”. Telefony dostają najnowszą;
wersja oznaczona jako stabilna zostaje na stałe, pozostałe starsze serwer usuwa tydzień po pojawieniu się nowszej.
Numer wersji widać w aplikacji w tytule panelu ustawień (ikona koła zębatego).
