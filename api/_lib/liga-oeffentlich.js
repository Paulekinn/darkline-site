// Öffentliche Ligadaten für /liga: Serien, Termine und auf Wunsch die Tabelle einer Serie. Kein Passwort, kein Briefing, keine iRacing-IDs.
const D = require("./liga-daten");
const P = require("./liga-profil");
const R = require("./liga-reports");
const Vorfaelle = require("./liga-vorfaelle");
const { eventReihe } = require("./liga-events");
const Community = require("./liga-community");
const A = require("./liga-anmeldung");
const { blobList, blobInhalte } = require("./blob");

// Wie viele Fahrer gemeldet sind, nur als Zahl und je Fahrzeugklasse. Seasons zählen die Season-Anmeldungen,
// Events die Anmeldungen zu ihren Rennen (ohne Abmeldungen). Namen bleiben intern.
async function anmeldezahlen(serien, rennen) {
  const [mitglieder, anmeldungen, abmeldungen] = await Promise.all(["liga/serien/", "liga/anmeldungen/", "liga/abmeldungen/"].map((p) => blobList(p).then((l) => l.map(A.leseEintrag).filter(Boolean))));
  const ab = new Set(abmeldungen.map((e) => `${e.rennenId}/${e.discordId}`));
  const serieVon = new Map(rennen.map((r) => [r.id, r.serie]));
  const je = new Map();
  const zaehle = (serieId, e) => { if (!je.has(serieId)) je.set(serieId, new Map()); je.get(serieId).set(e.discordId, e.fahrzeugklasse || ""); };
  const typ = new Map(serien.map((s) => [s.id, s.typ]));
  mitglieder.forEach((e) => { if (typ.get(e.serieId) && typ.get(e.serieId) !== "event") zaehle(e.serieId, e); });
  anmeldungen.forEach((e) => { const sid = serieVon.get(e.rennenId); if (typ.get(sid) === "event" && !ab.has(`${e.rennenId}/${e.discordId}`)) zaehle(sid, e); });
  const zahlen = Object.fromEntries([...je].map(([id, fahrer]) => {
    const klassen = {};
    for (const k of fahrer.values()) if (k) klassen[k] = (klassen[k] || 0) + 1;
    const serie = serien.find((s) => s.id === id);
    // Gemeinsame Platzzahl: Fahrer je Klasse, die einen Platz haben, ohne die Warteliste
    const season = A.seasonBelegung(serie, fahrer.size), feste = {};
    if (season) {
      const warte = A.serienWarteliste(serie, mitglieder);
      for (const [wer, k] of fahrer) if (k && !warte.has(wer)) feste[k] = (feste[k] || 0) + 1;
    }
    return [id, { gesamt: fahrer.size, klassen, belegung: A.klassenBelegung(serie, klassen), season: season && { ...season, klassen: feste } }];
  }));
  // Verschiedene Fahrer über alle nicht beendeten Seasons und Events: Wer in zwei Serien fährt, zählt einmal.
  const offen = new Set(serien.filter((s) => s.status !== "beendet").map((s) => s.id));
  const fahrerGesamt = new Set([...je].filter(([id]) => offen.has(id)).flatMap(([, fahrer]) => [...fahrer.keys()])).size;
  return { zahlen, fahrerGesamt };
}

