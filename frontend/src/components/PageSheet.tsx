import { useState } from "react";
import { Box, type BoxProps } from "@mantine/core";

import { usePageSrc } from "../lib/pageCache";

/**
 * Jedna strona dokumentu jako „biała kartka” (obraz z serwera, ze znakiem wodnym, bez możliwości pobrania:
 * obraz nie reaguje na dotyk ani przeciąganie). Do wczytania kartka ma proporcje A4, potem proporcje strony –
 * strona pozioma (np. rzut mieszkania) nie zostawia pod sobą pustego pola.
 */
/** `keep` – strona trafia do pamięci aplikacji, więc pełny ekran pokaże ją bez ponownego pobierania. */
export function PageSheet({ index, src, keep, ...rest }: { index: number; src: string; keep?: boolean } & BoxProps) {
  const [loaded, setLoaded] = useState(false);
  const url = usePageSrc(src, keep);
  return (
    <Box
      role="img"
      aria-label={`Strona ${index + 1}`}
      w="100%"
      {...rest}
      style={{
        aspectRatio: loaded ? undefined : "210 / 297",
        backgroundColor: "#fff", // papier jest zawsze biały, także w ciemnym motywie
        boxShadow: "0 1px 4px rgba(0,0,0,.15)",
        pointerEvents: "none",
        userSelect: "none",
        WebkitTouchCallout: "none",
      }}
    >
      <img
        src={url}
        alt=""
        draggable={false}
        onLoad={() => setLoaded(true)}
        style={{ display: "block", width: "100%", height: "auto", pointerEvents: "none" }}
      />
    </Box>
  );
}
