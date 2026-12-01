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
import { useIsPhone } from "../lib/device";

type Part = {
  sel: string;
  title: string;
  text: string;
  only?: "phone" | "desktop";
  has?: string; // z kilku pasujących – ten z tym tekstem
  prep?: "scan"; // przed krokiem: przykładowe sprawdzenie karty (pierwsza aktywna osoba)
  act?: Act[]; // przed krokiem: pokaz na żywo – kliknięcie, wpisanie (tylko rzeczy bez skutków w danych)
};
type Act = {
  click?: string;
  has?: string;
  type?: string;
  from?: string;
  clear?: string;
};
type Step = {
  act?: Act[];
  to?: string;
  sel?: string;
  has?: string;
  prep?: "scan";
  title: string;
  text: string;
};

// każda strona: opis przy pozycji menu, potem jej części na samej stronie (brak części na ekranie = krok pominięty)
const ABOUT: Record<string, { title: string; text: string; parts?: Part[] }> = {
  "/": {
    title: "Dziś",
    text: "Strona startowa: wszystko, co dziś wymaga działania. Sprawa znika z listy, gdy ją załatwisz.",
    parts: [
      {
        sel: ".ui-today-bar",
        act: [
          {
            click: ".ui-today-bar label, .ui-today-bar button",
            has: "Zadania",
          },
        ],
        title: "Rodzaje spraw",
        text: "Odpowiedz, Zadania, Odnów, Uzupełnij dane – kliknięcie zostawia tylko jeden rodzaj. Właśnie wybraliśmy Zadania. Liczby mówią, ile czeka.",
        only: "desktop",
      },
      {
        has: "Po osobach",
        sel: ".ui-today-bar .mantine-SegmentedControl-root",
        act: [
          {
            click: ".ui-today-bar label, .ui-today-bar button",
            has: "Po osobach",
          },
        ],
        title: "Po sprawach albo po osobach",
        text: "Przełączyliśmy na „Po osobach”: wszystkie sprawy jednego pracownika są teraz razem. „Po sprawach” grupuje według rodzaju.",
        only: "desktop",
      },
      {
        sel: ".ui-cases",
        act: [
          {
            click: ".ui-today-bar label, .ui-today-bar button",
            has: "Po sprawach",
          },
          {
            click: ".ui-today-bar label, .ui-today-bar button",
            has: "Wszystko",
          },
        ],
        title: "Lista spraw",
        text: "Każdy wiersz to jedna sprawa z terminem. Przycisk po prawej od razu ją załatwia: odpowiedz, odhacz, wpisz nowe badanie.",
        only: "desktop",
      },
      {
        sel: ".ui-home-extras",
        title: "Najbliższe dni",
        text: "Pierwsze dni pracy, końce umów i inne terminy z najbliższych dwóch tygodni.",
        only: "desktop",
      },
      {
        sel: '.ui-home-search, input[placeholder^="Szukaj: nazwisko"]',
        title: "Szybkie szukanie",
        text: "Wpisz nazwisko albo numer karty – od razu przejdziesz do karty pracownika.",
      },
      {
        sel: ".ui-section",
        title: "Do zrobienia",
        text: "Sprawy, które czekają: brakujące zdjęcia, kończące się badania, zadania. Dotknij wiersza, żeby załatwić.",
        only: "phone",
      },
    ],
  },
  "/pracownicy": {
    title: "Pracownicy",
    text: "Kartoteka osób, które widzisz – z danymi, badaniami, szkoleniami i dokumentami.",
    parts: [
      {
        sel: ".ui-page-title",
        title: "Dodawanie osób",
        text: "Po prawej: dodaj jedną osobę albo zaimportuj wiele z arkusza.",
        only: "desktop",
      },
      {
        sel: ".ui-emp-search-row",
        act: [
          { type: ".ui-emp-search-row input", from: ".ui-emp-table tbody tr" },
        ],
        title: "Szukaj i przełączaj",
        text: "Wpisaliśmy początek nazwiska – lista zawęża się od razu. Działa też imię i numer karty. Obok: Aktywni, Archiwum (osoby po odejściu) albo wszyscy.",
        only: "desktop",
      },
      {
        sel: ".ui-filterbar",
        act: [{ clear: ".ui-emp-search-row input" }],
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
        sel: ".ui-head-action:last-child",
        title: "Dodaj osobę",
        text: "Plus u góry dodaje nową osobę.",
        only: "phone",
      },
      {
        sel: 'input[placeholder^="Nazwisko"]',
        act: [
          { type: 'input[placeholder^="Nazwisko"]', from: ".ui-row-title" },
        ],
        title: "Szukaj",
        text: "Po nazwisku, imieniu lub numerze karty.",
        only: "phone",
      },
      {
        sel: ".ui-chips",
        act: [{ clear: 'input[placeholder^="Nazwisko"]' }],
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
        sel: ".ui-inbox-tools",
        title: "Stan rozmów",
        text: "Nowe czekają na odpowiedź, W toku – trwają, Zakończone i Archiwum – załatwione.",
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
        sel: ".ui-months-wrap, .ui-chart-wrap",
        title: "Miesiąc po miesiącu",
        text: "Przyjęcia i odejścia w każdym miesiącu – kliknij miesiąc, żeby zobaczyć osoby.",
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
        sel: ".ui-emp-table",
        title: "Zestawienie",
        text: "Wybierz agencję i miesiąc; listę pobierzesz do arkusza.",
      },
    ],
  },
  "/moje-konto": {
    title: "Moje konto",
    text: "Twoja karta, dane i najważniejsze sprawy w jednym miejscu.",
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
    title: "Napisz do kadr",
    text: "Napisz w swoim języku – kadry dostaną tłumaczenie, a Ty odpowiedź po swojemu.",
  },
  "/moje-konto/klucze": {
    title: "Logowanie i powiadomienia",
    text: "Klucze dostępu na Twoich urządzeniach, powiadomienia i język aplikacji.",
  },
};