// Starterfeld einer Season während der Anmeldung: wer in welcher Fahrzeugklasse gemeldet ist und mit welchem Fahrzeug.
// Öffentlich sind nur iRacing-Name, Startnummer, Land und das gewählte Modell. Ein Link aufs Profil nur bei Fahrern,
// die der Fahrerübersicht zugestimmt haben. Wer über die Plätze der Season oder seiner Klasse hinaus liegt, steht als Warteliste dabei.
async function startfeld(serie) {
  const eintraege = (await blobList(`liga/serien/${serie.id}/`)).map(A.leseEintrag).filter((e) => e && e.typ === "serie" && e.serieId === serie.id);
  if (!eintraege.length) return { klassen: [] };
  const [fahrzeuge, profile] = await Promise.all([require("./liga-fahrzeuge").derSerie(serie.id).catch(() => new Map()), P.alleProfile(false).catch(() => [])]);
  const profilVon = new Map(profile.map((p) => [p.o, p]));
  const warte = A.serienWarteliste(serie, eintraege);
  const wertung = await wertungsklassen(serie).catch((e) => { console.warn("Starterfeld-Klassen:", e.message); return null; });
  const reihenfolge = (serie.fahrzeugklassen || []);
  const je = new Map();
  for (const e of [...eintraege].sort((a, b) => a.zeit - b.zeit)) {
    const p = profilVon.get(P.besitzerVon({ id: e.discordId }));
    const o = P.oeffentlich(p) || {};
    const k = e.fahrzeugklasse || "";
    if (!je.has(k)) je.set(k, []);
    je.get(k).push({ name: (p && p.m) || e.name || "Fahrer", nummer: o.nummer || null, land: o.land || "", modell: (fahrzeuge.get(e.discordId) || {}).modell || "", ...(o.uebersicht && p ? { pid: p.pid } : {}), ...(warte.has(e.discordId) ? { warteliste: warte.get(e.discordId) } : {}), ...(wertung && wertung(e.discordId) ? { wk: wertung(e.discordId) } : {}) });
  }
  // Fahrer nach Startnummer, ohne Nummer nach Name; die Warteliste in der Reihenfolge, in der sie nachrückt.
  const sortiert = (liste) => [...liste.filter((f) => !f.warteliste).sort((a, b) => (a.nummer ?? 1e9) - (b.nummer ?? 1e9) || a.name.localeCompare(b.name, "de")), ...liste.filter((f) => f.warteliste).sort((a, b) => a.warteliste - b.warteliste)];
  const klassen = [...je.keys()].sort((a, b) => (reihenfolge.indexOf(a) + 1 || 99) - (reihenfolge.indexOf(b) + 1 || 99) || a.localeCompare(b)).map((k) => ({ klasse: k, fahrer: sortiert(je.get(k)) }));
  return { klassen, ...(wertung ? { wertung: wertung.art } : {}) };
}

// Wertungsklasse je Fahrer wie im Cockpit: eine feste Einstufung der Rennleitung geht vor, sonst bei Sports Car und
// Formula das iRating (erstes Ergebnis vor Profilangabe). Bei Sichtung zählt nur die feste Einstufung.
// Das iRating selbst bleibt intern, öffentlich ist nur die Klasse. Ohne Wertungsklassen gibt es nichts.
async function wertungsklassen(serie) {
  if (serie.ohneKlassen || (serie.klassen || []).length < 2) return null;
  const { klasseFuer } = require("../../assets/liga-wertung.js");
  const [dateien, privat, ergebnisse] = await Promise.all([blobInhalte("liga/fahrer/"), D.privatLesen(serie.id).catch(() => ({ einstufung: {} })), D.ergebnisseLesen(serie.id).catch(() => [])]);
  const profile = new Map(dateien.map(([pfad, t]) => { try { return [pfad.slice("liga/fahrer/".length).replace(/\.json$/, ""), JSON.parse(t)]; } catch (e) { return null; } }).filter(Boolean));
  const ausErgebnis = new Map();
  // Wie in der Wertung: maßgeblich ist das iRating beim ersten gewerteten Auftreten.
  [...ergebnisse].sort((a, b) => String(a.start).localeCompare(String(b.start))).forEach((e) => e.fahrer.forEach((f) => { if (f.irating > 0 && !ausErgebnis.has(f.cust)) ausErgebnis.set(f.cust, f.irating); }));
  const sichtung = serie.einstufungArt === "sichtung";
  const mitIrating = !sichtung && (serie.kategorie === "Sports_Car" || serie.kategorie === "Formula" || !serie.kategorie);
  const fest = (privat && privat.einstufung) || {};
  const gueltig = new Set(serie.klassen.map((k) => k.id));
  const fn = (discordId) => {
    const p = profile.get(discordId);
    if (!p) return "";
    if (p.custId && gueltig.has(fest[p.custId])) return fest[p.custId];
    if (!mitIrating) return "";
    const irating = ausErgebnis.get(p.custId) ?? A.iratingFuer(p, serie.kategorie);
    return irating === null || irating === undefined ? "" : (klasseFuer(irating, serie.klassen) || {}).id || "";
  };
  fn.art = sichtung ? "sichtung" : mitIrating ? "irating" : "rennleitung";
  return fn;
}

