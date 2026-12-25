// Datenhaltung der Liga im privaten Blob-Speicher, unabhängig von Repository und Website-Admin.
//   liga/daten/serien/<id>.json       Serie oder Event mit Regeln
//   liga/daten/rennen/<id>.json       Rennen, enthält auch das Session-Passwort
//   liga/daten/tabellen/<serie>.json  fertige Tabelle ohne iRacing-IDs
//   liga/daten/ergebnisse/<serie>/<subsession>.json  eingelesene Ergebnisse
//   liga/daten/privat/<serie>.json    Einstufungen und Strafen
//   liga/daten/partner.json           Sponsoren und Partner der Liga, Reihenfolge = Liste
const crypto = require("crypto");
const { blobPut, blobGet, blobGetMitStand, blobPutWenn, blobGetBinaer, blobDelete, blobList, blobInhalte } = require("./blob");
const { pruefeRegeln, berechneTabelle } = require("../../assets/liga-wertung.js");
const { fahrerKennung } = require("./session");
const { berlinNachUtc, sessionMinuten } = require("./liga-anmeldung");
const { gueltig: landGueltig } = require("../../assets/liga-flaggen.js");

const WURZEL = "liga/daten/";
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;

class Hinweis extends Error {}

const istId = (s) => ID.test(String(s || ""));
function brauchtId(s) {
  if (!istId(s)) throw new Hinweis("Ungültige Kennung.");
  return s;
}

const slug = (s) => String(s || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

const text = (v, max) => String(v ?? "").trim().slice(0, max);
function klassenPlaetzePruefen(roh, klassen) {
  const namen = (Array.isArray(klassen) ? klassen : String(klassen || "").split(",")).map((x) => text(x, 20)).filter(Boolean);
  const plaetze = {};
  // Bei nur einer Klasse begrenzen allein die Startplätze des Rennens
  if (namen.length < 2) return plaetze;
  for (const [k, v] of Object.entries(roh && typeof roh === "object" ? roh : {})) {
    if (!namen.includes(k) || v === "" || v === null || v === undefined) continue;
    plaetze[k] = ganzzahl(v, `Plätze ${k}`, 1, 200);
  }
  return plaetze;
}
function ganzzahl(v, name, min, max) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Hinweis(`${name}: bitte eine ganze Zahl von ${min} bis ${max} eingeben.`);
  return n;
}

// Link zur Übertragung einer Serie. Leer erlaubt, sonst nur Twitch oder YouTube über https.
function pruefeUebertragung(v) {
  const link = text(v, 150);
  if (!link) return "";
  let url = null;
  try { url = new URL(link); } catch (e) { /* unten gemeldet */ }
  if (!url || url.protocol !== "https:" || !/^(www\.|m\.)?(twitch\.tv|youtube\.com|youtu\.be)$/.test(url.hostname)) throw new Hinweis("Bitte gib als Übertragung einen Twitch- oder YouTube-Link an, der mit https:// beginnt.");
  return url.href;
}

const FARBEN = ["rot", "blau", "lila", "gruen", "gelb", "tuerkis"];
// Farben für iRating-Klassen. Leer heißt automatisch nach Position (oben rot, Mitte gelb, unten grün).
const KLASSEN_FARBEN = ["rot", "orange", "gelb", "gruen", "tuerkis", "blau", "lila", "pink", "weiss"];
const KATEGORIEN = ["Sports_Car", "Formula", "Oval", "Dirt_Road", "Dirt_Oval"];

