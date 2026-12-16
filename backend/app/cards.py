"""Karty identyfikacyjne w PDF – zapas dla osoby bez telefonu; wygląd jak „Moja karta” (bez kodu QR).

Format karty CR80: 85,6 × 54 mm. Dwa układy wydruku:
- "cr80": jedna karta na stronę o wymiarach karty (drukarki kart PVC),
- "a4":   10 kart na arkuszu A4 (2 × 5) ze znacznikami cięcia.
"""

import io
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

from app import storage

CARD_W = 85.6 * mm
CARD_H = 54.0 * mm
CORNER = 3.18 * mm

# barwy aplikacji (orzech) – karta wygląda jak „Moja karta” w telefonie
WALNUT = HexColor("#5C4636")
WALNUT_LINE = HexColor("#B49B82")
PAPER = HexColor("#FBF8F3")
PATTERN = HexColor("#EFE6DA")
INK = HexColor("#2B2520")
MUTED = HexColor("#7A6E62")
PHOTO_BG = HexColor("#EFE8DF")
PHOTO_FG = HexColor("#D9CDBF")
CUT = HexColor("#9AA3B2")

FONT_DIR = Path(__file__).parent / "assets" / "fonts"
_FONTS = {
    "Plex": "IBMPlexSans-Regular.ttf",
    "Plex-Medium": "IBMPlexSans-Medium.ttf",
    "Plex-SemiBold": "IBMPlexSans-SemiBold.ttf",
    "Plex-Bold": "IBMPlexSans-Bold.ttf",
    "PlexMono-SemiBold": "IBMPlexMono-SemiBold.ttf",
}
_registered = False


def _register_fonts() -> None:
    global _registered
    if _registered:
        return
    for name, file in _FONTS.items():
        pdfmetrics.registerFont(TTFont(name, str(FONT_DIR / file)))
    _registered = True


@dataclass
class CardData:
    number: str  # "004217"
    first_name: str
    last_name: str
    agency: str | None
    department: str | None
    photo: Path | None
    position: str | None = None


def _fit(text: str, font: str, size: float, max_w: float, min_size: float) -> tuple[str, float]:
    """Zmniejsza czcionkę do min_size, a gdy dalej się nie mieści – skraca tekst wielokropkiem."""
    while size > min_size and pdfmetrics.stringWidth(text, font, size) > max_w:
        size -= 0.25
    if pdfmetrics.stringWidth(text, font, size) <= max_w:
        return text, size
    while text and pdfmetrics.stringWidth(text + "…", font, size) > max_w:
        text = text[:-1]
    return text.rstrip() + "…", size


def _spaced(c: Canvas, x: float, y: float, text: str, font: str, size: float, spacing: float) -> None:
    t = c.beginText(x, y)
    t.setFont(font, size)
    t.setCharSpace(spacing)
    t.textOut(text)
    t.setCharSpace(0)  # odstęp liter w PDF jest stanem grafiki – bez resetu przechodzi na kolejne napisy
    c.drawText(t)


def _spaced_width(text: str, font: str, size: float, spacing: float) -> float:
    return pdfmetrics.stringWidth(text, font, size) + spacing * max(len(text) - 1, 0)


def _photo(c: Canvas, x: float, y: float, w: float, h: float, path: Path | None) -> None:
    c.saveState()
    clip = c.beginPath()
    clip.roundRect(x, y, w, h, 1.0 * mm)
    c.clipPath(clip, stroke=0, fill=0)
    drawn = False
    if path is not None and path.exists():
        try:
            c.drawImage(ImageReader(io.BytesIO(storage.read(path))), x, y, w, h, preserveAspectRatio=False)
            drawn = True
        except OSError:
            drawn = False
    if not drawn:
        c.setFillColor(PHOTO_BG)
        c.rect(x, y, w, h, stroke=0, fill=1)
        c.setFillColor(PHOTO_FG)
        c.circle(x + w / 2, y + h * 0.62, w * 0.24, stroke=0, fill=1)
        c.roundRect(x + w * 0.08, y - h * 0.15, w * 0.84, h * 0.5, w * 0.35, stroke=0, fill=1)
    c.restoreState()


