# calories – Kalorienzähler-PWA

Mobile-first Progressive Web App zum Tracken von Kalorien, Salz, Eiweiß,
Kohlenhydraten und Fett. Mahlzeiten werden als Freitext eingegeben.

## Features

- **Freitext-Eingabe**: z. B. „50g Haferflocken mit 100ml 3.5% Milch“. Ein LLM
  (Ollama) zerlegt den Text in Zutaten mit Gramm-Mengen, die Nährwerte
  (Kalorien, Salz, Eiweiß, Kohlenhydrate, Fett) kommen von Open Food Facts.
- **Zutaten-Zuordnung**: Reihenfolge: 1. eigene DB (bekannte Zutaten werden ohne
  Rückfrage genommen), 2. Reiter „Suchen“: Barcode-Scan (nur Open Food Facts,
  mit Prüfdialog) oder Textsuche in Open Food Facts und USDA FoodData Central
  (allgemeine Lebensmittel wie Ei oder Zwiebel, Namen per Ollama übersetzt),
  3. Reiter „Manuell“: Eingabe der Werte, per „Werte schätzen“ mit dem
  Web-Durchschnitt (DuckDuckGo-Suche, Ollama mittelt die Treffer, z. B. für
  „Döner“) vorbefüllbar. Jede Auswahl wird unter dem Zutatnamen gespeichert;
  bekannte Zutaten werden dem LLM mitgegeben, damit sie in gleicher
  Schreibweise wiedererkannt werden.
- **Zubereitete Speisen**: Das LLM zerlegt z. B. „Spiegelei“ in Ei (60 g) und
  Butter (5 g). Wer „1 Ei und 5g Butter“ schreibt, bekommt genau das.
- **Persönliche Einheiten-Gewichte**: „Eine Dose“, „2 Scheiben“ usw. rechnet das LLM zunächst
  mit Standardwerten um. Korrigierst du die Menge eines solchen Eintrags in der Tagesansicht,
  merkt sich die App das Gewicht je Einheit (zuerst je Zutat, sonst je Einheit; Median der letzten 10)
  und verwendet es beim nächsten Eintragen („1 Dose = 240 g (aus deinen Einträgen)“).
  Beim Start werden außerdem frühere Mahlzeiten ausgewertet (Tabelle `unit_samples`).
- **Gekocht/ungekocht**: Das LLM erkennt „200 g gekochte Nudeln“ bzw. „80 g Nudeln trocken“.
  Beziehen sich die gespeicherten Werte je 100 g auf den anderen Zustand (pro Zutat
  einstellbar, Standard „ungekocht“), wird die Menge umgerechnet. Der Umrechnungsfaktor
  wird einmalig online gesucht (Websuche + LLM) und gespeichert (`cooking_factors`);
  die Umrechnung wird beim Speichern angezeigt. Ohne Faktor wird nicht umgerechnet.
  Nährwerte werden überall in der Reihenfolge Kalorien, Fett, Kohlenhydrate, Eiweiß, Salz angezeigt.
- **Tags in der Zutaten-Ansicht**: Jeder Eintrag ist „Zutat“ oder „Gericht“ und „Präzise“
  (gescannt, manuell, Datenbank) oder „Geschätzt“ (online geschätzt). Bestehende Einträge
  gelten als Zutat und präzise. Neu erfassen (Scan/manuell/Schätzung) setzt die Genauigkeit
  neu; im Bearbeiten-Dialog lassen sich beide Tags ändern; die Liste ist nach beiden filterbar.
- **Tagesansicht**: Mahlzeiten des Tages, Summe der Nährwerte und ein
  Soll/Ist-Graph für Kalorien, Salz, Fett und Eiweiß.
- **Nährstoffe-Ansicht**: Nährwerte pro Tag, Summe und Tagesdurchschnitt für einen
  wählbaren Zeitraum. „Ernährung optimieren“ (Popover, prüft Ollama, optionaler Anlass
  wie „ich bin oft müde“) lässt ein Sprachmodell Nährwerte, Mahlzeiten und Zutaten
  des Zeitraums auswerten – bezogen auf Alter, Gewicht, Größe, Aktivität und Abnehmziel
  aus „Ich“ (Tagesdurchschnitte gegen den persönlichen Bedarf, Anteil einzelner
  Lebensmittel an Salz/Kalorien/Fett) –, per Websuche Alternativen suchen (z. B.
  Schinken durch salzärmeren Aufschnitt ersetzen) und eine kompakte Rückmeldung geben. Schwerpunkt sind Alternativen: Für jeden Nährstoff,
  dessen Tagesdurchschnitt zu hoch oder zu niedrig ist, nennt es Ersatz-Lebensmittel und
  Mahlzeiten-Ideen, die den Überschuss bzw. das Defizit ausgleichen.
