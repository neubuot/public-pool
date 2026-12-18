# Beta-Server: Pool mit Merged Mining betreiben

Ein Server, vier Container: Bitcoin Core (pruned), Doichain Core, der Pool, und Caddy mit dem
NerdPool-Dashboard (`web/`). Zielgruppe: eine geschlossene Beta mit einer Handvoll Bitaxe,
später derselbe Aufbau für den öffentlichen Betrieb.

| Container | Image | Aufgabe | Ports nach außen |
| --- | --- | --- | --- |
| nerdpool-bitcoind | bitcoin/bitcoin:29.5 | Parent-Kette, getblocktemplate, ZMQ | 8333 (P2P) |
| nerdpool-doichaind | nerdpool/doichain-core:v31.1.6 (statisches Release-Binary, Prüfsumme) | Aux-Kette, createauxblock, submitauxblock | 8338 (P2P) |
| nerdpool-pool | aus diesem Repository gebaut | Stratum und API | 3333 (Stratum) |
| nerdpool-web | Caddy mit dem Dashboard aus `web/` (Vite + Svelte) | HTTPS, Dashboard, /api an den Pool | 80, 443 |

RPC-Ports und die Pool-API bleiben im Docker-Netz.

## Server

Empfehlung für die Beta: 8 vCPU, 16 GB RAM, 240 GB NVMe, Ubuntu 24.04, feste IPv4 (z. B. Hetzner Cloud
CPX41, ca. 30 EUR/Monat; vorher mit einem Satz beim Support klären, dass ein Stratum-Server ohne eigenes
Mining erlaubt ist, oder netcup/OVH nehmen). Für den öffentlichen Betrieb später 64 GB RAM und ein
voller Node.

Platzbedarf: Bitcoin pruned ca. 25 GB, Doichain wenige GB, Pool-Datenbank wächst mit den Shares
(einige hundert MB je Monat bei zehn Geräten). Der Erstabgleich von Bitcoin lädt trotz Pruning die
gesamte Kette (rund 750 GB Traffic) und dauert 6 bis 24 Stunden.

## Installation

1. DNS: A-Record der Pool-Domain (z. B. `pool.doilabs.org`) auf die Server-IP.
2. Als root auf dem Server:

   ```bash
   bash <(curl -fsSL https://raw.githubusercontent.com/neubuot/public-pool/auxpow-doichain/deploy/install.sh)
   ```

   Installiert Docker, setzt die Firewall (22, 80, 443, 3333, 8333, 8338), klont das Repository nach
   `/opt/nerdpool` und legt `deploy/.env` mit zufälligen RPC-Passwörtern an.
3. `/opt/nerdpool/deploy/.env` ausfüllen: `POOL_DOMAIN`, `DOICHAIN_DEFAULT_ADDRESS` (Projekt-Adresse für
   Miner ohne DOI-Adresse), optional `ACME_EMAIL`, `DEV_FEE_ADDRESS`, `TELEGRAM_BOT_TOKEN`.
4. Starten:

   ```bash
   cd /opt/nerdpool/deploy && docker compose up -d --build
   ```

   Der erste Build (Pool und UI) dauert einige Minuten. Caddy holt das Zertifikat, sobald die Domain
   auflöst.
5. Abgleich verfolgen:

   ```bash
   bash scripts/status.sh
   ```

   Der Pool gibt erst Jobs aus, wenn Bitcoin Core den Erstabgleich beendet hat (`initialblockdownload`
   false). Bis dahin meldet er einmal pro Minute den Fortschritt. Doichain ist in wenigen Minuten synchron.

## Miner anschließen

| Feld | Wert |
| --- | --- |
| Stratum-URL | `stratum+tcp://pool.doilabs.org` |
| Stratum mit TLS | `stratum+ssl://pool.doilabs.org:3443` |
| Port | `3333` |
| Benutzername | `<BTC-Adresse>.<Gerätename>` |
| Passwort | `<DOI-Adresse>` (oder `doi=<DOI-Adresse>`, kombinierbar mit `d=<Difficulty>`) |
| Mietminer | `<DOI-Adresse>,d=<Difficulty>`: Start-Difficulty und Untergrenze, Faustregel Hashrate in TH/s mal 3000 (1 PH/s: `d=3000000`), höchstens 100 Millionen. Ohne `d=` beginnt der Pool bei 100.000, ein 1-PH/s-Gerät von MiningRigRentals („diff > 1000000“) trennte sich am 18.12.2026 vermutlich deshalb 292 Mal direkt nach der Anmeldung |
| Syndikat-Modus | `<DOI-Adresse>,syndicate` im Passwort oder `<BTC-Adresse>.<Gerätename>,syndicate` als Benutzername (DOI-Funde werden mit den Mitgliedern geteilt, siehe unten) |

