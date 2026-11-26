# calories – Kalorienzähler-PWA

Mobile-first Progressive Web App zum Tracken von Kalorien, Salz, Eiweiß,
Kohlenhydraten und Fett. Mahlzeiten werden als Freitext eingegeben.

## Features

- **Freitext-Eingabe**: z. B. „50g Haferflocken mit 100ml 3.5% Milch“. Ein LLM
  (Ollama) zerlegt den Text in Zutaten mit Gramm-Mengen, die Nährwerte
  (Kalorien, Salz, Eiweiß, Kohlenhydrate, Fett) kommen von Open Food Facts.
- **Barcode-Zuordnung**: Wird eine Zutat zum ersten Mal genannt, wird der
  Barcode gescannt (oder manuell eingegeben), um das konkrete OFF-Produkt zu
  bestimmen. Die Entscheidung wird gespeichert; bekannte Zutaten werden dem LLM
  mitgegeben, damit sie in gleicher Schreibweise wiedererkannt werden.
- **Tagesansicht**: Mahlzeiten des Tages, Summe der Nährwerte und ein
  Soll/Ist-Graph für Kalorien, Salz, Fett und Eiweiß.
- **Zeitraum-Ansicht**: Nährwerte pro Tag, Summe und Tagesdurchschnitt für einen
  wählbaren Zeitraum.
- **Soll-Mengen** konfigurierbar (Einstellungen oben rechts).
- Installierbar als PWA (Manifest + Service Worker).

## Tech-Stack

- **Frontend**: React + TypeScript + Vite + MUI, `vite-plugin-pwa`,
  `html5-qrcode` (Barcode-Scan), Recharts (Soll/Ist-Graph).
- **Backend**: Node.js + Express + `sql.js` (dateibasiertes SQLite).
- **Deployment**: Docker (Multi-Stage-Build), Docker Swarm Stack.

## Lokale Entwicklung

```bash
# Backend
cd backend
npm install
npm run dev            # http://localhost:3003, DB unter backend/data/calories.db, OFF_MODE=stub (Default)

# Frontend (separates Terminal)
cd frontend
npm install
npm run dev             # http://localhost:5173, proxied /api -> localhost:3003
```

Das LLM wird über Ollama angesprochen. Die URL wird in der App unter
Einstellungen → „Ollama URL“ gepflegt (Default `http://stefans-pc:11434`,
überschreibbar per Env `OLLAMA_URL` als Startwert); das Modell steuert
`OLLAMA_MODEL` (Default `llama3.1`).

Im Backend steuert die Env-Variable `OFF_MODE` den Open-Food-Facts-Zugriff:
- `stub` (Default): Barcode-Lookups werden aus `backend/src/off-stub-data.json`
  beantwortet – funktioniert komplett offline, ideal für lokale Entwicklung.
- `live`: echte Anfrage an `world.openfoodfacts.org`.

### Open Food Facts Zugang (authentifizierte Anfragen)

Über das Einstellungen-Menü oben rechts → "Open Food Facts Zugang" kann der eigene
Open-Food-Facts-Benutzername und das Passwort hinterlegt werden. Beim
Speichern führt das Backend einen initialen Login gegen `/cgi/auth.pl` aus
(`POST https://world.openfoodfacts.org/cgi/auth.pl`) und speichert das
zurückgegebene Session-Cookie in der SQLite-Datenbank (Tabelle `off_config`).
Dieses Cookie wird zusammen mit einem festen `User-Agent`
(`Calories/0.0.1 (schubert.inf@gmail.com)`) sowie `app_name=Calories`,
`app_version=0.0.1` und einem einmalig generierten, gesalzenen `app_uuid` bei
allen weiteren Open-Food-Facts-Anfragen mitgeschickt. Passwort und Cookie
verlassen das Backend nie – die Konfigurationsseite bekommt nur Status
(verbunden/nicht verbunden, Benutzername) zurück. Ohne hinterlegte
Zugangsdaten funktionieren Barcode-Lookups weiterhin unauthentifiziert (Open
Food Facts erlaubt das für Lesezugriffe).

