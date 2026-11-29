/*
 * Drawer z Mantine z nazwą okna dla czytnika ekranu. Mantine kładzie `aria-label` na zewnętrznym div (bez roli –
 * nazwa ginie), a samo okno (`section role="dialog"`) bierze nazwę tylko z tytułu. Tu `aria-label` staje się
 * tytułem ukrytym dla oka, a okno jest z nim powiązane (aria-labelledby). Zamiast `Drawer` / `Modal` z @mantine/core
 * importuj te, gdy okno ma `aria-label` zamiast widocznego tytułu.
 */
import { Drawer as MantineDrawer, Modal as MantineModal, type DrawerProps, type ModalProps } from "@mantine/core";

export function Drawer({ "aria-label": label, title, classNames, withCloseButton, ...rest }: DrawerProps & { "aria-label"?: string }) {
  if (title || !label) return <MantineDrawer title={title} classNames={classNames} withCloseButton={withCloseButton} {...rest} />;
  const cn = (classNames ?? {}) as Record<string, string>;
  // bez przycisku zamknięcia cały nagłówek jest niewidoczny (nie zajmuje miejsca), z przyciskiem – tylko tytuł
  const hidden = withCloseButton === false ? { header: [cn.header, "ui-sr-only"].filter(Boolean).join(" ") } : { title: [cn.title, "ui-sr-only"].filter(Boolean).join(" ") };
  return <MantineDrawer title={label} withCloseButton={withCloseButton} classNames={{ ...cn, ...hidden }} {...rest} />;
}

export function Modal({ "aria-label": label, title, classNames, withCloseButton, ...rest }: ModalProps & { "aria-label"?: string }) {
  if (title || !label) return <MantineModal title={title} classNames={classNames} withCloseButton={withCloseButton} {...rest} />;
  const cn = (classNames ?? {}) as Record<string, string>;
  const hidden = withCloseButton === false ? { header: [cn.header, "ui-sr-only"].filter(Boolean).join(" ") } : { title: [cn.title, "ui-sr-only"].filter(Boolean).join(" ") };
  return <MantineModal title={label} withCloseButton={withCloseButton} classNames={{ ...cn, ...hidden }} {...rest} />;
}
