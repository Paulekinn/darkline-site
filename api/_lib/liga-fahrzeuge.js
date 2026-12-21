// Fahrzeugwahl in einer Season: Bei der Anmeldung wählt jeder Fahrer sein Modell aus der Liste der Season.
// Wechsel während der Season: so viele frei, wie die Season erlaubt, jeder weitere nur mit Zustimmung der Rennleitung.
// Je Fahrer und Season eine Datei: liga/daten/fahrzeuge/<serie>/<discordId>.json
//   { modell, seit, wechsel: [{ von, nach, zeit, art: "frei"|"genehmigt"|"rennleitung" }], antrag: { nach, grund, seit } | null }
const { blobInhalte, blobDelete, blobGet } = require("./blob");
const D = require("./liga-daten");
const { Hinweis } = D;

const WURZEL = "liga/daten/fahrzeuge/";
const pfad = (serieId, discordId) => `${WURZEL}${D.brauchtId(serieId)}/${D.brauchtId(discordId)}.json`;
const MAX_MODELLE = 150;

// Liste der erlaubten Modelle aus dem Admin-Formular: eine Zeile je Modell, doppelte fallen weg.
function pruefeModelle(eingabe) {
  const liste = (Array.isArray(eingabe) ? eingabe : String(eingabe || "").split(/\r?\n/)).map((x) => String(x).trim().replace(/\s+/g, " ").slice(0, 60)).filter(Boolean);
  // Bei doppelten Einträgen gilt die erste Schreibweise.
  const eindeutig = liste.filter((m, i) => liste.findIndex((x) => x.toLowerCase() === m.toLowerCase()) === i);
  if (eindeutig.length > MAX_MODELLE) throw new Hinweis(`Bitte höchstens ${MAX_MODELLE} Fahrzeuge eintragen.`);
  return eindeutig;
}

// Automatische Fahrzeugliste: Sind Klassen gewählt, gelten alle passenden Fahrzeuge aus Garage 61 plus die Zusätze von Hand.
// begrenzt: Neue Fahrzeuge füllen nur bis zur iRacing-Grenze auf, der Rest steht in „modelleWartend“. Was schon erlaubt war, bleibt.
// Liefert die Serie mit neuer Liste „modelle“, oder unverändert, wenn sich nichts geändert hat oder keine Klassen gewählt sind.
async function automatisch(serie, fahrzeuge, begrenzt) {
  if (!(serie.modelleKlassen || []).length) return serie;
  const namen = fahrzeuge || [...(await require("./g61").cars()).values()];
  const { passende, MAX_JE_RENNEN } = require("./fahrzeugklassen");
  const zusatz = serie.modelleZusatz || [];
  let auswahl = passende(serie.modelleKlassen, namen, serie.modelleAusschluss), wartend = [];
  // Ohne Stand gab es noch keine errechnete Liste, dann gilt die ganze Klasse.
  if (begrenzt && serie.modelleStand) {
    const klein = (liste) => new Set(liste.map((m) => m.toLowerCase()));
    const bisher = klein([...(serie.modelle || []), ...zusatz]);
    const neu = auswahl.filter((m) => !bisher.has(m.toLowerCase()));
    const belegt = klein([...auswahl.filter((m) => bisher.has(m.toLowerCase())), ...zusatz]).size;
    wartend = neu.slice(Math.max(0, MAX_JE_RENNEN - belegt));
    auswahl = auswahl.filter((m) => !wartend.includes(m));
  }
  const modelle = pruefeModelle([...auswahl, ...zusatz]);
  const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b || []);
  if (serie.modelleStand && gleich(modelle, serie.modelle) && gleich(wartend, serie.modelleWartend)) return serie;
  const { modelleWartend, ...rest } = serie;
  return { ...rest, modelle, ...(wartend.length ? { modelleWartend: wartend } : {}), modelleStand: serie.modelleStand && gleich(modelle, serie.modelle) ? serie.modelleStand : new Date().toISOString() };
}

// Hinweis für das Cockpit, wenn eine Season mehr Fahrzeuge erlaubt, als iRacing in einem Rennen zulässt
function grenzHinweis(serie) {
  const { MAX_JE_RENNEN } = require("./fahrzeugklassen"), zahl = (serie.modelle || []).length;
  return zahl > MAX_JE_RENNEN ? `Achtung: ${zahl} Fahrzeuge sind erlaubt, iRacing lässt in einem Hosted-Rennen nur ${MAX_JE_RENNEN} zu. Bitte ${zahl - MAX_JE_RENNEN} sperren.` : "";
}