// Prüft und vereinheitlicht die Eingaben für eine Serie.
function pruefeSerie(e) {
  const name = text(e.name, 60);
  if (name.length < 2) throw new Hinweis("Bitte gib der Serie einen Namen.");
  const ohneKlassen = e.ohneKlassen === true || e.ohneKlassen === "true";
  // Ohne iRating-Klassen gibt es intern genau eine offene Klasse für alle.
  const klassen = ohneKlassen ? [{ id: "offen", name: "Offen", min: 0, max: null }] : (Array.isArray(e.klassen) ? e.klassen : []).map((k) => ({
    id: slug(k.name),
    name: text(k.name, 30),
    min: ganzzahl(k.min, `Klasse ${text(k.name, 30)}, Von`, 0, 20000),
    max: k.max === "" || k.max === null || k.max === undefined ? null : ganzzahl(k.max, `Klasse ${text(k.name, 30)}, Bis`, 0, 20000),
    ...(KLASSEN_FARBEN.includes(k.farbe) ? { farbe: k.farbe } : {}),
  })).sort((a, b) => b.min - a.min);
  if (klassen.some((k) => !k.id)) throw new Hinweis("Jede Klasse braucht einen Namen.");
  const punkte = (Array.isArray(e.punkte) ? e.punkte : String(e.punkte || "").split(/[\s,;]+/).filter(Boolean)).map((p) => ganzzahl(p, "Punktetabelle", 0, 1000));
  const serie = {
    name,
    typ: e.typ === "event" ? "event" : "liga",
    eventReihe: e.typ === "event" ? text(e.eventReihe, 60) : "",
    saison: text(e.saison, 40),
    status: ["geplant", "anmeldung", "laeuft", "beendet"].includes(e.status) ? e.status : "anmeldung",
    anmeldungOffen: e.anmeldungOffen !== false && e.anmeldungOffen !== "false",
    // Private Season: Fahrer stellen eine Beitrittsanfrage, die Rennleitung gibt frei. Bei Events gibt es das nicht.
    aufAnfrage: e.typ !== "event" && (e.aufAnfrage === true || e.aufAnfrage === "true"),
    // Entwurf: nur im Cockpit sichtbar, sonst nirgends (Liga-Seite, Fahrerbereich, Discord, Kalender)
    entwurf: e.entwurf === true || e.entwurf === "true",
    // Testlauf (Pre-Test): echter Ligabetrieb, zählt aber nicht für die Abzeichen und nicht als erste Season der Liga
    testlauf: e.testlauf === true || e.testlauf === "true",
    // Tippspiel (/tippspiel) läuft bei jeder Season mit, außer es ist hier abgeschaltet
    ohneTippspiel: e.ohneTippspiel === true || e.ohneTippspiel === "true",
    voraussetzungen: e.typ !== "event" && (e.aufAnfrage === true || e.aufAnfrage === "true") ? text(e.voraussetzungen, 400) : "",
    // Eigene Discord-Rolle der Season (ID), die jeder gemeldete Fahrer automatisch bekommt. Events haben keine Season-Anmeldung.
    discordRolle: e.typ !== "event" && /^\d{5,25}$/.test(String(e.discordRolle || "")) ? String(e.discordRolle) : "",
    farbe: FARBEN.includes(e.farbe) ? e.farbe : "rot",
    beschreibung: text(e.beschreibung, 400),
    uebertragung: pruefeUebertragung(e.uebertragung),
    briefingVorlage: text(e.briefingVorlage, 10000),
    kategorie: KATEGORIEN.includes(e.kategorie) ? e.kategorie : "Sports_Car",
    fahrzeugklassen: (Array.isArray(e.fahrzeugklassen) ? e.fahrzeugklassen : String(e.fahrzeugklassen || "").split(",")).map((x) => text(x, 20)).filter(Boolean),
    // Plätze je Fahrzeugklasse, leer heißt unbegrenzt. Ist eine Klasse voll, kommen weitere Fahrer auf die Warteliste.
    // Startplätze der ganzen Season über alle Fahrzeugklassen zusammen (0 = ohne Grenze). Damit entfallen die Plätze je Klasse. Events zählen je Rennen.
    startplaetze: e.typ === "event" ? 0 : ganzzahl(e.startplaetze || 0, "Startplätze der Season", 0, 200),
    // Höchstes iRating für die Teilnahme (0 = ohne Grenze), geprüft bei der Anmeldung zur Season. Oval und Dirt haben kein iRating im Profil.
    iratingGrenze: ["Sports_Car", "Formula"].includes(KATEGORIEN.includes(e.kategorie) ? e.kategorie : "Sports_Car") ? ganzzahl(e.iratingGrenze || 0, "iRating höchstens", 0, 20000) : 0,
    klassenPlaetze: e.typ !== "event" && Number(e.startplaetze) > 0 ? {} : klassenPlaetzePruefen(e.klassenPlaetze, e.fahrzeugklassen),
    rennenGesamt: ganzzahl(e.rennenGesamt, "Rennen gesamt", 1, 100),
    gewerteteRennen: ganzzahl(e.gewerteteRennen, "Gewertete Rennen", 1, 100),
    anmeldeschlussMinuten: ganzzahl(e.anmeldeschlussMinuten, "Anmeldeschluss", 0, 10080),
    reportStunden: ganzzahl(e.reportStunden ?? 24, "Report-Frist", 1, 720),
    einspruchStunden: ganzzahl(e.einspruchStunden ?? 48, "Einspruchsfrist", 1, 720),
    strafpunkteGrenze: ganzzahl(e.strafpunkteGrenze ?? 0, "Strafpunkte-Grenze", 0, 1000),
    klassen,
    ohneKlassen,
    fahrzeugklassenNamen: { "GT3 Class": "GT3", IMSA23: "GT3" },
    punkte,
    // Wertung nach Reglement 1.3.1, Kapitel 4 (liga-wertung.js): eigene Punkte in der Gesamtwertung, Streichergebnis am Saisonende, Strafpunkte ohne Abzug
    nachReglement: e.typ !== "event" && (e.nachReglement === true || e.nachReglement === "true"),
    punkteGesamt: (Array.isArray(e.punkteGesamt) ? e.punkteGesamt : String(e.punkteGesamt || "").split(/[\s,;]+/).filter(Boolean)).map((p) => ganzzahl(p, "Punktetabelle Gesamt", 0, 1000)),
    punkteDanach: ganzzahl(e.punkteDanach, "Punkte danach", 0, 1000),
    bonusPole: ganzzahl(e.bonusPole, "Bonus Pole", 0, 100),
    bonusSchnellsteRunde: ganzzahl(e.bonusSchnellsteRunde, "Bonus schnellste Runde", 0, 100),
    mindestRundenProzent: ganzzahl(e.mindestRundenProzent, "Mindestrunden", 0, 100),
    mindestStarter: ganzzahl(e.mindestStarter ?? 0, "Mindestzahl an Startern", 0, 200),
    punkteVerkuerztProzent: ganzzahl(e.punkteVerkuerztProzent ?? 50, "Punkte bei verkürzter Distanz", 0, 100),
    ...pruefeEinstufung(e, klassen, ohneKlassen),
    // Fahrzeugwahl: erlaubte Modelle (leer = keine Wahl) und freie Wechsel je Fahrer und Season
    modelle: require("./liga-fahrzeuge").pruefeModelle(e.modelle),
    // Automatische Fahrzeugliste: alle Garage-61-Fahrzeuge dieser Klassen plus die Zusätze von Hand.
    // Die Liste „modelle“ errechnet der Server beim Speichern und im täglichen Abgleich (liga-fahrzeuge.js).
    modelleKlassen: (Array.isArray(e.modelleKlassen) ? e.modelleKlassen : []).map(String).filter((k, i, a) => require("./fahrzeugklassen").NAMEN.includes(k) && a.indexOf(k) === i),
    modelleZusatz: require("./liga-fahrzeuge").pruefeModelle(e.modelleZusatz),
    // Fahrzeuge, die trotz passender Klasse nicht in die automatische Liste sollen
    modelleAusschluss: require("./liga-fahrzeuge").pruefeModelle(e.modelleAusschluss),
    modelleStand: text(e.modelleStand, 30),
    freieWechsel: ganzzahl(e.freieWechsel ?? 0, "Freie Fahrzeugwechsel", 0, 10),
    // Sponsoren: Partner der Serie („Season supported by“) und je iRating-Klasse ein Klassenpartner (Kennungen aus partner.json)
    partnerTitel: istId(e.partnerTitel) ? e.partnerTitel : "",
    partnerKlassen: Object.fromEntries(Object.entries(e.partnerKlassen && typeof e.partnerKlassen === "object" ? e.partnerKlassen : {}).map(([k, v]) => [slug(k), v]).filter(([k, v]) => !ohneKlassen && klassen.some((x) => x.id === k) && istId(v))),
  };
  pruefeRegeln(serie);
  return serie;
}

