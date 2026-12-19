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
  var status = who.card_status || "valid";
  document.title = lab("title", "Moja karta") + " – APT iD";
  $("netT").textContent = lab("noNet", "Brak internetu");
  $("connT").textContent = lab("offline", "Brak internetu – karta działa");
  $("retry").textContent = lab("retry", "Sprawdź połączenie");
  $("hint").textContent = lab("hint", "Dotknij kodu, aby powiększyć");
  $("zclose").textContent = lab("close", "Zamknij");
  $("ztap").setAttribute("aria-label", lab("close", "Zamknij"));
  $("qrbox").setAttribute("aria-label", lab("zoomCode", "Powiększ kod"));
  var initials = ((who.first_name || " ")[0] + (who.last_name || " ")[0]).toUpperCase();
  if (photo) {
    var img = document.createElement("img");
    img.className = "pv-photo";
    img.alt = "";
    img.src = photo;
    $("ph").replaceWith(img);
  } else {
    var ini = document.createElement("div");
    ini.className = "pv-initials";
    ini.setAttribute("aria-hidden", "true");
    ini.textContent = initials;
    $("ph").replaceWith(ini);
  }
  $("org").textContent = (who.agency || lab("kind", "Karta pracownika")) + (who.department ? " · " + who.department : "");
  $("name").textContent = (who.first_name || "") + " " + (who.last_name || "");
  $("pos").textContent = who.position || "";
  $("num").textContent = "Nr " + (who.number || "");
  $("zNum").textContent = "Nr " + (who.number || "");
  $("validT").textContent = lab(status, status === "blocked" ? "Karta zablokowana" : status === "invalid" ? "Karta nieważna" : "Karta ważna");
  if (status !== "valid") {
    $("valid").className = "pv-valid " + (status === "blocked" ? "is-blocked" : "is-invalid");
    $("off").hidden = false;
    if (status === "blocked") $("off").className = "pv-qr-invalid is-blocked";
    $("offT").textContent = lab(status, status === "blocked" ? "Karta zablokowana" : "Karta nieważna");
    $("offD").textContent = lab(status + "Text", "");
    $("qrbox").hidden = true;
    $("ringRow").hidden = true;
    $("token").textContent = status === "blocked" ? "ZABLOKOWANA" : "NIEWAŻNA";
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
  function ringHtml(left) {
    var C = 56.55;
    return '<svg viewBox="0 0 24 24" class="pv-ring-svg" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" class="pv-ring-bg" stroke-width="3"/>' +
      '<circle class="pv-ring-arc" cx="12" cy="12" r="9" fill="none" stroke-width="3" stroke-linecap="round" stroke-dasharray="' + C +
      '" stroke-dashoffset="' + (C * (1 - left / key.window)).toFixed(2) + '"/></svg><span>' + left + " s</span>";
  }
  var lastWin = -1, code = "", zoomed = false;
  function render() {
    var at = (Date.now() + (key.offset || 0)) / 1000;
    var win = Math.floor(at / key.window);
    var left = Math.ceil(key.window - (at % key.window));
    ["ring", "zring"].forEach(function (id) {
      $(id).className = left <= 10 ? "pv-ring-right is-urgent" : "pv-ring-right";
      $(id).innerHTML = ringHtml(left);
    });
    if (win === lastWin) return;
    var first = lastWin === -1;
    lastWin = win;
    hmac
      .then(function (k) {
        return crypto.subtle.sign("HMAC", k, new TextEncoder().encode(String(win)));
      })
      .then(function (mac) {
        code = key.prefix + "." + key.number + "." + base32(new Uint8Array(mac).slice(0, 5));
        $("qr").innerHTML = svg(code);
        $("zqr").innerHTML = svg(code);
        $("zcode").textContent = code;
        if (status === "valid") $("token").textContent = code;
        if (!first) {
          $("frame").classList.add("is-refreshing");
          setTimeout(function () { $("frame").classList.remove("is-refreshing"); }, 450);
        }
      });
  }

  var wake = null;
  function open() {
    if (!code || status !== "valid") return;
    zoomed = true;
    $("zoom").hidden = false;
    if (navigator.wakeLock) navigator.wakeLock.request("screen").then(function (w) { wake = w; }).catch(function () {});
    $("zclose").focus();
  }
  function close() {
    zoomed = false;
    $("zoom").hidden = true;
    if (wake) wake.release().catch(function () {});
    wake = null;
    $("qrbox").focus();
  }
  $("qrbox").addEventListener("click", open);
  $("ztap").addEventListener("click", close);
  $("zclose").addEventListener("click", close);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && zoomed) close();
  });

  // hologram jak w aplikacji: przechylenie telefonu
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduce) {
    var base = null;
    window.addEventListener("deviceorientation", function (e) {
      if (e.beta == null || e.gamma == null) return;
      if (!base) base = [e.beta, e.gamma];
      var nx = Math.max(-1, Math.min(1, (e.gamma - base[1]) / 25));
      var ny = Math.max(-1, Math.min(1, (e.beta - base[0]) / 25));
      $("tilt").style.transform = "rotateX(" + (-ny * 7).toFixed(2) + "deg) rotateY(" + (nx * 9).toFixed(2) + "deg) scale(1.03)";
      $("glare").style.opacity = "1";
      $("glare").style.background = "radial-gradient(circle 160px at " + Math.round((nx * 0.5 + 0.5) * 100) + "% " + Math.round((ny * 0.5 + 0.5) * 100) + "%, rgba(255,255,255,0.28), transparent 70%)";
    });
  }

  $("page").hidden = false;
  render();
  setInterval(render, 1000);
  document.addEventListener("visibilitychange", render);
  // internet wrócił – z powrotem do aplikacji
  window.addEventListener("online", function () {
    fetch("/api/health", { cache: "no-store" }).then(function (r) { if (r.ok) location.reload(); }).catch(function () {});
  });
})();