Ohne DOI-Adresse im Passwort geht die DOI-Belohnung an `DOICHAIN_DEFAULT_ADDRESS`. Das Dashboard unter
`https://pool.doilabs.org` (Quellcode in `web/`, Beschreibung in `web/README.md`) führt durch das Onboarding
(Adressen prüfen, Zugangsdaten erzeugen, wartet auf den ersten Share), zeigt die Pool-Statistik mit
Instrumenten und Charts für beide Ketten, ein Miner-Dashboard je BTC-Adresse unter `/d/<adresse>`, alle
gefundenen Blöcke mit Kette, einen Explorer für Doichain (eigener Node mit Transaktionsindex) und Bitcoin
(jüngste Blöcke vom eigenen Node, Details über mempool.space) sowie eine Teilen-Karte je Block. Die API dazu:
`/api/stats` (Ketten, Pool, Chancen, Kurse, alle 30 s erneuert), `/api/stats/history?range=24h|7d|30d|90d`
(Stichproben alle 5 Minuten, 90 Tage), `/api/stats/events` (Server-sent events: Shares, Blöcke, Verbindungen,
Kettenspitzen), `/api/miner/:address`, `/api/validate/{btc,doi}/:address`, `/api/explorer/...`. Der Pool-Kurs
kommt von CoinGecko (`PRICE_URL`, `off` schaltet ab), Bitcoin-Details von `MEMPOOL_API_URL`
(Vorgabe mempool.space). Gefundene DOI-Blöcke stehen außerdem in der API unter `/api/pool` mit `chain = DOI`
und im Pool-Log.

Dashboard neu bauen: `docker compose build web && docker compose up -d web` (Build-Kontext ist das
Repository, Dockerfile `deploy/web/Dockerfile`, Ausschlüsse in `deploy/web/Dockerfile.dockerignore`).

Weitere Stücke der API (seit 31.10.2026): `/api/share/<btc|doi>/<höhe>` liefert die Teilen-Karte eines vom
Pool gefundenen Blocks als PNG (1200 × 630, serverseitig mit satori und resvg gezeichnet, zehn Minuten
zwischengespeichert), `/s/<btc|doi>/<höhe>` eine kleine Seite mit Open-Graph-Angaben, damit Telegram,
WhatsApp und Co. das Bild als Vorschau zeigen (Caddy reicht `/s/*` an den Pool weiter). Die besten Shares je
Adresse (Tabelle `top_share_entity`, 25 je Adresse) füllen „Closest Calls“ im Miner-Dashboard und „Beste
Shares“ auf der Pool-Seite. Explorer, Teilen-Karten, Adressprüfung und Miner-Abfragen sind je Client-Adresse
gedrosselt (HTTP 429), Caddy setzt dafür `X-Forwarded-For`, der Pool liest sie mit `TRUST_PROXY=true`.

Telegram: Miner abonnieren ihre BTC-Adresse beim Bot mit `/subscribe <BTC-Adresse>`, das Dashboard zeigt den Bot
aus `TELEGRAM_BOT_USERNAME`. Gemeldet werden Bitcoin- und Doichain-Blöcke mit Link in den Explorer und auf die
Teilen-Seite. `TELEGRAM_ANNOUNCE_CHAT_ID` (Chat- oder Kanal-ID, Bot als Mitglied) meldet zusätzlich jeden
angenommenen Block an alle.

Offline-Alarm (seit 31.10.2026): Der Pool prüft jede Minute die abonnierten Adressen und meldet einen Worker, der
`OFFLINE_ALERT_MINUTES` (pool.env, Standard 10, 0 schaltet ab) lang weder Share noch Heartbeat geschickt hat, und
später seine Rückkehr samt Dauer; mehrere Worker einer Adresse kommen in einer Nachricht. Verbundene Miner senden
auch ohne Shares jede Minute einen Heartbeat, ein untätiges Gerät gilt also als online, ein getrenntes nicht. Der
letzte gemeldete Zustand steht je Adresse und Worker in `worker_presence_entity` (30 Tage nach dem letzten
Lebenszeichen gelöscht); beim ersten Durchlauf für eine Adresse wird nur der Stand erfasst, ohne Nachricht, und in
den ersten `OFFLINE_ALERT_MINUTES` nach einem Neustart des Pools wird nichts gemeldet, weil die Miner sich erst
wieder verbinden. Bot-Befehle: `/subscribe`, `/unsubscribe`, `/offline on|off [Adresse]` (Spalte `offlineAlerts`
im Abonnement), `/records on|off [Adresse]` (Spalte `recordAlerts`), `/status` (Worker je Adresse aus den
Sessions der letzten 24 Stunden), `/help`.

