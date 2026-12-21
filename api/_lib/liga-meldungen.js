// Meldungen an die Rennleitung im Discord mit Status, für Anfragen und für Reports.
// Jede Meldung hat einen Schlüssel (z. B. "gast:<rennen>:<discordId>" oder "report:<id>"). Je Schlüssel gibt es höchstens eine offene Nachricht,
// eine zweite Meldung derselben Sache wird nicht noch einmal gepostet.
//
// Zwei Bereiche mit eigenem Kanal:
// - anfragen: LIGA_DISCORD_KANAL_ANFRAGEN, Archiv LIGA_DISCORD_KANAL_ARCHIV, ohne Bot Webhook LIGA_DISCORD_WEBHOOK_ANFRAGEN (sonst _TEAM)
//   Knöpfe „Ich kümmere mich“ und „Erledigt“, bei Garage 61 dazu „Keine Anfrage da“ (setzt den Fahrer zurück und schreibt ihm). Drücken darf die Rolle aus LIGA_ADMIN_ROLE_IDS,
//   bei Fahrzeug- und Nummernwechsel auch die Stewards, nur nicht beim eigenen Antrag.
// - reports: LIGA_DISCORD_KANAL_REPORTS, Archiv LIGA_DISCORD_KANAL_REPORT_ARCHIV, ohne Bot Webhook LIGA_DISCORD_WEBHOOK_TEAM
//   Knopf „Ich übernehme“ setzt den Bearbeiter im Cockpit. Entschieden wird nur im Cockpit. Drücken dürfen auch die Stewards.
// Die Klicks schickt Discord an /api/liga?r=discord (Interactions Endpoint URL der Anwendung, geprüft mit LIGA_BOT_PUBLIC_KEY).
// Ohne Bot ändern sich die Nachrichten trotzdem, nur ohne Knöpfe und ohne Archiv.
const crypto = require("crypto");
const D = require("./liga-daten");

const PFAD = "liga/daten/discord-meldungen.json";
const API = "https://discord.com/api/v10";
const COCKPIT = "https://darklineperformance.de/liga-admin";
const AUFHEBEN_TAGE = 60;
const ERINNERN_STUNDEN = 24;

const botToken = () => process.env.LIGA_BOT_TOKEN || "";
const BEREICHE = {
  anfragen: { kanal: "LIGA_DISCORD_KANAL_ANFRAGEN", archiv: "LIGA_DISCORD_KANAL_ARCHIV", webhook: () => (process.env.LIGA_DISCORD_WEBHOOK_ANFRAGEN ? "LIGA_DISCORD_WEBHOOK_ANFRAGEN" : "LIGA_DISCORD_WEBHOOK_TEAM") },
  reports: { kanal: "LIGA_DISCORD_KANAL_REPORTS", archiv: "LIGA_DISCORD_KANAL_REPORT_ARCHIV", webhook: () => "LIGA_DISCORD_WEBHOOK_TEAM" },
  // Wer das Briefing eine Stunde vorher nicht bestätigt hat. Ins Archiv der Anfragen kommt die Liste nur über den Knopf „Archivieren“.
  // Ohne eigenen Kanal (LIGA_DISCORD_KANAL_BRIEFING) geht es in den Anfragen-Kanal.
  briefing: { get kanal() { return process.env.LIGA_DISCORD_KANAL_BRIEFING ? "LIGA_DISCORD_KANAL_BRIEFING" : "LIGA_DISCORD_KANAL_ANFRAGEN"; }, archiv: "LIGA_DISCORD_KANAL_ARCHIV", webhook: () => BEREICHE.anfragen.webhook() },
};
const bereich = (e) => BEREICHE[(e && e.bereich) || "anfragen"] || BEREICHE.anfragen;
const kanalVon = (e) => process.env[bereich(e).kanal] || "";
const archivVon = (e) => process.env[bereich(e).archiv] || "";
const mitBot = (name = "anfragen") => !!(botToken() && kanalVon({ bereich: name }));

// Ergebnis → Zeichen, Text, Farbe der Karte
const ERGEBNIS = {
  ja: ["✅", "Freigegeben", 0x1fa64a],
  nein: ["❌", "Abgelehnt", 0x8b1d24],
  zurueck: ["↩️", "Vom Fahrer zurückgezogen", 0x6b7280],
  erledigt: ["✅", "Erledigt", 0x1fa64a],
  team: ["✅", "Im Garage-61-Team", 0x1fa64a],
  briefing: ["✅", "Alle haben bestätigt", 0x1fa64a],
  endgueltig: ["✅", "Briefing ist endgültig", 0x1fa64a],
  archiv: ["📦", "Archiviert"],   // Farbe bleibt, damit man später sieht, ob jemand gefehlt hat
  ohneTeam: ["⚪", "Erledigt, Fahrer ist nicht im Garage-61-Team", 0x6b7280],
  keineAnfrage: ["↩️", "Keine Anfrage in Garage 61, Fahrer ist informiert", 0x6b7280],
  keineAnfrageStumm: ["↩️", "Keine Anfrage in Garage 61, Fahrer war per Direktnachricht nicht erreichbar", 0x6b7280],
};
const FARBE_BEARBEITUNG = 0xf5c518;

