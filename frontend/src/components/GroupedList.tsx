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
        <div key={`g:${g.key}`} className="ui-cl-glabel">
          {g.label}
          <small>{g.count}</small>
        </div>,
        ...g.rows.map((r, i) => (
          <div
            key={r.key}
            role="listitem"
            className="ui-cl-row"
            data-glast={i === g.rows.length - 1 || undefined}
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
