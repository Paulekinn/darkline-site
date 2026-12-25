// Strafenkatalog (Anlage A). Die Rennleitung kann ihn selbst bearbeiten, ohne Livegang. Ohne gespeicherte Fassung gilt der Stand des PDFs (liga-strafenkatalog.js).
const { blobGet, blobPut } = require("./blob");
const { Hinweis } = require("./liga-daten");
const { nummerVergleich, ordneReglement, strafenZu } = require("../../assets/liga-reglement-format.js");

const PFAD = "liga/daten/strafenkatalog.json";
const REGLEMENT_PFAD = "liga/daten/reglement.json";
const FLAGGEN_PFAD = "liga/daten/flaggen.json";
const STANDARD = require("./liga-strafenkatalog");

const text = (v, max) => String(v ?? "").trim().slice(0, max);

// Gruppennamen und Hinweise ändern sich nur, wenn Nummern nachrücken. Sonst gilt weiter die mitgelieferte Fassung und nichts wird gespeichert.
function katalogTexte(e) {
  const block = (h) => ({ titel: text(h && h.titel, 120), ...(h && h.text ? { text: text(h.text, 1000) } : {}), punkte: (Array.isArray(h && h.punkte) ? h.punkte : []).slice(0, 40).map((p) => [text(p && p[0], 120), text(p && p[1], 1500)]) });
  const neu = {
    gruppen: e.gruppen && typeof e.gruppen === "object" ? Object.fromEntries(Object.entries(e.gruppen).filter(([g]) => /^\d{1,3}$/.test(g)).map(([g, t]) => [g, text(t, 80)])) : STANDARD.gruppen,
    hinweise: Array.isArray(e.hinweise) ? e.hinweise.slice(0, 10).map(block) : STANDARD.hinweise,
    intern: e.intern ? block(e.intern) : STANDARD.intern,
  };
  return Object.fromEntries(Object.entries(neu).filter(([f, wert]) => JSON.stringify(wert) !== JSON.stringify(STANDARD[f])));
}

function pruefeKatalog(e, jetzt = new Date()) {
  const eintraege = (Array.isArray(e && e.eintraege) ? e.eintraege : []).map((x) => ({ id: text(x.id, 24) || text(x.nr, 10), nr: text(x.nr, 10), vergehen: text(x.vergehen, 80), abschnitt: text(x.abschnitt, 30), erklaerung: text(x.erklaerung, 500), min: text(x.min, 40), max: text(x.max, 40), sp: text(x.sp, 12), hinweis: text(x.hinweis, 300) }));
  const strafpunkte = (Array.isArray(e && e.strafpunkte) ? e.strafpunkte : []).map((x) => ({ strafe: text(x.strafe, 40), punkte: Number(String(x.punkte ?? "").trim() || NaN) }));
  // Eine noch offene Seite mit dem alten Katalog darf den neuen nicht überschreiben
  if (e && e.fassung !== STANDARD.fassung) throw new Hinweis("Der Strafenkatalog wurde inzwischen erneuert. Bitte lade die Seite neu und trag deine Änderung noch einmal ein.");
  if (!eintraege.length) throw new Hinweis("Der Strafenkatalog braucht mindestens einen Eintrag.");
  if (eintraege.length > 300 || strafpunkte.length > 60) throw new Hinweis("Der Strafenkatalog ist zu lang.");
  if (eintraege.some((x) => !x.nr)) throw new Hinweis("Jeder Eintrag im Strafenkatalog braucht eine Nummer.");
  const doppelt = eintraege.map((x) => x.nr).find((n, i, l) => l.indexOf(n) !== i);
  if (doppelt) throw new Hinweis(`Die Nummer ${doppelt} steht mehrfach im Strafenkatalog.`);
  if (new Set(eintraege.map((x) => x.id)).size !== eintraege.length) throw new Hinweis("Zwei Vergehen im Strafenkatalog haben dieselbe Kennung. Bitte lade die Seite neu.");
  if (strafpunkte.some((x) => !x.strafe || !Number.isInteger(x.punkte) || x.punkte < 0 || x.punkte > 100)) throw new Hinweis("Bitte gib bei jeder Strafe einen Namen und die Punkte als ganze Zahl von 0 bis 100 an.");
  return { fassung: STANDARD.fassung, stand: jetzt.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }), eintraege: sortiert(eintraege), strafpunkte, ...katalogTexte(e) };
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
const FLAGGEN_ARTEN = ["gruen", "gelb", "blau", "schwarzweiss", "schwarz", "orange", "weiss", "rot", "ziel", "sc"];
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
    ["sc", "Safety Car (SC)", "Das Safety Car ist ein Sicherheitsfahrzeug, das bei einer Gefahrenlage auf die Strecke fährt und das Tempo vorgibt. Das Fahrerfeld sammelt sich dahinter. So entsteht zwischen dem Ende der Fahrzeugkolonne und dem Safety Car eine größere Lücke für Bergungsarbeiten. Das Feld rückt hinter dem Safety Car zusammen. Die zuvor herausgefahrenen Zeitabstände verkleinern sich oder gehen ganz verloren."],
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

async function katalogCockpit() {
  const t = await blobGet(PFAD);
  // Gespeichertes aus einer älteren Fassung der Anlage A gilt nicht mehr, so setzt sich ein neues PDF durch.
  const gespeichert = t ? JSON.parse(t) : null;
  const k = gespeichert && gespeichert.fassung === STANDARD.fassung ? gespeichert : STANDARD;
  const { gruppen, hinweise, intern } = STANDARD;
  return { gruppen, hinweise, intern, ...k, eintraege: sortiert(k.eintraege.map((x) => ({ id: x.nr, ...x }))) };
}
// Öffentlich, ohne die Anleitung für Rennleitung und Stewards
async function katalogLesen() {
  const { intern, ...k } = await katalogCockpit();
  return k;
}
// Stimme oder Urteil: Steht das Vergehen fest, gibt es nur dessen Regelstrafe und erhöhte Strafe. bisher: unverändertes altes Urteil, das darf bleiben.
async function strafePruefen(u, bisher) {
  if (u.art === "kein-vergehen" || !u.vergehen) return;
  const gleich = (x) => x.art === u.art && (u.art !== "zeitstrafe" || x.sekunden === u.sekunden) && (u.art !== "strafpunkte" || x.punkte === u.punkte);
  if (bisher && bisher.vergehen === u.vergehen && gleich(bisher)) return;
  const k = (await katalogLesen()).eintraege.find((x) => x.id === u.vergehen), wahl = k ? strafenZu(k) : [];
  if (wahl.length && !wahl.some(gleich)) throw new Hinweis(`Für ${k.nr} ${k.vergehen} gibt es nur: ${wahl.map((x) => `${x.stufe} ${x.text}`).join(", ")}.`);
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

module.exports = { STANDARD, strafePruefen, pruefeKatalog, pruefeReglement, katalogLesen, katalogCockpit, katalogSpeichern, reglementLesen, reglementSpeichern, regeln, fahrzeugUebersicht, FLAGGEN_ARTEN, FLAGGEN_STANDARD, pruefeFlaggen, flaggenLesen, flaggenSpeichern };
