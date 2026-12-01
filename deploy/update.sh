#!/usr/bin/env bash
# Aktualizacja aplikacji (polecenie aptid-aktualizuj).
# Kopia przed aktualizacją: gdy od ostatniej udanej kopii minęło co najmniej 6 h – zawsze; wcześniej – tylko po
# potwierdzeniu (pytanie w terminalu albo --kopia). --bez-kopii pomija kopię bez pytania.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/apt}"
MIN_HOURS="${APT_BACKUP_MIN_HOURS:-6}"
MODE=auto
for a in "$@"; do
  case "$a" in
    --kopia) MODE=yes ;;
    --bez-kopii) MODE=no ;;
    -h|--help) echo "Użycie: aptid-aktualizuj [--kopia | --bez-kopii]"; exit 0 ;;
    *) echo "Nieznana opcja: $a (dostępne: --kopia, --bez-kopii)" >&2; exit 2 ;;
  esac
done
cd "$APP_DIR"

# ostatnia udana kopia = najnowszy plik baza.dump (niepusty)
last=0
for f in "$BACKUP_DIR"/20*/baza.dump; do
  [ -s "$f" ] || continue
  t="$(stat -c %Y "$f")"; [ "$t" -gt "$last" ] && last="$t"
done
age_h=$(( ($(date +%s) - last) / 3600 ))

do_backup=no
if [ "$MODE" = yes ]; then
  do_backup=yes
elif [ "$MODE" = auto ]; then
  if [ "$last" -eq 0 ] || [ "$age_h" -ge "$MIN_HOURS" ]; then
    do_backup=yes
  else
    when="$(date -d "@$last" '+%F %H:%M')"
    if [ -t 0 ]; then
      read -r -p "Ostatnia kopia: $when (${age_h} h temu, mniej niż ${MIN_HOURS} h). Zrobić nową przed aktualizacją? [t/N] " ans
      case "${ans,,}" in t|tak|y|yes) do_backup=yes ;; esac
    else
      echo "Ostatnia kopia: $when (${age_h} h temu) – pomijam nową (wymuszenie: --kopia)."
    fi
  fi
fi

if [ "$do_backup" = yes ]; then
  "$APP_DIR/deploy/backup.sh"
else
  echo "Bez nowej kopii."
fi
git pull --ff-only
docker compose up -d --build
docker image prune -f >/dev/null
echo "Zaktualizowano."
