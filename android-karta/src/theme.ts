import { createTheme, Drawer, Modal, SegmentedControl, type MantineColorsTuple } from "@mantine/core";

const orzech: MantineColorsTuple = ["#F7F2ED", "#F0E5DA", "#EAD9C6", "#E6D2BB", "#E3CCB2", "#D9BFA3", "#B49B82", "#5C4636", "#4E3C2E", "#403126"];
const red: MantineColorsTuple = ["#FCEEEC", "#F9D7D3", "#F7C0BA", "#F5B2AB", "#F4A8A0", "#EE9A91", "#D87B72", "#A3322A", "#8B2A24", "#72231D"];
const amber: MantineColorsTuple = ["#FCEFE3", "#F9D7B7", "#F5BF8B", "#F4B172", "#F2A65E", "#F0A35B", "#D68843", "#9A4A0B", "#833F09", "#6C3408"];
const sage: MantineColorsTuple = ["#E8F0E6", "#D5E5D4", "#C2DAC2", "#B8D4B8", "#AFCFB0", "#9CC09E", "#80A182", "#3F5A41", "#364C37", "#2C3F2E"];
const slate: MantineColorsTuple = ["#EAF0F7", "#D7E2EF", "#C3D4E8", "#B8CBE3", "#AFC5E0", "#9DB6D6", "#7E99BA", "#35557A", "#2D4868", "#253C55"];
const grape: MantineColorsTuple = ["#F4EDF7", "#EADCF0", "#E0CCE9", "#DAC2E5", "#D6BBE2", "#CBAADA", "#AE8ABD", "#6A3F7A", "#5A3668", "#4A2C55"];

const gray: MantineColorsTuple = ["#F5F4F2", "#EFECE8", "#EAE7E4", "#E7E5E4", "#8C847D", "#78716C", "#57534E", "#44403C", "#292524", "#1C1917"];
const dark: MantineColorsTuple = ["#F0EAE3", "#C4BAB0", "#ABA197", "#978D84", "#807670", "#383230", "#272220", "#1E1A17", "#171412", "#110E0C"];

export const theme = createTheme({
  primaryColor: "orzech",
  primaryShade: { light: 7, dark: 5 },
  autoContrast: true,
  luminanceThreshold: 0.35,
  white: "#FCFBFA",
  black: "#1C1917",
  colors: {
    orzech,
    gray,
    dark,
    red,
    orange: amber,
    yellow: amber,
    green: sage,
    teal: sage,
    lime: sage,
    blue: slate,
    cyan: slate,
    indigo: slate,
    grape,
    violet: grape,
    pink: grape,
  },
  defaultRadius: "md",
  focusRing: "auto",
  cursorType: "pointer",
  fontFamily: "'Golos Text', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif",
  fontFamilyMonospace: "ui-monospace, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace",
  fontSizes: { xs: "0.8125rem", sm: "0.875rem", md: "0.9375rem", lg: "1.125rem", xl: "1.625rem" },
  lineHeights: { xs: "1.385", sm: "1.43", md: "1.467", lg: "1.333", xl: "1.23" },
  spacing: { xs: "0.5rem", sm: "0.75rem", md: "1rem", lg: "1.5rem", xl: "2rem" },
  components: {
    Modal: Modal.extend({ defaultProps: { centered: true, closeButtonProps: { "aria-label": "Zamknij" } } }),
    Drawer: Drawer.extend({ defaultProps: { closeButtonProps: { "aria-label": "Zamknij" } } }),
    SegmentedControl: SegmentedControl.extend({ defaultProps: { transitionDuration: 260 } }),
  },
});
