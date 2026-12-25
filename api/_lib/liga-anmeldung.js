// Fahrerbereich der Liga: Rechenlogik für Serien, Termine, Fristen, Starterliste und Warteliste (ohne Speicherzugriff).
//
// Alle Angaben stehen im Dateinamen leerer Dateien im privaten Blob-Speicher. Dadurch reicht eine einzige Abfrage,
// und gleichzeitige Anmeldungen können sich nicht überschreiben:
//   liga/serien/<serie>/<discordId>~<fahrzeugklasse>~<name>       für die ganze Serie gemeldet
//   liga/anmeldungen/<rennen>/<discordId>~<fahrzeugklasse>~<name> nur für dieses Rennen gemeldet
//   liga/abmeldungen/<rennen>/<discordId>                         als Serienfahrer von diesem Rennen abgemeldet
// Fahrzeugklasse und Name sind base64url-kodiert. Serienfahrer gehen vor Einzelmeldungen, sonst zählt die Upload-Zeit.
// Wer über die Platzzahl hinaus liegt, steht auf der Warteliste und rückt von selbst nach,
// weil die Listen bei jedem Abruf neu gebildet werden.
const { gueltig } = require("../../assets/liga-flaggen.js");

const PREFIX = "liga/";

const kodiere = (s) => Buffer.from(String(s || ""), "utf8").toString("base64url");
const dekodiere = (s) => Buffer.from(String(s || ""), "base64url").toString("utf8");

const anmeldungPfad = (rennenId, discordId, fahrzeugklasse, name) => `liga/anmeldungen/${rennenId}/${discordId}~${kodiere(fahrzeugklasse)}~${kodiere(name)}`;
const mitgliedPfad = (serieId, discordId, fahrzeugklasse, name) => `liga/serien/${serieId}/${discordId}~${kodiere(fahrzeugklasse)}~${kodiere(name)}`;
const abmeldungPfad = (rennenId, discordId) => `liga/abmeldungen/${rennenId}/${discordId}`;
const profilPfad = (discordId) => `liga/fahrer/${discordId}.json`;

// Macht aus einem Eintrag der Blob-Liste eine Meldung, andere Dateien ergeben null.
function leseEintrag(blob) {
  const pfad = blob.pathname || "";
  const zeit = new Date(blob.uploadedAt).getTime() || 0;
  let m = /^liga\/anmeldungen\/([^/]+)\/([^~/]+)~([^~/]*)~([^~/]*)$/.exec(pfad);
  if (m) return { typ: "rennen", pfad, rennenId: m[1], discordId: m[2], fahrzeugklasse: dekodiere(m[3]), name: dekodiere(m[4]), zeit };
  m = /^liga\/serien\/([^/]+)\/([^~/]+)~([^~/]*)~([^~/]*)$/.exec(pfad);
  if (m) return { typ: "serie", pfad, serieId: m[1], discordId: m[2], fahrzeugklasse: dekodiere(m[3]), name: dekodiere(m[4]), zeit };
  m = /^liga\/abmeldungen\/([^/]+)\/([^~/]+)$/.exec(pfad);
  if (m) return { typ: "abmeldung", pfad, rennenId: m[1], discordId: m[2], zeit };
  return null;
}

// Wandelt Datum (JJJJ-MM-TT) und Uhrzeit in deutscher Zeit in einen Zeitpunkt um, auch über die Zeitumstellung hinweg.
function berlinNachUtc(datum, zeit) {
  const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(datum || ""));
  const z = /^(\d{1,2})[:.](\d{2})/.exec(String(zeit || "").trim());
  if (!d || !z) return null;
  const wunsch = Date.UTC(+d[1], +d[2] - 1, +d[3], +z[1], +z[2]);
  const format = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
  const versatz = (t) => {
    const p = Object.fromEntries(format.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t;
  };
  const erste = wunsch - versatz(wunsch);
  return wunsch - versatz(erste);
}