- **Was war los?** (Button unter „Ich“, sobald das neue Gewicht gleich oder höher als
  die letzte Messung ist): Popover mit optionaler Frage; wertet die Ernährung seit der
  letzten Messung plus Websuche aus (Kalorienbilanz, Salz/Wasser, Datenlücken …).
- **Mahlzeiten vorschlagen** (Button unter dem Eingabefeld): das Sprachmodell schlägt ein
  schnelles, einfaches Gericht (wenig Vorbereitung, kurzer Zubereitungshinweis) vor, das
  überwiegend Zutaten mit den Tags „Zutat“ und „Präzise“ nutzt (geschätzte nur, wenn zu
  wenige präzise existieren). Nährwerte, von denen heute schon viel gegessen wurde, sollen im
  Gericht kaum vorkommen, bei zu wenig Gegessenem darf es mehr davon enthalten. Mengen werden
  danach Richtung Kalorienziel skaliert. „Anderer Vorschlag“ und direktes Eintragen möglich.
- **Zutatenliste oder Gericht**: Ein Schalter beim Eintragen unterscheidet
  Zutatenliste (Zerlegung in Zutaten wie oben) und fertiges Gericht. Ein Gericht
  wird als Ganzes (auch in anderer Schreibweise, per LLM) in der eigenen DB
  gesucht; unbekannte Gerichte werden online geschätzt oder manuell erfasst und
  mit eigenen Nährwerten gespeichert (selbst gekocht ≠ Pommesbude).
- **Zutaten neu erfassen**: In der Zutatenliste öffnet „Neu erfassen“ den
  Suchen/Scan/Schätzen/Manuell-Dialog erneut und ersetzt die gespeicherten Werte.
- **Reiter „Ich“**: Gewicht in kg tracken (Start 121 kg), Liniendiagramm der
  letzten 10 Messungen oder eines wählbaren Zeitraums, Button
  „Nährstoffbedarf prüfen“ (Mifflin-St-Jeor × Aktivität − Defizit fürs
  Abnehmziel; Eiweiß 1,6 g/kg, Fett 25 %). Geburtsdatum, Größe, Aktivität und
  Abnehmziel unter Zahnrad → „Ich-Config“.
- **Teller-Foto**: Im Eintragen-Modus „Foto“ ein Bild des Tellers aufnehmen;
  ein Vision-Modell (`OLLAMA_VISION_MODEL`, Standard `qwen2.5vl:7b`, auf dem
  Ollama-Server per `ollama pull qwen2.5vl:7b` installieren) erkennt Zutaten/
  Gerichte und schätzt Gramm (keine Kalorien). Als Größenreferenz
  legst du deine Hand neben den Teller; ihre Länge (Mittelfingerspitze bis
  Handgelenk) stellst du in der Ich-Config ein. Die Analyse läuft als Job im
  Backend (kann beim ersten Mal Minuten dauern, solange das Modell lädt). Die Liste lässt sich korrigieren (Name, Menge, entfernen,
  ergänzen) und wird danach wie eine normale Mahlzeit eingetragen. Die
  Korrekturen werden gespeichert: je Zutat gleicht ein Korrekturfaktor (Median
  der letzten 10 Korrekturen, ab 3, begrenzt auf 0,5–2) systematische
  Abweichungen aus, die letzten Korrekturen gehen zusätzlich als Beispiele in den
  Prompt. Optional beschreibst du den Teller in einem Text (mit oder ohne
  Mengen); genannte Mengen werden übernommen, der Rest geschätzt. Im Ergebnis kannst du
  alles korrigieren oder das Foto mit geänderter Beschreibung neu schätzen lassen.
  Fotos werden nicht gespeichert. Die Genauigkeit steigt erst nach
  einigen Korrekturen je Zutat spürbar.
