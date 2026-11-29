import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMediaQuery } from "@mantine/hooks";
import { flushSync } from "react-dom";
import { notifications } from "@mantine/notifications";
import { ActionIcon, Autocomplete, Button, Checkbox, CopyButton, Group, Paper, SegmentedControl, Skeleton, Switch, Text, TextInput, Textarea, Tooltip, UnstyledButton } from "@mantine/core";
import { Drawer } from "./AptDrawer";
import { IconArrowDown, IconArrowLeft, IconArrowUp, IconCheck, IconChevronRight, IconCopy, IconGripVertical, IconPlus } from "@tabler/icons-react";

import { DOWNLOAD_FORMAT_LABELS, withAcct, type DocTemplate, type DownloadFormats, type FieldType, type TemplateField } from "../api";
import { Select } from "./AptSelect";
import { FieldInput, GroupedFields, legacyToGroups, useFieldFormats, type Values } from "./DocumentsCard";
import { FIELD_TYPES, OptionsEditor } from "./FieldsEditor";
import { FormDialog, PageTitle, RowMenu, SectionHead, WrapRow } from "./Mobile";
import { LANGUAGE_OPTIONS } from "../pages/TemplatesPage";

export interface TemplateDraft {
  name: string;
  description: string;
  language: string;
  active: boolean;
  allowManager: boolean;
  strictPdf: boolean;
  formats: DownloadFormats;
  fields: TemplateField[];
}


/**
 * Edycja szablonu na komputerze (wariant A): zakładki Pola / Ustawienia / Znaczniki; pola jako krótka lista
 * (przeciąganie zmienia kolejność), edycja wybranego pola w panelu obok; pasek „Zapisz” zawsze widoczny.
 */