// Renndauer aus Texten wie "60 min", "6h", "2:40h" oder "1h30". Ohne Angabe gelten zwei Stunden.
function dauerMinuten(text) {
  const t = String(text || "").toLowerCase().replace(",", ".").trim();
  let m;
  if ((m = /^(\d+)\s*[:.]\s*(\d{1,2})\s*h?/.exec(t))) return +m[1] * 60 + +m[2];
  if ((m = /^(\d+(?:\.\d+)?)\s*h[a-z]*\s*(\d+)?/.exec(t))) return Math.round(+m[1] * 60) + (+m[2] || 0);
  if ((m = /^(\d+)\s*m/.exec(t))) return +m[1];
  return 120;
}

// Training oder Quali in Minuten. Ohne Angabe, bei „Ja“ oder bei einer Uhrzeit wie „19:30“ zählt nichts dazu.
function abschnittMinuten(text) {
  const t = String(text || "").toLowerCase().trim();
  if (/^\d+$/.test(t)) return +t;
  return /^\d+(?:[.,]\d+)?\s*(?:m|h)/.test(t) || /^\d+\s*:\s*\d{1,2}\s*h/.test(t) ? dauerMinuten(t) : 0;
}

// Die eingetragene Startzeit ist der Serverstart: erst Training, dann Quali, dann das Rennen.
const sessionMinuten = (r) => abschnittMinuten(r.training) + abschnittMinuten(r.qualifying) + dauerMinuten(r.renndauer);

// Serienfahrer zuerst, innerhalb davon die früheste Meldung. Bei gleicher Zeit entscheidet die ID.
// klassenPlaetze { Fahrzeugklasse: Anzahl } begrenzt zusätzlich je Klasse, wer in einer vollen Klasse später kam, wartet.
// Plätze je Klasse gelten nur bei mehreren Fahrzeugklassen (ältere Seasons mit einer Klasse können noch einen Wert haben)
const kpVon = (serie) => (serie && (serie.fahrzeugklassen || []).length > 1 && serie.klassenPlaetze) || {};
function ordne(eintraege, plaetze, klassenPlaetze = {}) {
  const je = new Map();
  [...eintraege].sort((a, b) => (a.prio || 0) - (b.prio || 0) || a.zeit - b.zeit || a.discordId.localeCompare(b.discordId)).forEach((e) => { if (!je.has(e.discordId)) je.set(e.discordId, e); });
  const starter = [], warteliste = [], belegt = {};
  for (const e of je.values()) {
    const k = e.fahrzeugklasse || "", max = (klassenPlaetze || {})[k];
    if ((plaetze > 0 && starter.length >= plaetze) || (max > 0 && (belegt[k] || 0) >= max)) warteliste.push(e);
    else { starter.push(e); belegt[k] = (belegt[k] || 0) + 1; }
  }
  return { starter, warteliste };
}
// Wartelistenplatz: bei begrenzter Klasse zählt nur die eigene Klasse, denn nachrücken kann man nur dort.
function wartePlatz(warteliste, e, klassenPlaetze = {}) {
  const k = e.fahrzeugklasse || "";
  const liste = (klassenPlaetze || {})[k] > 0 ? warteliste.filter((x) => (x.fahrzeugklasse || "") === k) : warteliste;
  return liste.findIndex((x) => x.discordId === e.discordId) + 1;
}
// Warteliste einer Season nach den Startplätzen der Season oder den Plätzen je Klasse: Map Discord-ID → Platz (bei Klassengrenzen in der Klasse)
function serienWarteliste(serie, eintraege) {
  const kp = kpVon(serie);
  const gesamt = (serie && serie.startplaetze) || 0;
  if (!gesamt && !Object.keys(kp).length) return new Map();
  const { warteliste } = ordne(eintraege.filter((e) => e.typ === "serie" && e.serieId === serie.id), gesamt, kp);
  return new Map(warteliste.map((e) => [e.discordId, wartePlatz(warteliste, e, kp)]));
}
// Wer durch einen Austritt von der Warteliste in die Season nachrückt, bekommt eine Discord-Nachricht.
async function nachrueckerMelden(serie, vorher, nachher) {
  const davor = serienWarteliste(serie, vorher), danach = serienWarteliste(serie, nachher);
  const noch = new Set(nachher.filter((e) => e.typ === "serie" && e.serieId === serie.id).map((e) => e.discordId));
  const nachgerueckt = [...davor.keys()].filter((d) => noch.has(d) && !danach.has(d));
  const discord = require("./liga-discord");
  await Promise.all(nachgerueckt.map((d) => {
    const e = nachher.find((x) => x.typ === "serie" && x.serieId === serie.id && x.discordId === d);
    return discord.nachricht(d, `🏁 Ein Platz ist frei geworden: Du bist von der Warteliste nachgerückt und jetzt fest in **${serie.name}**${e && e.fahrzeugklasse ? ` (${e.fahrzeugklasse})` : ""} dabei. Alle Infos findest du im Fahrerbereich: https://darklineperformance.de/fahrerbereich`).catch(() => false);
  }));
  return nachgerueckt;
}
// Belegung der ganzen Season { plaetze, belegt, warteliste }, null ohne gemeinsame Grenze
function seasonBelegung(serie, anzahl) {
  const n = (serie && serie.startplaetze) || 0;
  return n > 0 ? { plaetze: n, belegt: Math.min(anzahl, n), warteliste: Math.max(0, anzahl - n) } : null;
}
// Belegung je Klasse: { Klasse: { plaetze, belegt, warteliste } }, nur für Klassen mit Grenze
function klassenBelegung(serie, anzahlJeKlasse) {
  const kp = kpVon(serie);
  return Object.fromEntries(Object.entries(kp).filter(([, n]) => n > 0).map(([k, n]) => {
    const da = anzahlJeKlasse[k] || 0;
    return [k, { plaetze: n, belegt: Math.min(da, n), warteliste: Math.max(0, da - n) }];
  }));
}