Rekord-Alarm (seit 31.10.2026): Schlägt ein Share den Best Share seiner Adresse (`address_settings_entity`,
Update mit `affected > 0`), meldet `RecordAlertsService` ihn ab `RECORD_ALERT_MIN_PERCENT` der Doichain-Difficulty
(pool.env, Standard 1, 0 = jeder Rekord, off = aus) an die Telegram-Abonnenten als Foto mit der Best-Share-Karte
(`/api/share/best/<Adresse>`, Vorschauseite `/s/best/<Adresse>`, im Dashboard `/share/best/<Adresse>`) und an die
Webhooks. Rekorde innerhalb von 90 Sekunden werden zu einer Nachricht mit dem höchsten zusammengefasst, so bleibt
ein frischer Miner, der sich in der ersten Stunde ständig selbst schlägt, erträglich.

Syndikat-Modus (seit 02.11.2026): Steht hinter der DOI-Adresse im Stratum-Passwort `,syndicate` (auch
`syndikat`, `syn` oder `s=1`), teilt die Session ihre Doichain-Funde mit den anderen Mitgliedern. Seit 11.11.2026
zählt das Wort auch am Ende des Benutzernamens (`bc1q….bitaxe1,syndicate`, für Mietportale und Firmwares, die nur
den Benutzernamen ändern lassen); `parseStratumUser` nimmt es dort heraus, der Worker heißt dann `bitaxe1`. Jeder
angenommene Share wird der DOI-Adresse mit seiner Difficulty gutgeschrieben (`syndicate_share_entity`, je Adresse
und Stunde, Flush alle 15 s, 90 Tage aufbewahrt). Für das Syndikat baut `SyndicateService` den Doichain-Block
selbst aus `getblocktemplate` (`src/utils/aux-block.ts`): ein Coinbase mit einem Ausgang je Mitglied, Betrag
anteilig an der Share-Arbeit der letzten `SYNDICATE_WINDOW_HOURS` (pool.env, Standard 24), Ausgänge unter
`SYNDICATE_MIN_PAYOUT_DOI` (Standard 0,001) entfallen zugunsten der übrigen, höchstens `SYNDICATE_MAX_MEMBERS`
(Standard 250) Ausgänge, Witness-Commitment als letzter Ausgang, Version = Vorlage plus AuxPoW-Flag (0x100).
Der Hash dieses Blocks steht als Merged-Mining-Tag im Bitcoin-Coinbase aller Mitglieder; trifft ein Share das
Doichain-Ziel, geht der komplette Block (Header, AuxPoW-Beweis, Transaktionen) per `submitblock` an den Node.
Solange niemand Arbeit im Fenster hat, zahlt der Block die anfragende Adresse allein. Der Pool verwahrt nichts:
die Chain zahlt die Mitglieder direkt, Bitcoin-Funde bleiben Solo. Funde stehen mit `syndicateMembers` in
`blocks_entity`, die Ausgänge in `syndicate_payout_entity`; `SYNDICATE_ENABLED=false` schaltet ab. API:
`/api/syndicate` (Statistik, Verteilung des nächsten Blocks, gefundene Blöcke), `/api/syndicate/block/<Höhe>`,
`syndicate` in `/api/stats` (pool) und `/api/miner/<Adresse>`, Ausgänge im Coinbase-Nachweis. Dashboard: Seite
`/syndicate`, Umschalter auf der Startseite, Karten auf Pool- und Miner-Seite, Kennzeichen im Block-Feed.
Telegram meldet Syndikat-Blöcke mit Mitgliederzahl, Mitglieder bekommen ihre Auszahlung (Abonnenten der
BTC-Adressen, deren Geräte die DOI-Adresse nutzen), Webhooks das Ereignis `syndicate.payout`. Regtest-Nachweis:
`bash regtest/e2e-syndicate.sh`.