// Täglicher Abgleich (api/liga.js): neue Fahrzeuge kommen bis zur iRacing-Grenze dazu, weggefallene fliegen raus. Beendete Serien bleiben, wie sie sind.
// Bereits gemeldete Fahrer behalten ihr Modell, auch wenn es aus der Liste fällt.
async function alleAbgleichen() {
  const { serien } = await D.katalog(true, true);
  const betroffen = serien.filter((s) => s.status !== "beendet" && (s.modelleKlassen || []).length);
  if (!betroffen.length) return 0;
  const namen = [...(await require("./g61").cars()).values()];
  let geaendert = 0;
  for (const s of betroffen) {
    const roh = JSON.parse((await blobGet(`liga/daten/serien/${D.brauchtId(s.id)}.json`)) || "null");
    if (!roh) continue;
    const neu = await automatisch(roh, namen, true);
    if (neu !== roh) { await D.serieSpeichern(s.id, neu); geaendert++; }
  }
  return geaendert;
}

// Ob ein Fahrzeug aus der iRacing-Datei dem gemeldeten Modell entspricht. Groß- und Kleinschreibung, Leer- und Sonderzeichen zählen nicht.
// Bewusst kein „enthält“: „BMW M4 GT3“ und „BMW M4 GT3 EVO“ sind verschiedene Autos. Im Zweifel prüft die Rennleitung.
const kern = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
const gleichesModell = (a, b) => !!kern(a) && kern(a) === kern(b);

function modellPruefen(serie, modell) {
  const liste = serie.modelle || [];
  if (!liste.length) return "";
  // Auch die Schreibweise aus der iRacing-Datei wird erkannt, etwa beim nachträglichen Genehmigen.
  const treffer = liste.find((m) => m === modell) || liste.find((m) => gleichesModell(m, modell));
  if (!treffer) throw new Hinweis("Bitte wähle dein Fahrzeug für diese Season aus.");
  return treffer;
}
// Multiclass: Das gewählte Fahrzeug muss zur gewählten Fahrzeugklasse passen (soweit die Zuordnung es kennt).
function klassePruefen(serie, modell, klasse) {
  if (!modell || !klasse) return;
  const gehoert = require("./fahrzeugklassen").zuordnen(serie.fahrzeugklassen || [], serie.modelle || [])[modellPruefen(serie, modell)];
  if (gehoert && gehoert !== klasse) throw new Hinweis(`Der ${modell} gehört zur Klasse ${gehoert}. Bitte wähle ein Fahrzeug aus der Klasse ${klasse}.`);
}
// Begründung zu einem Antrag (Fahrzeug oder Startnummer): Pflicht, damit die Rennleitung entscheiden kann, ohne nachzufragen.
function begruendung(text) {
  const grund = String(text || "").trim().replace(/\s+/g, " ").slice(0, 300);
  if (grund.length < 5) throw new Hinweis("Bitte schreib eine kurze Begründung dazu. Siehst du kein Feld dafür, lade die Seite einmal neu.");
  return grund;
}
const freiUebrig = (serie, eintrag) => Math.max(0, (serie.freieWechsel || 0) - ((eintrag && eintrag.wechsel) || []).filter((w) => w.art === "frei").length);

const lesen = async (serieId, discordId) => { const t = await blobGet(pfad(serieId, discordId)); return t ? JSON.parse(t) : null; };
// Alle Fahrzeuge einer Season: Map discordId → Eintrag
const derSerie = async (serieId) => new Map((await blobInhalte(`${WURZEL}${D.brauchtId(serieId)}/`)).map(([p, t]) => [p.split("/").pop().replace(/\.json$/, ""), JSON.parse(t)]));
// Offene Anträge aller Seasons für das Cockpit
async function offeneAntraege() {
  return (await blobInhalte(WURZEL)).map(([p, t]) => { const [serie, datei] = p.slice(WURZEL.length).split("/"); return { serie, discordId: datei.replace(/\.json$/, ""), ...JSON.parse(t) }; }).filter((e) => e.antrag);
}