// kroki każdej roli (zatwierdzona makieta) – z tego tylko pozycje, które są w menu
const ORDER: Record<string, string[]> = {
  admin: [
    "/",
    "/pracownicy",
    "/skaner",
    "/wiadomosci",
    "/zadania",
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
    "/raporty",
  ],
  manager: ["/", "/pracownicy", "/skaner", "/zadania", "/raporty"],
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

// sterowanie z menu konta („Oprowadzenie po aplikacji”)
let openFlag = false;
const subs = new Set<() => void>();
// numer kroku poza komponentem – przejście na inną stronę nie zaczyna od nowa
let stepNow = 0;
let autoStarted = false; // tylko raz na wizytę, nie przy każdym przejściu na inną stronę
export function startTour() {
  openFlag = true;
  stepNow = 0;
  subs.forEach((f) => f());
}
const close = () => {
  openFlag = false;
  subs.forEach((f) => f());
};
const useOpen = () =>
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => openFlag,
  );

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

export function Tour({ role, paths }: { role: string; paths: string[] }) {
  const { me, setMe } = useAuth();
  const t = useT();
  const phone = useIsPhone();
  const open = useOpen();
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
  const steps: Step[] = [
    {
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
        ...(a.parts ?? [])
          .filter((x) => !x.only || (x.only === "phone") === phone)
          .map((x) => ({
            to: p,
            sel: x.sel,
            has: x.has,
            prep: x.prep,
            act: x.act,
            title: t(x.title),
            text: t(x.text),
          })),
      ];
    }),
    {
      title: t("To wszystko"),
      text: t(
        "Oprowadzenie możesz włączyć ponownie w menu konta: „Oprowadzenie po aplikacji”.",
      ),
    },
  ];
  const step = steps[Math.min(i, steps.length - 1)];

  const finish = useCallback(() => {
    close();
    if (me?.tour_pending) {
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
    const find = () => {
      el = target(step, phone);
      if (el) {
        if (step.sel) {
          el.style.scrollMarginTop = "72px";
          el.style.scrollMarginBottom = phone ? "320px" : "24px";
          el.scrollIntoView({
            block:
              phone || el.offsetHeight > window.innerHeight * 0.6
                ? "start"
                : "nearest",
          });
          // telefon: część strony, która po przewinięciu i tak zostaje pod arkuszem – krok pomijamy
          if (
            phone &&
            el.getBoundingClientRect().top > window.innerHeight - 380
          ) {
            setI((x) => Math.max(0, Math.min(x + dir, steps.length - 1)));
            return;
          }
        } else el.scrollIntoView({ block: "nearest" });
        upd();
      } else if (step.sel && tries++ < 25 && !pageReady())
        timer = window.setTimeout(find, 100);
      else if (step.sel)
        setI((x) => Math.max(0, Math.min(x + dir, steps.length - 1)));
      else setRect(null);
    };
    setRect(null);
    if (step.act?.length) {
      // pokaz na żywo, po kolei; potem szukamy podświetlanej części
      const main = document.querySelector(".mantine-AppShell-main") ?? document;
      const pick = (sel: string, has?: string) =>
        [...main.querySelectorAll<HTMLElement>(sel)].find(
          (x) =>
            x.getClientRects().length &&
            (!has || (x.textContent ?? "").includes(has)),
        );
      const setVal = (el: HTMLInputElement | undefined, v: string) => {
        if (!el) return;
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )?.set?.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      };
      let wait = 0;
      const run = (k: number) => {
        const a = step.act![k];
        if (!a) return void (timer = window.setTimeout(find, 600));
        if (!pick(a.click ?? a.type ?? a.clear ?? "body") && wait++ < 25)
          return void (timer = window.setTimeout(() => run(k), 100));
        if (a.click) pick(a.click, a.has)?.click();
        if (a.clear) setVal(pick(a.clear) as HTMLInputElement, "");
        if (a.type) {
          const src = a.from ? pick(a.from) : undefined;
          const word = (src?.innerText ?? "").match(
            /[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż]{3,}/,
          )?.[0];
          if (word) setVal(pick(a.type) as HTMLInputElement, word.slice(0, 4));
        }
        timer = window.setTimeout(() => run(k + 1), 350);
      };
      run(0);
    } else if (step.prep === "scan") {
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
        .finally(() => (timer = window.setTimeout(find, 700)));
    } else find();
    window.addEventListener("resize", upd);
    window.addEventListener("scroll", upd, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", upd);
      window.removeEventListener("scroll", upd, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, i, phone]);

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
  const hole = rect && {
    left: Math.max(rect.left - 4, 2),
    top: Math.max(rect.top - 4, 2),
    width: Math.min(rect.width + 8, vw - 4),
    height: Math.min(rect.bottom + 4, vh - 2) - Math.max(rect.top - 4, 2),
  };
  return (
    <Portal>
      <div className="ui-tour" data-phone={phone || undefined}>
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
            {phone && <div className="ui-tour-grip" aria-hidden />}
            <Text size="xs" c="dimmed">
              {phone
                ? counter
                : `${t("Oprowadzenie")} · ${counter.toLowerCase()}`}
            </Text>
            <Text component="h2" id="ui-tour-title" fw={600} size="lg" m={0}>
              {i === 0 && first ? `${step.title}, ${first}` : step.title}
            </Text>
            <Text size="md">{step.text}</Text>
            <div className="ui-tour-bar" aria-hidden>
              <span style={{ width: `${((i + 1) / steps.length) * 100}%` }} />
            </div>
            <Group gap="xs" wrap="nowrap" className="ui-tour-actions">
              {!phone && !last && (
                <UnstyledButton className="ui-tour-skip" onClick={finish}>
                  {t("Pomiń oprowadzenie")}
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
            {phone && !last && (
              <UnstyledButton className="ui-tour-skip" onClick={finish}>
                {t("Pomiń oprowadzenie")}
              </UnstyledButton>
            )}
          </section>
        )}
      </div>
    </Portal>
  );
}