Webhooks (seit 31.10.2026): Je BTC-Adresse bis zu drei Ziele, auf „Mein Dashboard“ unter Benachrichtigungen
eingetragen (kein Login, wer die Adresse kennt, darf eintragen und entfernen; die Ziele bekommen nur, was das
öffentliche Dashboard zeigt). Arten: `ntfy` (JSON-Publish an den Server mit Thema aus der URL, Titel, Klick-Link
und Bild als Anhang), `discord` (Webhook-Nachricht mit Bild als Embed), `json` (das Ereignis als JSON, etwa für
Home Assistant). Ereignisse `test`, `block.found`, `worker.offline`, `worker.online`, `share.record`. API
`/api/webhooks/<Adresse>` (GET Liste mit maskierten URLs, POST `{url, kind}`, DELETE `/<id>`, POST `/test`),
gedrosselt. Schutz vor internen Zielen: nur https, keine Weiterleitungen, ein eigener DNS-Lookup im HTTPS-Agent
lehnt private, Loopback- und Link-local-Adressen ab (`src/utils/webhook-targets.ts`, `src/services/webhook.service.ts`).
Nach zehn Fehlversuchen in Folge wird ein Ziel abgeschaltet (Tabelle `webhook_entity`), erneutes Eintragen
schaltet es wieder ein. Die Seite `/integrations` im Dashboard erklärt Telegram, Webhooks, Home Assistant
(REST-Sensoren und Webhook-Automation) und die JSON-Schnittstelle.

Vertrauen und Diagnose (seit 01.11.2026): `/api/miner/<Adresse>/coinbase` baut aus der neuesten Blockvorlage
dieselbe Coinbase wie ein echter Job (`MiningJob`, nicht registriert) und liefert sie dekodiert: Ausgänge mit
Adresse, Betrag und Art (deine Adresse, Gebühr, Witness-Commitment), Gebührenregel (1,5 % nur mit
`DEV_FEE_ADDRESS` und ab 50 TH/s, wie `StratumV1Client.noFee`), Roh-Hex, coinb1/coinb2 aus `mining.notify`,
Merged-Mining-Tag und der von Doichain Core für die DOI-Adresse vorbereitete Aux-Block. „Mein Dashboard“ zeigt
das als Karte „Nachweis: dein Block zahlt an dich“. Je Session zählt der Stratum-Client angenommene, veraltete,
doppelte und zu niedrige Shares (`client_entity`: `sharesAccepted`, `sharesStale`, `sharesDuplicate`,
`sharesLowDiff`, `lastRejectAt`, `lastRejectReason`, geschrieben mit dem Heartbeat), die Gerätekachel warnt ab
2 % Ablehnungen. Die Pool-Seite zeigt den „Closest Call des Monats“ (beste Shares des UTC-Kalendermonats aus
`top_share_entity`, Feld `monthly` in `/api/stats`) samt Vormonatssieger. `/status` zeigt Health, Nodes,
Verfügbarkeit aus den eigenen 5-Minuten-Messpunkten (`/api/stats/history`, fehlende Fenster = Ausfall) und
den Text zu Gebühr (`feePercent` in `/api/stats`) und Finanzierung; `/doi` erklärt, was man mit DOI macht.
Homescreen-App: `web/public/manifest.json`, Icons unter `web/public/icons` (aus dem Logo mit resvg
gerendert), `sw.js` hält nur `offline.html` vor, Caddy liefert diese Dateien ohne Cache aus.

stratum+ssl (seit 01.11.2026): Der Pool öffnet zusätzlich `STRATUM_TLS_PORT` (pool.env, 3443, 0 schaltet ab) als
TLS-Server mit demselben Stratum-Protokoll. Das Zertifikat ist das Let's-Encrypt-Zertifikat von Caddy: das Volume
`caddy-data` hängt nur lesend unter `/certs` im Pool-Container, `STRATUM_TLS_CERT_DIR=/certs/caddy/certificates`,
die Domain kommt aus `POOL_PUBLIC_URL` (oder `STRATUM_TLS_DOMAIN`), alternativ `STRATUM_TLS_CERT`/`STRATUM_TLS_KEY`
als feste Dateien. Fehlt das Zertifikat beim Start (Caddy holt es gerade erst), versucht der Pool es jede Minute
erneut; danach liest er die Dateien alle zehn Minuten neu und tauscht ein erneuertes Zertifikat ohne Neustart ein
(`setSecureContext`). Compose veröffentlicht `${STRATUM_TLS_PORT:-3443}:3443`, die Firewall braucht
`ufw allow 3443/tcp`. Das Dashboard zeigt `stratum+ssl://<Domain>:3443` auf der Startseite, wenn `STRATUM_TLS_PORT`
im Web-Container gesetzt ist (config.js). Prüfen: `openssl s_client -connect pool.doilabs.org:3443 -servername
pool.doilabs.org` und ein `mining.subscribe` über die TLS-Verbindung.