module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ error: "Nicht erlaubt" });
  const { serien, rennen, einstellungen, partner } = await D.katalog(false);
  const antwort = { serien, rennen: rennen.map(D.oeffentlichesRennen), kopfbildVersion: einstellungen.kopfbildVersion || 0, partner: D.oeffentlichePartner(partner) };
  // Ein Fehler beim Zählen blendet nur die Zahlen aus.
  const zaehlung = await anmeldezahlen(serien, rennen).catch((e) => { console.warn("Anmeldezahlen:", e.message); return { zahlen: {}, fahrerGesamt: 0 }; });
  antwort.angemeldet = zaehlung.zahlen;
  antwort.fahrerGesamt = zaehlung.fahrerGesamt;
  // Seasons mit mindestens einem eingelesenen Ergebnis: Dort heißt der Knopf auf der Übersicht „Tabelle“, sonst „Details“.
  antwort.mitErgebnis = await blobList("liga/daten/ergebnisse/").then((l) => [...new Set(l.map((x) => String(x.pathname).split("/")[3]).filter(Boolean))]).catch((e) => { console.warn("Ergebnisliste:", e.message); return null; });
  // Kommende Community-Rennen für die Übersicht. Ein Fehler hier blendet nur den Abschnitt aus.
  if (!(req.query || {}).serie) {
    const liste = await Community.alle(false).catch(() => []);
    antwort.community = Community.oeffentlich(liste);
    // Letzte Ergebnisse. Vorläufig, solange bei Darkline-Stewarding ein Fall offen ist oder die Protestfrist läuft.
    if (liste.some((a) => a.ergebnis)) antwort.communityErgebnisse = Community.oeffentlicheErgebnisse(liste, await R.alleReports(false).catch(() => []));
  }
  const kennung = (req.query || {}).serie;
  if (D.istId(kennung) && serien.some((s) => s.id === kennung)) antwort.tabelle = await D.tabelleLesen(kennung);
  // Starterfeld nur für Seasons, die noch nicht beendet sind. Ein Fehler blendet nur das Starterfeld aus.
  const gewaehlt = D.istId(kennung) && serien.find((s) => s.id === kennung);
  if (gewaehlt && gewaehlt.typ !== "event" && gewaehlt.status !== "beendet") antwort.startfeld = await startfeld(gewaehlt).catch((e) => { console.warn("Starterfeld:", e.message); return null; });
  // Das iRating dient nur der Einstufung und bleibt bei der Rennleitung.
  if (antwort.tabelle) antwort.fahrerprofile = await P.oeffentlicheProfile();
  if (antwort.tabelle) [...(antwort.tabelle.klassen || []), ...(antwort.tabelle.gesamt || [])].forEach((k) => k.fahrer.forEach((f) => { delete f.irating; }));
  // Reports selbst bleiben intern, nur ob ein Rennen noch vorläufig ist, wird veröffentlicht.
  if (antwort.tabelle) R.staendeSetzen(antwort.tabelle, { serie: serien.find((s) => s.id === kennung), rennen, reports: await Vorfaelle.mitOffenen(await R.alleReports(false)), privat: await D.privatLesen(kennung), jetzt: Date.now() });
  // Bei wiederkehrenden Events: Siegerliste und Bestenliste über alle Ausgaben
  const serie = serien.find((s) => s.id === kennung);
  if (serie && serie.typ === "event" && serie.eventReihe) {
    const reihe = serien.filter((s) => s.typ === "event" && s.eventReihe === serie.eventReihe);
    const [tabellen, privat, reports] = await Promise.all([Promise.all(reihe.map(async (s) => [s.id, await D.tabelleLesen(s.id)])), Promise.all(reihe.map(async (s) => [s.id, await D.privatLesen(s.id)])), R.alleReports(false).then((r) => Vorfaelle.mitOffenen(r))]);
    const privatJe = new Map(privat);
    antwort.eventreihe = eventReihe(serie.eventReihe, reihe, new Map(tabellen), (s, start) => R.ergebnisStand(start, { serie: s, rennen, reports, privat: privatJe.get(s.id), jetzt: Date.now() }) === "vorlaeufig");
  }
  // Die CDN-Kopie schont den Speicher, Änderungen sind nach wenigen Minuten sichtbar.
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=120");
  return res.status(200).json(antwort);
};
module.exports.anmeldezahlen = anmeldezahlen;
module.exports.startfeld = startfeld;
module.exports.wertungsklassen = wertungsklassen;