// Einstufung einer Season: nach iRating (Standard) oder nach Sichtung über Garage-61-Trainingsrunden.
// Bei Sichtung trennen Pace-Grenzen die Klassen: Abstand zum schnellsten Wert in Prozent, je eine Grenze zwischen zwei Klassen.
const SICHTUNG_STANDARD = [101.5, 103, 104.5, 106];
// Diese Felder richtet die Rennleitung im Menüpunkt „Sichtung“ ein. Das Season-Formular schickt sie nicht mit.
const SICHTUNG_FELDER = ["sichtungGrenzen", "sichtungVon", "sichtungBis", "sichtungStrecken", "sichtungRunden", "sichtungWertung", "sichtungTempMin", "sichtungTempMax", "sichtungTankMin", "sichtungSteckbrief"];
const STECKBRIEF = ["uhrzeit", "wetter", "zustand", "setup", "temperatur"];
const MAX_SICHTUNG_STRECKEN = 5;
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
function temperatur(v, name) {
  const t = String(v ?? "").trim();
  return t === "" ? null : ganzzahl(t, name, -20, 80);
}
function pruefeSichtungStrecken(liste) {
  const strecken = (Array.isArray(liste) ? liste : []).filter((s) => s && (s.name || s.g61 || s.iracing || s.bib)).map((s) => {
    const name = text(s.name, 80);
    const nummer = (v, was) => { const t = String(v ?? "").trim(); if (!t) return null; const n = Number(t); if (!Number.isInteger(n) || n < 1) throw new Hinweis(`${name || "Strecke"}: Die ${was} muss eine ganze Zahl sein.`); return n; };
    const g61 = nummer(s.g61, "Garage-61-ID");
    const iracing = nummer(s.iracing, "iRacing-Strecken-ID");
    if (name.length < 2) throw new Hinweis("Jede Sichtungsstrecke braucht einen Namen.");
    if (!g61 && !iracing) throw new Hinweis(`${name}: Bitte wähle die Strecke aus der Bibliothek oder trage ihre iRacing-Strecken-ID ein.`);
    const bib = istId(s.bib) ? s.bib : "";
    return { key: bib || (iracing ? `ir-${iracing}` : `g61-${g61}`), bib, name, g61, iracing };
  });
  if (strecken.length > MAX_SICHTUNG_STRECKEN) throw new Hinweis(`Bitte höchstens ${MAX_SICHTUNG_STRECKEN} Sichtungsstrecken eintragen.`);
  if (new Set(strecken.map((s) => s.key)).size !== strecken.length) throw new Hinweis("Jede Sichtungsstrecke darf nur einmal vorkommen.");
  return strecken;
}
function pruefeEinstufung(e, klassen, ohneKlassen) {
  if (e.einstufungArt !== "sichtung" || ohneKlassen) return { einstufungArt: "irating" };
  const noetig = klassen.length - 1;
  // Erlaubt „101,5 / 103“ ebenso wie „101.5, 103“
  const eingabe = Array.isArray(e.sichtungGrenzen) ? e.sichtungGrenzen.map(String) : (String(e.sichtungGrenzen || "").match(/\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(",", "."));
  const grenzen = eingabe.length ? eingabe.map(Number) : SICHTUNG_STANDARD.slice(0, noetig);
  if (grenzen.length !== noetig) throw new Hinweis(`Für ${klassen.length} Klassen braucht die Sichtung ${noetig} Pace-Grenze${noetig === 1 ? "" : "n"}, zum Beispiel ${SICHTUNG_STANDARD.slice(0, noetig).join(" / ").replace(/\./g, ",")}.`);
  if (grenzen.some((g, i) => !(g > 100 && g < 150) || (i && g <= grenzen[i - 1]))) throw new Hinweis("Die Pace-Grenzen müssen über 100 % liegen und von Klasse zu Klasse steigen, zum Beispiel 101,5 / 103.");
  const von = String(e.sichtungVon || "").trim();
  const bis = String(e.sichtungBis || "").trim();
  if ((von && !DATUM.test(von)) || (bis && !DATUM.test(bis))) throw new Hinweis("Bitte gib den Sichtungszeitraum als Datum an.");
  if (von && bis && bis < von) throw new Hinweis("Das Ende der Sichtung liegt vor ihrem Beginn.");
  const tempMin = temperatur(e.sichtungTempMin, "Streckentemperatur von");
  const tempMax = temperatur(e.sichtungTempMax, "Streckentemperatur bis");
  if (tempMin !== null && tempMax !== null && tempMax < tempMin) throw new Hinweis("Bei der Streckentemperatur muss „bis“ größer sein als „von“.");
  const steckbrief = Object.fromEntries(STECKBRIEF.map((k) => [k, text((e.sichtungSteckbrief || {})[k], 300)]));
  return {
    einstufungArt: "sichtung",
    sichtungGrenzen: grenzen.map((g) => Math.round(g * 10) / 10),
    sichtungVon: von, sichtungBis: bis,
    sichtungStrecken: pruefeSichtungStrecken(e.sichtungStrecken),
    sichtungRunden: ganzzahl(e.sichtungRunden ?? 7, "Saubere Runden am Stück", 1, 50),
    sichtungWertung: e.sichtungWertung === "schnitt" ? "schnitt" : "beste",
    sichtungTempMin: tempMin, sichtungTempMax: tempMax,
    // Mindest-Tankstand beim Start eines Stints in Litern, leer heißt ohne Vorgabe
    sichtungTankMin: String(e.sichtungTankMin ?? "").trim() === "" ? null : ganzzahl(String(e.sichtungTankMin).trim(), "Mindest-Tank beim Start", 1, 200),
    sichtungSteckbrief: steckbrief,
  };
}

// Ein Ergebnis gehört zu einem Sichtungsrennen, wenn dessen Start höchstens zwölf Stunden daneben liegt. Es zählt dann nicht für die Tabelle.
function istSichtung(ergebnis, rennen, serieId) {
  const t = new Date(ergebnis.start).getTime();
  return (rennen || []).some((r) => r.serie === serieId && r.sichtung && r.status !== "abgesagt" && Math.abs(berlinNachUtc(r.datum, r.startzeit) - t) <= 12 * 3600e3);
}
const wertungsErgebnisse = (ergebnisse, rennen, serieId) => ergebnisse.filter((e) => !istSichtung(e, rennen, serieId));

// Klassenvorschlag aus der Sichtung. Eine Sichtung besteht aus mehreren Strecken (serie.sichtungStrecken):
// Je Strecke zählt der abgegebene Wert (beste Runde oder Schnitt) im Vergleich zum schnellsten derselben Fahrzeugklasse auf dieser Strecke.
// Der Wert eines Fahrers ist der Mittelwert über alle Strecken. Einen Vorschlag bekommt nur, wer für jede Strecke einen Wert abgegeben hat.
// eintraege: [{ cust, discordId, name, irating, fz, werte: { <strecke>: Sekunden } }]
const rund1 = (x) => Math.round(x * 10) / 10;
function sichtungVorschlag(serie, eintraege, einstufung = {}) {
  const klassen = [...serie.klassen].sort((a, b) => b.min - a.min);
  const grenzen = serie.sichtungGrenzen || SICHTUNG_STANDARD.slice(0, klassen.length - 1);
  const strecken = serie.sichtungStrecken || [];
  const fz = (e) => e.fz || "";
  const zeiten = eintraege.map((e) => strecken.map((s) => { const w = Number((e.werte || {})[s.key]); return w > 0 ? w : null; }));
  // Schnellster Wert je Strecke und Fahrzeugklasse
  const referenz = strecken.map((_, i) => {
    const m = new Map();
    eintraege.forEach((e, j) => { const w = zeiten[j][i]; if (w && (!m.has(fz(e)) || w < m.get(fz(e)))) m.set(fz(e), w); });
    return m;
  });
  const liste = eintraege.map((e, j) => {
    const je = zeiten[j].map((w, i) => (w ? { zeit: w, gueltig: true, prozent: rund1((w / referenz[i].get(fz(e))) * 100) } : null));
    const gewertet = je.filter(Boolean);
    const vollstaendig = strecken.length > 0 && gewertet.length === strecken.length;
    // Mittelwert aus den ungerundeten Einzelwerten wäre genauer, die gerundeten sind aber das, was alle in der Liste sehen.
    const schnitt = gewertet.length ? rund1(gewertet.reduce((s, z) => s + z.prozent, 0) / gewertet.length) : null;
    const stufe = schnitt === null ? -1 : grenzen.findIndex((g) => schnitt <= g);
    const vorschlag = vollstaendig ? (klassen[stufe === -1 ? klassen.length - 1 : stufe] || {}).id || "" : "";
    const nachIrating = e.irating > 0 ? (klassen.find((k) => e.irating >= k.min && (k.max == null || e.irating <= k.max)) || {}).id || "" : "";
    return { cust: e.cust || "", discordId: e.discordId || "", name: e.name, zeiten: je, gewertet: gewertet.length, vollstaendig, prozent: schnitt, vorschlag, nachIrating, fest: (e.cust && einstufung[e.cust]) || "" };
  }).sort((a, b) => b.vollstaendig - a.vollstaendig || (a.prozent ?? 999) - (b.prozent ?? 999) || a.name.localeCompare(b.name, "de"));
  return { strecken: strecken.map((s) => s.name), schluessel: strecken.map((s) => s.key), runden: serie.sichtungRunden || 0, wertung: serie.sichtungWertung || "beste", grenzen, klassen: klassen.map(({ id, name }) => ({ id, name })), fahrer: liste };
}

// Überall heißt es „Rennen 1“, nie „Runde 1“ (verwechselbar mit einer gefahrenen Runde). Gilt beim Speichern und beim Laden.
const rennenTitel = (t) => String(t || "").replace(/^(?:runde|lauf|round|race)(?=\s*\d)/i, "Rennen");

// Prüft und vereinheitlicht die Eingaben für ein Rennen.
function pruefeRennen(e, serienIds) {
  const titel = text(rennenTitel(e.titel), 80);
  if (titel.length < 2) throw new Hinweis("Bitte gib dem Rennen einen Titel.");
  if (!serienIds.includes(e.serie)) throw new Hinweis("Bitte wähle eine Serie aus.");
  // „Termin folgt“: Strecke steht fest, Datum noch nicht. Ohne Datum gibt es keine Anmeldung, kein Discord-Event und keine Erinnerung.
  const terminOffen = e.terminOffen === true || e.terminOffen === "true" || e.terminOffen === "on";
  if (!terminOffen && !/^\d{4}-\d{2}-\d{2}$/.test(String(e.datum || ""))) throw new Hinweis("Bitte gib ein Datum an oder schalte „Datum steht noch nicht fest“ ein.");
  const zeit = String(e.startzeit || "").trim();
  if (!(terminOffen && !zeit) && !/^\d{1,2}:\d{2}$/.test(zeit)) throw new Hinweis("Bitte gib die Startzeit als 20:00 an.");
  return {
    titel, serie: e.serie, status: e.status === "abgesagt" ? "abgesagt" : "geplant", datum: terminOffen ? "" : e.datum, startzeit: zeit, terminOffen,
    strecke: text(e.strecke, 80), streckeId: istId(e.streckeId) ? e.streckeId : "", fahrzeuge: text(e.fahrzeuge, 80), plaetze: ganzzahl(e.plaetze, "Startplätze", 1, 200),
    training: text(e.training, 20), qualifying: text(e.qualifying, 20), renndauer: text(e.renndauer, 20), wetter: text(e.wetter, 60), server: text(e.server, 60),
    passwort: text(e.passwort, 60), briefing: text(e.briefing, 10000),
    // Sichtungsrennen zählen nicht für die Tabelle, ihre Rundenzeiten bestimmen die Klassen.
    sichtung: e.sichtung === true || e.sichtung === "true" || e.sichtung === "on",
    // Rennen, in denen die Rennleitung keine Gaststarter zulässt (Reglement 2.2), z. B. Saisonauftakt und Finale
    ohneGaeste: e.ohneGaeste === true || e.ohneGaeste === "true" || e.ohneGaeste === "on",
    // Übertragung dieses Rennens: eigener Link (sonst gilt der Link der Season), Name von Broadcaster oder Kommentatoren,
    // oder ausdrücklich „wird nicht übertragen“, wenn die Season einen Link hat
    uebertragung: pruefeUebertragung(e.uebertragung),
    broadcaster: text(e.broadcaster, 80),
    ohneUebertragung: e.ohneUebertragung === true || e.ohneUebertragung === "true" || e.ohneUebertragung === "on",
    // Sponsor dieses einen Rennens („Rennen supported by“)
    partnerRennen: istId(e.partnerRennen) ? e.partnerRennen : "",
  };
}

// Prüft eine Strecke aus der Streckenbibliothek. Länge und Kurven sind freiwillig.
function pruefeStrecke(e) {
  const name = text(e.name, 80);
  if (name.length < 2) throw new Hinweis("Bitte gib der Strecke einen Namen.");
  const land = String(e.land || "");
  if (land && !landGueltig(land)) throw new Hinweis("Bitte wähle ein Land aus der Liste.");
  const laengeText = String(e.laengeKm ?? "").trim().replace(",", ".");
  const laengeKm = laengeText ? Number(laengeText) : null;
  if (laengeKm !== null && !(laengeKm > 0 && laengeKm <= 50)) throw new Hinweis("Bitte gib die Länge in Kilometern an, zum Beispiel 7,004.");
  const kurvenText = String(e.kurven ?? "").trim();
  return { name, variante: text(e.variante, 60), land, laengeKm, kurven: kurvenText ? ganzzahl(kurvenText, "Kurven", 1, 200) : null, notiz: text(e.notiz, 300), hinweise: text(e.hinweise, 4000) };
}

// Prüft einen Partner (Sponsor). Logo kommt getrennt über „bild-speichern“ mit dem Ziel „partner:<id>“.
const PARTNER_ROLLEN = ["titel", "partner"];
function pruefePartner(e) {
  const name = text(e.name, 60);
  if (name.length < 2) throw new Hinweis("Bitte gib dem Partner einen Namen.");
  const roh = text(e.link, 200);
  let link = "";
  if (roh) {
    let url = null;
    try { url = new URL(/^https?:\/\//i.test(roh) ? roh : `https://${roh}`); } catch (x) { /* unten gemeldet */ }
    if (!url || !/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) throw new Hinweis("Bitte gib als Link eine Webadresse an, zum Beispiel https://beispiel.de.");
    link = url.href;
  }
  return {
    name, link,
    text: text(e.text, 240),
    rolle: PARTNER_ROLLEN.includes(e.rolle) ? e.rolle : "partner",
    // rolle „titel“ heißt auf der Seite „Hauptsponsor“ (große Karte mit Text)
    // Startseite: Partner-Abschnitt und Leiste über der Fußzeile. Kopf: Partner der ganzen DSRS, „supported by“ ganz oben auf der Übersicht, unabhängig von der Rolle
    startseite: e.startseite === true || e.startseite === "true" || e.startseite === "on",
    kopf: e.kopf === true || e.kopf === "true" || e.kopf === "on",
    // Inaktive Partner bleiben gespeichert, erscheinen aber nirgends (z. B. nach Vertragsende)
    aktiv: !(e.aktiv === false || e.aktiv === "false"),
  };
}
// Öffentlich nur aktive Partner, ohne interne Felder
const oeffentlichePartner = (liste) => (liste || []).filter((p) => p.aktiv !== false).map(({ id, name, link, text: t, rolle, startseite, kopf, logoVersion }) => ({ id, name, link, text: t, rolle, startseite, kopf: !!kopf, ...(logoVersion ? { logo: { k: `partner-${id}`, v: logoVersion } } : {}) }));

// Streckenhinweise für Fahrer (Track Limits, Boxengasse …) hängen am Rennen, damit jede Ansicht sie mit dem Briefing zeigt.
// Ligarennen sind über die Strecken-ID verknüpft. Ohne ID (z. B. Community-Rennen mit frei getipptem Namen) zählt der Name,
// aber nur, wenn genau eine Strecke mit Hinweisen passt.
const streckenName = (s) => [s.name, s.variante].filter(Boolean).join(" · ");
function streckeZumRennen(r, strecken) {
  const mitHinweisen = strecken.filter((s) => s.hinweise);
  if (!mitHinweisen.length) return null;
  if (r.streckeId) return mitHinweisen.find((s) => s.id === r.streckeId) || null;
  const t = slug(r.strecke);
  if (!t) return null;
  const genau = mitHinweisen.filter((s) => [slug(s.name), slug(`${s.name} ${s.variante || ""}`)].includes(t));
  if (genau.length === 1) return genau[0];
  const aehnlich = mitHinweisen.filter((s) => { const n = slug(s.name); return n.length > 3 && (t.includes(n) || n.includes(t)); });
  return aehnlich.length === 1 ? aehnlich[0] : null;
}
const hinweiseAnhaengen = (rennen, strecken) => rennen.map((r) => {
  const s = streckeZumRennen(r, strecken || []);
  return s ? { ...r, streckenHinweise: { name: streckenName(s), text: s.hinweise } } : r;
});

// Gleicht ein Ergebnis mit den Anmeldungen ab. Gewertet und gespeichert werden nur gemeldete Fahrer und ausdrücklich zugelassene Gäste.
// gemeldet: Map iRacing-ID → Name. stammfahrer: iRacing-IDs der Season-Fahrer, alle anderen gelten als Gast. Bei Events null, dort gibt es keine Gäste.
function abgleichen(ergebnis, gemeldet, zugelassen, stammfahrer) {
  const gaeste = new Set((zugelassen || []).map(String));
  const imRennen = new Set(ergebnis.fahrer.map((f) => f.cust));
  return {
    ergebnis: { ...ergebnis, fahrer: ergebnis.fahrer.filter((f) => gemeldet.has(f.cust) || gaeste.has(f.cust)).map((f) => (stammfahrer && !stammfahrer.has(f.cust) ? { ...f, gast: true } : f)) },
    fremde: ergebnis.fahrer.filter((f) => !gemeldet.has(f.cust)).map((f) => ({ cust: f.cust, name: f.name, gesamt: f.gesamt, gast: gaeste.has(f.cust) })),
    fehlend: [...gemeldet].filter(([cust]) => !imRennen.has(cust)).map(([, name]) => name),
  };
}

// Was die Rennleitung nach einem Rennen prüfen sollte: gemeldete Starter ohne Teilnahme und auffällig viele Incidents.
// starter: [{ name, cust, discordId }]. Ohne Auffälligkeit ergibt das null.
const INCIDENTS_MIN = 8;
// fahrzeuge: Fahrer, die ein anderes Auto als gemeldet gefahren sind (aus liga-fahrzeuge.abweichungen)
// iratings: Fahrer über der iRating-Grenze der Season (aus ueberGrenze)
function pruefungNachRennen(ergebnis, starter, fahrzeuge = [], iratings = []) {
  const dabei = new Set(ergebnis.fahrer.map((f) => f.cust));
  const noShows = starter.filter((f) => f.cust && !dabei.has(String(f.cust))).map(({ name, discordId }) => ({ name, discordId }));
  const schnitt = ergebnis.fahrer.reduce((t, f) => t + f.incidents, 0) / Math.max(1, ergebnis.fahrer.length);
  const grenze = Math.max(INCIDENTS_MIN, Math.ceil(schnitt * 2));
  const incidents = ergebnis.fahrer.filter((f) => f.incidents >= grenze).map(({ name, cust, incidents: anzahl }) => ({ name, cust, incidents: anzahl }));
  return noShows.length || incidents.length || fahrzeuge.length || iratings.length ? { noShows, incidents, fahrzeuge, ...(iratings.length ? { iratings } : {}), erledigt: false } : null;
}

// Stammfahrer, die im ersten Rennen der Season über der iRating-Grenze liegen. Nur ein Hinweis: Nach der Anmeldung darf das iRating steigen (Reglement 2.1).
// bisher: schon eingelesene Ergebnisse der Season, stamm: iRacing-IDs der Season-Fahrer
function ueberGrenze(serie, ergebnis, bisher, stamm) {
  if (!(serie.iratingGrenze > 0)) return [];
  const frueher = new Set(bisher.filter((e) => e.id !== ergebnis.id && String(e.start) < String(ergebnis.start)).flatMap((e) => e.fahrer.map((f) => String(f.cust))));
  return ergebnis.fahrer.filter((f) => !f.gast && f.irating > serie.iratingGrenze && !frueher.has(String(f.cust)) && (!stamm || stamm.has(f.cust))).map((f) => ({ name: f.name, cust: f.cust, irating: f.irating, grenze: serie.iratingGrenze }));
}

const MAX_BILD_BYTES = 3 * 1024 * 1024;
// Erkennt das Bildformat an den ersten Bytes, null wenn es weder JPEG noch WebP ist.
function bildTyp(buf) {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

// Prüft ein hochgeladenes Bild (data:-URL) anhand des echten Inhalts und gibt es als Buffer zurück.
function pruefeBild(daten) {
  const m = /^data:image\/(?:webp|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(daten || ""));
  if (!m) throw new Hinweis("Bitte wähle ein Bild im Format JPG, PNG oder WebP aus.");
  const buf = Buffer.from(m[1], "base64");
  if (buf.length > MAX_BILD_BYTES) throw new Hinweis("Das Bild ist zu groß. Bitte wähle ein kleineres aus.");
  if (!bildTyp(buf)) throw new Hinweis("Die Datei ist kein gültiges Bild.");
  return buf;
}

// Öffentliche Sicht: Passwort, Session-Name und Briefing bleiben intern.
const oeffentlichesRennen = ({ passwort, briefing, briefingGeaendert, briefingVorlaeufig, briefingEndgueltig, server, ...rest }) => rest;

const zufall = () => crypto.randomBytes(3).toString("hex");
const neueRennenId = (e) => `${String(e.datum || "").slice(0, 7) || "termin-folgt"}-${slug(e.titel).slice(0, 50) || "rennen"}-${zufall()}`;

/* ---------- Speicher ---------- */
const idAus = (p) => p.split("/").pop().replace(/\.json$/, "");
const leseJson = async (p) => { const t = await blobGet(p); return t ? JSON.parse(t) : null; };
const schreibe = (p, o) => blobPut(p, JSON.stringify(o), "application/json");

// Ändert eine JSON-Datei, ohne gleichzeitige Änderungen anderer zu überschreiben: lesen, ändern, nur bei unverändertem Stand schreiben, sonst von vorn.
// aendern(alt) bekommt den aktuellen Inhalt (oder leer() bei fehlender Datei) und liefert den neuen, oder undefined, wenn nichts zu schreiben ist.
// Prüfungen gehören hinein, sie laufen bei jedem Versuch neu.
const VERSUCHE = 6;
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function jsonAendern(pfad, aendern, leer = () => null) {
  for (let versuch = 1; ; versuch++) {
    const { text, stand } = await blobGetMitStand(pfad);
    const alt = text ? JSON.parse(text) : leer();
    const neu = await aendern(alt);
    if (neu === undefined) return alt; // Nichts zu ändern
    if (await blobPutWenn(pfad, JSON.stringify(neu), "application/json", stand)) return neu;
    if (versuch >= VERSUCHE) throw new Hinweis("Gerade speichern mehrere gleichzeitig. Bitte versuche es gleich noch einmal.");
    await warte(30 * versuch + Math.random() * 60);
  }
}

// Vergleicht den Stand, mit dem ein Formular geöffnet wurde, mit dem gespeicherten. Felder, die das Formular nicht bearbeitet, zählen nicht.
const geordnet = (w) => (Array.isArray(w) ? w.map(geordnet) : w && typeof w === "object" ? Object.fromEntries(Object.keys(w).sort().map((k) => [k, geordnet(w[k])])) : w);
function nochAktuell(vorher, jetzt, ohne = []) {
  if (!vorher || typeof vorher !== "object") return true; // Ältere Seiten schicken keinen Stand mit.
  const kern = (o) => { const k = { ...o }; ["id", ...ohne].forEach((f) => delete k[f]); return JSON.stringify(geordnet(k)); };
  return kern(vorher) === kern(jetzt);
}
// Konflikt: Die Seite lädt den neuen Stand, behält aber die Eingaben im Formular.
const konflikt = (text) => Object.assign(new Hinweis(text), { konflikt: true });
function nichtUeberschreiben(vorher, jetzt, ohne, was) {
  if (!nochAktuell(vorher, jetzt, ohne)) throw konflikt(`${was} hat inzwischen jemand anderes geändert. Deine Eingaben stehen noch im Formular. Speicherst du noch einmal, ersetzen sie die andere Änderung, mit „Abbrechen“ verwirfst du sie.`);
}

async function ordner(prefix) {
  return (await blobInhalte(prefix)).map(([pfad, inhalt]) => ({ id: idAus(pfad), ...JSON.parse(inhalt) }));
}

// Eine Serie läuft automatisch, sobald ihr erstes nicht abgesagtes Rennen gestartet ist. „Beendet“ bleibt immer eine Entscheidung der Rennleitung.
function wirksamerStatus(serie, rennen, jetzt) {
  if (serie.status !== "anmeldung") return serie.status;
  // Sichtungsrennen liegen vor der Season und starten sie nicht.
  const gestartet = rennen.some((r) => {
    const start = r.serie === serie.id && r.status !== "abgesagt" && !r.sichtung ? berlinNachUtc(r.datum, r.startzeit) : null;
    return start !== null && start <= jetzt;
  });
  return gestartet ? "laeuft" : serie.status;
}

// Rechnet ein Datum (JJJJ-MM-TT) um eine Anzahl Tage weiter.
function datumPlus(datum, tage) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(datum || ""));
  if (!m) throw new Hinweis("Dieses Rennen hat kein gültiges Datum.");
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + tage)).toISOString().slice(0, 10);
}

