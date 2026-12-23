// Strafenkatalog (Anlage A, Stand 1.2.0 vom 15.12.2026). Die Rennleitung kann ihn selbst bearbeiten, ohne Livegang. Ohne gespeicherte Fassung gilt der Stand des PDFs.
const { blobGet, blobPut } = require("./blob");
const { Hinweis } = require("./liga-daten");
const { nummerVergleich, ordneReglement } = require("../../assets/liga-reglement-format.js");

const PFAD = "liga/daten/strafenkatalog.json";
const REGLEMENT_PFAD = "liga/daten/reglement.json";
const FLAGGEN_PFAD = "liga/daten/flaggen.json";
const VW = "Verwarnung";
// sp: Strafpunkte, die zusätzlich zur Strafe aufs Strafpunktekonto kommen (Reglement 8.5). Leer heißt: im Katalog nicht festgelegt.
const z = (nr, vergehen, erklaerung, min, max = "", hinweis = "", kommentar = "", sp = "") => ({ nr, vergehen, erklaerung, min, max, sp, hinweis, kommentar });

const STANDARD = {
  stand: "2026-12-15",
  eintraege: [
    z("01.0", "Anschieben eines Teilnehmers", "ohne Vorteil, TN ohne Schaden", "Verwarnung (s/w Flagge)", "5 Sek.", "", "", "0"),
    z("01.1", "", "mit Vorteil, TN ohne Schaden / mit Schaden", "5 Sek.", "10 Sek.", "Je nach Situation", "Position zurückgeben wenn möglich", "1"),
    z("01.2", "", "Wiederholungsfall, TN unabhängig", "10 Sek.", "20 Sek.", "Strafmaß erhöhen"),
    z("02.0", "Abdrängen von der Strecke", "eines anderen Teilnehmers; Unabsichtlich / ohne Vorteil / ohne Schaden", "Verwarnung (s/w Flagge)", "10 Sek.", "Je nach Situation", "", "0"),
    z("02.1", "", "Abdrängen mit Vorteil / mit Schaden", "10 Sek.", "20 Sek.", "Je nach Situation"),
    z("02.2", "", "Wiederholungsfall; TN unabhängig", "30 Sek.", "DQ", "Max. Strafe", "", "2-5"),
    z("03.0", "Behinderung", "(Q1+2) In der Qualifikation", "+ 3 Plätze", "BS", "", "", "0-4"),
    z("03.1", "", "(R) Versehentlich / Gefährlich", VW, "5 Sek.", "", "", "0"),
    z("03.2", "", "(R) Wiederholungsfall; TN unabhängig", "10 Sek.", "20 Sek.", "Max. Strafe", "", "Verw."),
    z("04.0", "Kollision", "Verursachen einer Kollision", "5 Sek.", "10 Sek.", "", "z.B. Divebombs"),
    z("04.1", "", "Wiederholungsfall, TN unabhängig", "10 Sek.", "30 Sek.", "Max. Strafe", "", "1"),
    z("05.0", "Unsportliches Verhalten", "Versuch eines absichtlichen Unfalls", VW, "10 Sek.", "", "", "0"),
    z("05.1", "", "Wiederholungsfall; TN unabhängig", "DQ", "", "", "", "5"),
    z("05.2", "", "Verursachen eines Unfalls", "DQ", "", "", "", "5"),
    z("05.3", "", "Wiederholungsfall; TN unabhängig", "DQ", "S&H 60 Sek.", "Max. Strafe", "Serienausschluss prüfen!", "5"),
    z("06.0", "Unsafe Rejoin", "Unsafe Rejoin", VW, "10 Sek.", "", "", "Verw."),
    z("06.1", "", "Unsafe Rejoin mit Kontakt", "30 Sek.", "S&H 60 Sek.", "", "Bei Wiederholung, DQ", "2-5"),
    z("07.0", "Gefahrensituation", "Gefahrensituation nicht richtig gehandhabt", VW, "30 Sek.", "", "Keine Bremsbereitschaft, Überholen, Verunfallen"),
    z("08.0", "Blaue Flaggen", "Einfache Missachtung blauer Flaggen", VW, "5 Sek."),
    z("08.1", "", "Wiederholungsfall; TN unabhängig", "10 Sek.", "30 Sek."),
    z("09.0", "Zurückrunden", "Erfolgloser Versuch des Zurückrundens ohne Kollision", VW, "5 Sek."),
    z("09.1", "", "mit Kollision", "10 Sek.", "DT"),
    z("10.0", "Einführungsrunde", "Unerlaubtes Überholen", VW, "5 Sek.", "", "Bei Kollisionsvermeidung nichts"),
    z("10.1", "", "Zurückfallen in der Formation", VW, "5 Sek."),
    z("11.0", "Startphase", "Startformation verlassen", "10 Sek.", "DT"),
    z("11.1", "", "Bewegung vor Startsignal", "10 Sek.", "DT"),
    z("12.0", "Chat / Voice", "Beleidigung, Bedrohung", VW, "30 Sek.", "", "Je nach Härte / Wiederholung DQ"),
    z("12.1", "", "Benutzung im Rennen", VW, "DT"),
    z("13.0", "Boxenstopp", "Kein ordnungsgemäßer Räderwechsel", "30 Sek.", "", "", "", "0"),
    z("13.1", "", "Pflichtstopp außerhalb des Boxenstoppfensters", "30 Sek.", "", "", "", "0"),
    z("13.2", "", "Nicht absolvierter Pflichtboxenstopp", "DQ"),
    z("14.0", "Safety Car", "Versehentliches, sofort korrigiertes Überholen", VW, "5 Sek.", "", "", "0"),
    z("14.1", "", "Überholen unter SC mit Positionsgewinn", "30 Sek.", "DQ", "", "", "2-5"),
    z("14.2", "", "Vorsätzliches Überholen mehrerer TN", "DQ", "", "", "", "5"),
    z("15.1", "Full Course Yellow", "Pit-Limiter nicht aktiviert", VW, "30 Sek.", "", "RT berücksichtigen"),
    z("15.2", "", "Pflichtboxenstopp während FCY", "30 Sek."),
    z("15.3", "", "Strafe/n während FCY angetreten", "15 Sek."),
    // 16 war eine Doppelung von 12 (Chat / Voice), seit 2026-12-17 entfernt. Die Nummern danach bleiben wie im PDF.
    z("17.0", "Track Limits", "Nichteinhaltung der Streckenbegrenzung", VW, "DQ", "17x DT, 25x DQ", "", "0"),
    z("17.1", "", "mit Vorteil", "10 Sek.", "", "", "", "0"),
    z("18.0", "Verwarnungen", "2 Verwarnungen", "", "", "", "Verwarnung nur Renntag", "1"),
  ],
  strafpunkte: [["Verwarnung", 0], ["05s Zeitstrafe", 0], ["10s Zeitstrafe", 1], ["30s Zeitstrafe", 2], ["60s Zeitstrafe", 4], ["BS", 4], ["DT", 3], ["S&G", 3], ["S&H 10s", 3], ["S&H 20s", 4], ["S&H 30s", 4], ["S&H 60s", 5], ["DQ", 5]].map(([strafe, punkte]) => ({ strafe, punkte })),
};