const ueberlappt = (a, b) => a.startMs < b.endeMs && b.startMs < a.endeMs;

// Fahrzeuge eines Rennens: was am Rennen steht (Abweichung), sonst aus der Season: Fahrzeugklassen, sonst erlaubte Modelle (gekürzt).
function fahrzeugeVonSerie(serie) {
  const klassen = (serie && serie.fahrzeugklassen) || [];
  if (klassen.length) return klassen.join(", ");
  const modelle = (serie && serie.modelle) || [];
  if (!modelle.length) return "";
  return modelle.length > 3 ? `${modelle.slice(0, 3).join(", ")} + ${modelle.length - 3} weitere` : modelle.join(", ");
}
const fahrzeugeVon = (r, serie) => String((r && r.fahrzeuge) || "").trim() || fahrzeugeVonSerie(serie);

// Das Passwort erscheint erst so lange vor dem Start, damit es nicht Tage vorher weitergegeben wird.
const PASSWORT_VORLAUF = 60 * 60e3;

// Bereitet die Rennen für den Fahrerbereich auf. Das Passwort sehen nur Fahrer mit Startplatz, und erst kurz vor dem Start.
function baueRennen(kalender, eintraege, { jetzt, schlussMinuten, discordId, serien = {}, mitIds = false, auchVergangene = false, gastAnfragen = new Set() }) {
  const liste = kalender
    .map((r) => ({ ...r, startMs: berlinNachUtc(r.datum, r.startzeit) }))
    .filter((r) => r.startMs !== null && (auchVergangene || r.startMs + 3 * 3600e3 > jetzt))
    .sort((a, b) => a.startMs - b.startMs)
    .map((r) => {
      const serie = serien[r.serie] || {};
      // Events und Community-Rennen sind Einzelrennen: keine Gäste, eigene Zugangsdaten
      const einzelrennen = serie.typ === "event" || serie.typ === "community";
      const minuten = Number.isFinite(serie.anmeldeschlussMinuten) ? serie.anmeldeschlussMinuten : schlussMinuten;
      const schlussMs = r.startMs - minuten * 60e3;
      const abgemeldet = new Set(eintraege.filter((e) => e.typ === "abmeldung" && e.rennenId === r.id).map((e) => e.discordId));
      // Wer erst nach dem Anmeldeschluss der Serie beitritt, zählt für dieses Rennen nicht mehr.
      const mitglieder = eintraege.filter((e) => e.typ === "serie" && r.serie && e.serieId === r.serie && e.zeit < schlussMs && !abgemeldet.has(e.discordId)).map((e) => ({ ...e, prio: 0 }));
      const direkt = eintraege.filter((e) => e.typ === "rennen" && e.rennenId === r.id).map((e) => ({ ...e, prio: 1 }));
      // Die Startplätze der Season sind auch je Rennen die Obergrenze, sonst starteten Fahrer von der Season-Warteliste.
      const plaetze = serie.startplaetze > 0 ? Math.min(r.plaetze || serie.startplaetze, serie.startplaetze) : r.plaetze;
      const { starter, warteliste } = ordne([...mitglieder, ...direkt], plaetze, kpVon(serie));
      const abgesagt = r.status === "abgesagt";
      const iS = starter.findIndex((e) => e.discordId === discordId);
      const iW = warteliste.findIndex((e) => e.discordId === discordId);
      const eigen = iS >= 0 ? starter[iS] : iW >= 0 ? warteliste[iW] : null;
      // Die Discord-ID sieht nur die Rennleitung.
      // Gast ist, wer nur für dieses Rennen gemeldet und nicht in der Season ist. Bei Events gibt es keine Gäste.
      const inSerie = new Set(eintraege.filter((e) => e.typ === "serie" && r.serie && e.serieId === r.serie).map((e) => e.discordId));
      const istGast = (e) => !einzelrennen && !!r.serie && e.typ === "rennen" && !inSerie.has(e.discordId);
      const oeffentlich = (e) => (mitIds ? { name: e.name, fahrzeugklasse: e.fahrzeugklasse, gast: istGast(e), discordId: e.discordId, quelle: e.typ } : { name: e.name, fahrzeugklasse: e.fahrzeugklasse, gast: istGast(e) });
      return {
        id: r.id, titel: r.titel || r.strecke || "Rennen", status: abgesagt ? "abgesagt" : "geplant",
        serie: r.serie || "", serieName: serie.name || "", serieFarbe: serie.farbe || "rot", serieTyp: serie.typ || "liga", serieKategorie: serie.kategorie || "Sports_Car",
        start: new Date(r.startMs).toISOString(), ende: new Date(r.startMs + sessionMinuten(r) * 60e3).toISOString(), schluss: new Date(schlussMs).toISOString(),
        startMs: r.startMs, endeMs: r.startMs + sessionMinuten(r) * 60e3,
        // In einer beendeten Serie ändert sich nichts mehr. Ist nur die Anmeldung der Serie zu, kann man sich noch abmelden.
        offen: !abgesagt && serie.status !== "beendet" && jetzt < schlussMs,
        anmeldungZu: serie.anmeldungOffen === false || serie.status === "geplant",
        anmeldungFolgt: serie.status === "geplant",
        // Private Season: nur freigegebene Fahrer, keine Gäste für einzelne Rennen
        nurFreigegeben: !!serie.aufAnfrage && !einzelrennen && !inSerie.has(discordId),
        // Offene Season ohne eigene Mitgliedschaft: einzelnes Rennen nur als Gast nach Freigabe (Reglement 2.2)
        gastNoetig: !einzelrennen && !!r.serie && !serie.aufAnfrage && !!discordId && !inSerie.has(discordId),
        gastAnfrage: gastAnfragen.has(r.id),
        ohneGaeste: !!r.ohneGaeste,
        // Ligen laufen über die iRacing-Liga. Eigene Zugangsdaten braucht es nur bei Einzelrennen und Serien mit ein oder zwei Rennen.
        zugangNoetig: einzelrennen || !(serie.rennenGesamt > 2),
        strecke: r.strecke || "", streckenBild: r.streckenBild || null, fahrzeuge: fahrzeugeVon(r, serie), fahrzeugklassen: serie.fahrzeugklassen || [], plaetze: plaetze || 0,
        // Übertragung: eigener Link am Rennen geht vor, sonst gilt der Link der Season
        uebertragung: r.ohneUebertragung ? "" : r.uebertragung || serie.uebertragung || "", broadcaster: r.ohneUebertragung ? "" : r.broadcaster || "",
        training: r.training || "", qualifying: r.qualifying || "", renndauer: r.renndauer || "", wetter: r.wetter || "", server: r.server || "", briefing: r.briefing || "", briefingGeaendert: r.briefingGeaendert || "", briefingVorlaeufig: !!r.briefingVorlaeufig, briefingEndgueltig: r.briefingEndgueltig || "", streckenHinweise: r.streckenHinweise || null,
        starter: starter.map(oeffentlich), warteliste: warteliste.map(oeffentlich),
        ich: eigen ? { status: iS >= 0 ? "starter" : "warteliste", platz: iS >= 0 ? iS + 1 : wartePlatz(warteliste, eigen, kpVon(serie)), fahrzeugklasse: eigen.fahrzeugklasse, quelle: eigen.typ, ...(mitIds ? { discordId } : {}) } : null,
        passwort: iS >= 0 && r.passwort && jetzt >= r.startMs - PASSWORT_VORLAUF ? r.passwort : "",
        // Ist es schon eingetragen, aber noch nicht sichtbar, sagt der Fahrerbereich, ab wann
        passwortAb: iS >= 0 && r.passwort && jetzt < r.startMs - PASSWORT_VORLAUF ? new Date(r.startMs - PASSWORT_VORLAUF).toISOString() : "",
      };
    });
  return liste.map((a) => {
    const konflikt = a.ich && a.status !== "abgesagt" ? liste.filter((b) => b !== a && b.ich && b.status !== "abgesagt" && ueberlappt(a, b)).map((b) => b.titel) : [];
    const { startMs, endeMs, ...rest } = a;
    return { ...rest, konflikt };
  });
}

