import type { ReactNode } from "react";
import {
  Anchor,
  Group,
  SegmentedControl,
  Select,
  Stack,
  Text,
  useMantineColorScheme,
  type MantineColorScheme,
} from "@mantine/core";
import { IconDeviceDesktop, IconMoon, IconSun } from "@tabler/icons-react";
import { api } from "../api";
import { useAuth } from "../auth";
import { useNavPref } from "../components/AppLayout";
import { PageHead, PageTitle, Section } from "../components/Mobile";
import { useIsPhone } from "../lib/device";
import { useT } from "../lib/i18n";
import { startScreensFor } from "../lib/startScreen";
import { EMP_COLS, empCols, type EmpCol } from "../lib/empCols";
import { ColumnsEditor } from "../components/ColumnsEditor";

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
      : "/";

  const sections: {
    key: string;
    title: string;
    desc: string;
    body: ReactNode;
  }[] = [];
  if (!hasRole("employee") && me)
    sections.push({
      key: "start",
      title: t("Ekran startowy"),
      desc: t(
        "Otwiera się po wejściu do aplikacji. Później „Dziś” w menu działa jak zwykle.",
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
              body: { start: v === "/" ? null : v },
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
  if (nav)
    sections.push({
      key: "nav",
      title: t("Menu boczne"),
      desc: t(
        "Automatycznie: ikony, gdy okno jest wąskie. W bardzo wąskim oknie zawsze ikony. Strona menu zapisuje się na koncie.",
      ),
      body: (
        <Stack gap="sm">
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
          <SegmentedControl
            fullWidth
            size={size}
            aria-label={t("Strona menu")}
            value={nav.side}
            onChange={(v) => nav.onSide(v as "left" | "right")}
            data={[
              { value: "left", label: t("Po lewej") },
              { value: "right", label: t("Po prawej") },
            ]}
          />
        </Stack>
      ),
    });

  // kolumny tabeli Pracownicy (komputer, tablet): wybrane w zapisanej kolejności, pod nimi niewybrane
  if (!phone && !hasRole("employee") && me) {
    const attention = hasRole("admin", "hr", "manager");
    const all = EMP_COLS.filter((c) => attention || c.key !== "attention");
    const on = empCols(me.prefs?.emp_cols, attention);
    const hidden: EmpCol[] = all
      .map((c) => c.key)
      .filter((k) => !on.includes(k));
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
        "Które kolumny pokazać w tabeli i w jakiej kolejności. Nazwisko jest zawsze pierwsze. W wąskim oknie agencja, wydział i stanowisko łączą się w jedną kolumnę.",
      ),
      body: (
        <>
          <ColumnsEditor
            on={on}
            hidden={hidden}
            label={(k) => t(all.find((c) => c.key === k)!.label)}
            onChange={save}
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
