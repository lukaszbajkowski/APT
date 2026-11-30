import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ActionIcon, Box, Paper, Stack, Tooltip } from "@mantine/core";
import { IconLayoutSidebarRight } from "@tabler/icons-react";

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
const asideSubs = new Set<() => void>();
let asideClosed = (() => {
  try {
    return localStorage.getItem(ASIDE_KEY) === "1";
  } catch {
    return false;
  }
})();

/** Czy kolumna kontekstu jest schowana – wspólne dla przycisku w nagłówku i ramki; zapamiętane na tym urządzeniu. */
export function useAsideClosed() {
  const closed = useSyncExternalStore(
    (cb) => {
      asideSubs.add(cb);
      return () => asideSubs.delete(cb);
    },
    () => asideClosed,
  );
  const toggle = () => {
    asideClosed = !asideClosed;
    try {
      localStorage.setItem(ASIDE_KEY, asideClosed ? "1" : "0");
    } catch {
      /* bez pamięci – działa do końca wizyty */
    }
    asideSubs.forEach((f) => f());
  };
  return [closed, toggle] as const;
}

function InboxAside({ children }: { children: ReactNode }) {
  const [closed] = useAsideClosed();
  return (
    <aside id="ui-inbox-aside" className="ui-inbox-aside" data-closed={closed || undefined}>
      {children}
    </aside>
  );
}

/** Przycisk „panel boczny” w nagłówku szczegółów – chowa / pokazuje kolumnę kontekstu (widoczny tylko tam, gdzie ona). */
export function AsideToggle({ show, hide }: { show: string; hide: string }) {
  const [closed, toggle] = useAsideClosed();
  const label = closed ? show : hide;
  return (
    <Tooltip label={label} withArrow>
      <ActionIcon variant="default" size={30} className="ui-aside-toggle" data-on={!closed || undefined} onClick={toggle} aria-label={label} aria-expanded={!closed} aria-controls="ui-inbox-aside">
        <IconLayoutSidebarRight size={16} />
      </ActionIcon>
    </Tooltip>
  );
}
