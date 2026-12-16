import { TimeField } from "../components/TimeField";
import type { ReactNode } from "react";
import {
  Anchor,
  Group,
  SegmentedControl,
  Select,
  Slider,
  Switch,
  Stack,
  Text,
  useMantineColorScheme,
  type MantineColorScheme,
} from "@mantine/core";
import { IconDeviceDesktop, IconMoon, IconSun } from "@tabler/icons-react";
import { api } from "../api";
import { useAuth } from "../auth";
import { useNavPref, type NavSide } from "../components/AppLayout";
import { PageHead, PageTitle, Section } from "../components/Mobile";
import { useIsPhone } from "../lib/device";
import { useT } from "../lib/i18n";
import { homeFor, startScreensFor } from "../lib/startScreen";
import {
  EMP_COLS,
  EMP_PHONES,
  empCols,
  empPhones,
  type EmpCol,
  type EmpPhone,
} from "../lib/empCols";
import { IconCheck } from "@tabler/icons-react";
import { ColumnsEditor } from "../components/ColumnsEditor";
import { playChime } from "../lib/sound";
import { dockLook, dockSplit, type DockPrefs } from "../lib/dock";

/** Ustawienia wyglądu i wygody – zapamiętane na koncie (ekran startowy, strona menu) albo w przeglądarce (motyw, tryb menu). */
export function SettingsPage() {
  const t = useT();
  const phone = useIsPhone();
  const { me, setMe, hasRole } = useAuth();
  const nav = useNavPref();
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const size = phone ? "md" : "sm";
  const screens = startScreensFor(me?.user.role);
  const start =
    me?.prefs?.start && screens.some((s) => s.to === me.prefs?.start)
      ? me.prefs.start
      : homeFor(me?.user.role);

  const sections: {
    key: string;
    title: string;
    desc: string;
    body: ReactNode;
  }[] = [];
  if (me && screens.length > 1)
    sections.push({
      key: "start",
      title: t("Ekran startowy"),
      desc: t(
        hasRole("employee")
          ? "Otwiera się po wejściu do aplikacji. Później „Start” w menu działa jak zwykle."
          : "Otwiera się po wejściu do aplikacji. Później „Dziś” w menu działa jak zwykle.",
      ),
      body: (
        <Select
          size={size}
          aria-label={t("Ekran startowy")}
          allowDeselect={false}
          value={start}
          data={screens.map((s) => ({ value: s.to, label: t(s.label) }))}
          onChange={(v) => {
            if (!v) return;
            setMe({ ...me, prefs: { ...me.prefs, start: v } });
            void api("/auth/prefs", {
              method: "PATCH",
              body: { start: v === homeFor(me.user.role) ? null : v },
            }).catch(() => undefined);
          }}
        />
      ),
    });
  sections.push({
    key: "theme",
    title: t("Motyw"),
    desc: t("„System” dopasowuje się do ustawień urządzenia."),
    body: (
      <SegmentedControl
        fullWidth
        size={size}
        aria-label={t("Motyw")}
        value={colorScheme}
        onChange={(v) => setColorScheme(v as MantineColorScheme)}
        data={[
          {
            value: "light",
            label: (
              <Group gap={4} justify="center" wrap="nowrap">
                <IconSun size={16} /> {t("Jasny")}
              </Group>
            ),
          },
          {
            value: "dark",
            label: (
              <Group gap={4} justify="center" wrap="nowrap">
                <IconMoon size={16} /> {t("Ciemny")}
              </Group>
            ),
          },
          {
            value: "auto",
            label: (
              <Group gap={4} justify="center" wrap="nowrap">
                <IconDeviceDesktop size={16} /> {t("System")}
              </Group>
            ),
          },
        ]}
      />
    ),
  });
  if (me) {
    const ring = me.prefs?.sound_ring ?? 70;
    const msgOn = me.prefs?.sound_msg ?? true;
    const ringText = ring === 0 ? t("Bez dźwięku") : `${ring}%`;
    sections.push({
      key: "sound",
      title: t("Dźwięki"),
      desc: t(
        "Dzwonek rozmowy głosowej i krótki sygnał nowej wiadomości, gdy aplikacja jest otwarta. Na telefonie przy dzwonieniu jest też wibracja.",
      ),
      body: (
        <>
          <div>
            <Group justify="space-between" wrap="nowrap" gap="sm">
              <Text size="md">{t("Głośność dzwonka")}</Text>
              <Text size="md" c="dimmed">
                {ringText}
              </Text>
            </Group>
            <Slider
              mt="xs"
              value={ring}
              label={null}
              thumbLabel={t("Głośność dzwonka")}
              onChange={(v) =>
                setMe({ ...me, prefs: { ...me.prefs, sound_ring: v } })
              }
              onChangeEnd={(v) => {
                void api("/auth/prefs", {
                  method: "PATCH",
                  body: { sound_ring: v },
                }).catch(() => undefined);
                playChime(v);
              }}
            />
            <Group justify="space-between" mt={4}>
              <Text size="xs" c="dimmed">
                {t("Bez dźwięku")}
              </Text>
              <Text size="xs" c="dimmed">
                {t("Najgłośniej")}
              </Text>
            </Group>
          </div>
          {hasRole("admin", "hr", "employee") && (
            <Switch
              size="md"
              checked={msgOn}
              onChange={(e) => {
                const on = e.currentTarget.checked;
                setMe({ ...me, prefs: { ...me.prefs, sound_msg: on } });
                void api("/auth/prefs", {
                  method: "PATCH",
                  body: { sound_msg: on },
                }).catch(() => undefined);
                if (on) playChime(ring || 70);
              }}
              label={t("Sygnał nowej wiadomości")}
              description={t("Gdy aplikacja jest otwarta na ekranie.")}
              labelPosition="left"
              styles={{
                body: { justifyContent: "space-between" },
                labelWrapper: { flex: 1 },
              }}
            />
          )}
        </>
      ),
    });
  }
  if (me)
    sections.push({
      key: "motion",
      title: t("Ruch"),
      desc: t(
        "„Ograniczony” – bez animacji, przejść i powiększania ikon na pasku, także gdy system tego nie wymaga.",
      ),
      body: (
        <SegmentedControl
          fullWidth
          size={size}
          aria-label={t("Ruch")}
          value={me.prefs?.motion ?? "system"}
          onChange={(v) => {
            const next = v === "reduce" ? "reduce" : null;
            setMe({ ...me, prefs: { ...me.prefs, motion: next ?? undefined } });
            void api("/auth/prefs", {
              method: "PATCH",
              body: { motion: next },
            }).catch(() => undefined);
          }}
          data={[
            { value: "system", label: t("Jak w systemie") },
            { value: "reduce", label: t("Ograniczony") },
          ]}
        />
      ),
    });
  if (me && !hasRole("employee")) {
    const sw = (
      key: "call_note" | "call_note_missed",
      label: string,
      desc: string,
    ) => (
      <Switch
        size="md"
        checked={me.prefs?.[key] ?? true}
        onChange={(e) => {
          const v = e.currentTarget.checked;
          setMe({ ...me, prefs: { ...me.prefs, [key]: v } });
          void api("/auth/prefs", {
            method: "PATCH",
            body: { [key]: v ? null : false },
          }).catch(() => undefined);
        }}
        label={t(label)}
        description={t(desc)}
      />
    );
    sections.push({
      key: "callnote",
      title: t("Rozmowy głosowe"),
      desc: t("Co dzieje się po zakończeniu rozmowy, do której dzwonisz."),
      body: (
        <>
          {sw(
            "call_note",
            "Notatka po odebranej rozmowie",
            "Od razu otwiera się okno, w którym zapiszesz notatkę.",
          )}
          {sw(
            "call_note_missed",
            "Notatka po nieodebranej rozmowie",
            "Także gdy nikt nie odbierze albo rozmowa zostanie odrzucona.",
          )}
        </>
      ),
    });
  }
  if (me && hasRole("admin", "hr")) {
    const quiet = me.prefs?.quiet;
    const saveQuiet = (q: typeof quiet | null) => {
      setMe({ ...me, prefs: { ...me.prefs, quiet: q ?? undefined } });
      void api("/auth/prefs", { method: "PATCH", body: { quiet: q } }).catch(
        () => undefined,
      );
    };
    sections.push({
      key: "quiet",
      title: t("Godziny ciszy"),
      desc: t(
        "Po pracy nie dostajesz powiadomień o wiadomościach, a pracownicy nie widzą „Kadry · dostępne teraz”, gdy masz otwartą aplikację. Czas polski.",
      ),
      body: (
        <>
          <Switch
            size="md"
            checked={!!quiet}
            onChange={(e) =>
              saveQuiet(
                e.currentTarget.checked
                  ? { start: "17:00", end: "08:00", weekend: true }
                  : null,
              )
            }
            label={t("Włącz godziny ciszy")}
          />
          {quiet && (
            <>
              <Group gap="sm" wrap="nowrap" align="flex-end">
                <TimeField
                  size={size}
                  label={t("Od")}
                  minuteStep={15}
                  value={quiet.start}
                  onChange={(v) => v && saveQuiet({ ...quiet, start: v })}
                  style={{ flex: 1 }}
                />
                <TimeField
                  size={size}
                  label={t("Do")}
                  minuteStep={15}
                  value={quiet.end}
                  onChange={(v) => v && saveQuiet({ ...quiet, end: v })}
                  style={{ flex: 1 }}
                />
              </Group>
              <Switch
                size="md"
                checked={quiet.weekend}
                onChange={(e) =>
                  saveQuiet({ ...quiet, weekend: e.currentTarget.checked })
                }
                label={t("Cały weekend")}
                description={t("Sobota i niedziela bez powiadomień.")}
              />
            </>
          )}
        </>
      ),
    });
  }
  if (!phone && me && hasRole("admin", "hr"))
    sections.push({
      key: "msgtab",
      title: t("Wiadomości – zakładka na start"),
      desc: t(
        "Która zakładka otwiera się po wejściu do Wiadomości. „Automatycznie” – „Bez odpowiedzi”, gdy coś czeka, inaczej „W toku”.",
      ),
      body: (
        <Select
          size={size}
          aria-label={t("Zakładka na start")}
          allowDeselect={false}
          value={me.prefs?.msg_tab ?? "auto"}
          data={[
            { value: "auto", label: t("Automatycznie") },
            { value: "new", label: t("Bez odpowiedzi") },
            { value: "in_progress", label: t("W toku") },
            { value: "done", label: t("Zakończone") },
          ]}
          onChange={(v) => {
            const next =
              v && v !== "auto" ? (v as "new" | "in_progress" | "done") : null;
            setMe({
              ...me,
              prefs: { ...me.prefs, msg_tab: next ?? undefined },
            });
            void api("/auth/prefs", {
              method: "PATCH",
              body: { msg_tab: next },
            }).catch(() => undefined);
          }}
        />
      ),
    });
  if (!phone && me)
    sections.push({
      key: "density",
      title: t("Gęstość list"),
      desc: t(
        "„Zwarta” – niższe wiersze, na ekranie mieści się więcej osób. Na telefonie zawsze wygodna.",
      ),
      body: (
        <SegmentedControl
          fullWidth
          size={size}
          aria-label={t("Gęstość list")}
          value={me.prefs?.density ?? "comfortable"}
          onChange={(v) => {
            const next = v === "compact" ? "compact" : null;
            setMe({
              ...me,
              prefs: { ...me.prefs, density: next ?? undefined },
            });
            void api("/auth/prefs", {
              method: "PATCH",
              body: { density: next },
            }).catch(() => undefined);
          }}
          data={[
            { value: "comfortable", label: t("Wygodna") },
            { value: "compact", label: t("Zwarta") },
          ]}
        />
      ),
    });
  if (nav)
    sections.push({
      key: "nav",
      title: t("Menu"),
      desc: t(
        "Po lewej, po prawej albo u dołu ekranu – zapisuje się na koncie. Menu z boku: „Automatycznie” zwija je do ikon, gdy okno jest wąskie.",
      ),
      body: (
        <Stack gap="sm">
          <SegmentedControl
            fullWidth
            size={size}
            aria-label={t("Położenie menu")}
            value={nav.side}
            onChange={(v) => nav.onSide(v as NavSide)}
            data={[
              { value: "left", label: t("Po lewej") },
              { value: "right", label: t("Po prawej") },
              { value: "dock", label: t("U dołu") },
            ]}
          />
          {nav.side !== "dock" && (
            <SegmentedControl
              fullWidth
              size={size}
              aria-label={t("Rodzaj menu")}
              value={nav.value}
              onChange={(v) => nav.onChange(v as "auto" | "rail" | "full")}
              data={[
                { value: "auto", label: t("Automatycznie") },
                { value: "full", label: t("Pełne") },
                { value: "rail", label: t("Ikony") },
              ]}
            />
          )}
        </Stack>
      ),
    });

  // przypięte pozycje menu bocznego (komputer): kolejność i wybór także bez najeżdżania (tablet)
  if (!phone && me && nav?.items && nav.side !== "dock") {
    const items = nav.items.filter((i) => i.group);
    const pins = (me.prefs?.pins ?? []).filter((p) =>
      items.some((i) => i.to === p),
    );
    sections.push({
      key: "pins",
      title: t("Przypięte w menu"),
      desc: t(
        "Przypięte pozycje stoją na górze menu bocznego. Przypinasz też gwiazdką przy pozycji w menu.",
      ),
      body: (
        <ColumnsEditor
          on={pins}
          hidden={items.map((i) => i.to).filter((k) => !pins.includes(k))}
          label={(k) => t(items.find((i) => i.to === k)!.label)}
          groups={[t("Przypięte"), t("W swoich grupach")]}
          ariaLabel={t("Przypięte w menu")}
          meta={(k) => t(items.find((i) => i.to === k)?.group ?? "")}
          onChange={(next) => {
            setMe({
              ...me,
              prefs: { ...me.prefs, pins: next.length ? next : undefined },
            });
            void api("/auth/prefs", {
              method: "PATCH",
              body: { pins: next.length ? next : null },
            }).catch(() => undefined);
          }}
        />
      ),
    });
  }

  // pasek u dołu: wygląd i ikony (tylko gdy wybrany)
  if (nav?.side === "dock" && me && nav.items) {
    const look = dockLook(me.prefs);
    const items = nav.items;
    const split = dockSplit(items, me.prefs?.dock_items);
    const local = (p: DockPrefs) =>
      setMe({ ...me, prefs: { ...me.prefs, ...p } });
    const store = (p: DockPrefs | Record<string, null>) => {
      void api("/auth/prefs", { method: "PATCH", body: p }).catch(
        () => undefined,
      );
    };
    const slider = (
      key: "dock_size" | "dock_mag" | "dock_alpha",
      label: string,
      value: number,
      text: string,
      lo: string,
      hi: string,
    ) => (
      <div>
        <Group justify="space-between" wrap="nowrap" gap="sm">
          <Text size="md" id={`lbl-${key}`}>
            {label}
          </Text>
          <Text size="md" c="dimmed">
            {text}
          </Text>
        </Group>
        <Slider
          mt="xs"
          value={value}
          label={null}
          thumbLabel={label}
          thumbProps={{ "aria-valuetext": text } as never}
          onChange={(v) => local({ [key]: v })}
          onChangeEnd={(v) => store({ [key]: v })}
        />
        <Group justify="space-between" mt={4}>
          <Text size="xs" c="dimmed">
            {lo}
          </Text>
          <Text size="xs" c="dimmed">
            {hi}
          </Text>
        </Group>
      </div>
    );
    const custom = [
      "dock_size",
      "dock_mag",
      "dock_alpha",
      "dock_labels",
      "dock_items",
    ].some((k) => me.prefs?.[k as keyof DockPrefs] !== undefined);
    sections.push({
      key: "dock",
      title: t("Pasek u dołu"),
      desc: t(
        "Wygląd paska i ikony, które są na nim widoczne. Kolejność zmienisz też na samym pasku: przytrzymaj ikonę i przeciągnij; upuszczona na „Więcej” znika z paska.",
      ),
      body: (
        <>
          {slider(
            "dock_size",
            t("Wielkość"),
            look.size,
            look.size < 34
              ? t("Mała")
              : look.size < 67
                ? t("Średnia")
                : t("Duża"),
            t("Mała"),
            t("Duża"),
          )}
          {slider(
            "dock_mag",
            t("Powiększanie"),
            look.mag,
            look.mag === 0 ? t("Wyłączone") : `${look.mag}%`,
            t("Wyłączone"),
            t("Największe"),
          )}
          {slider(
            "dock_alpha",
            t("Przezroczystość"),
            look.alpha,
            look.alpha === 0 ? t("Pełne tło") : `${look.alpha}%`,
            t("Pełne tło"),
            t("Najbardziej przezroczysty"),
          )}
          <Switch
            size="md"
            checked={look.labels}
            onChange={(e) => {
              local({ dock_labels: e.currentTarget.checked });
              store({ dock_labels: e.currentTarget.checked });
            }}
            label={t("Podpisy pod ikonami")}
            description={t("Bez podpisów nazwa pokazuje się po najechaniu.")}
            labelPosition="left"
            styles={{
              body: { justifyContent: "space-between" },
              labelWrapper: { flex: 1 },
            }}
          />
          <ColumnsEditor
            on={split.bar.map((i) => i.to)}
            hidden={split.more.map((i) => i.to)}
            label={(k) => t(items.find((i) => i.to === k)!.label)}
            groups={[t("Na pasku"), t("W „Więcej”")]}
            ariaLabel={t("Ikony na pasku")}
            meta={(k) => t(items.find((i) => i.to === k)?.group ?? "Główne")}
            onChange={(next) => {
              local({ dock_items: next });
              store({ dock_items: next });
            }}
          />
          {custom && (
            <Anchor
              component="button"
              type="button"
              size="sm"
              style={{ alignSelf: "flex-start" }}
              onClick={() => {
                const p = { ...me.prefs };
                for (const k of [
                  "dock_size",
                  "dock_mag",
                  "dock_alpha",
                  "dock_labels",
                  "dock_items",
                ])
                  delete p[k as keyof typeof p];
                setMe({ ...me, prefs: p });
                store({
                  dock_size: null,
                  dock_mag: null,
                  dock_alpha: null,
                  dock_labels: null,
                  dock_items: null,
                });
              }}
            >
              {t("Przywróć domyślne")}
            </Anchor>
          )}
        </>
      ),
    });
  }

  // kolumny tabeli Pracownicy (komputer, tablet): wybrane w zapisanej kolejności, pod nimi niewybrane
  if (!phone && !hasRole("employee") && me) {
    const attention = hasRole("admin", "hr", "manager");
    const all = EMP_COLS.filter((c) => attention || c.key !== "attention");
    const on = empCols(me.prefs?.emp_cols, attention);
    const hidden: EmpCol[] = all
      .map((c) => c.key)
      .filter((k) => !on.includes(k));
    const phones = empPhones(me.prefs?.emp_phones);
    const savePhones = (next: EmpPhone[]) => {
      const v = next.length === EMP_PHONES.length ? null : next;
      setMe({ ...me, prefs: { ...me.prefs, emp_phones: v ?? undefined } });
      void api("/auth/prefs", {
        method: "PATCH",
        body: { emp_phones: v },
      }).catch(() => undefined);
    };
    const save = (next: EmpCol[] | null) => {
      setMe({ ...me, prefs: { ...me.prefs, emp_cols: next ?? undefined } });
      void api("/auth/prefs", {
        method: "PATCH",
        body: { emp_cols: next },
      }).catch(() => undefined);
    };
    sections.push({
      key: "cols",
      title: t("Kolumny – Pracownicy"),
      desc: t(
        "Które kolumny pokazać w tabeli i w jakiej kolejności. Nazwisko jest zawsze pierwsze, pod nim telefony. W wąskim oknie agencja, wydział i stanowisko łączą się w jedną kolumnę.",
      ),
      body: (
        <>
          <ColumnsEditor
            on={on}
            hidden={hidden}
            label={(k) => t(all.find((c) => c.key === k)!.label)}
            onChange={save}
            extra={
              <div
                className="ui-cl-list"
                role="group"
                aria-label={t("Telefony pod nazwiskiem")}
              >
                <div className="ui-cl-glabel">{t("Pod nazwiskiem")}</div>
                {EMP_PHONES.map((ph, i) => {
                  const vis = phones.includes(ph.key);
                  return (
                    <div
                      key={ph.key}
                      className="ui-cl-row"
                      data-glast={i === EMP_PHONES.length - 1 || undefined}
                    >
                      <button
                        type="button"
                        className="ui-cl-pick"
                        role="checkbox"
                        aria-checked={vis}
                        onClick={() =>
                          savePhones(
                            vis
                              ? phones.filter((x) => x !== ph.key)
                              : [...phones, ph.key],
                          )
                        }
                      >
                        <span
                          className="ui-cl-cb"
                          data-on={vis || undefined}
                          aria-hidden
                        >
                          {vis && <IconCheck size={14} stroke={3} />}
                        </span>
                        <span className="ui-cl-text">
                          <span className="ui-cl-name">{t(ph.label)}</span>
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            }
          />
          {me.prefs?.emp_cols && (
            <Anchor
              component="button"
              type="button"
              size="sm"
              style={{ alignSelf: "flex-start" }}
              onClick={() => save(null)}
            >
              {t("Przywróć domyślne kolumny")}
            </Anchor>
          )}
        </>
      ),
    });
  }

  if (phone)
    return (
      <Stack gap="lg">
        <PageHead title={t("Ustawienia")} />
        {sections.map((s) => (
          <Section key={s.key} title={s.title} plain>
            <Stack gap="xs">
              {s.body}
              <Text size="sm" c="dimmed">
                {s.desc}
              </Text>
            </Stack>
          </Section>
        ))}
      </Stack>
    );

  // komputer: jak „Logowanie i powiadomienia” – tytuł i opis po lewej, ustawienie po prawej
  return (
    <Stack gap="lg">
      <PageTitle
        title={t("Ustawienia")}
        description={t("Wygląd i wygoda pracy. Dotyczą tylko Ciebie.")}
      />
      <div className="ui-acc-b">
        {sections.map((s) => (
          <section key={s.key} className="ui-acc-sec">
            <div className="ui-acc-head">
              <h2 className="ui-dsec-title">{s.title}</h2>
              <Text size="sm" c="dimmed">
                {s.desc}
              </Text>
            </div>
            <div className="ui-acc-body">
              <Stack gap="sm">{s.body}</Stack>
            </div>
          </section>
        ))}
      </div>
    </Stack>
  );
}