const text = (v, max) => String(v ?? "").trim().slice(0, max);

function pruefeKatalog(e, jetzt = new Date()) {
  const eintraege = (Array.isArray(e && e.eintraege) ? e.eintraege : []).map((x) => ({ nr: text(x.nr, 10), vergehen: text(x.vergehen, 80), erklaerung: text(x.erklaerung, 200), min: text(x.min, 40), max: text(x.max, 40), sp: text(x.sp, 10), hinweis: text(x.hinweis, 80), kommentar: text(x.kommentar, 120) }));
  const strafpunkte = (Array.isArray(e && e.strafpunkte) ? e.strafpunkte : []).map((x) => ({ strafe: text(x.strafe, 40), punkte: Number(String(x.punkte ?? "").trim() || NaN) }));
  if (!eintraege.length) throw new Hinweis("Der Strafenkatalog braucht mindestens einen Eintrag.");
  if (eintraege.length > 300 || strafpunkte.length > 60) throw new Hinweis("Der Strafenkatalog ist zu lang.");
  if (eintraege.some((x) => !x.nr)) throw new Hinweis("Jeder Eintrag im Strafenkatalog braucht eine Nummer.");
  const doppelt = eintraege.map((x) => x.nr).find((n, i, l) => l.indexOf(n) !== i);
  if (doppelt) throw new Hinweis(`Die Nummer ${doppelt} steht mehrfach im Strafenkatalog.`);
  if (strafpunkte.some((x) => !x.strafe || !Number.isInteger(x.punkte) || x.punkte < 0 || x.punkte > 100)) throw new Hinweis("Bitte gib bei jeder Strafe einen Namen und die Punkte als ganze Zahl von 0 bis 100 an.");
  return { stand: jetzt.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }), eintraege: sortiert(eintraege), strafpunkte };
}