`DB_PATH` steuert den Speicherort der SQLite-Datei (Default:
`backend/data/calories.db`).

### HTTPS für Kamera-Zugriff (Barcode-Scan)

Browser erlauben `getUserMedia` (Kamera-Zugriff) nur in einem "secure
context" – HTTPS oder `localhost`. Reines `http://pi1:3003` reicht dafür
nicht, unabhängig von erteilten Berechtigungen. `setup.sh` generiert deshalb
beim Deployment ein selbstsigniertes TLS-Zertifikat (siehe `setup_tls()`,
liegt auf der NAS unter `.../calories/tls/{cert,key}.pem`, also persistent).
Das Backend startet automatisch zusätzlich einen HTTPS-Listener (Port 3443,
steuerbar über `HTTPS_PORT`/`TLS_CERT_PATH`/`TLS_KEY_PATH`), sobald dort ein
Zertifikat gefunden wird – ansonsten läuft nur HTTP (z. B. lokale
Entwicklung). Barcode-Scan funktioniert daher nur über `https://pi1:3443`;
der Browser zeigt dort einmalig eine Zertifikatswarnung (selbstsigniert), die
einmal pro Gerät bestätigt werden muss ("Erweitert" -> "Trotzdem
fortfahren"). Zertifikat neu generieren: `./setup.sh --wipe-tls`.

## Lokal per Docker starten (ohne NAS, ohne Internet)

```bash
docker compose -f docker-compose.local.yml up --build
```

Läuft komplett lokal: SQLite in einem lokalen Docker-Volume, `OFF_MODE=stub`,
erreichbar unter `http://localhost:3003`. Kamera-Zugriff funktioniert hier
trotz HTTP, da `localhost` von Browsern als secure context behandelt wird.

## Deployment (Docker Swarm auf Raspberry Pi + Synology NAS)

Voraussetzungen (analog zu `../mealplaner` und `../taster`): NFS-Share der
Synology NAS ist auf dem Pi unter `/volume1/cloudstorage` gemountet.

### Erstinstallation

```bash
./setup.sh
```

Das Skript ist idempotent (Pakete/Swarm/NFS-Mount/Datenverzeichnis/Image/Stack)
und kann beliebig oft ausgeführt werden. Optional: `./setup.sh --wipe-db` löscht
die SQLite-Datenbank auf der NAS (mit Sicherheitsabfrage).

### Nach Code-Änderungen

```bash
./redeploy.sh
```

Baut das Image neu und aktualisiert den laufenden Service im Swarm.

Beide Skripte können manuell durch dieselben Schritte ersetzt werden:

```bash
# einmalig auf dem Swarm-Manager:
sudo mkdir -p /volume1/cloudstorage/docker-swarm-data/calories
sudo chmod 777 /volume1/cloudstorage/docker-swarm-data/calories

# Image bauen und deployen:
docker build --platform linux/arm64 -t calories:latest .
docker stack deploy -c docker-compose.yml calories
```

Erreichbar unter `http://pi1:3003` bzw. `https://pi1:3443` (Kamera-Zugriff).
Ohne das `setup.sh`-Skript fehlt allerdings das TLS-Zertifikat – dann muss es
manuell erzeugt werden (siehe `setup_tls()` in `setup.sh`). Die
SQLite-Datenbank liegt persistent auf der NAS unter
`/volume1/cloudstorage/docker-swarm-data/calories`.

## Projektstruktur

```
backend/    Express-API + sql.js-Datenbank (ingredients, meals, meal_items, settings)
frontend/   React/Vite-PWA (Tagesansicht, Zeitraum, Barcode-Scan, ...)
Dockerfile               Multi-Stage-Build (Frontend + Backend)
docker-compose.yml        Produktions-Stack (NAS-Bind-Mount, OFF_MODE=live)
docker-compose.local.yml  Lokaler Stack (lokales Volume, OFF_MODE=stub)
setup.sh                   Erstkonfiguration & Deployment auf dem Pi (idempotent)
redeploy.sh                Image neu bauen & Stack nach Code-Änderungen aktualisieren
```