export function TemplateEditDesktop({
  t,
  draft,
  set,
  dirty,
  saving,
  onSave,
  onDiscard,
  onReplace,
  replacing,
  builtins,
}: {
  t: DocTemplate;
  draft: TemplateDraft;
  set: (patch: Partial<TemplateDraft>) => void;
  dirty: number;
  saving: boolean;
  onSave: () => void;
  /** odrzucenie niezapisanych zmian – powrót do zapisanej wersji (jak w Checklistach) */
  onDiscard: () => void;
  onReplace: (f: File) => void;
  replacing: boolean;
  builtins: { key: string; label: string }[];
}) {
  const [tab, setTab] = useState<string>("fields");
  const [sel, setSel] = useState(0);
  const [side, setSide] = useState("edit");
  // za mało miejsca na formularz i panel obok siebie (zależy od szerokości obszaru, np. rozwiniętego menu) –
  // formularz na całą szerokość, ustawienia pola w panelu wysuwanym z prawej
  const rootRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  // tablet (ekran dotykowy z układem komputerowym): podpowiedź o przytrzymaniu zamiast przeciągania myszą
  const touch = useMediaQuery("(pointer: coarse)");
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < 880));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // etykieta pola edytowana wprost na formularzu
  const [editLabel, setEditLabel] = useState<string | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ from: string; value: string } | null>(null);
  const [groupDlg, setGroupDlg] = useState<{ editing?: string; keys?: string[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fields = draft.fields;
  const cur = fields[Math.min(sel, fields.length - 1)];
  const setField = (i: number, f: TemplateField) => set({ fields: fields.map((x, j) => (j === i ? f : x)) });
  // odłożenie w to samo miejsce (ta sama pozycja i grupa) niczego nie zmienia: bez zaznaczenia, mignięcia i „niezapisanych zmian”
  const isNoop = (from: number, to: number, group?: string | null) =>
    from === to && (group === undefined || (group ?? null) === (fields[from]?.group ?? null));
  const move = (from: number, to: number, group?: string | null) => {
    if (to < 0 || to >= fields.length || isNoop(from, to, group)) return false;
    const next = [...fields];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, group === undefined ? x : { ...x, group });
    set({ fields: next });
    setSel(to);
    return true;
  };
  const listRef = useRef<HTMLDivElement>(null);
  const rename = () => {
    if (!renaming) return;
    const to = renaming.value.trim();
    setRenaming(null);
    if (!to || to === renaming.from) return;
    if (fields.some((x) => x.group === to)) {
      notifications.show({ color: "red", message: `Grupa „${to}” już jest – wybierz inną nazwę.` });
      return;
    }
    set({ fields: fields.map((x) => (x.group === renaming.from ? { ...x, group: to } : x)) });
  };
  const builtinLabel = (k: string) => builtins.find((b) => b.key === k)?.label ?? k;
  const groupNames = [...new Set(fields.map((f) => f.group).filter(Boolean) as string[])];
  const legacy = fields.some((f) => !f.group && f.label.includes(" – "));

  // Edycja / Podgląd – w prawym górnym rogu kartki: przełącza tylko jej zawartość
  const modeSwitch = (
    <SegmentedControl
      value={side}
      onChange={setSide}
      data={[
        { value: "edit", label: "Edycja" },
        { value: "preview", label: "Podgląd" },
      ]}
      aria-label="Tryb formularza"
    />
  );
  return (
    <div className="ui-tpe" ref={rootRef}>
      <Link to={`/szablony?id=${t.id}`} className="ui-back-link">
        <IconArrowLeft size={14} aria-hidden /> Szablony
      </Link>
      <PageTitle
        title={draft.name || t.name}
        meta={`Wersja ${t.version} · ${fields.length} ${fields.length === 1 ? "pole" : fields.length % 10 >= 2 && fields.length % 10 <= 4 && (fields.length % 100 < 12 || fields.length % 100 > 14) ? "pola" : "pól"}`}
        actions={
          <>
            {tab === "fields" && fields.length > 0 && side === "edit" && (
              <Button variant="default" leftSection={<IconPlus size={16} />} onClick={() => setGroupDlg({})}>
                Nowa grupa
              </Button>
            )}
            <input ref={fileRef} type="file" accept=".docx" hidden onChange={(e) => e.currentTarget.files?.[0] && onReplace(e.currentTarget.files[0])} />
            <Button variant="default" loading={replacing} onClick={() => fileRef.current?.click()}>
              Wgraj nową wersję
            </Button>
            <RowMenu label={t.name} items={[{ label: "Pobierz plik .docx", onClick: () => window.open(withAcct(`/api/templates/${t.id}/file`), "_blank") }]} />
          </>
        }
      />

      {/* jeden przełącznik pod tytułem (część szablonu); „Nowa grupa” w linii tytułu, Edycja / Podgląd na kartce */}
      <div className="ui-tpe-topbar ui-under-title">
        <SegmentedControl
          value={tab}
          onChange={setTab}
          aria-label="Część szablonu"
          data={[
            { value: "fields", label: `Pola formularza ${fields.length}` },
            { value: "settings", label: "Ustawienia" },
            { value: "tags", label: "Znaczniki w pliku" },
          ]}
        />
      </div>

        {tab === "fields" && (
          <>
          {fields.length === 0 ? (
            <Text c="dimmed" mt="lg">
              Ten szablon używa tylko danych z kartoteki – aplikacja o nic nie zapyta przy generowaniu.
            </Text>
          ) : (
            <>
            {legacy && (
              <div className="ui-tpe-hint">
                <Text size="sm">Część etykiet ma grupę w nazwie („Adres zamieszkania – Miasto”). Zamienić na grupy pól?</Text>
                <Button size="xs" variant="default" onClick={() => set({ fields: legacyToGroups(fields) })}>
                  Zamień na grupy
                </Button>
              </div>
            )}
            <GroupDialog opened={!!groupDlg} onClose={() => setGroupDlg(null)} fields={fields} editing={groupDlg?.editing} initialKeys={groupDlg?.keys} onApply={(nf) => set({ fields: nf })} />
            {side === "preview" ? (
              <div className="ui-tpe-pvwrap">
                <FormPreview title={draft.name || t.name} fields={fields} corner={modeSwitch} />
              </div>
            ) : (
            <div className="ui-tpe-grid" data-narrow={narrow || undefined}>
              {/* płótno: formularz taki, jak zobaczy go kadra; pole łapie się w całości, przyciąga do szczeliny, przewija przy krawędzi */}
              <div ref={listRef} className="ui-tpe-plist ui-tpe-paper" aria-label="Pola formularza">
                <div className="ui-tpe-paperhead">
                  <WrapRow className="ui-paper-headrow">
                    <div>
                      <Text size="sm" c="dimmed">
                        Tak zobaczy to użytkownik przy „Nowy dokument”
                      </Text>
                      <h2 className="ui-dsec-title">{draft.name || t.name}</h2>
                    </div>
                    {modeSwitch}
                  </WrapRow>
                  <Text size="xs" c="dimmed">
                    {touch
                      ? "Dotknij dwa razy etykietę, aby zmienić jej treść. Przytrzymaj pole, aby je przenieść."
                      : "Dwuklik na etykiecie zmienia jej treść. Przeciągnij pole, aby zmienić kolejność."}
                  </Text>
                </div>
                <TouchSortList
                  fields={fields}
                  selected={sel}
                  onOpen={(i) => {
                    setSel(i);
                    if (narrow) setPanelOpen(true);
                  }}
                  onMove={(from, to, group) => {
                    const next = [...fields];
                    const [x] = next.splice(from, 1);
                    next.splice(to, 0, { ...x, group });
                    set({ fields: next });
                    setSel(to);
                    setMoved(x.key);
                    window.setTimeout(() => setMoved(null), 900);
                  }}
                  onMoveGroup={(from, to) => {
                    const bs: TemplateField[][] = [];
                    for (const f of fields) {
                      const last = bs[bs.length - 1];
                      if (f.group && last && last[0].group === f.group) last.push(f);
                      else bs.push([f]);
                    }
                    const [x] = bs.splice(from, 1);
                    bs.splice(to, 0, x);
                    set({ fields: bs.flat() });
                  }}
                  describe={() => ""}
                  canvas
                  onLabelEdit={(i) => {
                    setSel(i);
                    setEditLabel(fields[i].key);
                  }}
                  renderBody={(f) => (
                    // prawdziwe pole formularza (jak u kadry), ale nieaktywne – klik wybiera, przeciągnięcie przenosi
                    <>
                      <div className="ui-tpe-cfield" data-moved={moved === f.key || undefined} data-editing={editLabel === f.key || undefined} {...({ inert: "" } as object)}>
                        <FieldInput field={f} value={null} onChange={() => undefined} />
                      </div>
                      {editLabel === f.key && (
                        <input
                          className="ui-tpe-lbl-input"
                          autoFocus
                          aria-label="Etykieta pola"
                          placeholder="Etykieta pola"
                          defaultValue={f.label}
                          onFocus={(e) => e.currentTarget.select()}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          onBlur={(e) => {
                            const v = e.currentTarget.value.trim();
                            setEditLabel(null);
                            if (v && v !== f.label) set({ fields: fields.map((x) => (x.key === f.key ? { ...x, label: v } : x)) });
                          }}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === "Enter") e.currentTarget.blur();
                            if (e.key === "Escape") {
                              e.currentTarget.value = f.label;
                              e.currentTarget.blur();
                            }
                          }}
                        />
                      )}
                      {f.collapsed && !f.required && <span className="ui-case-chip ui-tpe-more-chip">W „Więcej pól”</span>}
                    </>
                  )}
                  groupName={(g) =>
                    renaming?.from === g ? (
                      <input
                        className="ui-tpe-gname-input"
                        autoFocus
                        onFocus={(e) => e.currentTarget.select()}
                        size={Math.max(8, renaming.value.length + 1)}
                        aria-label="Nazwa grupy"
                        placeholder="Nazwa grupy"
                        value={renaming.value}
                        onChange={(e) => setRenaming({ from: renaming.from, value: e.currentTarget.value })}
                        onBlur={rename}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") rename();
                          if (e.key === "Escape") setRenaming(null);
                        }}
                      />
                    ) : (
                      <span className="ui-tsl-ghead-btn" onDoubleClick={() => setRenaming({ from: g, value: g })} title="Kliknij dwukrotnie, aby zmienić nazwę. Przeciągnij nagłówek, aby przenieść całą grupę.">
                        <span className="ui-tpl-name">{g}</span>
                        <span className="ui-tpl-meta">{fields.filter((x) => x.group === g).length} · dwuklik zmienia nazwę</span>
                      </span>
                    )
                  }
                  groupActions={(g) => (
                    <RowMenu
                      label={`Grupa ${g}`}
                      items={[
                        { label: "Przesuń grupę wyżej", icon: <IconArrowUp size={16} />, onClick: () => { set({ fields: moveGroupBy(fields, g, -1) }); announce(`Grupa ${g} przeniesiona wyżej`); } },
                        { label: "Przesuń grupę niżej", icon: <IconArrowDown size={16} />, onClick: () => { set({ fields: moveGroupBy(fields, g, 1) }); announce(`Grupa ${g} przeniesiona niżej`); } },
                        { label: "Zmień nazwę", onClick: () => setRenaming({ from: g, value: g }) },
                        { label: "Edytuj grupę", onClick: () => setGroupDlg({ editing: g }) },
                      ]}
                      danger={{ label: "Rozgrupuj", onClick: () => set({ fields: fields.map((x) => (x.group === g ? { ...x, group: null } : x)) }) }}
                    />
                  )}
                />
              </div>

              {/* panel boczny nie przerysowuje się przy każdym ruchu przeciągania (zależy tylko od tych wartości) */}
              {!narrow && (
              <Frozen deps={[sel, cur, fields, draft.name, groupNames.join("\u0000")]}>
              <div className="ui-tpe-side">
              {cur && (
                <Paper withBorder radius="md" className="ui-tpe-panel" key={cur.key}>
                  <div className="ui-tpe-phead">
                    <div style={{ minWidth: 0 }}>
                      <h2 className="ui-dsec-title">{cur.label || "Bez etykiety"}</h2>
                      <Text size="sm" c="dimmed" className="ui-mono">{`{{ ${cur.key} }}`}</Text>
                    </div>
                    <Group gap={4} wrap="nowrap">
                      <Tooltip label="Wyżej na formularzu">
                        <ActionIcon variant="default" size={36} aria-label="Przesuń wyżej" disabled={sel === 0} onClick={() => move(sel, sel - 1)}>
                          <IconArrowUp size={16} />
                        </ActionIcon>
                      </Tooltip>
                      <Tooltip label="Niżej na formularzu">
                        <ActionIcon variant="default" size={36} aria-label="Przesuń niżej" disabled={sel === fields.length - 1} onClick={() => move(sel, sel + 1)}>
                          <IconArrowDown size={16} />
                        </ActionIcon>
                      </Tooltip>
                    </Group>
                  </div>
                  <FieldForm field={cur} onChange={(nf) => setField(sel, nf)} groups={groupNames} />
                </Paper>
              )}
              </div>
              </Frozen>
              )}
            </div>
            )}
            {/* wąski obszar (np. rozwinięte menu): formularz na całą szerokość, ustawienia pola w panelu z prawej */}
            <Drawer
              opened={narrow && panelOpen && !!cur}
              onClose={() => setPanelOpen(false)}
              position="right"
              size={420}
              title="Ustawienia pola"
              overlayProps={{ backgroundOpacity: 0.12 }}
              classNames={{ body: "ui-tpe-drawer" }}
            >
              {cur && (
                <Paper withBorder radius="md" className="ui-tpe-panel ui-tpe-panel-drawer" key={cur.key}>
                  <div className="ui-tpe-phead">
                    <div style={{ minWidth: 0 }}>
                      <h2 className="ui-dsec-title">{cur.label || "Bez etykiety"}</h2>
                      <Text size="sm" c="dimmed" className="ui-mono">{`{{ ${cur.key} }}`}</Text>
                    </div>
                    <Group gap={4} wrap="nowrap">
                      <Tooltip label="Wyżej na formularzu">
                        <ActionIcon variant="default" size={36} aria-label="Przesuń wyżej" disabled={sel === 0} onClick={() => move(sel, sel - 1)}>
                          <IconArrowUp size={16} />
                        </ActionIcon>
                      </Tooltip>
                      <Tooltip label="Niżej na formularzu">
                        <ActionIcon variant="default" size={36} aria-label="Przesuń niżej" disabled={sel === fields.length - 1} onClick={() => move(sel, sel + 1)}>
                          <IconArrowDown size={16} />
                        </ActionIcon>
                      </Tooltip>
                    </Group>
                  </div>
                  <FieldForm field={cur} onChange={(nf) => setField(sel, nf)} groups={groupNames} />
                </Paper>
              )}
            </Drawer>
            </>
          )}
          </>
        )}

        {tab === "settings" && (
          <>
          <div className="ui-tpe-settings">
            <section className="ui-dsec">
              <SectionHead title="Ogólne" />
              <Group grow align="flex-start">
                <TextInput label="Nazwa" required placeholder="Np. Deklaracja Medicover" value={draft.name} onChange={(e) => set({ name: e.currentTarget.value })} />
                <Select label="Język dokumentu" data={LANGUAGE_OPTIONS} allowDeselect={false} value={draft.language} onChange={(v) => v && set({ language: v })} />
              </Group>
              <Textarea label="Opis" placeholder="Np. Do zgłoszenia pracownika do prywatnej opieki medycznej" autosize minRows={2} value={draft.description} onChange={(e) => set({ description: e.currentTarget.value })} />
              <div>
                <Text size="sm" fw={500} mb={4}>
                  Pobieranie
                </Text>
                <SegmentedControl
                  value={draft.formats}
                  onChange={(v) => set({ formats: v as DownloadFormats })}
                  data={(Object.keys(DOWNLOAD_FORMAT_LABELS) as DownloadFormats[]).map((value) => ({ value, label: DOWNLOAD_FORMAT_LABELS[value] }))}
                />
                <Text size="xs" c="dimmed" mt={4}>
                  Podgląd online (PDF) jest dostępny zawsze.
                </Text>
              </div>
            </section>
            <section className="ui-dsec">
              <SectionHead title="Dostęp i podpis" />
              <Switch label="Aktywny – dostępny przy generowaniu" checked={draft.active} onChange={(e) => set({ active: e.currentTarget.checked })} />
              <Switch
                label="Dostępny dla kierownika"
                description={t.sensitive ? "Kierownik wygeneruje dokument, ale PESEL i data urodzenia zostaną w nim puste." : undefined}
                checked={draft.allowManager}
                onChange={(e) => set({ allowManager: e.currentTarget.checked })}
              />
              <Switch
                label="Ścisła kontrola podpisanego pliku (podpis zaufany i kwalifikowany)"
                description="Wgrany plik musi zawierać pobrany dokument bez zmian, z podpisem dopisanym na końcu. Włączaj tylko dla dokumentów, które tego wymagają."
                checked={draft.strictPdf}
                onChange={(e) => set({ strictPdf: e.currentTarget.checked })}
              />
            </section>
          </div>
          </>
        )}

        {tab === "tags" && (
          <>
          <div className="ui-two ui-tpe-tags">
            <section className="ui-dsec">
              <SectionHead title="Dane z kartoteki w tym szablonie" extra={<Text c="dimmed">{t.builtins.length}</Text>} />
              {t.builtins.length === 0 ? (
                <Text size="sm" c="dimmed">
                  Szablon nie używa danych z kartoteki.
                </Text>
              ) : (
                <Paper withBorder radius="md" className="ui-cases">
                  {t.builtins.map((b) => (
                    <div key={b} className="ui-cnt-row" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
                      <span>{builtinLabel(b)}</span>
                      <span className="ui-mono ui-cnt-dim">{`{{ ${b} }}`}</span>
                    </div>
                  ))}
                </Paper>
              )}
              {t.sensitive && (
                <Text size="sm" className="ui-warn">
                  Zawiera PESEL lub datę urodzenia – kierownik wygeneruje dokument tylko bez nich.
                </Text>
              )}
            </section>
            <section className="ui-dsec">
              <SectionHead title="Ściąga znaczników" />
              <Text size="sm" c="dimmed">
                Wpisz znacznik w Wordzie – kliknij, aby skopiować. Pole wyboru: {"{{ '☒' if wariant == 'rodzinny' else '☐' }}"}. Wyłącz w Wordzie
                autokorektę cudzysłowów.
              </Text>
              <Paper withBorder radius="md" className="ui-cases ui-tpe-cheat">
                {builtins.map((b) => (
                  <CopyButton key={b.key} value={`{{ ${b.key} }}`}>
                    {({ copied, copy }) => (
                      <UnstyledButton className="ui-cnt-row ui-tpe-copy" onClick={copy}>
                        <span className="ui-mono">{`{{ ${b.key} }}`}</span>
                        <span className="ui-cnt-dim">{b.label}</span>
                        {copied ? <IconCheck size={16} aria-label="Skopiowano" /> : <IconCopy size={16} aria-hidden className="ui-tpe-grip" />}
                      </UnstyledButton>
                    )}
                  </CopyButton>
                ))}
              </Paper>
            </section>
          </div>
          </>
        )}

      {/* pasek zapisu zawsze widoczny na dole ekranu */}
      <div className="ui-tpe-save" data-dirty={dirty > 0 || undefined}>
        <Text size="sm" c={dirty ? undefined : "dimmed"} fw={dirty ? 600 : undefined}>
          {dirty ? `Niezapisane zmiany: ${dirty}` : "Wszystko zapisane"}
        </Text>
        <Group gap="xs" wrap="nowrap">
          {dirty > 0 && (
            <Button variant="default" onClick={onDiscard}>
              Odrzuć
            </Button>
          )}
          <Button onClick={onSave} loading={saving} disabled={!dirty || !draft.name.trim()}>
            Zapisz szablon
          </Button>
        </Group>
      </div>
    </div>
  );
}

