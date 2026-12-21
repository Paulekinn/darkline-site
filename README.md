# Darkline Performance Motorsport – Teamseite

Statische Website ohne Build-Schritt. Alle Inhalte (Fahrer, Rennen mit Berichten, News, Garage, Links) liegen als JSON-Dateien im Ordner `content/` und werden über den Admin-Bereich unter `/admin` gepflegt.

```
index.html          Seite
assets/site.css     Design
assets/site.js      lädt content/*.json und baut die Seite auf
content/            drivers.json · cars.json · shop.json · partners.json · settings.json
content/races/      ein Rennen pro Datei (Dateiname = Link)
content/news/       ein Beitrag pro Datei
scripts/            build-content.js fasst Rennen und News beim Deploy zusammen
img/                Logo, Fahrerfotos, Liverys, Partnerlogos, Rennbanner
img/news/ …         Bilder aus dem Admin landen im passenden Unterordner
admin/              Admin-Bereich (Sveltia CMS) + config.yml
vercel.json         Header für Vercel
```

## 1. Auf GitHub hochladen

1. Auf GitHub ein neues Repository anlegen, z. B. `darkline-site`.
2. Den Inhalt dieses Ordners hochladen (GitHub Desktop oder „Add file → Upload files“).
3. In `admin/config.yml` ist `repo: Paulekinn/darkline-site` eingetragen – bei einem Umzug des Repos dort anpassen.

## 2. Mit Vercel verbinden

