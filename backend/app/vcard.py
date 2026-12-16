"""Karta w aplikacji: kod QR zmieniany co minutę.

Telefon dostaje klucz tylko dla tej osoby i liczy kod sam (także bez zasięgu):
kod = base32(HMAC-SHA256(klucz_osoby, numer okna)[:5]). Skaner liczy to samo na serwerze.
Klucz osoby = HMAC(klucz pochodny z secret_key, numer pracownika) – bez zapisu w bazie.
"""

import base64
import hashlib
import hmac
import time

from app.config import get_settings

PREFIX = "APT2"
WINDOW = 60  # sekund
SKEW = 1  # okna przed i po (zegar telefonu, chwila przy skanerze)


def _subkey() -> bytes:
    return hmac.new(get_settings().secret_key.encode(), b"card-v1", hashlib.sha256).digest()


def employee_key(number: int) -> bytes:
    return hmac.new(_subkey(), str(number).encode(), hashlib.sha256).digest()


def code_for(key: bytes, window: int) -> str:
    mac = hmac.new(key, str(window).encode(), hashlib.sha256).digest()[:5]
    return base64.b32encode(mac).decode()


def parse(value: str) -> tuple[int, str] | None:
    parts = value.strip().upper().split(".")
    if len(parts) != 3 or parts[0] != PREFIX or not parts[1].isdigit() or len(parts[1]) > 9:
        return None
    return int(parts[1]), parts[2]


def verify(number: int, code: str, now: float | None = None) -> bool:
    w = int((time.time() if now is None else now) // WINDOW)
    key = employee_key(number)
    return any(hmac.compare_digest(code_for(key, w + d), code) for d in range(-SKEW, SKEW + 1))