/** Szkielet edycji szablonu: powrót, tytuł, zakładki, lista pól i panel – ten sam układ co treść. */
/** Szkielet pola formularza: etykieta i okienko (jak na płótnie). */
function FieldSkel({ w = 40 }: { w?: number }) {
  return (
    <div className="ui-tpe-skf">
      <Skeleton height={12} width={`${w}%`} mb={8} />
      <Skeleton height={36} radius="sm" />
    </div>
  );
}

/** Szkielet płótna: kartka z nagłówkiem, pola i jedna grupa w ramce – ten sam kształt co formularz. */
function CanvasSkel({ head = true }: { head?: boolean }) {
  return (
    <div className="ui-tpe-paper ui-tpe-skpaper">
      {head && (
        <div className="ui-tpe-paperhead">
          <Skeleton height={12} width={220} />
          <Skeleton height={18} width={180} mt={4} />
          <Skeleton height={10} width="70%" mt={4} />
        </div>
      )}
      <FieldSkel w={30} />
      <FieldSkel w={22} />
      <FieldSkel w={26} />
      <div className="ui-tpe-skgroup">
        <Skeleton height={14} width={160} mb={4} />
        <Skeleton height={10} width={90} mb={8} />
        <FieldSkel w={20} />
        <FieldSkel w={28} />
      </div>
      <FieldSkel w={34} />
    </div>
  );
}

/** Szkielet edycji szablonu (komputer): powrót, tytuł z akcjami, zakładki, Edycja/Podgląd, kartka formularza i panel pola. */
export function TemplateEditSkeleton() {
  return (
    <div className="ui-tpe ui-tpe-skel" aria-busy="true" aria-label="Ładowanie">
      {/* wysokości jak w gotowym ekranie (link 18, przełącznik 39) – kartka nie przeskakuje po załadowaniu */}
      <Skeleton height={18} width={80} />
      <div className="ui-tpe-skhead">
        <Skeleton height={28} width={320} />
        <Group gap="xs" wrap="nowrap">
          <Skeleton height={36} width={130} radius="sm" />
          <Skeleton height={36} width={150} radius="sm" />
          <Skeleton height={36} width={36} radius="sm" />
        </Group>
      </div>
      <div className="ui-tpe-topbar">
        <Skeleton height={39} width={380} radius="md" />
      </div>
      <div className="ui-tpe-grid">
        <CanvasSkel />
        <Paper withBorder radius="md" className="ui-tpe-panel">
          <Skeleton height={20} width="55%" />
          <Skeleton height={12} width="35%" mt={8} mb="md" />
          <FieldSkel w={45} />
          <FieldSkel w={25} />
          <FieldSkel w={20} />
          <Skeleton height={20} width="50%" mt="sm" />
        </Paper>
      </div>
    </div>
  );
}

/** Podpowiedź nad formularzem na telefonie – wspólna dla gotowego ekranu i szkieletu. */
export const MOBILE_HINT =
  "Tak zobaczy formularz użytkownik przy „Nowy dokument”. Dotknij pole, aby zmienić jego ustawienia. Przytrzymaj pole albo nagłówek grupy, aby je przenieść; dwukrotne dotknięcie nazwy grupy ją zmienia.";

/** Szkielet edycji szablonu (telefon): przełącznik Pola / Ustawienia / Znaczniki, sekcja z przyciskiem, podpowiedź i formularz. */
export function TemplateEditMobileSkeleton() {
  return (
    <div className="ui-tpe-skmobile" aria-busy="true" aria-label="Ładowanie">
      {/* wysokości jak na gotowym ekranie (przełącznik 54, nagłówek sekcji 44, przycisk 44, podpowiedź 100) – nic nie przeskakuje po załadowaniu */}
      <Skeleton height={54} radius="md" />
      <div className="ui-tpe-sksec">
        <Group justify="space-between" h={44}>
          <Skeleton height={18} width={140} />
          <Skeleton height={14} width={60} />
        </Group>
        <Skeleton height={44} radius="md" />
      </div>
      {/* podpowiedź to stały tekst – od razu prawdziwy (ta sama wysokość przy każdej szerokości ekranu) */}
      <Text size="sm" c="dimmed" className="ui-tpe-skhint">
        {MOBILE_HINT}
      </Text>
      <CanvasSkel head={false} />
    </div>
  );
}

/**
 * Podgląd na żywo: ten sam formularz, który kadra widzi przy „Nowy dokument” (grupy, „Więcej pól”, typy pól),
 * zbudowany z bieżących, niezapisanych ustawień. Wybrane pole podświetlone; klik w pole je wybiera (także na liście).
 */
export function FormPreview({ title, fields, active, onPick, plain, corner }: { title: string; fields: TemplateField[]; active?: string; onPick?: (key: string) => void; plain?: boolean; corner?: ReactNode }) {
  const [values, setValues] = useState<Values>({});
  const [more, setMore] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // wybrane pole (np. kliknięte na liście) przewija się do widoku w podglądzie
  useEffect(() => {
    if (active && hiddenHas(active)) setMore(true);
    box.current?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
  const shown = fields.filter((f) => !f.collapsed || f.required);
  const hidden = fields.filter((f) => f.collapsed && !f.required);
  const hiddenHas = (k: string) => hidden.some((f) => f.key === k);
  const render = (list: TemplateField[]) =>
    <GroupedFields
      fields={list}
      cols={1}
      render={(f) => (
        <div className="ui-pv-field" data-active={f.key === active || undefined} onClickCapture={() => onPick?.(f.key)} title="Kliknij, aby wybrać to pole (edycja: „Edycja pola” u góry)">
          <FieldInput field={f} value={values[f.key] ?? null} onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))} />
        </div>
      )}
    />;
  return (
    <Paper withBorder={!plain} radius="md" className={plain ? "ui-pv-plain" : "ui-tpe-panel ui-pv"} ref={box}>
      <WrapRow className="ui-paper-headrow">
        <div>
          <Text size="sm" c="dimmed">
            Tak zobaczy to użytkownik przy „Nowy dokument”
          </Text>
          <h2 className="ui-dsec-title">{title}</h2>
        </div>
        {corner}
      </WrapRow>
      {render(shown)}
      {hidden.length > 0 && (
        <>
          <Button variant="subtle" size="sm" w="fit-content" px={4} onClick={() => setMore((m) => !m)} aria-expanded={more}>
            {more ? "Ukryj dodatkowe pola" : `Więcej pól (${hidden.length})`}
          </Button>
          {more && render(hidden)}
        </>
      )}
    </Paper>
  );
}

/** Formularz jednego pola (komputer: panel obok listy, telefon: panel od dołu). */
export function FieldForm({ field, onChange, size, groups = [] }: { field: TemplateField; onChange: (f: TemplateField) => void; size?: "md"; groups?: string[] }) {
  const formats = useFieldFormats();
  return (
    <>
      <TextInput size={size} label="Etykieta w formularzu" placeholder="Np. Miasto zamieszkania" value={field.label} onChange={(e) => onChange({ ...field, label: e.currentTarget.value })} />
      <Autocomplete
        size={size}
        label="Grupa"
        description="Pola z tą samą grupą pokażą się pod wspólnym nagłówkiem (np. „Adres zamieszkania”). Ustaw je kolejno po sobie."
        placeholder="Bez grupy"
        data={groups}
        value={field.group ?? ""}
        onChange={(v) => onChange({ ...field, group: v || null })}
      />
      <Select
        size={size}
        label="Typ"
        data={FIELD_TYPES}
        allowDeselect={false}
        value={field.type}
        onChange={(v) => v && onChange({ ...field, type: v as FieldType, ...(v !== "text" ? { format: null, pattern: null } : {}) })}
      />
      {field.type === "text" && (
        <Select
          size={size}
          label="Format"
          placeholder="Bez formatu"
          clearable
          data={[...(formats.data ?? []).map((p) => ({ value: p.value, label: p.label })), { value: "custom", label: "Własna maska…" }]}
          value={field.format ?? null}
          onChange={(v) => onChange({ ...field, format: v, pattern: v === "custom" ? field.pattern ?? "" : null })}
        />
      )}
      {field.type === "text" && field.format === "custom" && (
        <TextInput
          size={size}
          label="Maska"
          placeholder="Np. 99-999"
          description="9 = cyfra, A = litera, * = dowolny znak"
          value={field.pattern ?? ""}
          onChange={(e) => onChange({ ...field, pattern: e.currentTarget.value })}
          className="ui-mono"
        />
      )}
      {field.type === "select" && <OptionsEditor field={field} onChange={(nf) => onChange(nf)} />}
      <Switch
        size={size}
        label="Wymagane"
        checked={field.required} onChange={(e) => onChange({ ...field, required: e.currentTarget.checked })} />
      <Switch
        size={size}
        label="Zwinięte przy generowaniu"
        description="Schowane pod „Więcej pól”. Pola wymagane są zawsze widoczne."
        disabled={field.required}
        checked={!!field.collapsed && !field.required}
        onChange={(e) => onChange({ ...field, collapsed: e.currentTarget.checked })}
      />
    </>
  );
}

