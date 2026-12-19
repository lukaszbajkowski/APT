// Service worker: instalacja aplikacji na telefonie, powiadomienia push i strona „Przerwa techniczna”.
// W pamięci podręcznej są tylko statyczne strony offline.html i karta.html (z jej skryptami) – bez danych.
// Dane karty bez internetu trzyma w telefonie sam ekran „Moja karta”; dokumenty i inne dane osobowe zawsze idą
// prosto z serwera. Powiadomienia mają ogólną treść.
const OFFLINE_CACHE = "apt-offline-v3";
const OFFLINE_URL = "/offline.html";
// karta pracownika bez internetu: bez zapisanej karty sama przechodzi na offline.html
const CARD_URL = "/karta.html";
const CARD_FILES = [CARD_URL, "/karta.js", "/qrcode.js"];
// krój Golos Text dla strony offline (ten sam wygląd co w aplikacji, także bez połączenia)
const OFFLINE_FONTS = [400, 600, 800].flatMap((w) => [`/fonts/golos-text-latin-${w}-normal.woff2`, `/fonts/golos-text-latin-ext-${w}-normal.woff2`]);
self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(OFFLINE_CACHE)
      .then((c) => c.addAll([OFFLINE_URL, ...CARD_FILES, ...OFFLINE_FONTS].map((u) => new Request(u, { cache: "reload" }))))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== OFFLINE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
);
// serwer nie odpowiada przy otwieraniu strony (aktualizacja, restart, awaria, brak internetu) – zamiast błędu
// przeglądarki pokazujemy wyjaśnienie, która sama sprawdza, czy aplikacja wróciła
self.addEventListener("fetch", (event) => {
  const req = event.request;
  // czcionki strony offline: z pamięci, gdy serwer nie odpowiada
  if (req.method === "GET" && new URL(req.url).pathname.startsWith("/fonts/golos-text-")) {
    event.respondWith(fetch(req).catch(() => caches.match(req).then((r) => r || Response.error())));
    return;
  }
  // strona karty i jej skrypty: najpierw serwer (i odświeżenie kopii), bez połączenia – kopia
  const path = new URL(req.url).pathname;
  if (req.method === "GET" && (CARD_FILES.includes(path) || path === OFFLINE_URL) && req.mode !== "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(OFFLINE_CACHE).then((c) => c.put(path, copy));
          }
          return res;
        })
        .catch(() => caches.match(path).then((r) => r || Response.error())),
    );
    return;
  }
  if (req.mode !== "navigate" || req.method !== "GET") return;
  // bez połączenia: karta pracownika (jeśli zapisana w telefonie), inaczej wyjaśnienie
  const fallback = (res) => caches.match(CARD_URL).then((r) => r || caches.match(OFFLINE_URL)).then((r) => r || res || Response.error());
  event.respondWith(fetch(req).then((res) => (res.status === 502 || res.status === 503 || res.status === 504 ? fallback(res) : res), () => fallback()));
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = data.title || "Identyfikacja APT";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: data.url || "/" },
      tag: data.url || "apt",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ("focus" in c) {
          c.navigate(url).catch(() => undefined);
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
