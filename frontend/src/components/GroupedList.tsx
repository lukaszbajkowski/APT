import { Skeleton } from "@mantine/core";
import type { ReactNode } from "react";

export type GroupedRow = {
  key: string | number;
  name: ReactNode;
  meta?: ReactNode;
  end?: ReactNode;
  menu?: ReactNode;
  onClick?: () => void;
  label?: string;
};
export type ListGroup = {
  key: string;
  label: ReactNode;
  count: ReactNode;
  rows: GroupedRow[];
  /** Ostatni wiersz grupy: np. „Pokaż wszystkie (n)”. */
  more?: ReactNode;
  /** Przycisk przy nagłówku grupy (np. „Drukuj kody QR”). */
  action?: ReactNode;
};

/**
 * Lista w grupach (Wzornik): wygląd „Listy do zaznaczania” (grupy jak w Checklistach) bez pola wyboru.
 * Wiersz: nazwa i opis, po prawej statusy (`end`) i menu „⋯” (`menu`). Kliknięcie w wiersz – `onClick`.
 * Telefon (`phone`): grupy na kartce jak Checklisty na telefonie. `bare`: bez ramki – w oknie, które ma już swoją.
 */
export function GroupedList({
  groups,
  label,
  phone,
  bare,
}: {
  groups: ListGroup[];
  label: string;
  phone?: boolean;
  bare?: boolean;
}) {
  const list = (
    <div className="ui-cl-list" role="list" aria-label={label}>
      {groups.flatMap((g) => [
        g.action ? (
          <div key={`g:${g.key}`} className="ui-cl-glabel" data-act>
            <span>
              {g.label}
              <small>{g.count}</small>
            </span>
            {g.action}
          </div>
        ) : (
          <div key={`g:${g.key}`} className="ui-cl-glabel">
            {g.label}
            <small>{g.count}</small>
          </div>
        ),
        ...g.rows.map((r, i) => (
          <div
            key={r.key}
            role="listitem"
            className="ui-cl-row"
            data-glast={(!g.more && i === g.rows.length - 1) || undefined}
          >
            <div className="ui-cl-line">
              <button type="button" className="ui-cl-pick" onClick={r.onClick}>
                <span className="ui-cl-text">
                  <span className="ui-cl-name">{r.name}</span>
                  {r.meta && <span className="ui-cl-meta">{r.meta}</span>}
                </span>
                {r.end}
              </button>
              {r.menu}
            </div>
          </div>
        )),
        ...(g.more
          ? [
              <div
                key={`m:${g.key}`}
                role="listitem"
                className="ui-cl-row"
                data-glast
              >
                <div className="ui-cl-more">{g.more}</div>
              </div>,
            ]
          : []),
      ])}
    </div>
  );
  return phone ? (
    <div className="ui-cl-phone">
      <div className="ui-tpe-paper ui-cl-phpaper">{list}</div>
    </div>
  ) : (
    <div className={bare ? "ui-cl-paper ui-cl-bare" : "ui-cl-paper"}>
      {list}
    </div>
  );
}

/** Szkielet „Listy w grupach”: ten sam układ (te same klasy), w miejscu tekstu – paski. */
export function GroupedListSkeleton({
  groups = [3, 2],
  phone,
  end = true,
}: {
  groups?: number[];
  phone?: boolean;
  end?: boolean;
}) {
  return (
    <div aria-busy="true" aria-label="Ładowanie" {...({ inert: "" } as object)}>
      <GroupedList
        label="Ładowanie"
        phone={phone}
        groups={groups.map((n, gi) => ({
          key: String(gi),
          label: <Skeleton height={14} width={140} my={4} />,
          count: <Skeleton height={10} width={60} mt={4} />,
          rows: Array.from({ length: n }, (_, i) => ({
            key: `${gi}-${i}`,
            name: (
              <Skeleton height={14} width={`${45 - (i % 3) * 8}%`} my={4} />
            ),
            meta: <Skeleton height={10} width="30%" mt={4} />,
            end: end ? (
              <Skeleton height={20} width={72} radius="sm" />
            ) : undefined,
          })),
        }))}
      />
    </div>
  );
}