// Bei der Anmeldung zur Season
// name: iRacing-Name des Fahrers, damit das Cockpit Anträge ohne weitere Abfrage zeigen kann
function waehlen(serie, discordId, modell, name) {
  const gewaehlt = modellPruefen(serie, modell);
  if (!gewaehlt) return null;
  return D.jsonAendern(pfad(serie.id, discordId), (alt) => (alt ? undefined : { name: String(name || "").slice(0, 80), modell: gewaehlt, seit: new Date().toISOString(), wechsel: [], antrag: null }));
}

// Wechselwunsch des Fahrers: frei, solange die Season das erlaubt, sonst als Antrag an die Rennleitung.
// Ein Antrag braucht eine Begründung, ein freier Wechsel nicht.
// Liefert { art: "frei"|"antrag"|"zurueck"|"gleich", eintrag }
async function wechseln(serie, discordId, modell, grund) {
  const nach = modellPruefen(serie, modell);
  if (!nach) throw new Hinweis("In dieser Season gibt es keine Fahrzeugwahl.");
  let art = "gleich";
  const eintrag = await D.jsonAendern(pfad(serie.id, discordId), (alt) => {
    if (!alt) throw new Hinweis("Du bist für diese Season nicht angemeldet.");
    if (nach === alt.modell) { art = alt.antrag ? "zurueck" : "gleich"; return alt.antrag ? { ...alt, antrag: null } : undefined; }
    if (freiUebrig(serie, alt) > 0) { art = "frei"; return { ...alt, modell: nach, antrag: null, wechsel: [...(alt.wechsel || []), { von: alt.modell, nach, zeit: new Date().toISOString(), art: "frei" }] }; }
    art = "antrag";
    return { ...alt, antrag: { nach, grund: begruendung(grund), seit: new Date().toISOString() } };
  });
  return { art, eintrag };
}

// Entscheidung der Rennleitung über einen Antrag
function entscheiden(serie, discordId, ja) {
  return D.jsonAendern(pfad(serie.id, discordId), (alt) => {
    if (!alt || !alt.antrag) throw new Hinweis("Dieser Antrag liegt nicht mehr vor.");
    if (!ja) return { ...alt, antrag: null };
    return { ...alt, modell: alt.antrag.nach, antrag: null, wechsel: [...(alt.wechsel || []), { von: alt.modell, nach: alt.antrag.nach, zeit: new Date().toISOString(), art: "genehmigt" }] };
  });
}

// Die Rennleitung setzt das Fahrzeug direkt, etwa nach einem genehmigten Wechsel im Rennen.
function setzen(serie, discordId, modell) {
  const nach = modellPruefen(serie, modell);
  if (!nach) throw new Hinweis("In dieser Season gibt es keine Fahrzeugwahl.");
  return D.jsonAendern(pfad(serie.id, discordId), (alt) => {
    if (alt && alt.modell === nach) return alt.antrag ? { ...alt, antrag: null } : undefined;
    return { ...(alt || {}), modell: nach, seit: (alt && alt.seit) || new Date().toISOString(), antrag: null, wechsel: alt ? [...(alt.wechsel || []), { von: alt.modell, nach, zeit: new Date().toISOString(), art: "rennleitung" }] : [] };
  });
}

const loeschen = (serieId, discordId) => blobDelete([pfad(serieId, discordId)]);

// Fahrer im Ergebnis mit einem anderen Auto als gemeldet. discordVon: Map iRacing-ID → Discord-ID, fahrzeuge: Map Discord-ID → Eintrag
function abweichungen(ergebnis, discordVon, fahrzeuge) {
  return ergebnis.fahrer.flatMap((f) => {
    const eintrag = fahrzeuge.get(discordVon.get(String(f.cust)));
    if (!eintrag || !f.fahrzeug || gleichesModell(f.fahrzeug, eintrag.modell)) return [];
    return [{ name: f.name, cust: f.cust, discordId: discordVon.get(String(f.cust)), gemeldet: eintrag.modell, gefahren: f.fahrzeug }];
  });
}

module.exports = { begruendung, grenzHinweis, klassePruefen, automatisch, alleAbgleichen, pruefeModelle, gleichesModell, modellPruefen, freiUebrig, lesen, derSerie, offeneAntraege, waehlen, wechseln, entscheiden, setzen, loeschen, abweichungen };