/** Jeden wspólny komunikat statusu dla czytnika ekranu (aria-live), np. po zmianie kolejności pól. */
export function announce(msg: string) {
  let el = document.getElementById("apt-live");
  if (!el) {
    el = document.createElement("div");
    el.id = "apt-live";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.className = "ui-sr-only";
    document.body.appendChild(el);
  }
  el.textContent = "";
  const node = el;
  requestAnimationFrame(() => (node.textContent = msg));
}

/**
 * Lista pól na telefonie z przeciąganiem palcem za uchwyt ⋮⋮ (zdarzenia wskaźnika – działa na dotyk i myszą).
 * Przeciągany wiersz unosi się, pozostałe płynnie się rozsuwają; przy krawędzi ekranu lista sama się przewija.
 */
export function TouchSortList({
  fields,
  onMove,
  onOpen,
  describe,
  blocks,
  replaceBody,
  groupName,
  groupActions,
  onMoveGroup,
  renderBody,
  selected,
  canvas,
  onLabelEdit,
  fixedGroups,
}: {
  fields: TemplateField[];
  onMove: (from: number, to: number, group: string | null) => void;
  onOpen: (i: number) => void;
  describe: (f: TemplateField) => string;
  /** układanie całych bloków (grup) – bez przypisywania grup przy upuszczeniu */
  blocks?: boolean;
  /** zamiast wiersza z nazwą – własny element (np. pole do zmiany nazwy grupy) */
  replaceBody?: (f: TemplateField, i: number) => ReactNode | null;
  /** nagłówki grup w liście: nazwa (np. z podwójnym dotknięciem), akcje po prawej; przeciągnięcie przenosi całą grupę */
  groupName?: (g: string) => ReactNode;
  groupActions?: (g: string) => ReactNode;
  onMoveGroup?: (fromBlock: number, toBlock: number) => void;
  /** komputer: własna treść wiersza (kolumny), zaznaczony wiersz */
  renderBody?: (f: TemplateField, i: number) => ReactNode;
  selected?: number;
  /** płótno formularza: bez ikony uchwytu – łapie się całe pole (mysz: po ruszeniu o kilka px, dotyk: przytrzymanie ~0,3 s) */
  canvas?: boolean;
  /** płótno: edycja etykiety w miejscu (dwuklik na etykiecie, klik na etykiecie wybranego pola, F2) */
  onLabelEdit?: (i: number) => void;
  /** grupy na sztywno (np. wydziały w Słownikach): nagłówka grupy nie da się złapać ani przesunąć – przenosi się tylko pola */
  fixedGroups?: boolean;
}) {
  const rows = useRef<(HTMLDivElement | null)[]>([]);
  // w trakcie przeciągania nic na stronie się nie zaznacza (ani tekst, ani obrazy)
  const noSelect = (on: boolean) => {
    document.documentElement.classList.toggle("ui-noselect", on);
    if (on) window.getSelection()?.removeAllRanges();
  };
  useEffect(() => () => noSelect(false), []);
  const st = useRef<{
    from: number;
    startY: number;
    scroll0: number;
    tops: number[];
    hs: number[];
    y: number;
    /** górne krawędzie wierszy razem z marginesem i nagłówki grup (pozycja + wysokość) – do układu „jak po upuszczeniu” */
    btops?: number[];
    heads?: Record<string, { top: number; h: number; mt: number }>;
  } | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number; dy: number; out?: boolean; side?: -1 | 0 | 1 } | null>(null);
  // bieżące przesunięcie przeciąganego pola (pod palcem) – poza stanem, żeby ruch nie przerysowywał listy
  const dyRef = useRef(0);
  const endRef = useRef<HTMLDivElement | null>(null);
  const raf = useRef<number | null>(null);
  // ekran edycji na telefonie przewija własny kontener, nie okno – szukamy najbliższego przewijanego przodka
  const scroller = useRef<HTMLElement | null>(null);
  const inner = useRef<number[]>([]);
  const mbs = useRef<number[]>([]); // dolne marginesy wierszy w chwili chwycenia
  const scrollTop = () => (scroller.current ? scroller.current.scrollTop : window.scrollY);
  const scrollBy = (v: number) => (scroller.current ? scroller.current.scrollBy(0, v) : window.scrollBy(0, v));

  // strefy przewijania przy krawędziach: od góry obszaru listy i od góry paska przycisków (działa też w poziomie, na niskim ekranie)
  const edges = () => {
    const h = window.innerHeight;
    const edge = Math.min(72, Math.round(h * 0.15));
    const top = scroller.current ? scroller.current.getBoundingClientRect().top : 0;
    const bar = document.querySelector<HTMLElement>(".ui-inpage .ui-chat-compose") ?? document.querySelector<HTMLElement>(".ui-tpe-save");
    // pasek liczy się tylko wtedy, gdy jest na ekranie – w układzie komputerowym na niskim ekranie (duży telefon w poziomie)
    // leży na końcu strony, daleko pod ekranem, i dolna strefa byłaby nieosiągalna
    const bt = bar ? bar.getBoundingClientRect().top : h;
    const limit = bt < h && bt > top + 2 * edge ? bt : h;
    return { edge: top + edge, bottom: limit - edge };
  };
  // ruch palca: najwyżej jedno przeliczenie na klatkę ekranu (zdarzeń bywa 2–4× więcej niż klatek)
  const frame = useRef<{ y: number; id: number | null }>({ y: 0, id: null });
  const onFrame = (y: number, fn: (y: number) => void) => {
    frame.current.y = y;
    if (frame.current.id !== null) return;
    frame.current.id = requestAnimationFrame(() => {
      frame.current.id = null;
      fn(frame.current.y);
    });
  };
  // —— klawiatura na uchwycie: ↑/↓ o jedno miejsce; na granicy grupy pole do niej wchodzi albo z niej wychodzi ——
  const refocus = (key: string) =>
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-handle="${CSS.escape(key)}"]`)?.focus());
  const keyStep = (i: number, dir: -1 | 1) => {
    const f = fields[i];
    const nb = fields[i + dir];
    if (!f) return;
    const g = f.group ?? null;
    const ng = nb?.group ?? null;
    let to = i;
    let group: string | null = g;
    if (g && ng !== g) group = null; // wyjście z grupy (pole jest na jej brzegu)
    else if (!nb) return;
    else if (!g && ng) group = ng; // wejście do grupy obok
    else to = i + dir;
    onMove(i, to, group);
    refocus(f.key);
    announce(`${f.label || "Pole"}: pozycja ${to + 1} z ${fields.length}, ${group ? `grupa ${group}` : "bez grupy"}`);
  };
  const gKeyStep = (g: string, dir: -1 | 1) => {
    const blocks: { g: string | null }[] = [];
    fields.forEach((f) => {
      const last = blocks[blocks.length - 1];
      if (!(f.group && last && last.g === f.group)) blocks.push({ g: f.group ?? null });
    });
    const from = blocks.findIndex((b) => b.g === g);
    const to = from + dir;
    if (from < 0 || to < 0 || to >= blocks.length) return;
    onMoveGroup?.(from, to);
    refocus(`g:${g}`);
    announce(`Grupa ${g} przeniesiona ${dir < 0 ? "wyżej" : "niżej"}`);
  };
  // —— przeciąganie całej grupy za nagłówek ——
  const heads = useRef<Record<string, HTMLDivElement | null>>({});
  const withHeads = !!groupName && !blocks;
  // bloki listy: grupa (nagłówek + jej pola) albo pojedyncze pole bez grupy
  const blockList = (() => {
    const out: { g: string | null; start: number; end: number }[] = [];
    fields.forEach((f, i) => {
      const last = out[out.length - 1];
      if (f.group && last && last.g === f.group) last.end = i;
      else out.push({ g: f.group ?? null, start: i, end: i });
    });
    return out;
  })();
  const blockOf = (i: number) => blockList.findIndex((b) => i >= b.start && i <= b.end);
  const gst = useRef<{ from: number; startY: number; scroll0: number; tops: number[]; hs: number[]; y: number; cx?: number } | null>(null);
  // przechył przenoszonej grupy: nagłówek i pola obracają się wokół wspólnego środka grupy – jak jedna sztywna kartka
  const gOrigin = (el: HTMLElement | null) => {
    const s = gst.current;
    if (!gd || !s || !el) return undefined;
    const cy = s.tops[gd.from] + s.hs[gd.from] / 2;
    return `${(s.cx ?? 0) - el.offsetLeft}px ${cy - el.offsetTop}px`;
  };
  const [gd, setGd] = useState<{ from: number; to: number; dy: number } | null>(null);
  const gTarget = (dy: number) => {
    const s = gst.current!;
    const center = s.tops[s.from] + s.hs[s.from] / 2 + dy;
    return s.tops.filter((top, i) => i !== s.from && top + s.hs[i] / 2 < center).length;
  };
  const gUpdate = (y: number) => {
    const s = gst.current;
    if (!s) return;
    s.y = y;
    const dy = y + scrollTop() - (s.startY + s.scroll0);
    setGd({ from: s.from, to: gTarget(dy), dy });
  };
  const gAuto = () => {
    const s = gst.current;
    if (!s) return;
    const { edge, bottom } = edges();
    const moved = s.y - s.startY;
    const v =
      s.y < edge && moved < -12 ? -Math.min(20, 4 + Math.round((edge - s.y) / 4)) : s.y > bottom && moved > 12 ? Math.min(20, 4 + Math.round((s.y - bottom) / 4)) : 0;
    // w trakcie przewijania bez animacji przesuwania – inaczej przeciągane pole goni szczelinę i zostaje w tyle
    const list = scroller.current?.querySelector<HTMLElement>(".ui-tsl") ?? document.querySelector<HTMLElement>(".ui-tsl");
    if (list) list.toggleAttribute("data-scrolling", !!v);
    if (v) {
      scrollBy(v);
      // przeliczenie w tej samej klatce co przewinięcie – szczelina nie zostaje o klatkę w tyle za listą
      flushSync(() => gUpdate(s.y));
    }
    raf.current = requestAnimationFrame(gAuto);
  };
  const gStart = (g: string, e: React.PointerEvent) => {
    e.preventDefault();
    gBegin(g, e.clientY, e.currentTarget as HTMLElement, e.pointerId);
  };
  const gBegin = (g: string, clientY: number, target: HTMLElement, pointerId: number) => {
    noSelect(true);
    setTilt();
    try {
      target.setPointerCapture(pointerId);
    } catch {
      /* wskaźnik już zwolniony */
    }
    let el = target.parentElement;
    while (el && !(/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight)) el = el.parentElement;
    scroller.current = el;
    rows.current.length = fields.length;
    // blok od górnego marginesu pierwszego elementu do dolnego marginesu ostatniego (lista jest kolumną flex – marginesy się nie nakładają)
    const tops: number[] = [];
    const hs: number[] = [];
    blockList.forEach((b) => {
      const first = (b.g ? heads.current[b.g] : rows.current[b.start]) ?? rows.current[b.start];
      const last = rows.current[b.end];
      if (!first || !last) {
        tops.push(0);
        hs.push(64);
        return;
      }
      const top = first.offsetTop - parseFloat(getComputedStyle(first).marginTop);
      const bottom = last.offsetTop + last.offsetHeight + parseFloat(getComputedStyle(last).marginBottom);
      tops.push(top);
      hs.push(bottom - top);
    });
    inner.current = rows.current.map((r) => r?.offsetHeight ?? 64);
    mbs.current = rows.current.map((r) => (r ? parseFloat(getComputedStyle(r).marginBottom) : 0));
    const from = blockList.findIndex((b) => b.g === g);
    // środek grupy w poziomie – z nagłówka (pełna szerokość grupy), w tym samym układzie co offsetTop wierszy
    const hEl = heads.current[g];
    gst.current = { from, startY: clientY, scroll0: scrollTop(), tops, hs, y: clientY, cx: hEl ? hEl.offsetLeft + hEl.offsetWidth / 2 : 0 };
    setGd({ from, to: from, dy: 0 });
    navigator.vibrate?.(10);
    raf.current = requestAnimationFrame(gAuto);
  };
  const gEnd = () => {
    noSelect(false);
    settle();
    document.querySelector(".ui-tsl")?.removeAttribute("data-scrolling");
    // uchwyt ⋮⋮ nie zostaje z fokusem (obwódką) po puszczeniu
    if (document.activeElement instanceof HTMLElement && document.activeElement.classList.contains("ui-tsl-handle")) document.activeElement.blur();
    if (raf.current) cancelAnimationFrame(raf.current);
    if (frame.current.id !== null) {
      cancelAnimationFrame(frame.current.id);
      frame.current.id = null;
    }
    const d = gd;
    gst.current = null;
    setGd(null);
    if (d && d.to !== d.from) {
      onMoveGroup?.(d.from, d.to);
      const g = blockList[d.from]?.g;
      if (g) announce(`Grupa ${g} przeniesiona`);
    }
  };
  // przesunięcie bloku b w trakcie przeciągania grupy (przeciągana grupa stoi w szczelinie)
  const gShift = (b: number) => {
    const s = gst.current;
    if (!gd || !s) return 0;
    const { from, to } = gd;
    if (b === from) return (to > from ? s.tops[to] + s.hs[to] - s.hs[from] : s.tops[to]) - s.tops[from];
    const sp = to !== from ? spread(b, from, to) : 0;
    if (from < to && b > from && b <= to) return -s.hs[from] + sp;
    if (from > to && b < from && b >= to) return s.hs[from] + sp;
    return sp;
  };
  // grupa, przed którą (na końcu – za którą) stanie przeciągana grupa
  const gNeighbour = gd && gd.to !== gd.from ? blockList[gd.to < gd.from ? gd.to : gd.to + 1] ?? blockList[blockList.length - 1] : null;

  // nowe miejsce = liczba pozostałych wierszy, których środek leży nad środkiem przeciąganego (wiersze mają różne wysokości)
  const targetFor = (dy: number) => {
    const s = st.current!;
    const center = s.tops[s.from] + s.hs[s.from] / 2 + dy;
    return s.tops.filter((top, i) => i !== s.from && top + s.hs[i] / 2 < center).length;
  };
  const lastZone = useRef<{ from: number; to: number; side: -1 | 0 | 1 } | null>(null);
  const update = (y: number) => {
    const s = st.current;
    if (!s) return;
    s.y = y;
    const dy = y + scrollTop() - (s.startY + s.scroll0);
    const to = targetFor(dy);
    // palec poniżej ostatniego wiersza, nad polem „poza grupą”
    const endTop = endRef.current ? endRef.current.getBoundingClientRect().top : Infinity;
    const out = to === fields.length - 1 && y > endTop;
    // strefy na granicy grupy liczone z całego zakresu ruchu, w którym pole stoi w tej szczelinie
    // (od środka pola powyżej do środka pola poniżej – razem z nagłówkiem grupy między nimi):
    // jedna grupa – połowy (górna: grupa pola powyżej, dolna: pola poniżej);
    // dwie różne grupy – trzy części (koniec grupy wyżej · poza grupami · początek grupy niżej)
    const restIdx = fields.map((_, j) => j).filter((j) => j !== s.from);
    const a = restIdx[to - 1];
    const bIdx = restIdx[to];
    const mid = (j: number) => s.tops[j] + s.hs[j] / 2;
    const c = s.tops[s.from] + s.hs[s.from] / 2 + dy;
    const lo = a !== undefined ? mid(a) : c - s.hs[s.from];
    const hi = bIdx !== undefined ? mid(bIdx) : c + s.hs[s.from];
    const f = hi > lo ? (c - lo) / (hi - lo) : 0.5;
    const prevG = a !== undefined ? fields[a].group ?? null : null;
    const nxG = bIdx !== undefined ? fields[bIdx].group ?? null : null;
    const own = fields[s.from].group ?? null;
    const two = !!prevG && !!nxG && prevG !== nxG;
    const zone = (f: number, d: number): -1 | 0 | 1 => {
      let z: -1 | 0 | 1 = two ? (f < 0.35 ? -1 : f > 0.65 ? 1 : 0) : f < 0.5 ? -1 : f > 0.5 ? 1 : 0;
      // pole na swoim miejscu: zostaje w swojej grupie, dopóki nie ruszy się o 36 px w stronę granicy
      if (to === s.from) {
        const L = 36;
        const span = (hi - lo) * 0.3;
        if (own && own === prevG && own !== nxG) z = d < L ? -1 : two ? (d < L + span ? 0 : 1) : 1;
        else if (own && own === nxG && own !== prevG) z = d > -L ? 1 : two ? (d > -L - span ? 0 : -1) : -1;
        else if (!own && prevG !== nxG) z = d < -L && prevG ? -1 : d > L && nxG ? 1 : 0;
      }
      return z;
    };
    // łagodne przejście na granicy grupy: strefa zmienia się dopiero po wyraźnym przekroczeniu granicy (12 px) –
    // drobny ruch przy granicy nie przerzuca nagłówka grupy tam i z powrotem
    const H = 12;
    const m = hi > lo ? H / (hi - lo) : 0;
    let side = zone(f, dy);
    const last = lastZone.current;
    if (last && last.from === s.from && last.to === to && side !== last.side && (zone(f - m, dy - H) === last.side || zone(f + m, dy + H) === last.side)) side = last.side;
    lastZone.current = { from: s.from, to, side };
    // płynność jak w checklistach: pole idzie za palcem przez bezpośrednią zmianę stylu (bez przerysowania płótna
    // z prawdziwymi polami w każdej klatce); lista przelicza się tylko, gdy zmienia się miejsce docelowe lub grupa
    dyRef.current = dy;
    const el = rows.current[s.from];
    if (el) {
      el.style.transform = `translateY(${dy}px)`;
      // etykieta „Trafi do” w górnym rogu pola – przy górnym pasku (telefon) przechodzi na dół pola, żeby nie znikała
      const bar = document.querySelector<HTMLElement>(".mantine-AppShell-header")?.getBoundingClientRect().bottom ?? 0;
      el.toggleAttribute("data-label-below", el.getBoundingClientRect().top < bar + 32);
    }
    setDrag((prev) => (prev && prev.from === s.from && prev.to === to && prev.out === out && prev.side === side ? prev : { from: s.from, to, dy, out, side }));
  };
  const autoscroll = () => {
    const s = st.current;
    if (!s) return;
    const { edge, bottom } = edges();
    // przewijamy dopiero, gdy palec ruszył w stronę krawędzi – samo chwycenie wiersza przy dole ekranu niczego nie przesuwa
    const moved = s.y - s.startY;
    // im bliżej krawędzi, tym szybciej (4–20 px na klatkę)
    const v =
      s.y < edge && moved < -12 ? -Math.min(20, 4 + Math.round((edge - s.y) / 4)) : s.y > bottom && moved > 12 ? Math.min(20, 4 + Math.round((s.y - bottom) / 4)) : 0;
    // w trakcie przewijania bez animacji przesuwania – inaczej przeciągane pole goni szczelinę i zostaje w tyle
    const list = scroller.current?.querySelector<HTMLElement>(".ui-tsl") ?? document.querySelector<HTMLElement>(".ui-tsl");
    if (list) list.toggleAttribute("data-scrolling", !!v);
    if (v) {
      scrollBy(v);
      // przeliczenie w tej samej klatce co przewinięcie – szczelina nie zostaje o klatkę w tyle za listą
      flushSync(() => update(s.y));
    }
    raf.current = requestAnimationFrame(autoscroll);
  };
  const start = (i: number, e: React.PointerEvent) => {
    e.preventDefault();
    begin(i, e.clientY, e.currentTarget as HTMLElement, e.pointerId);
  };
  // przechył przenoszonego pola / grupy: na wąskim ekranie 1,5° / 1°, na szerszym mniejszy kąt, żeby krawędź
  // wychylała się zawsze o podobną liczbę pikseli (ok. 9 px pole, 6 px grupa – jak na telefonie w pionie)
  const setTilt = () => {
    const el = rootRef.current;
    if (!el) return;
    const w = Math.max(1, el.clientWidth);
    const deg = (max: number, px: number) => -Math.min(max, (Math.atan(px / w) * 180) / Math.PI);
    el.style.setProperty("--tilt-field", `${deg(1.5, 9).toFixed(2)}deg`);
    el.style.setProperty("--tilt-group", `${deg(1, 6).toFixed(2)}deg`);
  };
  const begin = (i: number, clientY: number, target: HTMLElement, pointerId: number) => {
    noSelect(true);
    setTilt();
    try {
      target.setPointerCapture(pointerId);
    } catch {
      /* wskaźnik już zwolniony */
    }
    let el = target.parentElement;
    while (el && !(/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight)) el = el.parentElement;
    scroller.current = el;
    rows.current.length = fields.length; // po zmianie listy (np. tryb „całe grupy”) zostają odwołania do starych wierszy
    // pozycja w liście (offsetTop) – bez wpływu przewijania i transformacji; ruch palca liczymy osobno (z poprawką na przewinięcie)
    const tops = rows.current.map((r) => (r ? r.offsetTop : 0));
    // wysokość razem z marginesami (bloki grup mają odstępy) – inaczej po przesunięciu zostaje pasek tła
    const outer = (r: HTMLDivElement | null) => {
      if (!r) return 64;
      const cs = getComputedStyle(r);
      return r.getBoundingClientRect().height + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom);
    };
    const hs = rows.current.map(outer);
    inner.current = rows.current.map((r) => r?.offsetHeight ?? 64);
    mbs.current = rows.current.map((r) => (r ? parseFloat(getComputedStyle(r).marginBottom) : 0));
    const btops = rows.current.map((r) => (r ? r.offsetTop - parseFloat(getComputedStyle(r).marginTop) : 0));
    const hds: Record<string, { top: number; h: number; mt: number }> = {};
    for (const [g, el] of Object.entries(heads.current)) {
      if (!el || !el.isConnected) continue;
      const cs = getComputedStyle(el);
      hds[g] = { top: el.offsetTop - parseFloat(cs.marginTop), h: el.offsetHeight + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom), mt: parseFloat(cs.marginTop) };
    }
    st.current = { from: i, startY: clientY, scroll0: scrollTop(), tops, hs, y: clientY, btops, heads: hds };
    dyRef.current = 0;
    setDrag({ from: i, to: i, dy: 0 });
    navigator.vibrate?.(10);
    raf.current = requestAnimationFrame(autoscroll);
  };
  // upuszczenie: lista od razu układa się w nowej kolejności – przez dwie klatki bez animacji przesuwania,
  // inaczej pola ruszają z pozycji liczonych dla starej kolejności i całość „przeskakuje”
  const settle = () => {
    const el = rootRef.current;
    if (!el) return;
    el.setAttribute("data-settling", "");
    requestAnimationFrame(() => requestAnimationFrame(() => el.removeAttribute("data-settling")));
  };
  // odłożenie (jak w checklistach): przeniesione pole dojeżdża z miejsca pod palcem na swoje nowe miejsce i prostuje się,
  // zamiast przeskoczyć. Pozycję pod palcem zapamiętujemy przed zmianą listy, ruch liczymy po niej (FLIP).
  const dropRef = useRef<{ key: string; top: number; rot: string } | null>(null);
  useLayoutEffect(() => {
    const dr = dropRef.current;
    if (!dr || drag) return;
    dropRef.current = null;
    const i = fields.findIndex((f) => f.key === dr.key);
    const el = rows.current[i];
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const dy = dr.top - el.getBoundingClientRect().top;
    if (Math.abs(dy) < 1 && dr.rot === "none") return;
    el.setAttribute("data-dropping", "");
    const a = el.animate(
      [
        { transform: `translateY(${dy}px)`, rotate: dr.rot === "none" ? "0deg" : dr.rot, boxShadow: "0 12px 32px rgba(0,0,0,.28)" },
        { transform: "none", rotate: "0deg", boxShadow: "0 0 0 rgba(0,0,0,0)" },
      ],
      { duration: 200, easing: "cubic-bezier(.22,.9,.3,1)" },
    );
    a.onfinish = a.oncancel = () => el.removeAttribute("data-dropping");
  });
  const end = () => {
    noSelect(false);
    {
      const d0 = drag;
      const el = d0 && rows.current[d0.from];
      if (d0 && el && fields[d0.from]) dropRef.current = { key: fields[d0.from].key, top: el.getBoundingClientRect().top, rot: getComputedStyle(el).rotate || "none" };
    }
    settle();
    document.querySelector(".ui-tsl")?.removeAttribute("data-scrolling");
    // uchwyt ⋮⋮ nie zostaje z fokusem (obwódką) po puszczeniu
    if (document.activeElement instanceof HTMLElement && document.activeElement.classList.contains("ui-tsl-handle")) document.activeElement.blur();
    if (raf.current) cancelAnimationFrame(raf.current);
    if (frame.current.id !== null) {
      cancelAnimationFrame(frame.current.id);
      frame.current.id = null;
    }
    const d = drag;
    st.current = null;
    setDrag(null);
    if (d) {
      if (blocks) {
        if (d.to !== d.from) onMove(d.from, d.to, null);
        return;
      }
      const g = d.out ? null : groupAt(d.from, d.to);
      if (d.to !== d.from || g !== (fields[d.from].group ?? null)) {
        onMove(d.from, d.to, g);
        announce(`${fields[d.from].label || "Pole"}: pozycja ${d.to + 1} z ${fields.length}, ${g ? `grupa ${g}` : "bez grupy"}`);
      }
    }
  };
  // —— płótno: chwyt za całe pole ——
  // mysz: przeciąganie zaczyna się po ruszeniu o 5 px (zwykły klik tylko wybiera pole);
  // dotyk: przytrzymanie 300 ms bez ruchu (ruch wcześniej = zwykłe przewijanie ekranu)
  const pending = useRef<{ i: number; g?: string; x: number; y: number; id: number; el: HTMLElement; touch: boolean; timer: number | null } | null>(null);
  const go = (p: { i: number; g?: string; y: number; id: number; el: HTMLElement }) => (p.g ? gBegin(p.g, p.y, p.el, p.id) : begin(p.i, p.y, p.el, p.id));
  const suppressClick = useRef(false);
  const cancelPending = () => {
    if (pending.current?.timer) window.clearTimeout(pending.current.timer);
    pending.current = null;
  };
  const cDown = (i: number, e: React.PointerEvent, g?: string) => {
    if (e.button !== 0 || st.current || gst.current) return;
    // klik w przycisk albo pole do wpisywania (menu grupy, zmiana nazwy) nie zaczyna przeciągania
    if ((e.target as HTMLElement).closest("button:not(.ui-tsl-ghead-btn), input, a, [role=menu]")) return;
    const touch = e.pointerType !== "mouse";
    suppressClick.current = false;
    // mysz: bez zaznaczania tekstu na stronie przy przeciąganiu
    if (!touch) e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    const p = { i, g, x: e.clientX, y: e.clientY, id: e.pointerId, el, touch, timer: null as number | null };
    if (touch)
      p.timer = window.setTimeout(() => {
        if (pending.current !== p) return;
        pending.current = null;
        suppressClick.current = true;
        go(p);
      }, 300);
    pending.current = p;
  };
  const cMove = (e: React.PointerEvent) => {
    if (st.current) {
      onFrame(e.clientY, update);
      return;
    }
    if (gst.current) {
      onFrame(e.clientY, gUpdate);
      return;
    }
    const p = pending.current;
    if (!p) return;
    const d = Math.hypot(e.clientX - p.x, e.clientY - p.y);
    if (p.touch) {
      if (d > 8) cancelPending(); // palec przewija ekran
      else p.y = e.clientY;
    } else if (d > 5) {
      cancelPending();
      suppressClick.current = true;
      go(p);
      onFrame(e.clientY, p.g ? gUpdate : update);
    }
  };
  const cUp = () => {
    cancelPending();
    if (st.current) end();
    if (gst.current) gEnd();
  };
  // czy kliknięcie trafiło w etykietę pola (pole jest nieaktywne – sprawdzamy położenie)
  const onLabel = (e: React.MouseEvent) => {
    const l = (e.currentTarget as HTMLElement).querySelector("label");
    if (!l) return false;
    const r = l.getBoundingClientRect();
    return e.clientX >= r.left - 4 && e.clientX <= r.right + 4 && e.clientY >= r.top - 4 && e.clientY <= r.bottom + 4;
  };
  // po rozpoczęciu przeciągania dotykiem ekran nie może się przewijać pod palcem
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el || !canvas) return;
    const stop = (e: TouchEvent) => {
      if (st.current || gst.current) e.preventDefault();
    };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => el.removeEventListener("touchmove", stop);
  }, [canvas]);
  // grupa po upuszczeniu: jeśli sąsiedzi są w tej samej grupie – ta grupa; na granicy – grupa, w którą się wjeżdża
  const groupAt = (from: number, to: number, side: -1 | 0 | 1 = drag?.side ?? 0) => {
    const rest = fields.filter((_, j) => j !== from);
    const prev = rest[to - 1]?.group ?? null;
    const nx = rest[to]?.group ?? null;
    if (prev === nx) return prev;
    if (side > 0) return nx;
    if (side < 0) return prev;
    // środek szczeliny między dwiema różnymi grupami – pole poza grupami
    if (prev && nx) return null;
    if (to === from) return fields[from].group ?? null;
    return to > from ? prev : nx;
  };
  // grupa, do której trafi przeciągane pole (jeśli inna niż jego obecna) – podświetlamy jej wiersze
  const target = drag && !blocks ? (drag.out ? null : groupAt(drag.from, drag.to)) : null;
  const joining = target && target !== (fields[drag?.from ?? -1]?.group ?? null) ? target : null;
  // tryb „całe grupy”: między którymi blokami stanie przeciągana grupa
  const blockSpot = (from: number, to: number) => {
    const rest = fields.filter((_, j) => j !== from);
    const name = (f?: TemplateField) => (f ? (f.key.startsWith("g:") ? `grupą „${f.label}”` : `„${f.label}”`) : null);
    const a = name(rest[to - 1]);
    const b = name(rest[to]);
    // krótko – opis musi zmieścić się w wysokości wiersza
    return b ? `Trafi przed ${b}` : a ? `Trafi na koniec, za ${a}` : "";
  };
  // tryb „całe grupy”: grupa, przed którą (albo na końcu – za którą) stanie przeciągany blok
  const blockTarget = (() => {
    if (!drag || !blocks || drag.to === drag.from) return -1;
    const { from, to } = drag;
    const next = to < from ? to : to + 1; // indeks w pierwotnej liście
    return next < fields.length ? next : to < from ? to - 1 : fields.length - 1 === from ? -1 : fields.length - 1;
  })();
  // pole przeciągane na sam koniec listy (za ostatnie pole bez grupy)
  const fieldAtEnd = !!drag && !blocks && !drag.out && drag.to !== drag.from && drag.to === fields.length - 1;
  const blockAtEnd = !!drag && !!blocks && drag.to !== drag.from && drag.to === fields.length - 1;
  // sąsiedzi szczeliny odsuwają się dodatkowo o 4 px – pole wchodzi w lekko rozszerzoną przestrzeń
  const SPREAD = 4;
  // wszystko pod szczeliną zsuwa się o 2×SPREAD (szczelina rośnie w dół, nic nie nachodzi na sąsiadów)
  const spread = (i: number, from: number, to: number) => ((i < from ? i : i - 1) >= to ? 2 * SPREAD : 0);
  // przeciągana grupa: jej ostatnie pole rośnie o 2×SPREAD i wypełnia poszerzoną szczelinę
  const gGrow = (i: number) => !!gd && !!gst.current && gd.to !== gd.from && blockList[gd.from]?.end === i && !!fields[i].group;
  const spreading = !!drag && drag.to !== drag.from && !drag.out;
  const shift = (i: number) => {
    if (!drag || i === drag.from) return 0;
    const h = st.current?.hs[drag.from] ?? 64;
    const sp = drag.to !== drag.from && !drag.out ? spread(i, drag.from, drag.to) : 0;
    if (drag.from < drag.to && i > drag.from && i <= drag.to) return -h + sp;
    if (drag.from > drag.to && i < drag.from && i >= drag.to) return h + sp;
    return sp;
  };

  // płótno: w trakcie przeciągania lista ułożona dokładnie tak, jak będzie po upuszczeniu – razem z nagłówkami grup
  // (pole wchodzące do grupy jako pierwsze stoi pod jej nagłówkiem, pole poza grupą – nad nim)
  const sim = (() => {
    const s = st.current;
    if (!canvas || !drag || blocks || drag.out || !s?.btops || !s.heads) return null;
    const { from, to } = drag;
    const g = groupAt(from, to);
    const seq: ({ t: "r"; i: number } | { t: "h"; g: string })[] = [];
    let last: string | null = null;
    const push = (i: number, grp: string | null) => {
      if (withHeads && grp && grp !== last && s.heads![grp]) seq.push({ t: "h", g: grp });
      seq.push({ t: "r", i });
      last = grp;
    };
    const rest = fields.map((_, i) => i).filter((i) => i !== from);
    for (let k = 0; k <= rest.length; k++) {
      if (k === to) push(from, g);
      if (k < rest.length) push(rest[k], fields[rest[k]].group ?? null);
    }
    const natural = (e: (typeof seq)[number]) => (e.t === "r" ? s.btops![e.i] : s.heads![e.g].top);
    // ostatnie pole każdej grupy w nowym układzie (także przeciągane) – po nim przerwa jak pod ramką grupy
    const rowsSeq = seq.filter((e): e is { t: "r"; i: number } => e.t === "r").map((e) => e.i);
    const grpOf = (i: number | undefined) => (i === undefined ? null : i === from ? g : fields[i].group ?? null);
    const lastIn = new Set<number>();
    rowsSeq.forEach((i, k) => {
      const gi = grpOf(i);
      if (gi && grpOf(rowsSeq[k + 1]) !== gi) lastIn.add(i);
    });
    const GAP = 16; // --s-4: odstęp między grupą a polami (jak w formularzu „Nowy dokument”)
    let cur = Math.min(...[...s.btops!.filter((_, i) => i < fields.length), ...Object.values(s.heads!).map((h) => h.top)]);
    const rowY: Record<number, number> = {};
    const headY: Record<string, number> = {};
    // miejsce przenoszonego pola w grupie – wypełniamy je tłem i ramką grupy, żeby grupa nie miała przerwy
    let slot: { top: number; h: number; g: string | null; last: boolean } | null = null;
    for (const e of seq) {
      if (e.t === "r") {
        if (e.i === from) slot = { top: cur, h: s.hs[from] - (mbs.current[from] ?? 0) + (spreading ? 2 * SPREAD : 0), g, last: lastIn.has(from) };
        rowY[e.i] = cur - natural(e);
        cur += s.hs[e.i] - (mbs.current[e.i] ?? 0) + (lastIn.has(e.i) ? GAP : 0) + (e.i === from && spreading ? 2 * SPREAD : 0);
      } else {
        // odstęp nad grupą: 16 px, chyba że tuż wyżej kończy się inna grupa (jej odstęp już jest) albo to początek listy
        const k = seq.indexOf(e);
        const before = seq[k - 1];
        const mtV = !before || (before.t === "r" && lastIn.has(before.i)) ? 0 : GAP;
        const hd = s.heads![e.g];
        headY[e.g] = cur + mtV - (hd.top + hd.mt);
        cur += mtV + hd.h - hd.mt;
      }
    }
    lastIn.delete(from);
    return { rowY, headY, lastIn, slot };
  })();

  return (
    <div ref={rootRef} className="ui-group ui-tsl" data-canvas={canvas || undefined} data-dragging={drag || gd ? true : undefined}>
      {sim?.slot?.g && (
        <div
          className="ui-tsl-slot"
          aria-hidden
          data-target={(drag && sim.slot.g !== (fields[drag.from]?.group ?? null)) || undefined}
          data-last={sim.slot.last || undefined}
          style={{ transform: `translateY(${sim.slot.top}px)`, height: sim.slot.h }}
        />
      )}
      {fields.map((f, i) => (
        <Fragment key={f.key}>
        {withHeads && f.group && fields[i - 1]?.group !== f.group && (
          <div
            ref={(el) => {
              heads.current[f.group!] = el;
            }}
            className="ui-tsl-ghead"
            data-lifted={(gd && blockList[gd.from]?.g === f.group) || undefined}
            data-gone={(sim && sim.headY[f.group!] === undefined) || undefined}
            data-target={(gNeighbour?.g === f.group && blockList[gd!.from]?.g !== f.group) || (joining === f.group) || undefined}
            style={{ transform: gd ? `translateY(${gShift(blockOf(i))}px)` : sim ? `translateY(${sim.headY[f.group!] ?? 0}px)` : drag ? `translateY(${drag.from > drag.to && drag.to === i ? 0 : shift(i)}px)` : undefined , transformOrigin: gd && blockList[gd.from]?.g === f.group ? gOrigin(heads.current[f.group!]) : undefined }}
            data-grab={(canvas && !fixedGroups) || undefined}
            onPointerDown={canvas && !fixedGroups ? (e) => cDown(i, e, f.group!) : undefined}
            onPointerMove={canvas && !fixedGroups ? cMove : undefined}
            onPointerUp={canvas && !fixedGroups ? cUp : undefined}
            onPointerCancel={canvas && !fixedGroups ? cUp : undefined}
            onClickCapture={(e) => {
              if (suppressClick.current) {
                suppressClick.current = false;
                e.stopPropagation();
              }
            }}
            onContextMenu={canvas ? (e) => e.preventDefault() : undefined}
          >
            {!canvas && (
            <span
              className="ui-tsl-handle"
              role="button"
              tabIndex={0}
              aria-label={`Grupa ${f.group}: przeciągnij albo użyj strzałek w górę i w dół`}
              title="Przeciągnij albo użyj strzałek ↑ ↓"
              data-handle={`g:${f.group}`}
              onKeyDown={(e) => {
                if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                e.preventDefault();
                gKeyStep(f.group!, e.key === "ArrowUp" ? -1 : 1);
              }}
              onPointerDown={(e) => gStart(f.group!, e)}
              onPointerMove={(e) => gst.current && onFrame(e.clientY, gUpdate)}
              onPointerUp={gEnd}
              onPointerCancel={gEnd}
            >
              <IconGripVertical size={20} aria-hidden />
            </span>
            )}
            <div
              className="ui-tsl-ghead-name"
              {...(canvas
                ? {
                    role: "button",
                    tabIndex: 0,
                    "aria-roledescription": "Grupa do przenoszenia",
                    "aria-label": `Grupa ${f.group}. Strzałki w górę i w dół przenoszą całą grupę.`,
                    "data-handle": `g:${f.group}`,
                    onKeyDown: (e: React.KeyboardEvent) => {
                      if (e.target !== e.currentTarget || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                      e.preventDefault();
                      gKeyStep(f.group!, e.key === "ArrowUp" ? -1 : 1);
                    },
                  }
                : {})}
            >
              {/* w trakcie przeciągania nagłówek się nie zmienia (inny tekst = inna wysokość = grupa wjeżdża na sąsiada); cel pokazuje podświetlenie */}
              {groupName!(f.group)}
            </div>
            {groupActions?.(f.group)}
          </div>
        )}
        <div
          key={f.key}
          ref={(el) => {
            rows.current[i] = el;
          }}
          className="ui-tsl-row"
          data-ingroup={!!f.group || undefined}
          data-block={(blocks && f.key.startsWith("g:")) || undefined}
          data-target={(joining && f.group === joining && drag?.from !== i) || (blockTarget === i && (f.key.startsWith("g:") || blockAtEnd)) || (!canvas && fieldAtEnd && i === fields.length - 1 && !f.group) || (!!gNeighbour && blockOf(i) === blockList.indexOf(gNeighbour) && gd!.from !== blockOf(i)) || undefined}
          data-joining={(joining && drag?.from === i) || undefined}
          data-leaving={(drag?.from === i && !!f.group && !target) || undefined}
          data-gfirst={(f.group && fields[i - 1]?.group !== f.group) || undefined}
          data-glast={(f.group && fields[i + 1]?.group !== f.group) || undefined}
          data-sglast={(sim && sim.lastIn.has(i) && !(f.group && fields[i + 1]?.group !== f.group)) || undefined}
          data-lifted={drag?.from === i || undefined}
          data-selected={(selected === i && !drag && !gd) || undefined}
          data-glifted={(gd && gd.from === blockOf(i) && !!f.group) || undefined}
          data-headed={(withHeads && !!f.group) || undefined}
          style={{
            transform: gd ? `translateY(${gShift(blockOf(i))}px)` : sim ? `translateY(${sim.rowY[i] ?? 0}px)` : drag ? `translateY(${drag.from === i ? dyRef.current : shift(i)}px)` : undefined,
            transformOrigin: gd && gd.from === blockOf(i) && f.group ? gOrigin(rows.current[i]) : undefined,
            // przeciągany wiersz zachowuje swoją wysokość, a w poszerzonej szczelinie wypełnia ją całą (ramka grupy się nie przerywa)
            // przeciągane pole idzie za palcem (jak w checklistach) – zachowuje swoją wysokość; szczelinę robią sąsiedzi
            height:
              drag?.from === i && st.current
                ? inner.current[i]
                : gGrow(i)
                  ? inner.current[i] + 2 * SPREAD
                  : undefined,
            // powiększenie nie może przesuwać reszty listy w układzie strony (przesunięcia liczymy sami)
            // powiększenie o 2×SPREAD nie przesuwa reszty listy: od pierwotnego dolnego marginesu odejmujemy tyle samo
            marginBottom: gGrow(i) ? (mbs.current[i] ?? 0) - 2 * SPREAD : undefined,
          }}
        >
          {!canvas && (
          <span
            className="ui-tsl-handle"
            role="button"
            tabIndex={0}
            aria-label={`${f.label || "Pole"}: przeciągnij albo użyj strzałek w górę i w dół`}
            title="Przeciągnij albo użyj strzałek ↑ ↓"
            data-handle={f.key}
            onKeyDown={(e) => {
              if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
              e.preventDefault();
              keyStep(i, e.key === "ArrowUp" ? -1 : 1);
            }}
            onPointerDown={(e) => start(i, e)}
            onPointerMove={(e) => st.current && onFrame(e.clientY, update)}
            onPointerUp={end}
            onPointerCancel={end}
          >
            <IconGripVertical size={20} aria-hidden />
          </span>
          )}
          {canvas && !replaceBody?.(f, i) ? (
            <div
              className="ui-tsl-body ui-tsl-cbody"
              role="button"
              tabIndex={0}
              aria-roledescription="Pole do przenoszenia"
              aria-label={`${f.label || "Pole"}${selected === i ? ", wybrane" : ""}. Strzałki w górę i w dół przenoszą pole.`}
              aria-current={selected === i || undefined}
              title="Kliknij, aby wybrać. Przeciągnij, aby przenieść."
              data-handle={f.key}
              onPointerDown={(e) => cDown(i, e)}
              onPointerMove={cMove}
              onPointerUp={cUp}
              onPointerCancel={() => {
                cancelPending();
                if (st.current) end();
              }}
              onContextMenu={(e) => e.preventDefault()}
              onClick={(e) => {
                if (suppressClick.current) {
                  suppressClick.current = false;
                  return;
                }
                if (drag) return;
                if (selected === i && onLabelEdit && onLabel(e)) onLabelEdit(i);
                else onOpen(i);
              }}
              onDoubleClick={(e) => onLabelEdit && onLabel(e) && onLabelEdit(i)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === "F2" && onLabelEdit) {
                  e.preventDefault();
                  onLabelEdit(i);
                  return;
                }
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onOpen(i);
                }
                if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                e.preventDefault();
                keyStep(i, e.key === "ArrowUp" ? -1 : 1);
              }}
            >
              {renderBody?.(f, i)}
              {/* podpis tylko przy zmianie grupy – przenoszenie w obrębie tej samej grupy (albo poza grupami) go nie pokazuje */}
              {drag?.from === i && (drag.out ? null : groupAt(drag.from, drag.to)) !== (f.group ?? null) && (
                <span className="ui-tpl-meta ui-tsl-target">{`Trafi do: ${(drag.out ? null : groupAt(drag.from, drag.to)) ?? "bez grupy"}`}</span>
              )}
            </div>
          ) : replaceBody?.(f, i) ?? (
          <UnstyledButton className="ui-tsl-body" onClick={() => !drag && onOpen(i)} aria-current={selected === i || undefined}>
            {renderBody && drag?.from !== i ? renderBody(f, i) : <span className="ui-tpl-name">{f.label || "Bez etykiety"}</span>}
            {/* w trakcie przeciągania opis zastępuje grupa docelowa – wysokość wiersza się nie zmienia, więc pasuje do szczeliny */}
            {drag?.from === i && blocks ? (
              <span className="ui-tpl-meta ui-tsl-target">{blockSpot(drag.from, drag.to)}</span>
            ) : drag?.from === i && !blocks ? (
              <span className="ui-tpl-meta ui-tsl-target">{fieldAtEnd && !groupAt(drag.from, drag.to) ? `Trafi na koniec, za „${fields[fields.length - 1]?.label}”` : `Trafi do: ${(drag.out ? null : groupAt(drag.from, drag.to)) ?? "bez grupy"}`}</span>
            ) : renderBody ? null : (
              <span className="ui-tpl-meta">{describe(f)}</span>
            )}
          </UnstyledButton>
          )}
          {!canvas && <IconChevronRight size={18} className="ui-tpe-grip" aria-hidden />}
        </div>
        </Fragment>
      ))}
      {/* płótno: koniec listy za grupą obsługują strefy granicy grupy (dolna połowa = poza grupą) */}
      {drag && !blocks && !canvas && fields[fields.length - 1]?.group && (
        <div ref={endRef} className="ui-tpe-endzone" data-drop={drag.out ? "out" : undefined}>
          Przeciągnij tutaj, aby odłożyć pole na koniec, poza grupą
        </div>
      )}
    </div>
  );
}

/** Zwraca dzieci z poprzedniego rysowania, dopóki `deps` się nie zmienią (płynność przeciągania – ciężki panel boczny stoi). */
const Frozen = memo(
  ({ children }: { deps: unknown[]; children: ReactNode }) => <>{children}</>,
  (a, b) => a.deps.length === b.deps.length && a.deps.every((d, i) => Object.is(d, b.deps[i])),
);

/** Przypisuje polom `keys` grupę `name` (pola, które były w grupie `old`, a nie są zaznaczone – bez grupy) i ustawia członków grupy kolejno, w miejscu pierwszego z nich. */
export function applyGroup(fields: TemplateField[], name: string, keys: string[], old?: string | null): TemplateField[] {
  const set = new Set(keys);
  const next = fields.map((f) => (set.has(f.key) ? { ...f, group: name } : old && f.group === old ? { ...f, group: null } : f));
  const first = next.findIndex((f) => set.has(f.key));
  if (first < 0) return next;
  const members = next.filter((f) => set.has(f.key));
  const rest = next.filter((f) => !set.has(f.key));
  const at = next.slice(0, first).filter((f) => !set.has(f.key)).length;
  return [...rest.slice(0, at), ...members, ...rest.slice(at)];
}

/** Okienko „Nowa grupa” / „Edytuj grupę”: nazwa + zaznaczenie pól, które do niej należą. */
export function GroupDialog({
  opened,
  onClose,
  fields,
  editing,
  initialKeys,
  onApply,
}: {
  opened: boolean;
  onClose: () => void;
  fields: TemplateField[];
  editing?: string | null;
  initialKeys?: string[];
  onApply: (fields: TemplateField[]) => void;
}) {
  const [name, setName] = useState("");
  const [keys, setKeys] = useState<string[]>([]);
  useEffect(() => {
    if (!opened) return;
    setName(editing ?? "");
    setKeys(editing ? fields.filter((f) => f.group === editing).map((f) => f.key) : (initialKeys ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);
  const clash = !!name.trim() && name.trim() !== editing && fields.some((f) => f.group === name.trim());
  return (
    <FormDialog
      opened={opened}
      onClose={onClose}
      title={editing ? "Edytuj grupę" : "Nowa grupa"}
      subtitle="Wspólny nagłówek w formularzu"
      dirty={false}
      primary={{
        label: editing ? "Zapisz grupę" : "Utwórz grupę",
        disabled: !name.trim() || keys.length === 0 || clash,
        onClick: () => {
          onApply(applyGroup(fields, name.trim(), keys, editing));
          onClose();
        },
      }}
    >
      <TextInput label="Nazwa grupy" placeholder="Np. Adres zamieszkania" value={name} onChange={(e) => setName(e.currentTarget.value)} error={clash ? "Taka grupa już jest – wybierz ją w polu „Grupa” albo użyj innej nazwy." : undefined} data-autofocus />
      <Checkbox.Group label="Pola w grupie" description="Zaznaczone pola zostaną ustawione kolejno, w miejscu pierwszego z nich." value={keys} onChange={setKeys} mt="md">
        <div className="ui-group-pick">
          {fields.map((f) => (
            <Checkbox key={f.key} value={f.key} label={f.label || f.key} description={f.group && f.group !== editing ? `Teraz: ${f.group}` : undefined} />
          ))}
        </div>
      </Checkbox.Group>
    </FormDialog>
  );
}

/** Przesuwa całą grupę o jeden blok w górę lub w dół (blok = inna grupa albo pojedyncze pole bez grupy). */
export function moveGroupBy(fields: TemplateField[], g: string, dir: -1 | 1): TemplateField[] {
  const blocks: TemplateField[][] = [];
  for (const f of fields) {
    const last = blocks[blocks.length - 1];
    if (f.group && last && last[0].group === f.group) last.push(f);
    else blocks.push([f]);
  }
  const i = blocks.findIndex((b) => b[0].group === g);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= blocks.length) return fields;
  [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
  return blocks.flat();
}
