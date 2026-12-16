"""Godziny ciszy (ustawienie konta kadr): w tym czasie bez powiadomień push i bez „Kadry · dostępne teraz”."""

from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Europe/Warsaw")


def _min(s: str) -> int:
    h, m = s.split(":")
    return int(h) * 60 + int(m)


def in_quiet(prefs: dict | None, now: datetime | None = None) -> bool:
    q = (prefs or {}).get("quiet")
    if not q:
        return False
    now = (now or datetime.now(TZ)).astimezone(TZ)
    if q.get("weekend") and now.weekday() >= 5:
        return True
    a, b, t = _min(q["start"]), _min(q["end"]), now.hour * 60 + now.minute
    if a == b:
        return False
    return a <= t < b if a < b else (t >= a or t < b)