const sortiert = (liste) => [...liste].sort((a, b) => nummerVergleich(a.nr, b.nr));

// Das Reglement wird als Text mit einfachen Zeichen gespeichert, siehe liga-reglement-format.js.
function pruefeReglement(e, jetzt = new Date()) {
  const abschnitte = (Array.isArray(e && e.abschnitte) ? e.abschnitte : []).map((h) => ({ nr: text(h.nr, 10), titel: text(h.titel, 120), unter: sortiert((Array.isArray(h.unter) ? h.unter : []).map((u) => ({ nr: text(u.nr, 10), titel: text(u.titel, 120), text: text(u.text, 20000) }))) }));
  if (!abschnitte.length) throw new Hinweis("Das Reglement braucht mindestens einen Abschnitt.");
  ordneReglement({ abschnitte });
  if (abschnitte.length > 40 || abschnitte.some((h) => h.unter.length > 60)) throw new Hinweis("Das Reglement hat zu viele Abschnitte.");
  if (abschnitte.some((h) => !h.nr || !h.titel || h.unter.some((u) => !u.nr || !u.titel))) throw new Hinweis("Jeder Abschnitt braucht eine Nummer und einen Titel.");
  const doppelt = (l) => l.find((n, i) => l.indexOf(n) !== i);
  const gleich = doppelt(abschnitte.map((h) => h.nr)) || doppelt(abschnitte.flatMap((h) => h.unter.map((u) => u.nr)));
  if (gleich) throw new Hinweis(`Die Nummer ${gleich} steht mehrfach im Reglement.`);
  const version = text(e.version, 20);
  if (!version) throw new Hinweis("Bitte gib eine Versionsnummer an.");
  return { titel: text(e.titel, 120) || "Offizielles Serienreglement", version, stand: jetzt.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }), abschnitte: abschnitte.map(({ offen, ...h }) => h) };
}