def _lines(
    text: str, font: str, size: float, max_w: float, max_lines: int, min_size: float
) -> tuple[list[str], float]:
    """Dzieli tekst na linie (po słowach i łącznikach), zmniejszając czcionkę, aż zmieści się w max_lines."""
    words = text.replace("-", "- ").split()
    while True:
        lines: list[str] = []
        cur = ""
        for w in words:
            cand = (cur + ("" if cur.endswith("-") or not cur else " ") + w) if cur else w
            if cur and pdfmetrics.stringWidth(cand, font, size) > max_w:
                lines.append(cur)
                cur = w
            else:
                cur = cand
        if cur:
            lines.append(cur)
        fits = all(pdfmetrics.stringWidth(x, font, size) <= max_w for x in lines)
        if (len(lines) <= max_lines and fits) or size <= min_size:
            break
        size -= 0.25
    if len(lines) > max_lines or not all(pdfmetrics.stringWidth(x, font, size) <= max_w for x in lines):
        lines = lines[: max_lines - 1] + [_fit(" ".join(lines[max_lines - 1 :]), font, size, max_w, size)[0]]
    return lines or ["—"], size


def draw_card(c: Canvas, ox: float, oy: float, card: CardData, valid_until: date | None) -> None:
    """Rysuje jedną kartę z lewym dolnym rogiem w (ox, oy) – wygląd jak karta w aplikacji (legitymacja)."""
    c.saveState()
    clip = c.beginPath()
    clip.roundRect(ox, oy, CARD_W, CARD_H, CORNER)
    c.clipPath(clip, stroke=0, fill=0)

    c.setFillColor(PAPER)
    c.rect(ox, oy, CARD_W, CARD_H, stroke=0, fill=1)
    # delikatny wzór (koncentryczne okręgi) – jak na ekranie „Moja karta”
    c.setStrokeColor(PATTERN)
    c.setLineWidth(0.25)
    cx, cy = ox + CARD_W * 0.85, oy + CARD_H * 0.8
    r = 2.2 * mm
    while r < CARD_W:
        c.circle(cx, cy, r, stroke=1, fill=0)
        r += 2.2 * mm

    pad = 4.4 * mm
    top = oy + CARD_H - pad
    # Nagłówek: rodzaj karty po lewej, agencja po prawej, linia pod spodem
    c.setFillColor(WALNUT)
    kind = "KARTA PRACOWNIKA"
    _spaced(c, ox + pad, top - 2.4 * mm, kind, "Plex-SemiBold", 5.6, 0.7)
    kw = _spaced_width(kind, "Plex-SemiBold", 5.6, 0.7)
    aw = CARD_W - 2 * pad - kw - 4 * mm
    agency, asize = _lines(card.agency or "", "Plex-SemiBold", 7.4, aw, 2, 5.6)
    c.setFillColor(INK)
    c.setFont("Plex-SemiBold", asize)
    ay = top - 2.4 * mm
    for line in agency:
        c.drawRightString(ox + CARD_W - pad, ay, line)
        ay -= asize * 1.15
    rule_y = min(top - 4.6 * mm, ay + asize * 1.15 - 2.0 * mm)
    c.setStrokeColor(WALNUT_LINE)
    c.setLineWidth(0.6)
    c.line(ox + pad, rule_y, ox + CARD_W - pad, rule_y)

    # Zdjęcie 4:5, duże
    body_top = rule_y - 3.0 * mm
    ph_h = min(body_top - oy - pad, 36.0 * mm)
    ph_w = ph_h * 4 / 5
    c.setFillColor(white)
    c.roundRect(
        ox + pad - 0.8 * mm,
        body_top - ph_h - 0.8 * mm,
        ph_w + 1.6 * mm,
        ph_h + 1.6 * mm,
        1.4 * mm,
        stroke=0,
        fill=1,
    )
    _photo(c, ox + pad, body_top - ph_h, ph_w, ph_h, card.photo)

    # Pola w dwóch kolumnach
    tx = ox + pad + ph_w + 4.0 * mm
    col_w = (ox + CARD_W - pad - tx - 3.0 * mm) / 2
    fields = [
        ("NAZWISKO", card.last_name, tx, False),
        ("IMIĘ", card.first_name, tx + col_w + 3.0 * mm, False),
        ("STANOWISKO", card.position or "—", tx, False),
        ("WYDZIAŁ", card.department or "—", tx + col_w + 3.0 * mm, False),
        ("NR KARTY", card.number, tx, True),
    ]
    if valid_until is not None:
        fields.append(("WAŻNA DO", valid_until.strftime("%d.%m.%Y"), tx + col_w + 3.0 * mm, False))
    y = body_top - 1.6 * mm
    for i in range(0, len(fields), 2):
        row = fields[i : i + 2]
        h = 0.0
        for label, value, x, mono in row:
            c.setFillColor(MUTED)
            _spaced(c, x, y, label, "Plex-Medium", 4.4, 0.4)
            font = "PlexMono-SemiBold" if mono else "Plex-SemiBold"
            lines, size = _lines(value, font, 7.6, col_w, 3 if label == "STANOWISKO" else 2, 5.6)
            c.setFillColor(INK)
            c.setFont(font, size)
            ly = y - 3.0 * mm
            for line in lines:
                c.drawString(x, ly, line)
                ly -= size * 1.15
            h = max(h, 3.0 * mm + size * 1.15 * (len(lines) - 1) + 3.2 * mm)
        y -= h

    c.restoreState()