// Mit welchen Rennen des Fahrers würde ein weiteres Rennen kollidieren?
function kollisionen(kalender, rennenId, eintraege, optionen) {
  const roh = kalender.map((r) => ({ id: r.id, startMs: berlinNachUtc(r.datum, r.startzeit), dauer: sessionMinuten(r) })).filter((r) => r.startMs !== null);
  const fenster = new Map(roh.map((r) => [r.id, { startMs: r.startMs, endeMs: r.startMs + r.dauer * 60e3 }]));
  const ziel = fenster.get(rennenId);
  if (!ziel) return [];
  return baueRennen(kalender, eintraege, optionen).filter((r) => r.id !== rennenId && r.ich && r.status !== "abgesagt" && ueberlappt(ziel, fenster.get(r.id))).map((r) => r.titel);
}

// Das passende iRating aus dem Profil: Sports Car oder Formula. null, wenn es fehlt oder die Kategorie keins hat.
function iratingFuer(profil, kategorie) {
  if (!profil) return null;
  const wert = !kategorie || kategorie === "Sports_Car" ? profil.irating : kategorie === "Formula" ? profil.iratingFormula : null;
  return wert === null || wert === undefined || wert === "" || !Number.isFinite(Number(wert)) ? null : Number(wert);
}
// Formula-Serie mit Klassen nach iRating: Für die Anmeldung braucht es das Formula-iRating.
const formulaIratingNoetig = (s) => s.kategorie === "Formula" && !s.ohneKlassen && s.einstufungArt !== "sichtung";