- **PC/Ollama aus der App starten**: Ist Ollama nicht erreichbar, zeigt die App
  einen Hinweis. PC aus → „PC starten“ (Wake-on-LAN vom Pi); PC an, Ollama aus →
  „Ollama starten“ (Start-Helfer auf dem PC). Ollama lässt sich in den Ollama-Einstellungen auch beenden (RAM/VRAM frei, z. B. zum Spielen); der PC wird nie heruntergefahren. Ist jemand am PC angemeldet, startet der Helfer die Ollama-Tray-App in dessen Sitzung (Tray-Symbol wie bei manuellem Start; „Quit“ im Tray beendet alles); ohne Anmeldung läuft `ollama serve` unsichtbar. Ist jemand am PC angemeldet, startet der Helfer die Ollama-Tray-App in dessen Sitzung (Tray-Symbol wie bei manuellem Start; „Quit“ im Tray beendet alles); ohne Anmeldung läuft `ollama serve` unsichtbar.
  Einrichtung: siehe unten.
- **Soll-Mengen** konfigurierbar (Einstellungen oben rechts).
- Installierbar als PWA (Manifest + Service Worker).
- **Spekulier**: Links neben „Eintragen“ zeigt ein Popover, was im Text erkannt wurde und wie sich die Tageswerte
  (bisher → danach, gegen Ideal/Max) ändern würden, ohne zu speichern; von dort kann man doch eintragen.
- **Mehrere Nutzer** (Einstellungen → Nutzer): Zutaten und Gerichte sind global; Mahlzeiten, Gewichte, Ich-Config,
  Soll-Mengen und Nährstoffbedarf sind je Nutzer. Der aktive Nutzer wird im Browser gemerkt (Header `X-User-Id`).
- **Nährstoffbedarf prüfen** zeigt Min/Optimum/Max und kann sie als neue Soll-Mengen übernehmen. Der Verlauf der
  Soll-Mengen wird gespeichert und im Soll-Mengen-Dialog je Nährwert als Liniendiagramm angezeigt.
- **Ballaststoffe** werden je Zutat beim Scannen/Schätzen mitgespeichert (nicht in der Tagesliste). Fehlt der Wert
  beim Eintragen, wird er abgefragt (eintragen, online schätzen oder überspringen).

## PC/Ollama aus der App starten (Einrichtung)

1. **MAC-Adresse** am Windows-PC: `ipconfig /all` → Abschnitt „Ethernet-Adapter
   Ethernet“ (LAN-Karte, nicht WLAN/Bluetooth/vEthernet) → „Physische Adresse“.
2. **Wake-on-LAN aktivieren**: BIOS („Wake on LAN“ / „Power On By PCI-E“), im
   Geräte-Manager beim Netzwerkadapter → Energieverwaltung „Magic Packet“
   erlauben; Windows-Schnellstart deaktivieren.
3. **Start-Helfer** automatisch einrichten: `tools/install-ollama-launcher.ps1`
   als Administrator in PowerShell ausführen (z. B. aus einem Checkout:
   `powershell -ExecutionPolicy Bypass -File tools\install-ollama-launcher.ps1`). Es holt
   `ollama-launcher.ps1` nach `%USERPROFILE%\.scripts\ollama`, erzeugt
   `ollama-launcher.token`, richtet urlacl, Firewall und die Aufgabe „Ollama Launcher“
   (Beim Systemstart) ein und zeigt das Token an. Manuell geht es so:
   **Start-Helfer** `tools/ollama-launcher.ps1` auf den PC kopieren, daneben eine
   Datei `ollama-launcher.token` mit einem zufälligen Token (≥ 16 Zeichen) anlegen.
   Einmalig als Administrator `netsh http add urlacl url=http://+:11435/ user=<Benutzer>`
   und Firewall-Regel für TCP 11434 und 11435 nur im lokalen Netz.
   Als Aufgabe „Beim Systemstart“ unter deinem Benutzer ausführen
   (`powershell -ExecutionPolicy Bypass -File ...\ollama-launcher.ps1`); alternativ
   Autologin einrichten. Der Helfer startet beim Boot auch gleich Ollama
   (`OLLAMA_HOST=0.0.0.0`) und startet ausschließlich `ollama serve`.
4. In der App: Zahnrad → „Ollama (URL, PC-Start)“ → MAC, Helfer-URL
   (Standard `http://<ollama-host>:11435`) und dasselbe Token eintragen.
   Alternativ per Env: `WOL_MAC`, `WOL_BROADCAST`, `OLLAMA_LAUNCHER_URL`,
   `OLLAMA_LAUNCHER_TOKEN`.