// Gefahrene Rennen ohne eingelesenes Ergebnis. Ein Ergebnis gehört zum Rennen, wenn es höchstens zwölf Stunden daneben liegt.
function rennenOhneErgebnis(rennen, ergebnisseJeSerie, jetzt) {
  return rennen.filter((r) => {
    if (r.status === "abgesagt") return false;
    const start = berlinNachUtc(r.datum, r.startzeit);
    if (start === null || start + sessionMinuten(r) * 60e3 > jetzt) return false;
    return !(ergebnisseJeSerie.get(r.serie) || []).some((e) => Math.abs(new Date(e.start).getTime() - start) <= 12 * 3600e3);
  }).map((r) => ({ id: r.id, titel: r.titel, serie: r.serie, datum: r.datum }));
}

// Die importierte Streckenliste liegt in einer einzigen Datei, damit der Katalog nicht hunderte Dateien lesen muss.
// Eine eigene Datei unter strecken/ entsteht erst, wenn eine Strecke bearbeitet wird oder eine Karte bekommt, und hat dann Vorrang.
const STRECKEN_IMPORT = `${WURZEL}strecken-import.json`;
const PARTNER_PFAD = `${WURZEL}partner.json`;
function streckenZusammen(eigene, importiert) {
  const name = (s) => [s.name, s.variante].filter(Boolean).join(" ").toLowerCase();
  const ids = new Set(eigene.map((s) => s.id));
  const namen = new Set(eigene.map(name));
  return [...eigene, ...importiert.filter((s) => !ids.has(s.id) && !namen.has(name(s))).map((s) => ({ land: "", laengeKm: null, kurven: null, notiz: "", hinweise: "", ...s, importiert: true }))];
}