const uhrzeit = (iso) => new Date(iso).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/* ---------- Nachricht aus dem gespeicherten Eintrag ---------- */

// Die Statuszeile steht als „author“ über dem Titel, so sieht man sie ohne Aufklappen.
function statusZeile(e) {
  const zusatz = e.zusatz ? ` · ${e.zusatz}` : "";
  if (e.status === "bearbeitung") return `🟡 ${e.typ === "report" ? "Übernommen von" : "In Bearbeitung:"} ${e.wer || "jemand"}${zusatz}`;
  if (e.status === "erledigt") {
    const [zeichen, text] = e.ergebnisText ? ["⚖️", e.ergebnisText] : ERGEBNIS[e.ergebnis] || ERGEBNIS.erledigt;
    return `${zeichen} ${text}${e.wer ? ` · ${e.wer}` : ""} · ${uhrzeit(e.erledigt)}`;
  }
  return e.zusatz || "";
}
function karteMitStatus(e) {
  const k = { ...e.karte };
  delete k.author;
  const zeile = statusZeile(e).slice(0, 256);
  const farbe = e.status === "bearbeitung" ? FARBE_BEARBEITUNG : e.status === "erledigt" ? (e.farbe ?? (ERGEBNIS[e.ergebnis] || ERGEBNIS.erledigt)[2]) : k.color;
  return { ...k, ...(farbe !== undefined ? { color: farbe } : {}), ...(zeile ? { author: { name: zeile } } : {}) };
}

// Knöpfe nur mit Bot (normale Webhooks dürfen keine Knöpfe senden). Erledigte Meldungen behalten nur den Link.
// Reports: nur „Ich übernehme“, entschieden wird im Cockpit. Einsprüche: „Ich kümmere mich“, erledigt durch das neue Urteil.
function knoepfe(e) {
  const link = { type: 2, style: 5, label: e.linkText || "Im Cockpit öffnen", url: e.link || COCKPIT };
  if (e.typ === "briefing" && !e.archiviert) {
    const nehmen = e.status === "erledigt" ? [] : [{ type: 2, style: e.status === "offen" ? 1 : 2, label: e.status === "offen" ? "Ich kümmere mich" : "Übernehmen", custom_id: `m:n:${e.nr}` }];
    return [{ type: 1, components: [...nehmen, { type: 2, style: 2, label: "Archivieren", emoji: { name: "📦" }, custom_id: `m:r:${e.nr}` }, link] }];
  }
  if (e.status === "erledigt") return [{ type: 1, components: [link] }];
  const offen = e.status === "offen";
  const nehmen = { type: 2, style: offen ? 1 : 2, label: offen ? (e.typ === "report" ? "Ich übernehme" : "Ich kümmere mich") : "Übernehmen", custom_id: `m:n:${e.nr}` };
  const fertig = e.typ === "report" || e.typ === "einspruch" ? [] : [{ type: 2, style: 3, label: "Erledigt", custom_id: `m:f:${e.nr}` }];
  // Versehentlich übernommen: Nur wer den Report gerade hat, kann ihn wieder freigeben (geprüft beim Klick).
  const abgeben = e.typ === "report" && e.status === "bearbeitung" ? [{ type: 2, style: 4, label: "Abgeben", custom_id: `m:a:${e.nr}` }] : [];
  const fehlt = String(e.schluessel).startsWith("g61:") ? [{ type: 2, style: 2, label: "Keine Anfrage da", custom_id: `m:k:${e.nr}` }] : [];
  return [{ type: 1, components: [nehmen, ...abgeben, ...fertig, ...fehlt, link] }];
}

function nachricht(e, { mitKnoepfen = e.art === "bot" } = {}) {
  return {
    content: e.status === "erledigt" ? "" : e.inhalt || "",
    embeds: [karteMitStatus(e)],
    allowed_mentions: { parse: [] },
    ...(mitKnoepfen ? { components: knoepfe(e) } : {}),
  };
}

/* ---------- Discord ---------- */

