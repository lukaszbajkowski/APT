// Karta pracownika bez internetu (karta.html). Dane zapisuje ekran „Moja karta” w aplikacji; kod liczony jak tam
// (HMAC-SHA256 z minuty, base32) – serwer skanera przyjmuje go tak samo. Bez zapisanej karty: strona offline.html.
(function () {
  "use strict";
  var S = "apt-card-key";
  function read(k) {
    try {
      var v = localStorage.getItem(k);
      return v ? JSON.parse(v) : null;
    } catch (e) {
      return null;
    }
  }
  var key = read(S);
  var who = read(S + "-who");
  var L = read(S + "-labels") || {};
  var photo = null;
  try {
    photo = localStorage.getItem(S + "-photo");
  } catch (e) {}
  if (!key || !who || !window.crypto || !crypto.subtle || typeof qrcode !== "function") {
    // bez karty: zwykła strona „Serwis chwilowo niedostępny” pod tym samym adresem (jej odświeżanie wraca do aplikacji)
    fetch("/offline.html")
      .then(function (r) {
        return r.text();
      })
      .then(function (html) {
        document.open();
        document.write(html);
        document.close();
      })
      .catch(function () {
        location.replace("/");
      });
    return;
  }
  function lab(k, d) {
    return L[k] || d;
  }
  var $ = function (id) {
    return document.getElementById(id);
  };
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  document.title = lab("title", "Moja karta") + " – APT iD";
  $("title").textContent = lab("title", "Moja karta");
  $("state").textContent = lab("offline", "Bez internetu – karta działa, kod jest ważny.");
  $("retry").textContent = lab("retry", "Sprawdź połączenie");
  $("hint").textContent = lab("hint", "Dotknij kodu, żeby go powiększyć");
  $("zclose").textContent = lab("close", "Zamknij");
  $("ztap").setAttribute("aria-label", lab("close", "Zamknij"));
  $("card").setAttribute("aria-label", lab("zoomCard", "Powiększ kartę"));
  $("qrbox").setAttribute("aria-label", lab("zoomCode", "Powiększ kod"));

  var status = who.card_status || "valid";
  function cardNode() {
    var f = document.createDocumentFragment();
    if (photo) {
      var img = el("img", "ph");
      img.alt = "";
      img.src = photo;
      f.appendChild(img);
    } else {
      var ini = el("span", "ini", (who.first_name || " ")[0] + (who.last_name || " ")[0]);
      ini.setAttribute("aria-hidden", "true");
      f.appendChild(ini);
    }
    f.appendChild(el("span", "scrim"));
    var tops = el("span", "tops");
    var net = el("span", "pill warn");
    net.appendChild(el("i"));
    net.appendChild(document.createTextNode(lab("noNet", "Brak internetu")));
    var st = el("span", "pill" + (status === "blocked" ? " warn" : status === "invalid" ? " bad" : ""));
    st.appendChild(el("i"));
    st.appendChild(document.createTextNode(lab(status, status === "blocked" ? "Karta zablokowana" : status === "invalid" ? "Karta nieważna" : "Karta ważna")));
    tops.appendChild(net);
    tops.appendChild(st);
    f.appendChild(tops);
    var id = el("span", "id");
    id.appendChild(el("span", "org", [who.agency, who.department].filter(Boolean).join(" · ") || lab("kind", "Karta pracownika")));
    id.appendChild(el("span", "nm", (who.first_name || "") + " " + (who.last_name || "")));
    var sub = el("span", "sub");
    sub.appendChild(el("span", "", who.position || ""));
    sub.appendChild(el("span", "mono", "Nr " + (who.number || "")));
    id.appendChild(sub);
    f.appendChild(id);
    return f;
  }
  $("card").classList.add("pass");
  $("card").appendChild(cardNode());
  if (status !== "valid") {
    $("off").hidden = false;
    $("offT").textContent = lab(status, status === "blocked" ? "Karta zablokowana" : "Karta nieważna");
    $("offD").textContent = lab(status + "Text", "");
    ["qrbox", "left", "hint"].forEach(function (i) { $(i).hidden = true; });
    document.querySelector(".bar").hidden = true;
    $("state").textContent = lab("noNet", "Brak internetu");
  }

  function base32(b) {
    var abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", bits = 0, val = 0, out = "";
    for (var i = 0; i < b.length; i++) {
      val = (val << 8) | b[i];
      bits += 8;
      while (bits >= 5) {
        out += abc[(val >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) out += abc[(val << (5 - bits)) & 31];
    return out;
  }
  var raw = Uint8Array.from(atob(key.key), function (c) {
    return c.charCodeAt(0);
  });
  var hmac = crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  function svg(value) {
    var q = qrcode(0, "M");
    q.addData(value, "Alphanumeric");
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
  }
  var lastWin = -1, code = "", zoom = null;
  function render() {
    var at = (Date.now() + (key.offset || 0)) / 1000;
    var win = Math.floor(at / key.window);
    var left = Math.ceil(key.window - (at % key.window));
    var txt = lab("left", "Nowy kod za {s} s").replace("{s}", left);
    $("left").textContent = txt;
    $("bar").style.width = (left / key.window) * 100 + "%";
    if (zoom === "code") {
      $("zleft").textContent = txt;
      $("zbar").style.width = (left / key.window) * 100 + "%";
    }
    if (win === lastWin) return;
    lastWin = win;
    hmac
      .then(function (k) {
        return crypto.subtle.sign("HMAC", k, new TextEncoder().encode(String(win)));
      })
      .then(function (mac) {
        code = key.prefix + "." + key.number + "." + base32(new Uint8Array(mac).slice(0, 5));
        $("qr").innerHTML = svg(code);
        if (zoom === "code") $("zqr").innerHTML = svg(code);
      });
  }

  var wake = null;
  function open(kind) {
    zoom = kind;
    var z = $("zoom"), tap = $("ztap");
    tap.textContent = "";
    z.className = kind === "code" ? "zoom white" : "zoom";
    z.setAttribute("aria-label", kind === "code" ? "Kod do skanera" : lab("kind", "Karta pracownika"));
    if (kind === "code") {
      var q = el("div", "qr");
      q.id = "zqr";
      q.setAttribute("role", "img");
      q.setAttribute("aria-label", "Kod QR karty");
      q.innerHTML = svg(code);
      var bar = el("div", "bar");
      bar.setAttribute("aria-hidden", "true");
      var i = el("i");
      i.id = "zbar";
      bar.appendChild(i);
      var l = el("span", "left");
      l.id = "zleft";
      tap.appendChild(q);
      tap.appendChild(bar);
      tap.appendChild(l);
      if (navigator.wakeLock) navigator.wakeLock.request("screen").then(function (w) { wake = w; }).catch(function () {});
    } else {
      var c = el("span", "card pass");
      c.appendChild(cardNode());
      tap.appendChild(c);
    }
    z.hidden = false;
    render();
    $("zclose").focus();
  }
  function close() {
    var was = zoom;
    zoom = null;
    $("zoom").hidden = true;
    if (wake) wake.release().catch(function () {});
    wake = null;
    (was === "code" ? $("qrbox") : $("card")).focus();
  }
  $("card").addEventListener("click", function () { open("card"); });
  $("qrbox").addEventListener("click", function () { if (code && status === "valid") open("code"); });
  $("ztap").addEventListener("click", close);
  $("zclose").addEventListener("click", close);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && zoom) close();
  });
  $("page").hidden = false;
  render();
  setInterval(render, 1000);
  document.addEventListener("visibilitychange", render);
  // internet wrócił – z powrotem do aplikacji
  window.addEventListener("online", function () {
    fetch("/api/health", { cache: "no-store" }).then(function (r) { if (r.ok) location.reload(); }).catch(function () {});
  });
})();
