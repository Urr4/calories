#!/bin/sh
# Prüft vom Pi aus, warum Ollama/PC-Start nicht klappt.
# Aufruf: sh debug-ollama-pi.sh [pc-host-oder-ip] [mac]
PC="${1:-stefans-pc}"
MAC="${2:-}"

echo "== Namensauflösung"; getent hosts "$PC" || echo "nicht auflösbar -> IP verwenden"
IP="$(getent hosts "$PC" | awk '{print $1; exit}')"; IP="${IP:-$PC}"

echo "== ARP (REACHABLE/STALE = PC ist an, FAILED = aus/nicht im Netz)"
ping -c1 -W1 "$IP" >/dev/null 2>&1
ip neigh show "$IP"

echo "== Ping"; ping -c1 -W2 "$IP" >/dev/null 2>&1 && echo ok || echo "keine Antwort (Windows blockt Ping oft)"

probe() {
  printf '%s -> ' "$1"
  curl -s -m3 -o /dev/null -w '%{http_code}' "$1" 2>/dev/null; rc=$?
  case $rc in
    0) echo " (antwortet)";;
    7) echo " ECONNREFUSED: PC an, aber nichts lauscht (Dienst nicht gestartet / nur localhost)";;
    28) echo " Zeitüberschreitung: PC aus oder Windows-Firewall blockt den Port";;
    *) echo " curl-Fehler $rc";;
  esac
}
echo "== Ports"
probe "http://$IP:11435/status"
probe "http://$IP:11434/api/tags"

echo "== Läuft der App-Container?"; docker ps --format '{{.Names}}' 2>/dev/null | grep -i calories || echo "(docker nicht abfragbar)"