async function discord(methode, pfad, body) {
  const antwort = await fetch(`${API}${pfad}`, { method: methode, headers: { Authorization: `Bot ${botToken()}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(4000), ...(body ? { body: JSON.stringify(body) } : {}) });
  // Discord nennt den Grund im Text, z. B. 50001 „Missing Access“ (Kanal nicht sichtbar) oder 50013 „Missing Permissions“
  if (!antwort.ok) throw new Error(`Discord ${methode} ${pfad.split("/")[1]}: ${antwort.status} ${await antwort.text().then((t) => t.slice(0, 200), () => "")}`);
  return antwort.status === 204 ? null : antwort.json();
}
async function webhookPosten(ziel, body) {
  const url = process.env[ziel];
  if (!url) return null;
  const antwort = await fetch(`${url}${url.includes("?") ? "&" : "?"}wait=true`, { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(4000), body: JSON.stringify(body) });
  if (!antwort.ok) throw new Error(`Webhook: ${antwort.status}`);
  return antwort.json().catch(() => ({}));
}

// Postet die Nachricht neu und liefert { art, kanal, id, ziel }. Klappt der Bot nicht, geht es über den Webhook, damit keine Meldung verloren geht.
async function posten(e, rollen, mitKnoepfen = true) {
  const erst = { ...nachricht(e, { mitKnoepfen }), allowed_mentions: rollen.length ? { roles: rollen } : { parse: [] } };
  if (botToken() && kanalVon(e)) {
    try {
      const m = await discord("POST", `/channels/${kanalVon(e)}/messages`, erst);
      return { art: "bot", kanal: kanalVon(e), id: m.id };
    } catch (err) {
      console.error("Liga-Meldung über den Bot fehlgeschlagen, nehme den Webhook:", err.message);
    }
  }
  const ziel = bereich(e).webhook();
  const { components, ...ohneKnoepfe } = erst;
  const m = await webhookPosten(ziel, ohneKnoepfe);
  return m ? { art: "webhook", ziel, id: m.id || "", kanal: m.channel_id || "" } : null;
}

// Bringt die Nachricht im Discord auf den Stand des Eintrags. Mit Archiv wandert eine erledigte Meldung dorthin.
async function aktualisieren(e) {
  if (!e.id) return e;
  if (e.art === "webhook") {
    const url = process.env[e.ziel];
    if (!url) return e;
    const antwort = await fetch(`${url.split("?")[0]}/messages/${e.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(4000), body: JSON.stringify(nachricht(e)) });
    if (!antwort.ok) throw new Error(`Webhook bearbeiten: ${antwort.status}`);
    return e;
  }
  if ((e.typ === "briefing" ? e.archiviert : e.status === "erledigt") && archivVon(e) && e.kanal !== archivVon(e)) {
    const m = await discord("POST", `/channels/${archivVon(e)}/messages`, nachricht(e));
    await discord("DELETE", `/channels/${e.kanal}/messages/${e.id}`).catch((err) => console.warn("Liga-Meldung: alte Nachricht löschen:", err.message));
    return { ...e, kanal: archivVon(e), id: m.id };
  }
  await discord("PATCH", `/channels/${e.kanal}/messages/${e.id}`, nachricht(e));
  return e;
}

/* ---------- Speicher ---------- */

const leer = () => ({ eintraege: {} });
async function lesen() {
  const t = await require("./blob").blobGet(PFAD);
  return t ? JSON.parse(t) : leer();
}
// Erledigte Einträge werden nach einiger Zeit vergessen, damit die Datei klein bleibt.
function aufraeumen(d, jetzt = Date.now()) {
  const grenze = jetzt - AUFHEBEN_TAGE * 864e5;
  for (const [k, e] of Object.entries(d.eintraege)) if (e.status === "erledigt" && new Date(e.erledigt).getTime() < grenze) delete d.eintraege[k];
  // Briefing-Listen bleiben offen, bis sie jemand archiviert: nach derselben Zeit vergessen
  else if (e.typ === "briefing" && new Date(e.zeit).getTime() < grenze) delete d.eintraege[k];
  return d;
}
const aendern = (fn) => D.jsonAendern(PFAD, (alt) => fn(aufraeumen({ eintraege: { ...((alt && alt.eintraege) || {}) } })), leer);
const speichern = (schluessel, e) => aendern((d) => {
  if (!d.eintraege[schluessel] || d.eintraege[schluessel].nr !== e.nr) return undefined;
  d.eintraege[schluessel] = e;
  return d;
});

/* ---------- Ablauf ---------- */

// Neue Meldung. Liefert true, wenn sie im Discord steht (auch, wenn sie dort schon offen war).
// extra: { typ: "anfrage" | "report" | "einspruch", bereich: "anfragen" | "reports", link, linkText, name }
// name ist z. B. der iRacing-Name für den Abgleich mit Garage 61.
const melden = async (...a) => !!(await meldenWeg(...a));
// Liefert den Weg: "bot" (richtiger Kanal), "webhook" (Ersatz, wenn der Bot dort nicht schreiben kann), "offen" (stand schon da) oder ""
async function meldenWeg(schluessel, karte, rollen = [], extra = {}) {
  const nr = crypto.randomBytes(6).toString("hex");
  let schonOffen = false;
  const e = { nr, schluessel, typ: "anfrage", bereich: "anfragen", status: "offen", karte, inhalt: rollen.map((r) => `<@&${r}>`).join(" "), rollen, zeit: new Date().toISOString(), ...extra };
  // Erst eintragen, dann posten: So meldet ein doppelter Klick nicht zweimal.
  // Ist der Speicher nicht erreichbar, geht die Meldung trotzdem raus, nur ohne Status.
  let gemerkt = true;
  await aendern((d) => {
    const alt = d.eintraege[schluessel];
    if (alt && alt.status !== "erledigt") { schonOffen = true; return undefined; }
    d.eintraege[schluessel] = e;
    return d;
  }).catch((err) => { gemerkt = false; console.warn("Liga-Meldung vormerken:", err.message); });
  if (schonOffen) return "offen";
  if (!gemerkt) return posten(e, rollen, false).then((ort) => (ort || {}).art || "", () => "");
  let ort = null;
  try {
    ort = await posten(e, rollen);
  } catch (err) {
    console.error("Liga-Meldung fehlgeschlagen:", err.message);
  }
  if (!ort) {
    await aendern((d) => (d.eintraege[schluessel] && d.eintraege[schluessel].nr === nr ? (delete d.eintraege[schluessel], d) : undefined)).catch(() => {});
    return "";
  }
  await speichern(schluessel, { ...e, ...ort }).catch((err) => console.warn("Liga-Meldung merken:", err.message));
  return ort.art;
}

// Nachricht ohne Status, Knöpfe und Ping
const einmal = async (karte, name = "anfragen") => !!(await posten({ bereich: name, status: "offen", karte }, [], false));
// Rennleitung und Stewards, je die erste eingetragene Rolle
const leitungsRollen = () => ["LIGA_ADMIN_ROLE_IDS", "LIGA_STEWARD_ROLE_IDS"].map((n) => rollenAus(n)[0]).filter(Boolean);

// Stand einer Meldung setzen und im Discord nachziehen. felder: Objekt oder (e) => Objekt.
// pruefen(e) entscheidet, ob sich etwas ändern darf (sonst null).
async function setzen(schluessel, felder, pruefen = () => true) {
  let neu = null;
  await aendern((d) => {
    neu = null; // Bei gleichzeitigem Speichern läuft das noch einmal: Was der erste Versuch wollte, zählt nicht
    const e = d.eintraege[schluessel];
    if (!e || !pruefen(e)) return undefined;
    const kandidat = { ...e, ...(typeof felder === "function" ? felder(e) : felder) };
    if (JSON.stringify(kandidat) === JSON.stringify(e)) return undefined;
    neu = kandidat;
    d.eintraege[schluessel] = neu;
    return d;
  });
  if (!neu) return null;
  try {
    const verschoben = await aktualisieren(neu);
    if (verschoben !== neu) await speichern(schluessel, verschoben);
    return verschoben;
  } catch (err) {
    console.warn("Liga-Meldung aktualisieren:", err.message);
    return neu;
  }
}

// Meldung abschließen (Cockpit, Fahrer zieht zurück, Garage 61 erkannt oder Knopf). Ohne offenen Eintrag passiert nichts.
// Beim Zurückziehen steht kein Name dabei, sonst der Entscheider (oder wer zuletzt dran war).
function abschliessen(schluessel, ergebnis, wer = "") {
  return setzen(schluessel, (e) => ({ status: "erledigt", ergebnis, wer: wer || (ergebnis === "zurueck" ? "" : e.wer || ""), erledigt: new Date().toISOString() }), (e) => e.status !== "erledigt");
}

/* ---------- Reports ---------- */

const URTEIL_TEXT = { "kein-vergehen": "Kein Vergehen", verwarnung: "Verwarnung" };
const urteilFarbe = (u) => (u.art === "kein-vergehen" ? 0x1fa64a : u.art === "verwarnung" ? 0xf5c518 : 0xd3121b);
function urteilText(report) {
  const u = report.urteil;
  const R = require("./liga-reports");
  const gegen = u.name || (report.gegen && report.gegen.name) || "";
  return URTEIL_TEXT[u.art] || `${R.strafeText(u)}${gegen ? ` gegen ${gegen}` : ""}`;
}
// Stand der Abstimmung als kurzer Text für die Nachricht: Anzahl, Mehrheit oder keine Mehrheit
function stimmenZusatz(report) {
  const R = require("./liga-reports");
  const stimmen = report.stimmen || [];
  if (!stimmen.length) return "";
  const m = R.mehrheit(stimmen);
  if (m) return `🗳️ Mehrheit: ${URTEIL_TEXT[m.art] || R.strafeText(m)} (${m.anzahl} von ${stimmen.length} Stimmen), Urteil kann gespeichert werden`;
  if (stimmen.length < R.STIMMEN_NOETIG) return `🗳️ ${stimmen.length === 1 ? "1 Stimme" : `${stimmen.length} Stimmen`}, für eine Mehrheit braucht es ${R.STIMMEN_NOETIG} gleiche`;
  return `🗳️ ${stimmen.length} Stimmen, keine Mehrheit: weitere Stimmen oder ein Liga-Admin entscheidet`;
}
// Was die Report-Nachricht zeigen soll, abgeleitet aus dem Report im Cockpit.
// „stimmen“ und „mehrheit“ merkt sich der Eintrag für die Erinnerung.
function reportStand(report) {
  const R = require("./liga-reports");
  const stimmen = (report.stimmen || []).length;
  const mehrheit = !!R.mehrheit(report.stimmen || []);
  if (report.urteil) return { status: "erledigt", ergebnisText: `Entschieden: ${urteilText(report)}`, farbe: urteilFarbe(report.urteil), wer: report.urteil.von || "", erledigt: report.urteil.zeit, zusatz: "", stimmen, mehrheit };
  const zusatz = stimmenZusatz(report);
  return report.bearbeiter ? { status: "bearbeitung", wer: report.bearbeiter.name, werId: report.bearbeiter.id, zusatz, stimmen, mehrheit } : { status: "offen", wer: "", werId: "", zusatz, stimmen, mehrheit };
}
// Nach jeder Änderung im Cockpit: Report-Nachricht und, falls ein Einspruch entschieden wurde, dessen Nachricht nachziehen.
async function reportAbgleichen(report) {
  const stand = reportStand(report);
  const r = await setzen(`report:${report.id}`, stand);
  if (report.urteil && (report.einsprueche || []).length && report.endgueltig) {
    await setzen(`einspruch:${report.id}`, { status: "erledigt", ergebnisText: `Einspruch entschieden: ${urteilText(report)}`, farbe: urteilFarbe(report.urteil), wer: report.urteil.von || "", erledigt: report.urteil.zeit }, (e) => e.status !== "erledigt");
  }
  return r;
}

// Nach einer Entscheidung im Cockpit: welche Meldung dadurch erledigt ist und wie.
const NACH_AKTION = {
  "anfrage-entscheiden": (b) => [`beitritt:${b.serie}:${b.discordId}`, b.ja === true ? "ja" : "nein"],
  "gast-entscheiden": (b) => [`gast:${b.rennen}:${b.discordId}`, b.ja === true ? "ja" : "nein"],
  "fahrzeug-entscheiden": (b) => [`fahrzeug:${b.serie}:${b.discordId}`, b.ja === true ? "ja" : "nein"],
  "nummer-bestaetigen": (b) => [`nummer:${b.discordId}`, "ja"],
  "nummer-ablehnen": (b) => [`nummer:${b.discordId}`, "nein"],
  "community-entscheiden": (b) => [`community:${b.id}`, b.ja === true ? "ja" : "nein"],
  "community-aenderung-entscheiden": (b) => [`community-aenderung:${b.id}`, b.ja === true ? "ja" : "nein"],
  "g61-anfrage-erledigt": (b) => [`g61:${b.discordId}`, "erledigt"],
};
const REPORT_AKTIONEN = new Set(["report-stimme", "report-status", "report-uebernehmen", "report-urteil"]);
async function nachAktion(body, wer) {
  try {
    if (body && REPORT_AKTIONEN.has(body.aktion)) {
      const R = require("./liga-reports");
      const report = (await R.alleReports(true)).find((r) => r.id === String(body.id || ""));
      return report ? await reportAbgleichen(report) : null;
    }
    const f = NACH_AKTION[body && body.aktion];
    if (!f) return null;
    const [schluessel, ergebnis] = f(body);
    return await abschliessen(schluessel, ergebnis, wer);
  } catch (err) {
    console.warn("Liga-Meldung nach Aktion:", err.message);
    return null;
  }
}

// Erinnerungen zu Reports, die seit 24 Stunden offen sind. Jede Art höchstens einmal je Report, als Antwort auf die Nachricht:
// - bearbeiter: niemand hat übernommen → League Team und Liga-Admins
// - stimmen: noch keine 2 Stimmen → League Team und Liga-Admins
// - admin: genug Stimmen, aber keine Mehrheit → nur die Liga-Admins, die dann direkt entscheiden
// Ältere Einträge ohne Angaben zu den Stimmen bekommen nur die Erinnerung an den Bearbeiter.
function faelligeErinnerungen(eintraege, jetzt = Date.now()) {
  const R = require("./liga-reports");
  const grenze = jetzt - ERINNERN_STUNDEN * 3600e3;
  const liste = [];
  for (const e of Object.values(eintraege)) {
    if (e.typ !== "report" || !e.schluessel.startsWith("report:") || e.status === "erledigt" || new Date(e.zeit).getTime() > grenze) continue;
    const bekannt = typeof e.stimmen === "number";
    const ohneMehrheit = bekannt && !e.mehrheit;
    const art = e.status === "offen" && !e.erinnert ? "bearbeiter"
      : ohneMehrheit && e.stimmen < R.STIMMEN_NOETIG && !e.erinnertStimmen ? "stimmen"
        : ohneMehrheit && e.stimmen >= R.STIMMEN_NOETIG && !e.erinnertAdmin ? "admin" : "";
    if (art) liste.push({ e, art });
  }
  return liste;
}
// Name für die Erinnerung: „Anna Racer meldet Sven Larsen (Rennen 5 · Imola)“ aus den Feldern der Report-Karte, sonst der Titel
function reportName(e) {
  const felder = (e.karte && e.karte.fields) || [];
  const wert = (name) => { const f = felder.find((x) => x.name === name); return f && f.value && f.value !== "–" ? f.value : ""; };
  const [von, gegen, rennen] = [wert("Melder"), wert("Gemeldet"), wert("Rennen")];
  if (!von || !gegen) return (e.karte && e.karte.title) || "Report";
  return `${von} meldet ${gegen}${rennen ? ` (${rennen})` : ""}`;
}
const ERINNERT_FELD = { bearbeiter: "erinnert", stimmen: "erinnertStimmen", admin: "erinnertAdmin" };
async function erinnern(jetzt = Date.now()) {
  const R = require("./liga-reports");
  const faellig = faelligeErinnerungen((await lesen()).eintraege, jetzt);
  const erledigt = [];
  for (const { e, art } of faellig) {
    // Erst merken, dann posten: Zwei gleichzeitige Läufe erinnern nicht doppelt.
    const feld = ERINNERT_FELD[art];
    // Wer an den Bearbeiter erinnert wird und noch Stimmen braucht, bekommt beides in einer Nachricht.
    const auchStimmen = art === "bearbeiter" && typeof e.stimmen === "number" && !e.mehrheit && e.stimmen < R.STIMMEN_NOETIG;
    const gemerkt = await setzenStill(e.schluessel, { [feld]: new Date(jetzt).toISOString(), ...(auchStimmen ? { erinnertStimmen: new Date(jetzt).toISOString() } : {}) }, (x) => x.status !== "erledigt" && !x[feld]);
    if (!gemerkt) continue;
    const admins = rollenAus("LIGA_ADMIN_ROLE_IDS").slice(0, 1);
    const rollen = art === "admin" ? (admins.length ? admins : e.rollen || []) : e.rollen || [];
    const titel = reportName(e);
    const gilde = process.env.DISCORD_GUILD_ID;
    const sprung = gilde && e.kanal && e.id ? ` → https://discord.com/channels/${gilde}/${e.kanal}/${e.id}` : "";
    const satz = {
      bearbeiter: `⏰ Dieser Report liegt seit ${ERINNERN_STUNDEN} Stunden ohne Bearbeiter: **${titel}**. Wer übernimmt?${auchStimmen ? ` Außerdem fehlen noch Stimmen: Für eine Mehrheit braucht es ${R.STIMMEN_NOETIG} gleiche.` : ""}`,
      stimmen: `🗳️ Bei diesem Report fehlen noch Stimmen: **${titel}**. Bisher ${e.stimmen === 1 ? "1 Stimme" : `${e.stimmen || 0} Stimmen`}, für eine Mehrheit braucht es ${R.STIMMEN_NOETIG} gleiche. Bitte im Cockpit abstimmen.`,
      admin: `⚖️ Bei diesem Report gibt es keine Mehrheit (${e.stimmen} Stimmen): **${titel}**. Bitte entscheidet als Liga-Admin direkt im Cockpit.`,
    }[art];
    const text = `${rollen.map((r) => `<@&${r}>`).join(" ")} ${satz}`.trim();
    try {
      if (e.art === "bot") await discord("POST", `/channels/${e.kanal}/messages`, { content: text, message_reference: { message_id: e.id, fail_if_not_exists: false }, allowed_mentions: { roles: rollen } });
      else await webhookPosten(e.ziel || bereich(e).webhook(), { content: `${text}${sprung}`, allowed_mentions: { roles: rollen } });
      erledigt.push(e.schluessel);
    } catch (err) {
      console.warn(`Report-Erinnerung (${art}):`, err.message);
    }
  }
  return erledigt;
}
// Nur speichern, die Nachricht selbst bleibt gleich
async function setzenStill(schluessel, felder, pruefen) {
  let neu = null;
  await aendern((d) => {
    neu = null; // Bei gleichzeitigem Speichern läuft das noch einmal: Was der erste Versuch wollte, zählt nicht
    const e = d.eintraege[schluessel];
    if (!e || !pruefen(e)) return undefined;
    neu = { ...e, ...felder };
    d.eintraege[schluessel] = neu;
    return d;
  });
  return neu;
}

// Offene Garage-61-Anfragen schließen, sobald der Fahrer im Team ist. mitgliederLaden: z. B. Sichtung.teamMitglieder.
async function g61Abgleichen(mitgliederLaden) {
  const offen = Object.values((await lesen()).eintraege).filter((e) => e.schluessel.startsWith("g61:") && e.status !== "erledigt" && e.name);
  if (!offen.length) return [];
  const { namensKern } = require("./liga-sichtung");
  const drin = new Set((await mitgliederLaden()).map((m) => namensKern(m.name)));
  const fertig = offen.filter((e) => drin.has(namensKern(e.name)));
  for (const e of fertig) await abschliessen(e.schluessel, "team", "Garage 61");
  return fertig.map((e) => e.schluessel);
}

/* ---------- Klicks aus Discord ---------- */

const rollenAus = (name) => String(process.env[name] || "").split(",").map((s) => s.trim()).filter(Boolean);
// Typ einer Meldung für die Rechte: Fahrzeug- und Nummernwechsel („wechsel“) dürfen auch Stewards bearbeiten.
const rechteTyp = (e) => (e.typ === "anfrage" && /^(fahrzeug|nummer):/.test(e.schluessel) ? "wechsel" : e.typ);
// Anfragen: Rennleitung (LIGA_ADMIN_ROLE_IDS). Reports, Einsprüche und Wechsel: dazu die Stewards (LIGA_STEWARD_ROLE_IDS). Server-Admins immer.
function darf(member, typ = "anfrage") {
  if (!member) return false;
  const erlaubt = [...rollenAus("LIGA_ADMIN_ROLE_IDS"), ...(typ === "anfrage" ? [] : rollenAus("LIGA_STEWARD_ROLE_IDS"))];
  if ((member.roles || []).some((r) => erlaubt.includes(r))) return true;
  try { return (BigInt(member.permissions || "0") & 8n) === 8n; } catch (e) { return false; }
}
const nameVon = (member) => (member && (member.nick || (member.user && (member.user.global_name || member.user.username)))) || "jemand";
const idVon = (member) => (member && member.user && member.user.id) || "";

// Ed25519-Prüfung wie von Discord verlangt. Ohne gültige Signatur antwortet die Seite mit 401.
function signaturOk(roh, signatur, zeit, schluessel = process.env.LIGA_BOT_PUBLIC_KEY) {
  if (!schluessel || !signatur || !zeit) return false;
  try {
    const key = crypto.createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(schluessel, "hex")]), format: "der", type: "spki" });
    return crypto.verify(null, Buffer.from(zeit + roh), key, Buffer.from(signatur, "hex"));
  } catch (e) {
    return false;
  }
}