// Serien und Rennen, kurz pro Funktionsinstanz zwischengespeichert. Nach eigenen Änderungen wird neu gelesen.
let katalogCache = { bis: 0, wert: null };
// Ohne „alle“ fehlen Entwürfe samt ihren Rennen. Nur das Cockpit fragt mit alle = true.
async function katalog(frisch, alle = false) {
  const k = await katalogVoll(frisch);
  if (alle || !k.serien.some((s) => s.entwurf)) return k;
  const sichtbar = new Set(k.serien.filter((s) => !s.entwurf).map((s) => s.id));
  return { ...k, serien: k.serien.filter((s) => sichtbar.has(s.id)), rennen: k.rennen.filter((r) => sichtbar.has(r.serie)) };
}
async function katalogVoll(frisch) {
  if (!frisch && katalogCache.wert && katalogCache.bis > Date.now()) return katalogCache.wert;
  const [serienRoh, rennenRoh, eigeneStrecken, importiert, einstellungen, partner] = await Promise.all([ordner(`${WURZEL}serien/`), ordner(`${WURZEL}rennen/`), ordner(`${WURZEL}strecken/`), leseJson(STRECKEN_IMPORT), leseJson(`${WURZEL}einstellungen.json`), leseJson(PARTNER_PFAD)]);
  const strecken = streckenZusammen(eigeneStrecken, importiert || []);
  // Streckenkarte und Eckdaten der Strecke (Land, Variante, Länge aus dem Cockpit) direkt am Rennen,
  // damit jede Ansicht sie ohne weiteren Abruf zeigen kann
  const rennen = hinweiseAnhaengen(rennenRoh.map((roh) => {
    const r = { ...roh, titel: rennenTitel(roh.titel) };
    const s = r.streckeId && strecken.find((x) => x.id === r.streckeId);
    if (!s) return r;
    const info = { land: s.land || "", variante: s.variante || "", laengeKm: s.laengeKm || null };
    return { ...r, streckenInfo: info, ...(s.kartenVersion ? { streckenBild: { k: `strecke-${s.id}`, v: s.kartenVersion } } : {}) };
  }), strecken);
  // Reihenfolge aus dem Cockpit (Einstellung „serienReihenfolge“); Serien, die dort fehlen, folgen in bisheriger Reihenfolge.
  const reihe = Array.isArray((einstellungen || {}).serienReihenfolge) ? einstellungen.serienReihenfolge : [];
  const platz = (s, i) => { const p = reihe.indexOf(s.id); return p < 0 ? reihe.length + i : p; };
  const serien = serienRoh.map((s, i) => [platz(s, i), { ...s, status: wirksamerStatus(s, rennen, Date.now()) }]).sort((a, b) => a[0] - b[0]).map(([, s]) => s);
  katalogCache = { bis: Date.now() + 60000, wert: { serien, rennen, strecken, einstellungen: einstellungen || {}, partner: Array.isArray(partner) ? partner : [] } };
  return katalogCache.wert;
}
const katalogVerwerfen = () => { katalogCache = { bis: 0, wert: null }; };

