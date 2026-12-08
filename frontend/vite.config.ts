import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// W trybie deweloperskim /api trafia do backendu uruchomionego lokalnie na porcie 8000.
export default defineConfig({
  plugins: [react()],
  build: {
    // Flagi (flag-icons) zawsze jako osobne pliki – inaczej ~200 małych flag trafiłoby do kodu strony.
    assetsInlineLimit: (file: string) => (file.includes("flag-icons") ? false : undefined),
    rollupOptions: {
      output: {
        // biblioteki zmieniają się rzadko – osobne pakiety lepiej się buforują w przeglądarce
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) return "react";
          if (/node_modules\/@mantine\//.test(id)) return "mantine";
          // ikony wszystkich ekranów w jednym pliku – inaczej każda ikona to osobne zapytanie przy wejściu na ekran
          if (/node_modules\/@tabler\/icons-react\//.test(id)) return "icons";
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      // lokalna piaskownica demo: APT_API_PROXY=http://localhost:8001 npx vite --port 5174
      "/api": (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.APT_API_PROXY ?? "http://localhost:8000",
    },
  },
});