const rohLesen = async (req) => {
  if (Buffer.isBuffer(req.body)) return req.body.toString("utf8");
  if (typeof req.body === "string") return req.body;
  const teile = [];
  for await (const t of req) teile.push(t);
  return Buffer.concat(teile).toString("utf8");
};
const kurz = (text) => ({ type: 4, data: { content: text, flags: 64 } });

// Ist der Fahrer im Team? Beim Klick frisch gefragt, damit eine gerade erteilte Freigabe zählt. null: Garage 61 antwortet nicht.
async function g61Frisch(name) {
  const Sichtung = require("./liga-sichtung");
  const G61 = require("./g61");
  try {
    const t = await Promise.race([G61.g61Get(`/teams/${Sichtung.teamSlug()}`, {}, "G61_SICHTUNG_TOKEN"), new Promise((_, nein) => setTimeout(() => nein(new Error("Zeit")), 1500))]);
    return (t.members || t.drivers || []).some((m) => Sichtung.namensKern(Sichtung.g61Name(m)) === Sichtung.namensKern(name));
  } catch (e) {
    return null;
  }
}

// „Ich übernehme“ bei einem Report: derselbe Bearbeiter wie im Cockpit. Wer am Vorfall beteiligt ist, darf nicht.
// abgeben: wie „Abgeben“ im Cockpit, nur für den aktuellen Bearbeiter.
async function reportUebernehmen(e, member, abgeben = false) {
  const R = require("./liga-reports");
  const id = e.schluessel.slice("report:".length);
  const wer = { id: idVon(member), name: nameVon(member) };
  try {
    const report = await R.aendern(id, (r) => {
      if (abgeben) {
        if (!r.bearbeiter || r.bearbeiter.id !== wer.id) throw new D.Hinweis(r.bearbeiter ? `Den Report hat gerade ${r.bearbeiter.name}. Abgeben kann nur, wer ihn übernommen hat.` : "Diesen Report hat gerade niemand übernommen.");
        R.uebernehmen(r, wer, undefined, true);
        return;
      }
      if (R.beteiligt(r, wer.id)) throw new D.Hinweis("Du bist an diesem Vorfall beteiligt und kannst ihn nicht übernehmen.");
      R.uebernehmen(r, wer);
    });
    const neu = await setzen(e.schluessel, reportStand(report));
    return { type: 7, data: nachricht(neu || { ...e, ...reportStand(report) }) };
  } catch (err) {
    if (err instanceof D.Hinweis) return kurz(err.message);
    throw err;
  }
}

