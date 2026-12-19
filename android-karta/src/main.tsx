import "@fontsource/golos-text/400.css";
import "@fontsource/golos-text/500.css";
import "@fontsource/golos-text/600.css";
import "@fontsource/golos-text/700.css";
import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import "./app.css";

import React from "react";
import ReactDOM from "react-dom/client";
import { MantineProvider, useComputedColorScheme } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { theme } from "./theme";
import { App } from "./App";

function ThemeColor() {
  const scheme = useComputedColorScheme("light", { getInitialValueInEffect: false });
  React.useEffect(() => {
    const color = scheme === "dark" ? "#1E1A17" : "#F5F4F2";
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", color));
  }, [scheme]);
  return null;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="auto">
      <ThemeColor />
      <Notifications position="top-center" autoClose={2500} />
      <App />
    </MantineProvider>
  </React.StrictMode>,
);