Hinweis: Das Magic Packet ist ein UDP-Broadcast. Aus einem Docker-Swarm-Container
erreicht er das LAN ggf. nicht; dann als Broadcast-Adresse den Directed-Broadcast
des Netzes (z. B. `192.168.178.255`) eintragen oder einen Sender mit
Host-Netzwerk verwenden. Das lässt sich nur im echten Netz prüfen.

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
npm test               # Tellerfoto-Analyse und Statusprüfung gegen Mock-Ollama
# Echtes Vision-Modell prüfen: OLLAMA_URL=http://<pc>:11434 npm run test:live -- bild.jpg "Beschreibung"

# Frontend (separates Terminal)
cd frontend
npm install
npm run dev             # http://localhost:5173, proxied /api -> localhost:3003
```

Das LLM wird über Ollama angesprochen. Die URL wird in der App unter
Einstellungen → „Ollama URL“ gepflegt (Default `http://stefans-pc:11434`,
überschreibbar per Env `OLLAMA_URL` als Startwert); das Modell steuert
`OLLAMA_MODEL` (Default `qwen2.5:7b`). Das Modell bleibt per `keep_alive`
(Env `OLLAMA_KEEP_ALIVE`, Default `60m`) im Speicher der GPU, und die App lädt
es vor, sobald man ins Eingabefeld tippt. Das Laden dauert ca. 25 s, die Antwort
selbst unter 1 s.

Für die USDA-Suche gibt es einen kostenlosen API-Key
(<https://fdc.nal.usda.gov/api-key-signup.html>) in der Env `USDA_API_KEY`; ohne
Key wird der stark limitierte `DEMO_KEY` genutzt. Auf dem Pi steht er in
`~/secrets/calories.env` (vor dem Deploy mit `set -a; . ~/secrets/calories.env; set +a`).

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
nicht, unabhängig von erteilten Berechtigungen. Das Backend generiert deshalb
beim ersten Start ein selbstsigniertes TLS-Zertifikat (`backend/src/tls.js`,
liegt auf der NAS unter `.../calories/tls/{cert,key}.pem`, also persistent).
Das Backend startet automatisch zusätzlich einen HTTPS-Listener (Port 3443,
steuerbar über `HTTPS_PORT`/`TLS_CERT_PATH`/`TLS_KEY_PATH`), sobald dort ein
Zertifikat gefunden wird – ansonsten läuft nur HTTP (z. B. lokale
Entwicklung). Barcode-Scan funktioniert daher nur über `https://pi1:3443`;
der Browser zeigt dort einmalig eine Zertifikatswarnung (selbstsigniert), die
einmal pro Gerät bestätigt werden muss ("Erweitert" -> "Trotzdem
fortfahren").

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

Jeder Push auf `main` baut per GitHub Actions ein ARM64-Image und legt es als
`ghcr.io/urr4/calories:latest` ab. **Shepherd** (Stack im Repo
`shepherd-bootstrap`) aktualisiert den Service auf dem Pi automatisch. Secrets sind nicht
nötig (die Open-Food-Facts-Zugangsdaten werden in der App hinterlegt).

### Einmalige Einrichtung auf Pi1

```bash
# NFS-Share mounten (falls noch nicht geschehen) und Datenverzeichnis anlegen:
sudo mkdir -p /volume1/cloudstorage/docker-swarm-data/calories
sudo chmod 777 /volume1/cloudstorage/docker-swarm-data/calories

# Stack deployen (nur beim ersten Mal und nach Änderungen an docker-compose.yml):
cd ~/calories && git pull
docker stack deploy --with-registry-auth -c docker-compose.yml calories
```

Das selbstsignierte TLS-Zertifikat erzeugt das Backend beim ersten Start selbst
(`backend/src/tls.js`). Datenbank löschen: Service auf 0 skalieren und
`/volume1/cloudstorage/docker-swarm-data/calories/calories.db` entfernen.
Zertifikat neu generieren: `tls/`-Ordner im selben Verzeichnis löschen und den
Service neu starten.

Erreichbar unter `http://pi1:3003` bzw. `https://pi1:3443` (Kamera-Zugriff).

## Projektstruktur

```
backend/    Express-API + sql.js-Datenbank (ingredients, meals, meal_items, settings)
frontend/   React/Vite-PWA (Tagesansicht, Nährstoffe, Barcode-Scan, ...)
Dockerfile               Multi-Stage-Build (Frontend + Backend)
docker-compose.yml        Produktions-Stack (NAS-Bind-Mount, OFF_MODE=live)
docker-compose.local.yml  Lokaler Stack (lokales Volume, OFF_MODE=stub)
.github/workflows/         Image-Build (GHCR) bei Push auf main
```
