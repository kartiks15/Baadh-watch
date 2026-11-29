#!/usr/bin/env bash
# Point YOURNAME.duckdns.org at this server's current public IP, which changes whenever the instance stops and starts.
#
# Needs ~/duckdns/duckdns.env (chmod 600) containing:
#   DUCKDNS_DOMAIN=yourname        (without .duckdns.org)
#   DUCKDNS_TOKEN=<the token shown on duckdns.org>
#
# Cron (crontab -e):
#   */5 * * * * bash /home/ubuntu/baadhi-watch/deploy/duckdns.sh
#   @reboot sleep 30 && bash /home/ubuntu/baadhi-watch/deploy/duckdns.sh
#
# Each run appends "<time> OK" or "<time> KO" to ~/duckdns/duck.log.
set -euo pipefail

ENV_FILE="$HOME/duckdns/duckdns.env"
LOG="$HOME/duckdns/duck.log"

# shellcheck source=/dev/null
source "$ENV_FILE"
: "${DUCKDNS_DOMAIN:?set DUCKDNS_DOMAIN in $ENV_FILE}"
: "${DUCKDNS_TOKEN:?set DUCKDNS_TOKEN in $ENV_FILE}"

# The URL goes to curl on stdin (-K -) so the token never shows up in the process list.
# An empty ip= tells DuckDNS to use the address the request comes from.
reply=$(printf 'url = "https://www.duckdns.org/update?domains=%s&token=%s&ip="\n' "$DUCKDNS_DOMAIN" "$DUCKDNS_TOKEN" \
        | curl -fsS --max-time 30 -K - 2>&1) || reply="curl failed: $reply"

echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $reply" >> "$LOG"
[ "$reply" = "OK" ]
