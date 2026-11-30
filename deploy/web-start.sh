#!/bin/sh
# Start Caddy. Bez APT_DEMO_DOMAIN – dokładnie ta sama konfiguracja co zawsze (Caddyfile).
# Z APT_DEMO_DOMAIN – Caddyfile + demo.caddy, ale tylko gdy całość przejdzie walidację;
# inaczej start bez demo (prawdziwa aplikacja nie może przestać działać przez tryb demo).
set -e
CONF=/etc/caddy/Caddyfile
if [ -n "${APT_DEMO_DOMAIN:-}" ]; then
  cat /etc/caddy/Caddyfile /etc/caddy/demo.caddy > /tmp/Caddyfile.demo
  if caddy validate --config /tmp/Caddyfile.demo --adapter caddyfile > /tmp/demo-validate.log 2>&1; then
    CONF=/tmp/Caddyfile.demo
    echo "Tryb demo: ${APT_DEMO_DOMAIN}"
  else
    echo "Tryb demo: konfiguracja nieprawidłowa – start bez demo:" >&2
    cat /tmp/demo-validate.log >&2
  fi
fi
exec caddy run --config "$CONF" --adapter caddyfile
