import { useEffect, useRef, useState, type ReactNode } from "react";
import { Box, Paper, Stack } from "@mantine/core";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";

/**
 * Układ „skrzynka” (komputer): nagłówek strony z jedną akcją główną, pod nim ramka z listą po lewej,
 * szczegółami w środku i opcjonalną kolumną kontekstu po prawej (tylko na szerokim ekranie ≥ 1600 px).
 * Na telefonie jedno okno naraz (steruje tym rodzic).
 */
export function MasterDetail({
  mobile,
  single,
  showList,
  showRight,
  list,
  detail,
  plainDetail,
  head,
  aside,
}: {
  mobile: boolean;
  /** wąski obszar na komputerze: widać listę albo szczegóły, na całą szerokość ramki */
  single?: boolean;
  showList: boolean;
  showRight: boolean;
  list: ReactNode;
  detail: ReactNode;
  plainDetail?: boolean;
  /** nagłówek strony nad ramką (tytuł i akcja główna) */
  head?: ReactNode;
  /** kolumna kontekstu po prawej – widoczna od 1600 px */
  aside?: ReactNode;
}) {
  // telefon: widać jedną część naraz – naturalna wysokość, przewija się tylko strona (bez drugiego paska przewijania w środku)
  if (mobile)
    return (
      <Box className="ui-md-mobile">
        {showList ? <Stack gap={0}>{list}</Stack> : showRight ? <Box>{detail}</Box> : null}
      </Box>
    );
  return (
    <div className="ui-inbox-page">
      {head}
      <Paper withBorder radius="md" className="ui-inbox" data-head={head ? true : undefined} data-single={single || undefined}>
        {showList && (
          <Stack gap={0} className="ui-inbox-list">
            {list}
          </Stack>
        )}
        {showRight && (
          <Box style={{ flex: 1, minWidth: 0, minHeight: 0, ...(plainDetail ? {} : { display: "flex", flexDirection: "column" }) }}>{detail}</Box>
        )}
        {aside && <InboxAside>{aside}</InboxAside>}
      </Paper>
    </div>
  );
}

/** Wąski obszar treści na komputerze (< 880 px – ten sam próg co Checklisty): lista albo szczegóły, nie obie ściśnięte.
 *  Ref na element otaczający MasterDetail; na telefonie nie mierzy (tam rządzi `mobile`). */
export function useNarrowArea(mobile: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || mobile) return;
    const ro = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < 880));
    ro.observe(el);
    return () => ro.disconnect();
  }, [mobile]);
  return [ref, narrow && !mobile] as const;
}

const ASIDE_KEY = "apt-aside-closed";

/** Kolumna kontekstu z uchwytem na lewej krawędzi: klik chowa / pokazuje; wybór zapamiętany na tym urządzeniu. */
function InboxAside({ children }: { children: ReactNode }) {
  const [closed, setClosed] = useState(() => {
    try {
      return localStorage.getItem(ASIDE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggle = () =>
    setClosed((c) => {
      try {
        localStorage.setItem(ASIDE_KEY, c ? "0" : "1");
      } catch {
        /* bez pamięci – działa do końca wizyty */
      }
      return !c;
    });
  const label = closed ? "Pokaż pasek pracownika" : "Schowaj pasek pracownika";
  const Icon = closed ? IconChevronLeft : IconChevronRight;
  return (
    <div className="ui-inbox-side" data-closed={closed || undefined}>
      <button type="button" className="ui-inbox-grip" onClick={toggle} aria-expanded={!closed} aria-controls="ui-inbox-aside" aria-label={label} title={label}>
        <Icon size={14} stroke={2} aria-hidden />
      </button>
      <aside id="ui-inbox-aside" className="ui-inbox-aside">
        {children}
      </aside>
    </div>
  );
}