def _crop_marks(
    c: Canvas, xs: list[float], ys: list[float], left: float, right: float, bottom: float, top: float
) -> None:
    c.setStrokeColor(CUT)
    c.setLineWidth(0.3)
    gap, length = 1.5 * mm, 5 * mm
    for x in xs:
        c.line(x, top + gap, x, top + gap + length)
        c.line(x, bottom - gap, x, bottom - gap - length)
    for y in ys:
        c.line(left - gap, y, left - gap - length, y)
        c.line(right + gap, y, right + gap + length, y)


def render(cards: list[CardData], layout: str = "a4", valid_until: date | None = None) -> bytes:
    _register_fonts()
    buf = io.BytesIO()
    if layout == "cr80":
        c = Canvas(buf, pagesize=(CARD_W, CARD_H))
        c.setTitle("Karty identyfikacyjne")
        for card in cards:
            draw_card(c, 0, 0, card, valid_until)
            c.showPage()
        c.save()
        return buf.getvalue()

    cols, rows = 2, 5
    page_w, page_h = A4
    grid_w, grid_h = cols * CARD_W, rows * CARD_H
    left = (page_w - grid_w) / 2
    bottom = (page_h - grid_h) / 2
    c = Canvas(buf, pagesize=A4)
    c.setTitle("Karty identyfikacyjne")
    per_page = cols * rows
    for start in range(0, len(cards), per_page):
        chunk = cards[start : start + per_page]
        for i, card in enumerate(chunk):
            col, row = i % cols, i // cols
            x = left + col * CARD_W
            y = bottom + grid_h - (row + 1) * CARD_H
            draw_card(c, x, y, card, valid_until)
            # Delikatny obrys = linia cięcia (zaokrąglone rogi docina się zaokrąglarką albo zostają proste).
            c.setStrokeColor(CUT)
            c.setLineWidth(0.25)
            c.roundRect(x, y, CARD_W, CARD_H, CORNER, stroke=1, fill=0)
        used_rows = (len(chunk) + cols - 1) // cols
        xs = [left + i * CARD_W for i in range(cols + 1)]
        ys = [bottom + grid_h - i * CARD_H for i in range(used_rows + 1)]
        _crop_marks(c, xs, ys, left, left + grid_w, ys[-1], bottom + grid_h)
        c.showPage()
    c.save()
    return buf.getvalue()