const einstellungenSpeichern = (d) => { katalogVerwerfen(); return schreibe(`${WURZEL}einstellungen.json`, d); };
const partnerSpeichern = (liste) => { katalogVerwerfen(); return schreibe(PARTNER_PFAD, liste); };
const bildPfad = (schluessel) => `${WURZEL}bilder/${brauchtId(schluessel)}`;
const bildSpeichern = (schluessel, buf) => blobPut(bildPfad(schluessel), buf, bildTyp(buf));
const bildLesen = (schluessel) => blobGetBinaer(bildPfad(schluessel));
const bildLoeschen = (schluessel) => blobDelete([bildPfad(schluessel)]);

const serieSpeichern = (id, d) => { katalogVerwerfen(); return schreibe(`${WURZEL}serien/${brauchtId(id)}.json`, d); };
const rennenSpeichern = (id, d) => { katalogVerwerfen(); return schreibe(`${WURZEL}rennen/${brauchtId(id)}.json`, d); };
const serieLoeschen = (id) => { katalogVerwerfen(); return blobDelete([`${WURZEL}serien/${brauchtId(id)}.json`]); };
const rennenLoeschen = (id) => { katalogVerwerfen(); return blobDelete([`${WURZEL}rennen/${brauchtId(id)}.json`]); };
const streckeSpeichern = (id, { importiert, ...d }) => { katalogVerwerfen(); return schreibe(`${WURZEL}strecken/${brauchtId(id)}.json`, d); };
const streckenImportSpeichern = (liste) => { katalogVerwerfen(); return schreibe(STRECKEN_IMPORT, liste); };
// Nimmt eine Strecke aus der importierten Liste, damit sie nach dem Löschen nicht wieder auftaucht.
async function streckeAusImportEntfernen(id) {
  const liste = (await leseJson(STRECKEN_IMPORT)) || [];
  const rest = liste.filter((s) => s.id !== id);
  if (rest.length !== liste.length) await streckenImportSpeichern(rest);
}
const streckeLoeschen = (id) => { katalogVerwerfen(); return blobDelete([`${WURZEL}strecken/${brauchtId(id)}.json`]); };
// Löscht Ergebnisse, Tabelle sowie Einstufungen und Strafen einer Serie.
async function serieDatenLoeschen(id) {
  const ergebnisse = (await blobList(`${WURZEL}ergebnisse/${brauchtId(id)}/`)).map((b) => b.pathname);
  await blobDelete([...ergebnisse, `${WURZEL}tabellen/${id}.json`, `${WURZEL}privat/${id}.json`]);
}