// „Archivieren“ unter der Briefing-Liste: Die Nachricht wandert in den Archiv-Kanal. Klappt das nicht, bleibt sie, wie sie war.
async function briefingArchivieren(e, wer) {
  if (e.archiviert) return kurz("Diese Liste ist schon im Archiv oder gerade auf dem Weg dorthin.");
  if (!archivVon(e)) return kurz("Es ist noch kein Archiv-Kanal eingerichtet (LIGA_DISCORD_KANAL_ARCHIV in Vercel).");
  const neu = await setzen(e.schluessel, { status: "erledigt", ergebnis: "archiv", wer, erledigt: new Date().toISOString(), archiviert: true }, (x) => !x.archiviert);
  if (!neu) return kurz("Diese Liste ist schon im Archiv oder gerade auf dem Weg dorthin.");
  if (neu.kanal === archivVon(e)) return { type: 6 };
  const { status, ergebnis, wer: vorher, erledigt } = e;
  await setzenStill(e.schluessel, { status, ergebnis, wer: vorher, erledigt, archiviert: false }, () => true);
  return kurz("Das Archivieren hat nicht geklappt. Bitte prüfe, ob der Bot „Darkline Liga“ im Archiv-Kanal schreiben und Links einbetten darf.");
}

// Verarbeitet einen Knopfdruck und liefert die Antwort an Discord.
async function knopf(i) {
  const [, was, nr] = /^m:([nfark]):([0-9a-f]+)$/.exec((i.data && i.data.custom_id) || "") || [];
  if (!was) return kurz("Diesen Knopf kenne ich nicht.");
  const e = Object.values((await lesen()).eintraege).find((x) => x.nr === nr);
  if (!e) return darf(i.member, "report") ? kurz("Diese Meldung ist nicht mehr gespeichert.") : kurz("Das kann nur die Rennleitung.");
  if (!darf(i.member, rechteTyp(e))) return kurz(e.typ === "anfrage" ? "Das kann nur die Rennleitung." : "Das können nur Rennleitung und Stewards.");
  // Wer nur Steward ist, fasst den eigenen Antrag nicht an
  if (rechteTyp(e) === "wechsel" && !darf(i.member) && e.schluessel.split(":").pop() === idVon(i.member)) return kurz("Über deinen eigenen Antrag entscheidet jemand anderes.");
  const wer = nameVon(i.member);
  if (e.typ === "briefing" && was === "r") return briefingArchivieren(e, wer);
  if (e.status === "erledigt") return { type: 7, data: nachricht(e) };
  // Test-Reports haben keinen echten Report dahinter, dort ändert sich nur die Nachricht
  const echterReport = e.typ === "report" && e.schluessel.startsWith("report:");
  if (was === "n" && echterReport) return reportUebernehmen(e, i.member);
  if (was === "a" && echterReport) return reportUebernehmen(e, i.member, true);
  if (was === "a") {
    if (e.status !== "bearbeitung") return kurz("Das hat gerade niemand übernommen.");
    if (e.werId && e.werId !== idVon(i.member)) return kurz(`Das hat gerade ${e.wer}. Abgeben kann nur, wer es übernommen hat.`);
    const frei = (await setzen(e.schluessel, { status: "offen", wer: "", werId: "" })) || { ...e, status: "offen", wer: "", werId: "" };
    return { type: 7, data: nachricht(frei) };
  }
  if (was === "n") {
    const neu = (await setzen(e.schluessel, { status: "bearbeitung", wer, werId: idVon(i.member) })) || { ...e, status: "bearbeitung", wer, werId: idVon(i.member) };
    return { type: 7, data: nachricht(neu) };
  }
  if (e.typ !== "anfrage") return kurz("Entschieden wird im Cockpit.");
  if (was === "k" && !e.schluessel.startsWith("g61:")) return kurz("Diesen Knopf kenne ich nicht.");
  // Erledigt: bei Garage 61 steht dabei, ob der Fahrer wirklich im Team ist
  let ergebnis = "erledigt";
  if (e.schluessel.startsWith("g61:") && e.name) {
    const drin = await g61Frisch(e.name);
    if (drin === true) ergebnis = "team";
    if (drin === false) ergebnis = "ohneTeam";
    // Nicht im Team: Der Fahrer kann es wieder versuchen. Bei „Keine Anfrage da“ bekommt er dazu eine Anleitung.
    if (drin !== true && (was === "k" || drin === false)) {
      const discordId = e.schluessel.slice("g61:".length);
      const Sichtung = require("./liga-sichtung");
      const [erreicht] = await Promise.all([
        was === "k" ? require("./liga-discord").nachricht(discordId, Sichtung.g61FehltText(e.name)).catch(() => false) : false,
        Sichtung.g61Zuruecksetzen(require("./liga-anmeldung").profilPfad(discordId)).catch((err) => console.warn("Garage 61 zurücksetzen:", err.message)),
      ]);
      if (was === "k") ergebnis = erreicht ? "keineAnfrage" : "keineAnfrageStumm";
    }
  }
  const fertig = await setzen(e.schluessel, { status: "erledigt", ergebnis, wer, erledigt: new Date().toISOString() }, (x) => x.status !== "erledigt");
  if (!fertig) return kurz("Die Anfrage war schon erledigt.");
  // Ins Archiv verschoben: Die Nachricht hier gibt es nicht mehr, Discord bekommt nur die Bestätigung.
  return fertig.kanal !== e.kanal ? { type: 6 } : { type: 7, data: nachricht(fertig) };
}