// Anlage C: Flaggensignale. Die Nummern (C.1, C.2 …) vergibt die Anzeige, gespeichert werden nur Titel und Text.
// Die Art bestimmt das Flaggenbild, sie muss eine der bekannten sein.
const FLAGGEN_ARTEN = ["gruen", "gelb", "blau", "schwarzweiss", "schwarz", "orange", "weiss", "rot", "ziel", "fcy", "sc"];
const FLAGGEN_STANDARD = {
  stand: "2026-12-15",
  allgemein: "Flaggen informieren die Teilnehmer über den Zustand der Strecke, den Rennverlauf oder eine Anweisung an ein einzelnes Fahrzeug. Ihre Bedeutung kann je nach Rennserie und Simulation abweichen.",
  flaggen: [
    ["gruen", "Grüne Flagge", "Die Strecke ist frei. Nach einer gelben Flagge kennzeichnet Grün das Ende des Gefahrenbereichs. Die grüne Flagge kann auch den Start oder die Wiederaufnahme eines Rennens anzeigen."],
    ["gelb", "Gelbe Flagge", "Im folgenden Streckenabschnitt besteht Gefahr, etwa durch ein verunfalltes Fahrzeug oder Trümmer auf der Fahrbahn. Gelb bedeutet, das Tempo zu reduzieren, auf mögliche Hindernisse zu achten und nicht zu überholen."],
    ["blau", "Blaue Flagge", "Ein schnelleres Fahrzeug nähert sich von hinten. Im Rennen kündigt die blaue Flagge meist eine Überrundung an. Im Training oder in der Qualifikation kann sie auf einen Teilnehmer auf einer schnellen Runde hinweisen."],
    ["schwarz", "Schwarze Flagge", "Im FIA-Rundstreckensport fordert die schwarze Flagge zusammen mit der Startnummer den betroffenen Teilnehmer auf, an der Box anzuhalten. In iRacing kann sie eine Warnung oder eine Strafe anzeigen. Die eingeblendete Meldung nennt die konkrete Maßnahme."],
    ["orange", "Schwarze Flagge mit orangefarbenem Kreis", "Ein Schaden oder technischer Defekt am Fahrzeug gefährdet den Teilnehmer oder andere. Die Flagge fordert den betroffenen Teilnehmer auf, die Box zur Reparatur anzufahren. Ein Beispiel ist ein loses Karosserieteil."],
    ["weiss", "Weiße Flagge", "Im FIA-Rundstreckensport warnt die weiße Flagge vor einem deutlich langsameren Fahrzeug im nächsten Streckenabschnitt. In iRacing zeigt sie an der Start-/Ziellinie den Beginn der letzten Rennrunde an."],
    ["ziel", "Zielflagge", "Die schwarz-weiß karierte Flagge zeigt das Ende einer Sitzung an. Im Rennen markiert sie für jeden Teilnehmer beim Überqueren der Ziellinie das Ende seines Rennens."],
    ["fcy", "Full Course Yellow (FCY)", "Full Course Yellow bedeutet, dass auf der gesamten Strecke gleichzeitig Gelb gilt. Alle Teilnehmer fahren mit einem vorgegebenen reduzierten Tempo. So können Einsatzkräfte etwa Trümmer entfernen, während das Feld weiterfährt. Die Fahrzeuge bleiben auf der Strecke verteilt. Da alle das gleiche Tempo fahren, bleiben die Zeitabstände weitgehend erhalten."],
    ["sc", "Safety Car (SC)", "Das Safety Car ist ein Sicherheitsfahrzeug, das bei einer Gefahrenlage auf die Strecke fährt und das Tempo vorgibt. Das Fahrerfeld sammelt sich dahinter. So entsteht zwischen dem Ende der Fahrzeugkolonne und dem Safety Car eine größere Lücke für Bergungsarbeiten. Anders als bei einer FCY rückt das Feld hinter dem Safety Car zusammen. Die zuvor herausgefahrenen Zeitabstände verkleinern sich oder gehen ganz verloren."],
  ].map(([art, titel, t]) => ({ art, titel, text: t })),
  missachtung: "Wer ein Flaggensignal missachtet, kann andere Teilnehmer und Einsatzkräfte gefährden. Ein Beispiel ist ein Überholmanöver unter Gelb, während die Strecke hinter einer Kurve teilweise blockiert ist.",
};

function pruefeFlaggen(e, jetzt = new Date()) {
  const flaggen = (Array.isArray(e && e.flaggen) ? e.flaggen : []).map((x) => ({ art: text(x.art, 20), titel: text(x.titel, 80), text: text(x.text, 2000) }));
  if (!flaggen.length) throw new Hinweis("Anlage C braucht mindestens eine Flagge.");
  if (flaggen.length > 20) throw new Hinweis("Anlage C hat zu viele Flaggen.");
  if (flaggen.some((x) => !FLAGGEN_ARTEN.includes(x.art))) throw new Hinweis("Bitte wähle bei jeder Flagge ein Flaggenbild aus.");
  if (flaggen.some((x) => !x.titel || !x.text)) throw new Hinweis("Jede Flagge braucht einen Titel und eine Erklärung.");
  return { stand: jetzt.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }), allgemein: text(e.allgemein, 3000), flaggen, missachtung: text(e.missachtung, 3000) };
}