const tabelleLesen = (serie) => leseJson(`${WURZEL}tabellen/${brauchtId(serie)}.json`);
const privatLesen = async (serie) => (await leseJson(`${WURZEL}privat/${brauchtId(serie)}.json`)) || { einstufung: {}, strafen: [] };
const privatSchreiben = (serie, d) => schreibe(`${WURZEL}privat/${brauchtId(serie)}.json`, d);
// Strafen, Einstufungen und Urteile einer Serie liegen in einer Datei. Änderungen daran laufen deshalb immer hierüber.
const privatAendern = (serie, aendern) => jsonAendern(`${WURZEL}privat/${brauchtId(serie)}.json`, (p) => aendern({ einstufung: {}, strafen: [], ...p }), () => ({}));
const ergebnisseLesen = (serie) => ordner(`${WURZEL}ergebnisse/${brauchtId(serie)}/`);
const ergebnisSpeichern = (serie, e) => schreibe(`${WURZEL}ergebnisse/${brauchtId(serie)}/${e.id}.json`, e);
const ergebnisLoeschen = (serie, id) => {
  if (!/^\d+$/.test(String(id))) throw new Hinweis("Ungültiges Ergebnis.");
  return blobDelete([`${WURZEL}ergebnisse/${brauchtId(serie)}/${id}.json`]);
};