// iRating-Grenze der Season: Darf dieser Fahrer sich anmelden? Liefert den Grund, wenn nicht, sonst "".
function iratingSperre(s, profil) {
  if (!((s && s.iratingGrenze) > 0) || !profil) return "";
  const grenze = s.iratingGrenze.toLocaleString("de-DE");
  const ir = iratingFuer(profil, s.kategorie);
  if (ir === null) return `Für diese Season gilt eine Grenze von ${grenze} iRating. Bitte trage dein ${s.kategorie === "Formula" ? "Formula-iRating" : "iRating"} in deinem Profil ein.`;
  return ir > s.iratingGrenze ? `Diese Season ist für Fahrer bis ${grenze} iRating. In deinem Profil stehen ${ir.toLocaleString("de-DE")}.` : "";
}

// Serien für Übersicht und Fahrerbereich, mit Status des angemeldeten Fahrers
function baueSerien(serienListe, eintraege, { discordId, profil, klasseFuer, anfragen = new Set() }) {
  return serienListe.map((s) => {
    const mitglieder = eintraege.filter((e) => e.typ === "serie" && e.serieId === s.id);
    const eigen = mitglieder.find((e) => e.discordId === discordId);
    // Plätze je Fahrzeugklasse: Belegung für die Auswahl, eigener Wartelistenplatz
    const anzahl = {};
    mitglieder.forEach((e) => { anzahl[e.fahrzeugklasse || ""] = (anzahl[e.fahrzeugklasse || ""] || 0) + 1; });
    const warten = eigen ? serienWarteliste(s, eintraege).get(discordId) || 0 : 0;
    // Sports Car und Formula haben je ein eigenes iRating im Profil. Bei Oval und Dirt stuft die Rennleitung ein.
    const mitIrating = !s.kategorie || s.kategorie === "Sports_Car" || s.kategorie === "Formula";
    const rating = iratingFuer(profil, s.kategorie);
    // Bei Sichtung steht die Klasse erst nach dem Sichtungsrennen fest, eine Vorhersage aus dem iRating wäre irreführend.
    const klasse = s.einstufungArt === "sichtung" && !s.ohneKlassen ? "Einstufung nach Sichtung" : rating !== null && !s.ohneKlassen ? (klasseFuer(rating, s.klassen || []) || {}).name || "" : "";
    const sportsCar = mitIrating;
    return { id: s.id, name: s.name, typ: s.typ || "liga", saison: s.saison || "", status: s.status || "anmeldung", anmeldungOffen: s.anmeldungOffen !== false && s.status !== "beendet" && s.status !== "geplant", farbe: s.farbe || "rot", bildVersion: s.bildVersion || 0, fahrzeugklassen: s.fahrzeugklassen || [], fahrer: mitglieder.length, ich: !!eigen, warteliste: warten, belegung: s.typ === "event" ? {} : klassenBelegung(s, anzahl), season: s.typ === "event" ? null : seasonBelegung(s, mitglieder.length), fahrzeugklasse: eigen ? eigen.fahrzeugklasse : "", klasse, einstufungDurchRennleitung: !sportsCar && !s.ohneKlassen, kategorie: s.kategorie || "Sports_Car", formulaIratingFehlt: formulaIratingNoetig(s) && rating === null, modelle: s.modelle || [], modellKlassen: require("./fahrzeugklassen").zuordnen(s.fahrzeugklassen || [], s.modelle || []), freieWechsel: s.freieWechsel || 0, aufAnfrage: !!s.aufAnfrage, voraussetzungen: s.voraussetzungen || "", iratingGrenze: s.iratingGrenze || 0, iratingSperre: eigen || anfragen.has(s.id) ? "" : iratingSperre(s, profil), anfrage: !eigen && anfragen.has(s.id) };
  });
}