// Ohne gespeicherte Fassung gilt der Stand des Dokuments vom 15.12.2026.
async function flaggenLesen() {
  const t = await blobGet(FLAGGEN_PFAD);
  return t ? JSON.parse(t) : FLAGGEN_STANDARD;
}
const flaggenSpeichern = (f) => blobPut(FLAGGEN_PFAD, JSON.stringify(f), "application/json");

async function katalogLesen() {
  const t = await blobGet(PFAD);
  const k = t ? JSON.parse(t) : STANDARD;
  return { ...k, eintraege: sortiert(k.eintraege) };
}
const katalogSpeichern = (k) => blobPut(PFAD, JSON.stringify(k), "application/json");

// null heißt: Es gilt die Fassung aus dem PDF, die mit der Seite ausgeliefert wird (assets/liga-reglement.js).
// Eine im Cockpit gespeicherte Fassung gilt nur, solange ihre Version nicht älter ist als die mitgelieferte.
// So setzt sich ein neues PDF-Reglement durch, ohne dass jemand die alte Fassung im Cockpit löschen muss.
const MITGELIEFERT = require("../../assets/liga-reglement.js");
async function reglementLesen() {
  const t = await blobGet(REGLEMENT_PFAD);
  const r = t ? JSON.parse(t) : null;
  return r && nummerVergleich(r.version, MITGELIEFERT.version) >= 0 ? r : null;
}
const reglementSpeichern = (r) => blobPut(REGLEMENT_PFAD, JSON.stringify(r), "application/json");

// Anlage B: erlaubte Fahrzeuge je Season, nach Fahrzeugklasse gruppiert. Beendete Seasons und Entwürfe fehlen.
// Die Liste kommt aus der Season (automatisch aus Garage 61 oder von Hand), sie muss hier nicht gepflegt werden.
function fahrzeugUebersicht(serien) {
  const { zuordnen } = require("./fahrzeugklassen");
  return serien.filter((s) => !s.entwurf && s.status !== "beendet" && (s.modelle || []).length).map((s) => {
    const klassen = s.fahrzeugklassen || [];
    const zu = zuordnen(klassen, s.modelle);
    const je = new Map(klassen.map((k) => [k, []]));
    s.modelle.forEach((m) => {
      const k = klassen.length === 1 ? klassen[0] : zu[m] || "Weitere Fahrzeuge";
      if (!je.has(k)) je.set(k, []);
      je.get(k).push(m);
    });
    return { id: s.id, name: s.name, typ: s.typ || "liga", status: s.status, klassen: [...je].filter(([, l]) => l.length).map(([klasse, modelle]) => ({ klasse, modelle: modelle.sort((a, b) => a.localeCompare(b, "de")) })) };
  });
}

async function regeln(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Nicht erlaubt" });
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=120");
  const [katalog, reglement, fahrzeuge, flaggen] = await Promise.all([katalogLesen(), reglementLesen(), require("./liga-daten").katalog(false).then((k) => fahrzeugUebersicht(k.serien)).catch(() => []), flaggenLesen()]);
  return res.status(200).json({ katalog, reglement, fahrzeuge, flaggen });
}

module.exports = { STANDARD, pruefeKatalog, pruefeReglement, katalogLesen, katalogSpeichern, reglementLesen, reglementSpeichern, regeln, fahrzeugUebersicht, FLAGGEN_ARTEN, FLAGGEN_STANDARD, pruefeFlaggen, flaggenLesen, flaggenSpeichern };