// Rechnet die öffentliche Tabelle aus allen Ergebnissen, Einstufungen und Strafen neu.
// rennen: alle Rennen, damit Sichtungsrennen herausfallen. Ohne Angabe zählt jedes Ergebnis.
async function tabelleNeu(serie, regeln, alleErgebnisse, rennen) {
  const pfad = `${WURZEL}tabellen/${brauchtId(serie)}.json`;
  const ergebnisse = wertungsErgebnisse(alleErgebnisse, rennen, serie);
  if (!ergebnisse.length) return blobDelete([pfad]);
  const { warnungen, ...oeffentlich } = berechneTabelle(ergebnisse, regeln, { ...(await privatLesen(serie)), pid: fahrerKennung });
  await schreibe(pfad, oeffentlich);
  return warnungen;
}

module.exports = { ueberGrenze, rennenTitel, pruefePartner, oeffentlichePartner, partnerSpeichern, hinweiseAnhaengen, streckeZumRennen, istSichtung, wertungsErgebnisse, sichtungVorschlag, SICHTUNG_STANDARD, SICHTUNG_FELDER,pruefungNachRennen, streckenZusammen, streckenImportSpeichern, streckeAusImportEntfernen, datumPlus, rennenOhneErgebnis, wirksamerStatus, pruefeStrecke, streckeSpeichern, streckeLoeschen, serieDatenLoeschen, pruefeBild, bildTyp, einstellungenSpeichern, bildSpeichern, bildLesen, bildLoeschen, abgleichen, ordner, Hinweis, istId, brauchtId, slug, pruefeSerie, pruefeRennen, oeffentlichesRennen, neueRennenId, katalog, katalogVerwerfen, serieSpeichern, rennenSpeichern, serieLoeschen, rennenLoeschen, tabelleLesen, privatLesen, privatSchreiben, privatAendern, jsonAendern, nochAktuell, nichtUeberschreiben, konflikt, ergebnisseLesen, ergebnisSpeichern, ergebnisLoeschen, tabelleNeu };