// Gewählte Klassenfarbe aus der Serie, auch für Tabellen, die vor der Farbwahl berechnet wurden. Leer heißt automatisch.
const klassenFarbeAus = (s, k) => (((s.klassen || []).find((x) => x.id === k.id || (k.id && String(k.id).endsWith(`-${x.id}`))) || {}).farbe || "");

// Die eigenen Fahrerkarten über die anonyme Kennung. Ältere Tabellen ohne Kennung werden über den iRacing-Namen zugeordnet.
function eigeneKarten(serienListe, tabellen, iracingName, pid) {
  const name = String(iracingName || "").trim().toLowerCase();
  if (!name && !pid) return [];
  return serienListe.flatMap((s) => {
    const t = tabellen.get(s.id);
    if (!t || !Array.isArray(t.klassen)) return [];
    return t.klassen.flatMap((k) => {
      const f = k.fahrer.find((x) => x.karte && (x.pid ? x.pid === pid : x.name.trim().toLowerCase() === name));
      if (!f) return [];
      return [{ pid: f.pid, serie: s.id, serieName: s.name, serieTyp: s.typ || "liga", serieInfo: { typ: s.typ || "liga", kategorie: s.kategorie || "Sports_Car", fahrzeugklassen: s.fahrzeugklassen || [] }, bildVersion: s.bildVersion || 0, rennenGesamt: t.rennenGesamt, klasseId: k.id, klasse: k.name, offen: k.offen, min: k.min, max: k.max, farbe: k.farbe || klassenFarbeAus(s, k), name: f.name, pos: f.pos, punkte: f.punkte, rennen: f.rennen, karte: f.karte }];
    });
  });
}

