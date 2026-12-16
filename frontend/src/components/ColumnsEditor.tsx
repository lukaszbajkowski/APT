import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { IconCheck } from "@tabler/icons-react";
import { useT } from "../lib/i18n";

/* Lista kolumn do przenoszenia – ten sam wzór co edycja checklisty (.ui-cl-row / .ui-cl-pick / .ui-cl-slot):
   mysz przeciąga po ruszeniu o 5 px, palec po przytrzymaniu 300 ms; przeniesienie między „Widoczne” a „Ukryte”
   włącza albo wyłącza kolumnę. Druga droga: kliknięcie (pokaż / ukryj) i Alt + ↑ ↓ na wierszu. */
const SPLIT = "|";
type Item<K extends string> = K | typeof SPLIT;

export function ColumnsEditor<K extends string>({
  on,
  hidden,
  label,
  onChange,
  extra,
  groups: groupNames,
  ariaLabel,
  meta,
}: {
  on: K[];
  hidden: K[];
  label: (k: K) => string;
  onChange: (next: K[]) => void;
  extra?: ReactNode;
  /** nazwy dwóch grup (domyślnie „Widoczne” / „Ukryte”) */
  groups?: [string, string];
  ariaLabel?: string;
  /** szary opis pod nazwą (np. sekcja menu) – jak w Checklistach */
  meta?: (k: K) => string | undefined;
}) {
  const t = useT();
  const [list, setList] = useState<Item<K>[]>([...on, SPLIT, ...hidden]);
  const key = [...on, SPLIT, ...hidden].join(",");
  const listRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const rowEls = useRef(new Map<string, HTMLElement>());
  const prevTops = useRef<Map<string, number> | null>(null);
  const drag = useRef<{ key: K; grab: number; y: number; ty: number } | null>(
    null,
  );
  const hold = useRef<{
    k: K;
    x: number;
    y: number;
    timer: number;
    mouse: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const frame = useRef<number | null>(null);
  const listNow = useRef(list);
  listNow.current = list;
  const [lifted, setLifted] = useState<K | null>(null);
  const [moved, setMoved] = useState<K | null>(null);
  const motion =
    typeof window === "undefined" ||
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    if (!drag.current) setList([...on, SPLIT, ...hidden]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const commit = (l: Item<K>[]) =>
    onChange(l.slice(0, l.indexOf(SPLIT)) as K[]);
  const setWithFlip = (next: Item<K>[]) => {
    prevTops.current = new Map(
      [...rowEls.current].map(([k, el]) => [
        k,
        el.getBoundingClientRect().top -
          (k === drag.current?.key ? drag.current.ty : 0),
      ]),
    );
    setList(next);
  };
  const mover = (el: HTMLElement) =>
    el.querySelector<HTMLElement>(".ui-cl-pick") ?? el;

  const position = () => {
    const d = drag.current;
    const el = d && rowEls.current.get(d.key);
    if (!d || !el) return;
    const m = mover(el);
    const natural = m.getBoundingClientRect().top - d.ty;
    d.ty = d.y - d.grab - natural;
    m.style.transform = `translateY(${d.ty}px)`;
    const s = slotRef.current;
    if (s) {
      s.style.top = `${el.offsetTop}px`;
      s.style.height = `${el.offsetHeight}px`;
    }
  };
  const onMove = () => {
    const d = drag.current;
    const el = d && rowEls.current.get(d.key);
    if (!d || !el) return;
    position();
    const center = d.y - d.grab + mover(el).offsetHeight / 2;
    const l = listNow.current;
    const others = l.filter((x) => x !== d.key);
    let k = 0;
    for (const o of others) {
      const r = (
        o === SPLIT
          ? listRef.current?.querySelector('.ui-cl-glabel[data-g="1"]')
          : rowEls.current.get(o)
      )?.getBoundingClientRect();
      if (r && r.top + r.height / 2 < center) k++;
    }
    const next = [...others.slice(0, k), d.key, ...others.slice(k)];
    if (next.some((x, i) => x !== l[i])) setWithFlip(next);
  };
  const onFrame = () => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      onMove();
    });
  };
  const noSelect = (v: boolean) => {
    document.documentElement.classList.toggle("ui-noselect", v);
    document.documentElement.classList.toggle("ui-grabbing", v);
    if (v) window.getSelection()?.removeAllRanges();
  };
  useEffect(() => () => noSelect(false), []);

  const begin = (k: K, y: number) => {
    const el = rowEls.current.get(k);
    if (!el) return;
    noSelect(true);
    const w = Math.max(1, listRef.current?.clientWidth ?? 600);
    listRef.current?.style.setProperty(
      "--cl-tilt",
      `${(-Math.min(1.5, (Math.atan(9 / w) * 180) / Math.PI)).toFixed(2)}deg`,
    );
    drag.current = {
      key: k,
      grab: y - mover(el).getBoundingClientRect().top,
      y,
      ty: 0,
    };
    setLifted(k);
    navigator.vibrate?.(10);
    const move = (ev: PointerEvent) => {
      if (drag.current) drag.current.y = ev.clientY;
      onFrame();
    };
    const scroll = () => onFrame();
    const end = () => {
      const d = drag.current;
      const elx = d && rowEls.current.get(d.key);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      noSelect(false);
      if (elx && d) {
        const m = mover(elx);
        m.style.transform = "";
        if (motion && Math.abs(d.ty) > 1) {
          elx.setAttribute("data-dropping", "");
          const a = m.animate(
            [{ transform: `translateY(${d.ty}px)` }, { transform: "none" }],
            { duration: 180, easing: "cubic-bezier(.22,.9,.3,1)" },
          );
          a.onfinish = a.oncancel = () => elx.removeAttribute("data-dropping");
        }
        setMoved(d.key);
      }
      drag.current = null;
      setLifted(null);
      commit(listNow.current);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("scroll", scroll, true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("scroll", scroll, true);
  };
  const cancelHold = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
  };
  const rowDown = (k: K, e: ReactPointerEvent) => {
    if (e.button !== 0 || drag.current) return;
    const mouse = e.pointerType === "mouse";
    suppressClick.current = false;
    if (mouse) e.preventDefault();
    const h = { k, x: e.clientX, y: e.clientY, timer: 0, mouse };
    if (!mouse)
      h.timer = window.setTimeout(() => {
        if (hold.current !== h) return;
        hold.current = null;
        suppressClick.current = true;
        begin(h.k, h.y);
      }, 300);
    hold.current = h;
    if (mouse) {
      const mv = (ev: PointerEvent) => {
        if (hold.current !== h)
          return window.removeEventListener("pointermove", mv);
        if (Math.hypot(ev.clientX - h.x, ev.clientY - h.y) > 5) {
          window.removeEventListener("pointermove", mv);
          hold.current = null;
          suppressClick.current = true;
          begin(h.k, h.y);
          if (drag.current) drag.current.y = ev.clientY;
          onFrame();
        }
      };
      const up = () => {
        window.removeEventListener("pointermove", mv);
        window.removeEventListener("pointerup", up);
        if (hold.current === h) hold.current = null;
      };
      window.addEventListener("pointermove", mv);
      window.addEventListener("pointerup", up);
    }
  };
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const stop = (ev: TouchEvent) => {
      if (drag.current) ev.preventDefault();
    };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => el.removeEventListener("touchmove", stop);
  });
  useLayoutEffect(() => {
    const prev = prevTops.current;
    prevTops.current = null;
    position();
    if (!prev || !motion) return;
    for (const [k, el] of rowEls.current) {
      if (k === drag.current?.key) continue;
      const p = prev.get(k);
      if (p === undefined) continue;
      const dy = p - el.getBoundingClientRect().top;
      if (Math.abs(dy) > 1)
        el.animate(
          [{ transform: `translateY(${dy}px)` }, { transform: "none" }],
          { duration: 260, easing: "cubic-bezier(.22,.9,.3,1)" },
        );
    }
  }, [list]);
  useEffect(() => {
    if (!moved) return;
    const tm = setTimeout(() => setMoved(null), 700);
    return () => clearTimeout(tm);
  }, [moved]);

  // klik: pokaż (na koniec widocznych) / ukryj (na początek ukrytych)
  const toggle = (k: K) => {
    const l = list.filter((x) => x !== k);
    const s = l.indexOf(SPLIT);
    const vis = list.indexOf(k) < list.indexOf(SPLIT);
    const next = vis
      ? [...l.slice(0, s + 1), k, ...l.slice(s + 1)]
      : [...l.slice(0, s), k, ...l.slice(s)];
    setWithFlip(next);
    setMoved(k);
    commit(next);
  };
  // Alt + ↑ ↓: o jedno miejsce, przez granicę grup
  const step = (k: K, d: -1 | 1) => {
    const i = list.indexOf(k);
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    setWithFlip(next);
    setMoved(k);
    commit(next);
    requestAnimationFrame(() =>
      rowEls.current.get(k)?.querySelector<HTMLElement>(".ui-cl-pick")?.focus(),
    );
  };

  const s = list.indexOf(SPLIT);
  const groups: [string, K[]][] = [
    [groupNames?.[0] ?? t("Widoczne"), list.slice(0, s) as K[]],
    [groupNames?.[1] ?? t("Ukryte"), list.slice(s + 1) as K[]],
  ];
  return (
    <div className="ui-cl-paper">
      <div
        ref={listRef}
        className="ui-cl-list"
        role="group"
        aria-label={ariaLabel ?? t("Kolumny tabeli Pracownicy")}
        style={{ position: "relative" }}
      >
        {groups.flatMap(([g, keys], gi) => [
          <div key={`g:${gi}`} className="ui-cl-glabel" data-g={gi}>
            {g}
            <small>{keys.length}</small>
          </div>,
          ...keys.map((k, i) => {
            const vis = gi === 0;
            return (
              <div
                key={k}
                ref={(el) => {
                  if (el) rowEls.current.set(k, el);
                  else rowEls.current.delete(k);
                }}
                className="ui-cl-row"
                data-lifted={lifted === k || undefined}
                data-moved={moved === k && !lifted ? "" : undefined}
                data-glast={i === keys.length - 1 || undefined}
                onPointerDown={(e) => rowDown(k, e)}
                onPointerMove={(e) => {
                  const h = hold.current;
                  if (
                    h &&
                    !h.mouse &&
                    Math.hypot(e.clientX - h.x, e.clientY - h.y) > 8
                  )
                    cancelHold();
                }}
                onPointerUp={() =>
                  hold.current && !hold.current.mouse && cancelHold()
                }
                onPointerCancel={cancelHold}
                onContextMenu={(e) =>
                  drag.current || hold.current ? e.preventDefault() : undefined
                }
              >
                <button
                  type="button"
                  className="ui-cl-pick"
                  role="checkbox"
                  aria-checked={vis}
                  title={t("Przeciągnij, żeby przenieść · Alt + ↑ ↓")}
                  onClick={() => {
                    if (suppressClick.current) {
                      suppressClick.current = false;
                      return;
                    }
                    toggle(k);
                  }}
                  onKeyDown={(e) => {
                    if (
                      !e.altKey ||
                      (e.key !== "ArrowUp" && e.key !== "ArrowDown")
                    )
                      return;
                    e.preventDefault();
                    step(k, e.key === "ArrowUp" ? -1 : 1);
                  }}
                >
                  <span
                    className="ui-cl-cb"
                    data-on={vis || undefined}
                    aria-hidden
                  >
                    {vis && <IconCheck size={14} stroke={3} />}
                  </span>
                  <span className="ui-cl-text">
                    <span className="ui-cl-name">{label(k)}</span>
                    {meta?.(k) && <span className="ui-cl-meta">{meta(k)}</span>}
                  </span>
                </button>
              </div>
            );
          }),
        ])}
        {lifted && <div ref={slotRef} className="ui-cl-slot" aria-hidden />}
      </div>
      {extra}
    </div>
  );
}