1. Erledigt: Vercel-Projekt `darkline-site` ist mit dem Repo verbunden, jeder Push auf `main` geht live (https://darklineperformance.de).
2. Framework Preset: **Other**. Build Command und Output Directory leer lassen.
3. Deploy.
4. Erledigt: `darklineperformance.de` hängt am Projekt `darkline-site`, `www.` leitet darauf weiter. DNS liegt bei IONOS (A-Record auf Vercel).

> Impressum und Datenschutz liegen als `impressum.html` und `datenschutz.html` im Repo. Bei neuen Funktionen (Analytics, Einbettungen, Formulare) die Datenschutzerklärung anpassen.

## 3. Admin-Bereich benutzen

Aufruf: `https://darklineperformance.de/admin`

**Anmeldung mit GitHub (empfohlen):** Im Admin auf „Mit GitHub anmelden“ klicken. Der Login läuft über die Funktionen `api/auth.js` und `api/callback.js` in diesem Projekt.

Einmalige Einrichtung:
1. GitHub → Settings → Developer settings → **OAuth Apps → New OAuth App**
   - Homepage URL: `https://darklineperformance.de`
   - Authorization callback URL: `https://darklineperformance.de/api/callback`
2. Client ID kopieren und ein **Client Secret** erzeugen.
3. In Vercel → Projekt `darkline-site` → Settings → Environment Variables anlegen:
   - `GITHUB_CLIENT_ID` = Client ID
   - `GITHUB_CLIENT_SECRET` = Client Secret
   - optional `ALLOWED_GITHUB_USERS` = erlaubte GitHub-Namen, Komma-getrennt (z. B. `Paulekinn,pascal-xyz`)
4. Neu deployen (Deployments → Redeploy).

Wer pflegen soll, braucht ein GitHub-Konto mit Schreibrechten im Repo (Collaborator).
Beim Domain-Umzug `base_url` in `admin/config.yml` sowie Homepage- und Callback-URL der OAuth App auf die neue Domain ändern.

**Alternative ohne Einrichtung:** „Mit Zugriffstoken anmelden“ mit einem Fine-grained Token (Repository `darkline-site`, Contents: Read and write).

**Ablauf:** Inhalt ändern → Speichern. Das CMS macht daraus einen Commit, Vercel veröffentlicht automatisch. Nach ca. 30–60 Sekunden ist die Änderung live.

## Was wo gepflegt wird

| Bereich | Admin-Menü | Hinweise |
|---|---|---|
| Lineup + Fahrerseiten | Fahrer | Status *aktiv/auf Probe/inaktiv*. Jeder Fahrer bekommt automatisch eine Seite `/fahrer/vorname-nachname` mit Rennhistorie und Statistik; optional iRacing-Profil- und Stream-Link. Starts und bestes Ergebnis rechnet die Seite selbst aus den Rennen aus – dafür den Namen exakt gleich schreiben. |
| Kalender | Rennen & Berichte | Status **geplant** → erscheint im Kalender, als „Nächstes Rennen“ oben und im abonnierbaren Kalender `/kalender.ics` (Startzeit in deutscher Zeit, Dauer z. B. `6h` oder `2:40h`). Bericht-Feld = Rennvorschau. |
| Saison (Ergebnisse) | Rennen & Berichte | Status **abgeschlossen** + Zielposition → erscheint in den Ergebnissen im Bereich Saison. Startplatz eintragen für die Plätze-Grafik. Bericht-Feld = Rennbericht (Klick auf das Rennen öffnet ihn). |
| News | News | Mit „Zugehöriges Rennen“ (Kennung des Rennens) werden News und Rennbericht verlinkt. |
| Garage | Garage | Livery-Bilder im Querformat 3:2. |
| Shop | Shop | Status „Coming soon/Verfügbar/Ausverkauft“, optional Preis und Shop-Link (sonst Anfrage per E-Mail). |
| Partner | Partner | Helles Logo auf transparentem Hintergrund. |
| Reihenfolge der Startseite | Einstellungen → Startseite – Reihenfolge | Bereiche per Ziehen sortieren oder ausblenden; Menü folgt automatisch. Wird beim Deploy angewendet (`scripts/build-content.js`). |
| Links, Open Seat | Einstellungen | Discord, E-Mail, Socials, Open Seat ein/aus. |

**Eigene Werkzeuge** (Buttons unten links im Admin, gleiche GitHub-Anmeldung):

| Werkzeug | Wofür |
|---|---|
| `/admin/rennbericht` | Teamrennen aus Garage 61 auswerten und als News-Entwurf öffnen. |
| `/admin/streckenkarte` | Anpassung der Streckenkarte im Telemetrie-Vergleich, pro Strecke. **Linie korrigieren:** Liegen die iRacing-Koordinaten gedreht oder verschoben neben der echten Strecke (Le Mans ca. 2°), mit zwei bis drei Passpunkten (Punkt auf der Linie → richtige Stelle auf dem Luftbild) Verschiebung, Drehung und Maßstab korrigieren; gilt für alle Runden der Strecke. **Kurvennamen:** Stelle auf der Linie anklicken und Namen eingeben (gespeichert als Position auf der Runde); im Vergleich heißt die nächstgelegene erkannte Kurve dann z. B. „Mulsanne (K4)“. **Hintergrund** (wenn das heutige Luftbild nicht passt): **Luftbild-Archiv:** einen früheren Stand des Esri-Luftbilds (Wayback) wählen, passt ohne Ausrichten; angeboten werden nur Stände, in denen sich entlang der Strecke etwas geändert hat. **Eigenes Bild:** Bild (Streckenplan, älteres Luftbild, Screenshot; PNG, JPG, WebP oder SVG, bei iRacing-Karten alle SVG-Ebenen zusammen auswählen) hochladen und über die schnellste Team-Runde legen (rotes Quadrat = verschieben, weißer Punkt = drehen/vergrößern). Speichern legt das Bild unter `img/trackmaps/<Strecken-ID>.webp` und die Lage in `content/trackmaps.json` ab, als ein Commit. Im Teambereich ersetzt die Karte dann das Luftbild für diese Strecke ganz; der Button ▦ wechselt nur noch zum Schema. Nach jedem Speichern startet jeder wieder mit der Streckenkarte. Zur Auswahl stehen die Strecken, die das Team in den letzten 4 Wochen gefahren ist. |

**Referenzrunden** (unten auf `/admin/streckenkarte`): Unser Garage-61-Zugang darf die Telemetrie fremder Fahrer nicht abrufen. Schnelle, öffentlich geteilte Runden lassen sich aber in Garage 61 als CSV exportieren und hier mit Auto, Fahrername und Rundenzeit hochladen. Sie liegen im privaten Supabase-Speicher (nicht im öffentlichen Repository) und erscheinen im Telemetrie-Vergleich als „★ Referenz“ bei Runde A und B. Hochladen kann auch jedes Teammitglied direkt im Teambereich (Button „★ Referenz importieren“ neben Runde B); entfernen nur Admins hier.

Der **Dateiname** eines Rennens oder Beitrags wird zur eigenen Adresse (`/rennen/spa-24h-2026`, `/news/…`). Neue Einträge bekommen ihn automatisch (Jahr-Monat-Titel). Beim Deploy entsteht für jede Seite eine Vorschaukarte für Discord, WhatsApp & Co. (Bild = Banner bzw. News-Bild).

## Teambereich (/team)

Interner Bereich mit Rangliste, Wochenbericht und Telemetrie aus Garage 61 (die Rennanalyse ist ausgeblendet). Anmeldung mit Discord: Zugang hat, wer auf unserem Discord-Server ist und eine der freigeschalteten Rollen hat (Teammitglied, VIP).

```
api/discord-login.js      startet die Discord-Anmeldung
api/discord-callback.js   prüft Server und Rolle, setzt das Anmelde-Cookie
api/team/session.js       wer ist angemeldet? / abmelden
api/team/leaderboard.js   Rangliste: Strecken der letzten 4 Wochen, Bestzeiten pro Auto
api/team/weekly.js        Wochenbericht: 8 Wochen aus der Team-Statistik
api/team/telemetry.js     Telemetrie einer Runde, verdichtet auf 4000 Punkte (GPS für die Karte etwa alle 2 m);
                          dazu Referenzrunden fremder Fahrer (CSV-Upload im Admin, privater Speicher)
api/_lib/blob.js          privater Speicher in Supabase, Tabelle siehe scripts/supabase-tabelle.sql (SUPABASE_URL + SUPABASE_SECRET_KEY)
assets/map-image.js       gedrehtes Kartenbild (eigene Streckenkarten), auch im Admin genutzt
api/team/race.js          Rennbericht (Admin) und Rennanalyse (Teambereich): Sessions am Renntag, Auswertung
                          (Stints, Fahrer, Boxenstopps, Zeitverluste, alle Runden fürs Pace-Diagramm, Wetter)
api/team/preview.js       Vorschau für geteilte Vergleichslinks (/vergleich), Weiterleitung in den Teambereich
api/_lib/session.js       signiertes Cookie (keine Datenbank)
api/_lib/g61.js           Garage-61-Zugriff mit Zwischenspeicher
team.html, assets/team.js Seite
```

Einmalige Einrichtung:
1. Discord Developer Portal → Anwendung des Bots → **OAuth2 → Redirects**: `https://darklineperformance.de/api/discord-callback` eintragen (zum Testen zusätzlich die Vorschau-Adresse von Vercel mit `/api/discord-callback`).
2. In Vercel → Projekt `darkline-site` → Settings → Environment Variables:
   - `DISCORD_CLIENT_ID` = Application ID der Discord-Anwendung
   - `DISCORD_CLIENT_SECRET` = Client Secret (OAuth2-Seite)
   - `DISCORD_GUILD_ID` = Server-ID (Rechtsklick auf den Server → ID kopieren, Entwicklermodus nötig)
   - `DISCORD_ROLE_IDS` = Rollen-IDs mit Zugang, Komma-getrennt (leer = jeder auf dem Server)
   - `SESSION_SECRET` = zufällige Zeichenkette, mindestens 32 Zeichen
   - `GARAGE61_TOKEN` = persönliches Token der Garage-61-Anwendung „Darkline Website“ (eigene Anwendung, damit sich Website und Bestzeiten-Bot kein Anfragelimit teilen)
   - `G61_TEAM_SLUG` = `darkline-simracing-series`
3. Neu deployen.

Die Rollen werden bei der Anmeldung geprüft. Wer eine Rolle verliert, bleibt bis zum Ablauf des Cookies (7 Tage) angemeldet.

## Discord-Ankündigungen

Nach jedem Speichern im Admin postet eine GitHub Action (`.github/workflows/discord.yml`, Skript `scripts/discord-notify.js`) automatisch in den Discord-Ankündigungskanal:

- **neue News** (Rennvorschau, Rennbericht, Team …)
- **neues Rennen** mit Status *geplant* → Termin mit Datum, Fahrern und Fahrzeug
- **Rennbericht** (News, Kategorie *Rennbericht*, mit zugehörigem Rennen) → Bericht plus Ergebnis mit Start, Ziel, Plätzen und Fahrern

Ein Rennen auf *abgeschlossen* zu setzen postet nichts; das Ergebnis kommt erst mit dem Rennbericht.

Nur Neues wird gepostet. Eine Rennvorschau, die mit einem Rennen verknüpft ist, postet nichts, weil das Rennen schon beim Anlegen angekündigt wurde. Die Action wartet, bis der Eintrag live ist, damit der Link funktioniert.

**Nachziehen:** Die Action merkt sich die ID jeder geposteten Nachricht in `.github/discord-posts.json` (eigener Commit „Discord: Nachrichten-IDs gemerkt“). Wird ein Beitrag oder ein angekündigtes Rennen später im Admin geändert, bearbeitet sie dieselbe Discord-Nachricht, ohne neuen Ping. Ändert sich das Ergebnis eines Rennens, zieht auch der verknüpfte Rennbericht nach. Umbenennen behält die Nachricht. Wurde die Nachricht in Discord gelöscht, wird sie vergessen.

Für Posts von vor dieser Funktion fehlt die ID. Nachtragen: in Discord den Entwicklermodus einschalten, dann Rechtsklick auf die Nachricht → „Nachrichten-ID kopieren“, und in `.github/discord-posts.json` eintragen, z. B. `"news/2026-11-imsa-endurance-series-p1-im-ziel": { "nachricht": "1234567890123456789" }` (Rennen: `"rennen/<datei>"`). Beim Speichern dieser Datei zieht die Action die Nachricht sofort auf den aktuellen Stand. Das geht nur bei Nachrichten, die über denselben Webhook gepostet wurden.

Einrichtung: in Discord im Kanal → Integrationen → Webhooks einen Webhook anlegen und die URL in GitHub unter Settings → Secrets and variables → Actions als `DISCORD_WEBHOOK_URL` speichern.

Rollen-Ping (z. B. @Community): Rollen-ID in Discord kopieren (Entwicklermodus an → Rechtsklick auf die Rolle → „Rollen-ID kopieren“) und in GitHub unter Settings → Secrets and variables → Actions → **Variables** als `DISCORD_PING_ROLE` speichern. Ohne Variable wird niemand erwähnt.

## Liga (im Aufbau)

Drei getrennte Bereiche, alle noch nicht verlinkt und für Suchmaschinen gesperrt:

| Bereich | Adresse | Zugang |
|---|---|---|
| Öffentliche Übersicht, Serien, Tabellen | `/liga`, `/liga?serie=<kennung>` | alle |
| Fahrerbereich | `/fahrerbereich` | Discord, Mitgliedschaft auf dem Server genügt |
| Rennleitung | `/liga-admin` | Discord mit Rolle aus `LIGA_ADMIN_ROLE_IDS` |

Die Liga hat bewusst nichts mit dem Website-Admin unter `/admin` zu tun. Jeder Bereich hat ein eigenes Cookie (`dpm_liga`, `dpm_liga_admin`), keines öffnet den Teambereich oder einen anderen Bereich.

```
api/liga.js                     Einstieg: ?r=oeffentlich, ?r=fahrer, ?r=admin
api/_lib/liga-oeffentlich.js    Daten für /liga, ohne Passwort, Briefing und iRacing-IDs
api/_lib/liga-fahrer.js         Dashboard, Profil, An- und Abmeldung
api/_lib/liga-admin.js          Rennleitung: Serien, Rennen, Fahrer, Ergebnisse, Strafen
api/_lib/liga-daten.js          Speicherung und Prüfung der Eingaben
api/_lib/liga-anmeldung.js      Fristen, Starterliste, Warteliste, Überschneidungen
api/_lib/liga-reports.js        Reports, Urteile, Einsprüche
assets/liga-wertung.js          Wertung: Klassen, Punkte, Tabellen
liga.html, fahrerbereich.html, liga-admin.html   Seiten (Skripte und Styles in assets/)
scripts/liga-test.js, scripts/liga-anmeldung-test.js   Tests (mit node ausführen)
```

**Einmalige Einrichtung:** In Discord eine Rolle für die Rennleitung anlegen und ihre ID in Vercel als `LIGA_ADMIN_ROLE_IDS` eintragen (mehrere Komma-getrennt). Ohne diesen Eintrag kommt niemand in `/liga-admin`. Wer die Rolle verliert, bleibt bis zum Ablauf des Cookies (12 Stunden) angemeldet. Die Discord-Redirect-Adresse bleibt dieselbe wie beim Teambereich.

**Discord-Rollen:** Mit vollständigem Profil bekommt ein Fahrer die Rolle Liga-Interessent und seinen Fahrernamen als Servernamen. Mit der Anmeldung für eine laufende Liga kommt Liga-Fahrer dazu und die Nummer davor, also `#31 Max Mustermann`. Events ändern nichts. Wer keine laufende Liga mehr fährt, verliert Liga-Fahrer und die Nummer im Namen. Dafür in Vercel eintragen: `DISCORD_BOT_TOKEN`, `LIGA_ROLLE_INTERESSENT` und `LIGA_ROLLE_FAHRER` (Rollen-IDs), `DISCORD_GUILD_ID` ist schon gesetzt. Der Bot braucht „Rollen verwalten“ und „Spitznamen verwalten“, seine Rolle muss über beiden Rollen stehen. Schlägt ein Aufruf fehl, holt die Website ihn beim nächsten Öffnen des Fahrerbereichs nach. Der Bot kann Mitglieder mit höherer Rolle und den Serverinhaber nicht umbenennen.

**Discord-Events:** Team-Rennen aus dem Rennkalender und Liga-Renntage der nächsten 60 Tage erscheinen automatisch im Server unter „Events“ (`api/_lib/discord-events.js`). Neue Termine werden angelegt, geänderte aktualisiert, abgesagte, gelöschte und vorbeigegangene entfernt. Abgeglichen wird täglich über `/api/wach`, nach jeder Änderung an Rennen oder Serien im Liga-Admin und nach einem Push mit Rennen (zwei Minuten später, `.github/workflows/discord.yml`). Nutzt `DISCORD_BOT_TOKEN` und `DISCORD_GUILD_ID`, der Bot braucht zusätzlich „Events verwalten“. Ein in Discord von Hand gelöschtes Event legt der nächste Abgleich wieder an; eigene Events von Hand bleiben unberührt. Test: `node scripts/discord-events-test.js`.

**Startnummern:** Pflichtfeld und nur einmal vergeben. Die erste Nummer wählt der Fahrer selbst, jede Änderung geht als Antrag ins Cockpit von `/liga-admin`. Die Rennleitung kann sie dort bestätigen oder ablehnen oder die Nummer in der Fahrerakte direkt ändern. Der Fahrer sieht die Entscheidung im Fahrerbereich, bis er sie wegklickt, und bekommt sie zusätzlich als Direktnachricht vom Bot, sofern er Nachrichten vom Server zulässt.

**Speicher:** Alles liegt im privaten Supabase-Speicher unter `liga/`, nicht im Repository. Änderungen sind ohne Commit und Deploy nach spätestens rund einer Minute öffentlich sichtbar.

**Bilder:** Unter `/liga-admin` → Serien lassen sich ein Titelbild für die Übersicht und je Serie ein eigenes Bild hochladen (JPG, PNG oder WebP, wird im Browser auf höchstens 1920 Pixel Breite verkleinert). Ohne Upload erscheinen das Teamfoto und die Livery-Bilder aus `img/cars`.

**Serien und Anmeldung:** Eine Serie ist eine Liga oder ein Event. Wer sich für eine Serie anmeldet, ist automatisch für alle ihre Rennen gemeldet und kann einzelne auslassen. Rennen, die sich überschneiden, lassen sich nicht zusätzlich einzeln anmelden. Entsteht eine Überschneidung durch Serien-Anmeldungen, zeigt der Fahrerbereich eine Warnung.

**Ergebnisse:** In iRacing das Ergebnis öffnen, „Export Results“ wählen, die JSON-Datei unter `/liga-admin` → Ergebnisse hochladen, die Vorschau prüfen und veröffentlichen. Gewertet und gespeichert werden nur Fahrer, die für die Serie oder für genau dieses Rennen gemeldet sind (Abgleich über die iRacing-ID aus dem Profil). Andere zeigt die Vorschau an, einzelne lassen sich dort als Gast zulassen. Die Klasse wird beim ersten Rennen eines Fahrers aus dem iRating festgelegt, die Rennleitung kann sie überschreiben. Bei Multiclass wird in jeder Fahrzeugklasse getrennt nach iRating-Klassen gewertet. Teamrennen werden noch nicht gewertet.

**Reports und Urteile:** Fahrer melden Vorfälle im Fahrerbereich unter „Reports“, wenn sie im Rennen gestartet sind, bis zur Report-Frist der Serie (Standard 24 Stunden nach Rennende). Das League Team prüft sie unter `/liga-admin` → Reports und entscheidet: kein Vergehen, Verwarnung, Strafpunkte, Zeitstrafe oder Disqualifikation. Für eine Strafe muss das Ergebnis des Rennens eingelesen sein, die Tabelle rechnet sich danach selbst neu. Zeitstrafen wirken innerhalb der Fahrzeugklasse und nur bei Fahrern in der Führungsrunde, weil iRacing für Überrundete keinen Zeitabstand liefert. Einen Einspruch gibt es nicht (Reglement 8.6), ein Urteil gilt sofort. Die Funktion ist im Code vorhanden, aber abgeschaltet, und ließe sich mit `LIGA_EINSPRUCH=1` in Vercel einschalten. Wer selbst an einem Vorfall beteiligt ist, kann nicht darüber entscheiden. Urteile sehen nur eingeloggte Fahrer, interne Notizen nur das League Team. Optional meldet `LIGA_DISCORD_WEBHOOK_URTEILE` Strafen kurz in einem eigenen Discord-Kanal. Neue Reports und Einsprüche gehen an `LIGA_DISCORD_WEBHOOK_TEAM` (Report-Kanal, pingt Rennleitung und Stewards). Alle anderen Meldungen (Anfragen, Startnummern, Fahrzeugwechsel, Team) gehen an `LIGA_DISCORD_WEBHOOK_ANFRAGEN`; ist der nicht gesetzt, ebenfalls in den Report-Kanal.

**Anfragen im Discord mit Status:** Jede Anfrage (Beitritt, Gaststart, Startnummer, Fahrzeugwechsel, Garage-61-Team, Community-Rennen und deren Änderungen) steht je Fahrer nur einmal offen im Discord. Wird sie im Cockpit entschieden, zieht der Fahrer sie zurück oder taucht er im Garage-61-Team auf, ändert sich die Nachricht selbst: ✅ Freigegeben, ❌ Abgelehnt, ↩️ Zurückgezogen, jeweils mit Name und Uhrzeit. Mit eigenem Bot kommen die Nachrichten mit den Knöpfen „Ich kümmere mich“ (zeigt „🟡 In Bearbeitung: Name“) und „Erledigt“. Bei Garage 61 prüft „Erledigt“ gleich die Mitgliederliste und schreibt dazu, ob der Fahrer im Team ist. Drücken dürfen die Rolle aus `LIGA_ADMIN_ROLE_IDS` und Server-Administratoren. Dafür in Vercel setzen: `LIGA_BOT_TOKEN`, `LIGA_BOT_PUBLIC_KEY` (Bot und Public Key einer eigenen Discord-Anwendung, nicht der Ticket-Bot), `LIGA_DISCORD_KANAL_ANFRAGEN` (Kanal-ID) und optional `LIGA_DISCORD_KANAL_ARCHIV` (erledigte Anfragen wandern dorthin). In der Discord-Anwendung als Interactions Endpoint URL `https://darklineperformance.de/api/liga?r=discord` eintragen. Ohne Bot läuft alles über den Webhook weiter, dann ohne Knöpfe und ohne Archiv. Gespeichert in `liga/daten/discord-meldungen.json`, Modul `api/_lib/liga-meldungen.js`.

**Vorläufiges Briefing:** Unter `/liga-admin` → Briefing lässt sich ein Briefing auf vorläufig setzen. Die Fahrer sehen den Text, bestätigen und erinnert werden sie erst, wenn es endgültig ist. Frühere Bestätigungen zählen danach nicht mehr. Ist es 48 Stunden vor dem Serverstart noch vorläufig, warnt der Bot die Rennleitung im Briefing-Kanal.

**Briefing bestätigen:** Starter bestätigen das Briefing im Fahrerbereich (Link `/fahrerbereich?briefing=<Rennen>`). Wer fehlt, bekommt 24 und 2 Stunden vor dem Serverstart eine Direktnachricht. 1 Stunde vorher geht die Liste an Rennleitung und Stewards, in den Kanal aus `LIGA_DISCORD_KANAL_BRIEFING` oder ohne diese Variable in den Anfragen-Kanal, und steht im Cockpit. Den Takt gibt ein Zeitplan in Supabase vor, einmal `scripts/supabase-zeitplan.sql` im SQL Editor ausführen. Unter der Liste steht „📦 Archivieren“: Damit wandert sie in den Kanal aus `LIGA_DISCORD_KANAL_ARCHIV`. Niemand wird automatisch ausgeschlossen. Code: `api/_lib/liga-briefing.js`. Im Cockpit zeigt der Menüpunkt „Briefing“ alle kommenden Rennen mit Text, Stand und fehlenden Fahrern, für Rennleitung und Stewards. Nur die Rennleitung kann dort den Text direkt ändern, Fehlende von Hand erinnern (je Fahrer höchstens alle 30 Minuten) und einen Test auslösen: beide Erinnerungen als Direktnachricht an sich selbst und die Liste ohne Erwähnung in den Briefing-Kanal, kein Fahrer bekommt etwas.

**Reports im Discord mit Status:** Neue Reports zeigen im Report-Kanal immer den Stand aus dem Cockpit: 🔴 neu, 🟡 „Übernommen von Name“, 🗳️ Anzahl der Stimmen, ⚖️ „Entschieden: 3 Strafpunkte gegen Name“. Der Knopf „Ich übernehme“ setzt denselben Bearbeiter wie im Cockpit (Liga-Admins und Stewards, nicht wer am Vorfall beteiligt ist). Entschieden wird nur im Cockpit. Einsprüche kommen als eigene Nachricht und schließen sich mit dem neuen Urteil. Liegt ein Report 24 Stunden ohne Bearbeiter, erinnert der Bot einmal mit Ping als Antwort auf die Nachricht. Den stündlichen Lauf stößt `.github/workflows/liga-stuendlich.yml` an (`/api/liga?r=stuendlich`), zusätzlich prüfen der tägliche Lauf und jeder Aufruf des Cockpits. Für Knöpfe im Report-Kanal in Vercel `LIGA_DISCORD_KANAL_REPORTS` setzen (Kanal-ID, Bot braucht dort Rechte), optional `LIGA_DISCORD_KANAL_REPORT_ARCHIV`. Ohne diese Variable ändern sich die Report-Nachrichten über den Webhook `LIGA_DISCORD_WEBHOOK_TEAM`, ohne Knöpfe.

**Gaststarter (Reglement 2.2):** Wer nicht in einer offenen Season ist, kann ein einzelnes Rennen nur per Gastanfrage fahren (Fahrerbereich, Knopf „als Gast anfragen“). Die Rennleitung entscheidet im Cockpit unter „Gaststarter“, Stewards sehen die Anfragen nicht. Mit der Freigabe ist der Gast für genau dieses Rennen gemeldet, ohne Punkte, und bekommt eine Direktnachricht. Gespeichert in `liga/daten/gastanfragen/<discordId>/<rennen>.json` und `liga/daten/gaeste/<rennen>/<discordId>.json` (Modul `api/_lib/liga-gaeste.js`). Weil iRacing Ligen nicht je Rennen freigibt, erinnert das Cockpit vor dem Rennen an „in die iRacing-Liga aufnehmen“ (mit iRacing-ID) und danach an „wieder entfernen“. Wer in einer anderen Season fährt, ist schon in der Liga und bekommt keine Erinnerung. Den Link zur iRacing-Liga trägt die Rennleitung in der Karte „Gaststarter“ ein, er steht dann in der Direktnachricht. Private Seasons und Events haben keine Gäste.

**Streckenhinweise:** Unter `/liga-admin` → Strecken hat jede Strecke ein Feld „Hinweise für Fahrer“ (Markdown, z. B. Track Limits, Boxengasse). Sie erscheinen bei jedem Rennen auf dieser Strecke unter dem Briefing im Fahrerbereich und in der Discord-Erinnerung am Renntag. Ligarennen sind über die gewählte Strecke aus der Bibliothek verknüpft, Community-Rennen über den Namen, aber nur, wenn genau eine Strecke mit Hinweisen passt. Die interne „Notiz für die Rennleitung“ bleibt intern.

**Datenschutz:** Vor dem Start die Datenschutzerklärung um Fahrerbereich, Cookies, Fahrerdaten und Reports ergänzen.

## Lokal ansehen

```
node scripts/build-content.js
python3 -m http.server 8000
```
Dann `http://localhost:8000` öffnen (direkt per Doppelklick funktioniert es nicht, weil die Inhalte nachgeladen werden).

**Liga-Demo zum Testen:** `node scripts/liga-vorschau.js`, dann `http://localhost:8146/liga` öffnen. Die Demo nutzt die echten Liga-Funktionen mit erfundenen Daten: laufende Season mit Tabelle, Seasons in der Anmeldung (mit Fahrzeugwahl, Formula, privat), Events, Teams, Community-Rennen und Reports. Alles liegt nur im Arbeitsspeicher, Discord-Nachrichten erscheinen im Konsolenfenster, ein Neustart setzt alles zurück. Anmelden über `/login?als=anna` (Stammfahrerin), `ben` (ohne Season, Teamchef), `carla`, `neu` (ohne Profil), `steward` oder `leitung` (Cockpit).
