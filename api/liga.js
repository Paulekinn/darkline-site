// Einstieg für alle Liga-Anfragen: ?r=oeffentlich, ?r=bild, ?r=fahrer oder ?r=admin. Eine Funktion statt drei hält die Zahl der Vercel-Funktionen klein.
const { useRequest, blobGet } = require("./_lib/blob");
const { Hinweis } = require("./_lib/liga-daten");
// Täglicher Aufruf (vercel.json), damit das kostenlose Supabase-Projekt in ruhigen Wochen nicht pausiert.
// Derselbe Aufruf postet am Renntag die Erinnerung und gleicht die Discord-Events ab (auch nach einem Push mit Rennen, siehe .github/workflows/discord.yml).
// Ein Fehler dabei darf das Wachhalten nicht verhindern.
const Renntag = require("./_lib/liga-renntag");
const DiscordEvents = require("./_lib/discord-events");
const Briefing = require("./_lib/liga-briefing");
const Tippspiel = require("./_lib/liga-tippspiel");
// Tippspiel und Briefing laufen im selben Takt. Ein Fehler im Tippspiel darf die Erinnerungen ans Briefing nicht aufhalten.
const takt = async (req, res) => {
  const tipps = Tippspiel.lauf().catch((e) => console.error("Tippspiel:", e.message));
  const briefing = await Briefing.lauf();
  await tipps;
  return res.status(200).json({ ok: true, ...briefing });
};
const wachhalten = async (req, res) => {
  await blobGet("wachhalten");
  // Einträge im Fahrer-Protokoll nach 90 Tagen löschen
  await require("./_lib/liga-verlauf").aufraeumen().catch((e) => console.error("Fahrer-Protokoll:", e.message));
  await require("./_lib/liga-flagline-protokoll").aufraeumen().catch((e) => console.error("Flagline-Protokoll:", e.message));
  // Briefing-Bestätigungen: Altes löschen. Die Erinnerungen laufen hier nur zur Sicherheit mit, den genauen Takt gibt ?r=takt vor.
  await Briefing.aufraeumen().catch((e) => console.error("Briefing aufräumen:", e.message));
  await Tippspiel.aufraeumen().catch((e) => console.error("Tippspiel aufräumen:", e.message));
  await Briefing.lauf().catch((e) => console.error("Briefing-Erinnerungen:", e.message));
  await Renntag.erinnern().catch((e) => console.error("Liga-Erinnerung:", e.message));
  await DiscordEvents.abgleichen().catch((e) => console.error("Discord-Events:", e.message));
  // Automatische Fahrzeuglisten der Seasons mit Garage 61 abgleichen
  await require("./_lib/liga-fahrzeuge").alleAbgleichen().catch((e) => console.error("Fahrzeuglisten:", e.message));
  // Wer den Discord verlassen hat und zurückkommt, bekommt Rolle und Namen wieder.
  await require("./_lib/liga-discord").alleAbgleichen().catch((e) => console.error("Discord-Rollen:", e.message));
  // Report-Erinnerungen und Garage-61-Anfragen im Discord (läuft zusätzlich stündlich über ?r=stuendlich)
  await require("./_lib/liga-meldungen").regelmaessig().catch((e) => console.error("Liga-Meldungen:", e.message));
  return res.status(200).json({ ok: true });
};
// racewarden: PC-Programm der Stewards, liest Rennen, Fahrer und Reports, teilt Haken und Notizen der Stewards, schickt Vorfälle ins Cockpit
// discord: Knöpfe an den Anfragen im Discord (Interactions Endpoint URL der Discord-Anwendung)
// stuendlich: Erinnerung an Reports ohne Bearbeiter, Garage-61-Abgleich (GitHub Actions, .github/workflows/liga-stuendlich.yml)
// takt: alle 10 Minuten aus Supabase (scripts/supabase-zeitplan.sql), Erinnerungen ans Briefing und Liste für die Rennleitung
const bereiche = { takt, "strafen-pdf": require("./_lib/liga-strafen-pdf").ausliefern, tippspiel: Tippspiel, discord: require("./_lib/liga-meldungen").interaktion, stuendlich: require("./_lib/liga-meldungen").regelmaessig, wach: wachhalten, kalender: Renntag.kalender, regeln: require("./_lib/liga-regeln").regeln, bild: require("./_lib/liga-bild"), oeffentlich: require("./_lib/liga-oeffentlich"), teilen: require("./_lib/liga-teilen"), profil: require("./_lib/liga-profil"), fahrerliste: require("./_lib/liga-profil").liste, teams: require("./_lib/liga-teams"), abzeichen: require("./_lib/liga-abzeichen").katalog, ruhmeshalle: require("./_lib/liga-ruhmeshalle"), fahrer: require("./_lib/liga-fahrer"), racewarden: require("./_lib/liga-racewarden"), admin: require("./_lib/liga-admin") };

// Texte aus Eingabe- und Dateiprüfung sind für den Nutzer gedacht, technische Fehler nicht.
const FUER_NUTZER = /^(Bitte|Die iRacing|Diese iRacing|Die Startnummer|Regeln:|Einstufung:|Das ist keine|In der Datei|Die Rennsession|Teamrennen|Unerwartete|Ein Rennen)/;

module.exports = async (req, res) => {
  const bereich = Object.prototype.hasOwnProperty.call(bereiche, (req.query || {}).r) ? bereiche[req.query.r] : null;
  if (!bereich) return res.status(404).json({ error: "Nicht gefunden" });
  try {
    useRequest(req);
    return await bereich(req, res);
  } catch (e) {
    if (e instanceof Hinweis || FUER_NUTZER.test(e.message)) return res.status(e.konflikt ? 409 : 400).json({ error: e.message, ...(e.konflikt ? { konflikt: true } : {}) });
    console.error("Liga:", e);
    return res.status(500).json({ error: "Technischer Fehler. Bitte versuche es gleich noch einmal." });
  }
};