async function interaktion(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Nicht erlaubt" });
  const roh = await rohLesen(req);
  const kopf = (n) => (req.headers || {})[n];
  if (!signaturOk(roh, kopf("x-signature-ed25519"), kopf("x-signature-timestamp"))) return res.status(401).json({ error: "Ungültige Signatur" });
  const i = JSON.parse(roh);
  if (i.type === 1) return res.status(200).json({ type: 1 });
  if (i.type === 3) return res.status(200).json(await knopf(i));
  return res.status(200).json(kurz("Das kann ich nicht."));
}

// Stündlicher Lauf (GitHub Actions) und täglicher Lauf: Erinnerungen und Garage-61-Abgleich
async function regelmaessig(req, res) {
  const [erinnert, g61] = await Promise.all([
    erinnern().catch((e) => { console.error("Report-Erinnerung:", e.message); return []; }),
    g61Abgleichen(require("./liga-sichtung").teamMitglieder).catch((e) => { console.error("Garage-61-Anfragen:", e.message); return []; }),
  ]);
  return res ? res.status(200).json({ ok: true, erinnert: erinnert.length, g61: g61.length }) : { erinnert, g61 };
}

module.exports = { melden, meldenWeg, einmal, leitungsRollen, abschliessen, setzen, nachAktion, reportStand, reportAbgleichen, erinnern, faelligeErinnerungen, reportName, regelmaessig, g61Abgleichen, interaktion, knopf, nachricht, karteMitStatus, signaturOk, darf, mitBot, lesen, PFAD, NACH_AKTION, ERINNERN_STUNDEN };