## Rechtstexte

Impressum, Datenschutzerklärung und Nutzungsbedingungen liegen als statische Seiten in `web/legal/` und
sind unter `/impressum`, `/datenschutz` und `/nutzungsbedingungen` erreichbar; das Dashboard verlinkt sie in
der Fußzeile. Der Ordner ist in den Web-Container eingebunden, Änderungen brauchen nur
`docker compose restart web`. Die Datenschutzerklärung setzt einen Vertrag zur Auftragsverarbeitung mit
hostworld voraus, den gibt es im Kundenmenü. Die Texte sind ein Entwurf für den Beta-Betrieb, vor dem
öffentlichen Start anwaltlich prüfen lassen.

## Betrieb

- **Health:** `https://pool.doilabs.org/api/health` antwortet mit `"ok":true` (HTTP 200), sonst 503 mit
  der Liste der Probleme; Grundlage für Monitoring und `status.sh`
- **Status:** `bash scripts/status.sh`
- **Logs:** `docker compose logs -f pool` (Blockfunde erscheinen als `DOICHAIN BLOCK FOUND` und `BLOCK FOUND`)
- **Update:** `git pull && docker compose up -d --build`
- **Sicherung:** `bash scripts/backup.sh` (hält den Pool für wenige Sekunden an), per Cron täglich:
  `0 3 * * * /opt/nerdpool/deploy/scripts/backup.sh`
- **Monitoring in Uptime Kuma:** vier Monitore, Tabelle und Anlege-Skript in
  [monitoring/README.md](monitoring/README.md).
- **Node-Reserven:** `BITCOIN_DBCACHE_MB` in `.env` während des Erstabgleichs auf 4000 setzen, danach wieder
  auf 1500 (`docker compose up -d` übernimmt die Änderung).

### Miner kommen nicht auf den Pool, Website läuft

Der Pool schließt beide Stratum-Ports selbst, wenn sein Prozess 2500 MB Speicher belegt oder zu träge reagiert
(`Pausing Stratum accepts` im Log), und öffnet sie erst unter 2000 MB wieder (`Resuming Stratum accepts`).
Bestehende Verbindungen laufen weiter, neue werden abgewiesen. `/api/health` meldet das seit 15.12.2026 als
`stratum port 3333 closed by overload protection` mit HTTP 503, Uptime Kuma schlägt dann an. Sofortmaßnahme:
`docker compose restart pool`. Grenzen: `STRATUM_BACKPRESSURE_RSS_MB` und `STRATUM_BACKPRESSURE_RESUME_RSS_MB`.

Vorfall 13. bis 15.12.2026: Der Explorer hielt die Rohantworten von mempool.space im Speicher (eine Adresse bis
über 10 MB) und räumte erst ab 2000 Einträgen auf. Der Speicher lief voll, der Prozess stürzte achtmal ab
(Heap-Limit von Node bei 4 GB) und die Ports blieben zu. Wahrscheinlicher Auslöser sind Crawler, die den Explorer
abgrasen (am 15.12. Reflectionbot und meta-externalagent, für den 13.12. fehlt das Zugriffslog). Seitdem hält `BoundedCache` (`src/utils/bounded-cache.ts`) höchstens 32 MB an Antworten,
Rohantworten gar nicht mehr, und Caddy weist Crawler auf `/explorer` und `/api/explorer` mit 403 ab (dazu
`robots.txt`). Die Zugriffe stehen im Log von `nerdpool-web`, `docker logs` kann bei beschädigten Logdateien
vorzeitig enden, dann die Datei aus `docker inspect -f '{{.LogPath}}'` direkt lesen.

## Was vor dem öffentlichen Start noch fehlt

- Test mit echten Bitaxe und NerdMinern über mehrere Tage (Version-Rolling, Vardiff, Reconnects)
- Dashboard mit DOI-Blöcken und Onboarding (Phase 2 des Konzepts)
- Rate-Limits je IP auf dem Stratum-Port
- Auftragsverarbeitungsvertrag mit dem Hoster
- Anwaltliche Kurzprüfung der Rechtstexte und des nicht verwahrenden Modells