// Prüft die freiwilligen, öffentlichen Angaben. Leere Felder sind erlaubt.
function pruefeExtras(p) {
  const nummerText = String((p && p.nummer) ?? "").trim();
  if (nummerText && !/^[1-9]\d{0,2}$/.test(nummerText)) throw new Error("Bitte gib als Startnummer eine Zahl von 1 bis 999 an.");
  const land = String((p && p.land) || "");
  if (land && !gueltig(land)) throw new Error("Bitte wähle ein Land aus der Liste.");
  const team = String((p && p.team) || "").trim().slice(0, 40);
  const kanal = String((p && p.kanal) || "").trim();
  if (kanal) {
    let url = null;
    try { url = new URL(kanal); } catch (e) { /* unten als Fehler gemeldet */ }
    if (!url || url.protocol !== "https:" || !/^(www\.|m\.)?(twitch\.tv|youtube\.com|youtu\.be)$/.test(url.hostname) || kanal.length > 150) throw new Error("Bitte gib einen Twitch- oder YouTube-Link an, der mit https:// beginnt.");
  }
  return { nummer: nummerText ? +nummerText : null, land, team, kanal, zeigeBild: !!(p && p.zeigeBild), uebersicht: !!(p && p.uebersicht === true) };
}

// Die Startnummer ist Pflicht, auch wenn die übrigen öffentlichen Angaben freiwillig bleiben.
function nummerPflicht(extras) {
  if (!extras.nummer) throw new Error("Bitte gib eine Startnummer von 1 bis 999 an.");
}

// Prüft die Eingaben aus dem Profilformular. Wirft einen Fehlertext für den Fahrer.
function pruefeProfil(p) {
  const name = String((p && p.iracingName) || "").trim();
  const custId = String((p && p.custId) || "").trim();
  const irating = String((p && p.irating) || "").trim();
  if (name.length < 2 || name.length > 40) throw new Error("Bitte gib deinen iRacing-Namen an (2 bis 40 Zeichen).");
  if (!/^[1-9]\d{0,8}$/.test(custId)) throw new Error("Die iRacing-ID besteht nur aus Ziffern.");
  if (!/^\d{1,5}$/.test(irating) || +irating > 20000) throw new Error("Bitte gib dein Sports-Car-iRating als Zahl an.");
  // Formula-iRating: freiwillig, gebraucht für die Klasse in Formula-Serien und für Grenzen bei Formula-Community-Rennen
  const formula = String((p && p.iratingFormula) ?? "").trim();
  if (formula && (!/^\d{1,5}$/.test(formula) || +formula > 20000)) throw new Error("Bitte gib dein Formula-iRating als Zahl an oder lass das Feld leer.");
  return { iracingName: name, custId, irating: +irating, iratingFormula: formula ? +formula : null };
}

module.exports = { iratingSperre, nachrueckerMelden, serienWarteliste, klassenBelegung, seasonBelegung, wartePlatz, PREFIX, anmeldungPfad, mitgliedPfad, abmeldungPfad, profilPfad, leseEintrag, berlinNachUtc, dauerMinuten, sessionMinuten, ordne, baueRennen, baueSerien, kollisionen, eigeneKarten, klassenFarbeAus, iratingFuer, fahrzeugeVon, fahrzeugeVonSerie, formulaIratingNoetig, pruefeProfil, pruefeExtras, nummerPflicht };
