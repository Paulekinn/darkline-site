// Liga-Admin (/liga-admin): nur für die Rolle aus LIGA_ADMIN_ROLE_IDS, mit eigenem Cookie.
const crypto = require("crypto");
const { getLigaAdminSession, clearLigaAdminSession, fahrerKennung } = require("./session");
const P = require("./liga-profil");
const { blobPut, blobGet, blobDelete, blobList } = require("./blob");
const Flagline = require("./liga-flagline");
const FlaglineProtokoll = require("./liga-flagline-protokoll");
const A = require("./liga-anmeldung");
const D = require("./liga-daten");
const Aktivitaet = require("./liga-aktivitaet");
const R = require("./liga-reports");
const Vorfaelle = require("./liga-vorfaelle");
const { Hinweis } = D;
const G = require("./liga-strecken");
const Renntag = require("./liga-renntag");
const Regeln = require("./liga-regeln");
const Strafkonto = require("./liga-strafkonto");
const Meldungen = require("./liga-meldungen");
const Dc = require("./liga-discord");
const F = require("./liga-fahrzeuge");
const G61 = require("./g61");
const Sichtung = require("./liga-sichtung");
const Tippspiel = require("./liga-tippspiel");
const Anfragen = require("./liga-anfragen");
const Gaeste = require("./liga-gaeste");
const DiscordEvents = require("./discord-events");
const Teams = require("./liga-teams");
const Community = require("./liga-community");
const Sperren = require("./liga-sperren");
const Nummern = require("./liga-nummern");
const Verlauf = require("./liga-verlauf");
const Briefing = require("./liga-briefing");
// Aktionen, nach denen sich Liga-Termine in Discord ändern können
// Community-Rennen erscheinen nur mit „Darkline Sponsored“ in Discord. Der Abgleich prüft das selbst.
const TERMIN_AKTIONEN = new Set(["serie-speichern", "serie-loeschen", "rennen-speichern", "rennen-loeschen", "rennen-verschieben", "rennen-duplizieren", "saison-planen", "community-entscheiden", "community-aenderung-entscheiden", "community-absagen", "community-banner-weg"]);
const { leseErgebnis, berechneTabelle, klasseFuer } = require("../../assets/liga-wertung.js");

// Stewards: Reports abstimmen und entscheiden, Fahrzeug- und Nummernwechsel bestätigen oder ablehnen, dazu Strafen bei den Ergebnissen eintragen. Fahrer-Akten, Strafenkatalog und Reglement nur lesen.
// Ältere Sitzungen ohne Rolle gelten als volle Rennleitung.
const istSteward = (s) => !!s && s.rolle === "steward";
// Strafen nach einem Rennen (etwa Runde 1) tragen Stewards selbst ein. Löschen darf nur die volle Rennleitung.
const STEWARD_AKTIONEN = new Set(["report-stimme", "report-status", "report-uebernehmen", "report-notiz", "report-urteil", "vorfall-stimme", "vorfall-notiz", "vorfall-urteil", "vorfall-entfernen", "strafe-hinzufuegen", "fahrzeug-entscheiden", "nummer-bestaetigen", "nummer-ablehnen"]);
// Über den eigenen Wechsel entscheidet ein Steward nicht selbst.
const WECHSEL_AKTIONEN = new Set(["fahrzeug-entscheiden", "nummer-bestaetigen", "nummer-ablehnen"]);
const NUR_LEITUNG = "Das darf nur die volle Rennleitung.";

// Offene Anträge auf andere Startnummern und Fahrzeuge für das Cockpit
async function wechselAntraege(kat) {
  const [nummernWuensche, fahrzeugAntraege] = await Promise.all([
    Promise.all([P.wuenscheLesen(), Nummern.lesen().catch(() => [])]).then(([w, l]) => w.map((x) => (Nummern.istGesperrt(l, x.nach) ? { ...x, gesperrt: true } : x))).catch(() => []),
    F.offeneAntraege().then((l) => l.map((a) => ({ ...a, serieName: (kat.serien.find((x) => x.id === a.serie) || {}).name || a.serie }))).catch(() => []),
  ]);
  return { nummernWuensche, fahrzeugAntraege };
}
const eintraege = async () => (await blobList(A.PREFIX)).map(A.leseEintrag).filter(Boolean);
const serieFinden = (kat, id) => {
  const s = kat.serien.find((x) => x.id === id);
  if (!s) throw new Hinweis("Diese Serie gibt es nicht.");
  return s;
};

// Alle für eine Serie oder eines ihrer Rennen gemeldeten Fahrer: Map iRacing-ID → iRacing-Name
// Mit Ergebnis zählen Einzelmeldungen (Gäste) nur für das Rennen, zu dem das Ergebnis gehört. Ein Gast darf nur sein freigegebenes Rennen fahren.
async function gemeldeteFahrer(kat, serieId, ergebnis) {
  const alle = await eintraege();
  const passend = ergebnis ? Renntag.rennenZumErgebnis(kat.rennen, serieId, ergebnis) : null;
  const rennen = new Set(passend ? [passend.id] : kat.rennen.filter((r) => r.serie === serieId).map((r) => r.id));
  const ids = [...new Set(alle.filter((e) => (e.typ === "serie" && e.serieId === serieId) || (e.typ === "rennen" && rennen.has(e.rennenId))).map((e) => e.discordId))];
  const profile = await Promise.all(ids.map(async (d) => { const t = await blobGet(A.profilPfad(d)); return t ? { discordId: d, ...JSON.parse(t) } : null; }));
  const vorhanden = profile.filter((p) => p && p.custId);
  const mitglieder = new Set(alle.filter((e) => e.typ === "serie" && e.serieId === serieId).map((e) => e.discordId));
  // Nur Seasons kennen Gäste. Bei einem Event wird jeder Gemeldete normal gewertet.
  const stamm = serieFinden(kat, serieId).typ === "event" ? null : new Set(vorhanden.filter((p) => mitglieder.has(p.discordId)).map((p) => String(p.custId)));
  return { gemeldet: new Map(vorhanden.map((p) => [String(p.custId), p.iracingName])), stamm, discord: new Map(vorhanden.map((p) => [String(p.custId), p.discordId])) };
}

// Was die Wertung über das Rennen hinaus braucht: Zahl der gemeldeten Teilnehmer (Reglement 4.4) und die Entscheidung zur Renndauer.
// Beides stammt vom ersten Einlesen und bleibt, wenn eine korrigierte Datei folgt.
function renndaten(bisher, stamm) {
  const gemeldet = bisher ? bisher.gemeldet : stamm ? stamm.size : undefined;
  return { ...(Number.isInteger(gemeldet) ? { gemeldet } : {}), ...(bisher && bisher.verkuerzt ? { verkuerzt: true } : {}), ...(bisher && bisher.ohnePunkte ? { ohnePunkte: true } : {}) };
}

// Strafpunktestand eines Fahrers in allen laufenden Seasons, für seine Akte
async function kontenZuFahrer(kat, privatJeSerie, cust) {
  const [reports, katalog] = await Promise.all([R.alleReports(false), Regeln.katalogLesen()]);
  return privatJeSerie.flatMap(({ serie, privat }) => {
    const x = kat.serien.find((y) => y.id === serie);
    return x && x.status !== "beendet" ? Strafkonto.konten(x, privat, reports, katalog).filter((k) => k.cust === cust) : [];
  }).map(({ serieName, punkte, grenze, verwarnungen, faellig }) => ({ serieName, punkte, grenze, verwarnungen, faellig }));
}

// Fahrer über der iRating-Grenze, ergänzt um das iRating bei der Anmeldung (ältere Anmeldungen haben es nicht gespeichert, dann null)
async function mitAnmeldung(serie, liste, discord) {
  if (!liste.length) return [];
  const mitglieder = (await eintraege()).filter((e) => e.typ === "serie" && e.serieId === serie.id);
  return Promise.all(liste.map(async (f) => {
    const discordId = discord.get(String(f.cust)) || "";
    const e = mitglieder.find((x) => x.discordId === discordId);
    let angabe = null;
    try { angabe = e ? JSON.parse(await blobGet(e.pfad)).irating ?? null : null; } catch (x) { angabe = null; }
    return { ...f, discordId, angabe };
  }));
}

// Details einer Serie: Fahrer mit Profil, Rennen mit Listen, Ergebnisse und Strafen
async function serienDetails(kat, id) {
  const serie = serieFinden(kat, id);
  const [alle, ergebnisse, privat, oeffentlich, alleReports, fahrzeuge, teams] = await Promise.all([eintraege(), D.ergebnisseLesen(id), D.privatLesen(id), P.oeffentlicheProfile(), R.alleReports(false), F.derSerie(id).catch(() => new Map()), Teams.alle(false).catch(() => [])]);
  const strafkonten = Strafkonto.konten(serie, privat, alleReports, await Regeln.katalogLesen(), ergebnisse);
  const standCtx = { serie, rennen: kat.rennen, reports: await Vorfaelle.mitOffenen(alleReports), privat, jetzt: Date.now() };
  const mitglieder = alle.filter((e) => e.typ === "serie" && e.serieId === id);
  const direkt = alle.filter((e) => e.typ === "rennen" && kat.rennen.some((r) => r.id === e.rennenId && r.serie === id));
  const ids = [...new Set([...mitglieder, ...direkt].map((e) => e.discordId))];
  const warten = A.serienWarteliste(serie, alle);
  const profile = new Map(await Promise.all(ids.map(async (d) => { const t = await blobGet(A.profilPfad(d)); return [d, t ? JSON.parse(t) : null]; })));
  // Letztes iRating je iRacing-ID aus den eingelesenen Ergebnissen
  const ausErgebnis = new Map();
  [...ergebnisse].sort((a, b) => String(a.start).localeCompare(String(b.start))).forEach((e) => e.fahrer.forEach((f) => { if (f.irating > 0) ausErgebnis.set(f.cust, f.irating); }));
  // Sports Car und Formula: Klasse aus dem iRating der Kategorie (Ergebnis vor Profilangabe). Oval und Dirt stuft die Rennleitung ein.
  const sportsCar = serie.kategorie === "Sports_Car" || serie.kategorie === "Formula";
  const fahrer = ids.map((d) => {
    const p = profile.get(d);
    const eintrag = mitglieder.find((e) => e.discordId === d) || direkt.find((e) => e.discordId === d);
    const irating = p ? ausErgebnis.get(p.custId) ?? A.iratingFuer(p, serie.kategorie) : null;
    const auto = sportsCar && irating !== null ? (klasseFuer(irating, serie.klassen) || {}).id || "" : "";
    const pid = p && p.custId ? fahrerKennung(p.custId) : "";
    return { pid, nummer: p ? p.nummer ?? "" : "", land: p ? p.land || "" : "", team: p ? p.team || "" : "", ligaTeam: Teams.teamKurz(Teams.teamVon(teams, d)), bild: (pid && oeffentlich[pid] && oeffentlich[pid].bild) || "", discordId: d, name: eintrag.name, mitglied: mitglieder.some((e) => e.discordId === d), warteliste: warten.get(d) || 0, fahrzeugklasse: eintrag.fahrzeugklasse, custId: p ? p.custId : "", iratingAngabe: p ? A.iratingFuer(p, serie.kategorie) ?? (serie.kategorie === "Formula" ? null : p.irating) : null, iratingErgebnis: p && ausErgebnis.has(p.custId) ? ausErgebnis.get(p.custId) : null, klasseAuto: auto, klasseFest: p ? privat.einstufung[p.custId] || "" : "", modell: (fahrzeuge.get(d) || {}).modell || "", wechsel: ((fahrzeuge.get(d) || {}).wechsel || []).length };
  }).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const opt = { jetzt: Date.now(), schlussMinuten: 60, discordId: "", serien: { [id]: serie }, mitIds: true };
  // Geplante Rennen der Season (auch vergangene) mit Startzeit in UTC: für Titel und fehlende Ergebnisse
  const plan = kat.rennen.filter((r) => r.serie === id && r.status !== "abgesagt" && r.datum).map((r) => ({ id: r.id, titel: r.titel || "", strecke: r.strecke || "", ms: A.berlinNachUtc(r.datum, r.startzeit) })).filter((r) => r.ms !== null);
  const naechstesGeplant = (start) => { const t = new Date(start).getTime(); return plan.map((r) => ({ r, ab: Math.abs(r.ms - t) })).filter((x) => x.ab <= 12 * 3600e3).sort((a, b) => a.ab - b.ab).map((x) => x.r)[0] || null; };
  const zugeordnet = new Set(ergebnisse.map((e) => (naechstesGeplant(e.start) || {}).id).filter(Boolean));
  // Ein Ergebnis fehlt, sobald ein geplantes Rennen seit drei Stunden begonnen hat.
  const fehlend = plan.filter((r) => r.ms + 3 * 3600e3 < Date.now() && !zugeordnet.has(r.id)).sort((a, b) => a.ms - b.ms).map((r) => ({ id: r.id, titel: r.titel, strecke: r.strecke, start: new Date(r.ms).toISOString() }));
  // Punkte und Status je Fahrer und Rennen aus der Tabelle, zum Ansehen eines Ergebnisses im Cockpit
  const punkteJe = new Map();
  try {
    const wertung = D.wertungsErgebnisse(ergebnisse, kat.rennen, id);
    if (wertung.length) {
      const t = berechneTabelle(wertung, serie, privat);
      t.rennen.forEach((r) => { const m = new Map(); (r.ergebnisse || []).forEach((g) => (g.zeilen || g.fahrer || []).forEach((z) => m.set(z.name, { punkte: (z.wertung || z.gesamt || {}).punkte ?? null, status: (z.wertung || z.gesamt || {}).status || "", strafe: z.strafe || 0 }))); punkteJe.set(String(r.start), m); });
    }
  } catch (e) { /* Ohne Tabelle zeigt die Ansicht nur Platz, Runden und Incidents. */ }
  return {
    serie: id, fahrer, fehlend, strafkonten,
    rennen: A.baueRennen(kat.rennen.filter((r) => r.serie === id), alle, opt).map(({ id: rid, titel, start, status, plaetze, starter, warteliste }) => ({ id: rid, titel, start, status, plaetze, starter, warteliste })),
    ergebnisse: ergebnisse.map((e) => {
      const p = punkteJe.get(String(e.start)) || new Map();
      return { id: e.id, start: e.start, strecke: e.strecke, variante: e.variante, titel: (naechstesGeplant(e.start) || {}).titel || "", verkuerzt: !!e.verkuerzt, ohnePunkte: !!e.ohnePunkte, sichtung: D.istSichtung(e, kat.rennen, id), stand: R.ergebnisStand(e.start, standCtx),
        fahrer: e.fahrer.map((f) => ({ cust: f.cust, name: f.name, gesamt: f.gesamt, start: f.start, runden: f.runden, incidents: f.incidents, besteRunde: f.besteRunde, gast: !!f.gast, ...(p.get(f.name) || {}) })) };
    }).sort((a, b) => String(a.start).localeCompare(String(b.start))),
    strafen: [
      ...privat.strafen.map((s) => ({ ...s, typ: "punkte" })),
      ...(privat.zeitstrafen || []).map((s) => ({ ...s, typ: "zeit" })),
      ...(privat.disqualifikationen || []).map((s) => ({ ...s, typ: "dsq" })),
      ...(privat.verwarnungen || []).map((s) => ({ ...s, typ: "verwarnung" })),
      ...(privat.rennsperren || []).map((s) => ({ ...s, typ: "sperre" })),
    ],
  };
}

// Laufende Sperren fürs Cockpit, mit Namen aus dem Profil (gelöschte Profile ohne Namen)
async function gesperrteFahrer() {
  const sperren = await Sperren.alle();
  return Promise.all([...sperren].map(async ([discordId, x]) => {
    const t = await blobGet(A.profilPfad(discordId)).catch(() => null);
    const p = t ? JSON.parse(t) : null;
    return { discordId, name: (p && p.iracingName) || "Fahrer ohne Profil", cust: (p && p.custId) || "", nummer: (p && p.nummer) || null, bis: x.bis || "", grund: x.grund };
  }));
}

// Alle registrierten Fahrer, unabhängig von Seasons: Profil, Seasons, Fahrerübersicht, Garage 61 und Discord-Stand
async function alleFahrer(kat) {
  const { blobInhalte } = require("./blob");
  const [profile, alle, oeffentlich, wuensche, mitglieder, sperren, teams] = await Promise.all([
    blobInhalte("liga/fahrer/"), eintraege(), P.oeffentlicheProfile(), P.wuenscheLesen().catch(() => []),
    Sichtung.teamMitglieder().catch(() => null), Sperren.alle().catch(() => new Map()), Teams.alle(false).catch(() => []),
  ]);
  const serienName = new Map(kat.serien.map((x) => [x.id, x]));
  const imTeam = (name) => (mitglieder ? mitglieder.some((m) => Sichtung.namensKern(m.name) === Sichtung.namensKern(name)) : null);
  // Wer jetzt im Team ist, wird im Profil vermerkt. So erkennt die Liste später einen Austritt statt „wartet“.
  const merken = [];
  const liste = profile.map(([pfad, text]) => {
    const m = /^liga\/fahrer\/(\d{5,25})\.json$/.exec(pfad);
    let p = null;
    try { p = m ? JSON.parse(text) : null; } catch (e) { p = null; }
    if (!p) return null;
    const discordId = m[1];
    const pid = p.custId ? fahrerKennung(p.custId) : "";
    const serien = [...new Set(alle.filter((e) => e.typ === "serie" && e.discordId === discordId).map((e) => e.serieId))]
      .map((id) => serienName.get(id)).filter(Boolean)
      .map((x) => ({ id: x.id, name: x.name, farbe: x.farbe || "rot", typ: x.typ || "liga", beendet: x.status === "beendet" }));
    const dc = p.discord || {};
    return {
      discordId, pid, name: p.iracingName || "", custId: p.custId || "", irating: p.irating ?? null, nummer: p.nummer ?? "", land: p.land || "", team: p.team || "", ligaTeam: Teams.teamKurz(Teams.teamVon(teams, discordId)),
      bild: (pid && oeffentlich[pid] && oeffentlich[pid].bild) || "", gespeichert: p.gespeichert || "",
      uebersicht: typeof p.uebersicht === "boolean" ? p.uebersicht : null,
      g61: (() => {
        const drin = imTeam(p.iracingName);
        if (drin === true && Sichtung.g61DrinNoetig(p)) merken.push(Sichtung.g61DrinMerken(pfad).catch(() => {}));
        return Sichtung.g61Status(p, drin);
      })(),
      g61Anfrage: Sichtung.g61Gemeldet(p) ? p.g61Anfrage : "",
      discord: { rolle: !!dc.i, fahrerRolle: !!dc.f, name: dc.n || "" },
      nummerWunsch: (wuensche.find((w) => w.discordId === discordId) || {}).nach || null,
      gesperrt: sperren.has(discordId),
      serien,
    };
  }).filter(Boolean).sort((a, b) => (Number(a.nummer) || 1000) - (Number(b.nummer) || 1000) || a.name.localeCompare(b.name, "de"));
  await Promise.all(merken);
  return liste;
}

// Prüft, ob dieser Nutzer über den Report entscheiden darf.
function darfEntscheiden(report, s) {
  if (R.beteiligt(report, s.id)) throw new Hinweis("Du bist an diesem Vorfall beteiligt und kannst nicht darüber entscheiden.");
}

function darfVorfall(v, s) {
  if (Vorfaelle.beteiligt(v, s.id)) throw new Hinweis("Du bist an diesem Vorfall beteiligt und kannst nicht darüber entscheiden.");
}

async function neuBerechnen(kat, id) {
  return D.tabelleNeu(id, serieFinden(kat, id), await D.ergebnisseLesen(id), kat.rennen);
}

const rennenFinden = (kat, id) => {
  const r = kat.rennen.find((x) => x.id === id);
  if (!r) throw new Hinweis("Dieses Rennen gibt es nicht.");
  return r;
};
// Die Streckenkarte wird beim Lesen ergänzt und gehört nicht in die Datei.
const rennenDaten = ({ streckenBild, streckenInfo, streckenHinweise, ...r }) => r;

/* ---------- Änderungsprotokoll: jede Aktion steht im Dateinamen, eine Abfrage liefert alle Einträge ---------- */
const PROTOKOLL = "liga-protokoll/";
const MAX_PROTOKOLL = 300;
const protokollPfad = (zeit, zufall, eintrag) => `${PROTOKOLL}${String(zeit).padStart(15, "0")}-${zufall}~${Buffer.from(JSON.stringify(eintrag), "utf8").toString("base64url")}`;
function leseProtokoll(blob) {
  const m = new RegExp(`^${PROTOKOLL}(\\d{15})-[0-9a-f]+~([A-Za-z0-9_-]+)$`).exec(blob.pathname || "");
  if (!m) return null;
  try {
    return { pfad: blob.pathname, zeit: new Date(Number(m[1])).toISOString(), ...JSON.parse(Buffer.from(m[2], "base64url").toString("utf8")) };
  } catch (e) {
    return null;
  }
}

const glatt = (t) => String(t || "").replace(/\r\n/g, "\n").trim();
// Zeitpunkt der letzten Änderung am Briefing: Bestätigungen von davor zählen nur noch, wenn die Änderung in den letzten 24 Stunden vor dem Start kam.
const briefingStand = (bisher, text) => (bisher && glatt(bisher.briefing) === glatt(text) ? bisher.briefingGeaendert : text ? new Date().toISOString() : "");
// Alle Angaben zum Briefing, die mit dem Rennen gespeichert werden. vorlaeufig: true, false oder undefined (bleibt, wie es war).
// Wird aus vorläufig endgültig, müssen alle bestätigen, auch wer früher schon einmal bestätigt hatte.
function briefingFelder(bisher, text, vorlaeufig) {
  const war = !!(bisher && bisher.briefingVorlaeufig);
  const ist = !!text && (vorlaeufig === undefined ? war : vorlaeufig === true);
  const jetzt = war && !ist && text ? new Date().toISOString() : "";
  const geaendert = jetzt || briefingStand(bisher, text), endgueltig = jetzt || (bisher && bisher.briefingEndgueltig);
  return { ...(geaendert ? { briefingGeaendert: geaendert } : {}), ...(ist ? { briefingVorlaeufig: true } : {}), ...(endgueltig ? { briefingEndgueltig: endgueltig } : {}) };
}

async function protokollText(b, kat) {
  const serie = (id) => (kat.serien.find((s) => s.id === id) || {}).name || id;
  const rennen = (id) => (kat.rennen.find((r) => r.id === id) || {}).titel || id;
  const strecke = (id) => (kat.strecken.find((s) => s.id === id) || {}).name || id;
  const vorfall = async () => { const v = await Vorfaelle.lesen(b.rennen, b.id); return `${v.rennenTitel}, ${v.titel}${v.vergehen ? ` von ${v.beteiligte[0].name}` : ""} bei ${Vorfaelle.zeitText(v.t)}`; };
  const report = async () => { const r = await R.lesen(b.id); return `${r.rennenTitel}, ${r.von.name} gegen ${r.gegen.name}`; };
  const texte = {
    "serie-speichern": () => `${b.id ? "Serie geändert" : "Serie angelegt"}: ${(b.serie || {}).name}`,
    "serie-loeschen": () => `Serie gelöscht: ${serie(b.id)}`,
    "serien-reihenfolge": () => "Reihenfolge der Serien geändert",
    "strecke-speichern": () => `${b.id ? "Strecke geändert" : "Strecke angelegt"}: ${(b.strecke || {}).name}`,
    "strecke-loeschen": () => `Strecke gelöscht: ${strecke(b.id)}`,
    "strecken-import": () => "Streckenliste aus Garage 61 importiert",
    "partner-speichern": () => `${b.id ? "Partner geändert" : "Partner angelegt"}: ${(b.partner || {}).name}`,
    "partner-loeschen": () => `Partner gelöscht: ${((kat.partner || []).find((p) => p.id === b.id) || {}).name || b.id}`,
    "partner-verschieben": () => `Reihenfolge der Partner geändert`,
    "report-stimme": async () => `Stimme abgegeben: ${await report()}`,
    "pruefung-erledigt": () => `Prüfung nach dem Rennen erledigt in ${serie(b.serie)}`,
    "bericht-posten": () => `Rennbericht im Discord gepostet: ${serie(b.serie)}`,
    "ergebnis-endgueltig": () => `Ergebnis endgültig freigegeben in ${serie(b.serie)}`,
    "katalog-speichern": () => "Strafenkatalog geändert",
    "reglement-speichern": () => `Reglement geändert, Version ${(b.reglement || {}).version}`,
    "briefing-speichern": () => `Briefing ${b.vorlaeufig === true ? "geändert (vorläufig)" : b.vorlaeufig === false && b.warVorlaeufig ? "endgültig gemacht" : "geändert"}: ${rennen(b.rennen)}`,
    "briefing-erinnern": () => `Briefing: Fehlende von Hand erinnert (${rennen(b.rennen)})`,
    "briefing-test": () => `Briefing: Testnachricht an die Rennleitung (${rennen(b.rennen)})`,
    "flaggen-speichern": () => "Anlage C (Flaggensignale) geändert",
    "ergebnis-distanz": () => `Renndistanz ${b.distanz === "keine" ? "unter 25 % markiert, keine Punkte" : b.distanz === "halb" ? "als verkürzt markiert" : "wieder als voll gewertet"} in ${serie(b.serie)}`,
    "saison-planen": () => `${(b.rennen || []).length} Rennen geplant in ${serie(b.serie)}`,
    "rennen-speichern": () => `${b.id ? "Rennen geändert" : "Rennen angelegt"}: ${(b.rennen || {}).titel}${b.hinweise ? `, Streckenhinweise geändert: ${(b.rennen || {}).strecke}` : ""}`,
    "rennen-loeschen": () => `Rennen gelöscht: ${rennen(b.id)}`,
    "rennen-verschieben": () => `Rennen um ${b.tage} Tage verschoben${b.folgende ? ", inklusive aller folgenden" : ""}: ${rennen(b.id)}`,
    "rennen-duplizieren": () => `Rennen dupliziert: ${rennen(b.id)}`,
    "passwort-setzen": () => `Passwort für alle kommenden Rennen gesetzt: ${serie(b.serie)}`,
    "ergebnis-veroeffentlichen": () => `Ergebnis veröffentlicht in ${serie(b.serie)}`,
    "ergebnis-loeschen": () => `Ergebnis gelöscht in ${serie(b.serie)}`,
    "strafe-hinzufuegen": () => `Strafe eingetragen in ${serie(b.serie)}: ${b.art === "zeit" ? `${b.sekunden} Sekunden Zeitstrafe` : b.art === "dsq" ? "Disqualifikation" : b.art === "verwarnung" ? "Verwarnung" : b.art === "sperre" ? "Rennsperre verbüßt" : b.art === "gespraech" ? "Nicht startberechtigt, Pflichtgespräch offen" : `${b.punkte} Strafpunkte`}${b.name ? `, ${b.name}` : ""}`,
    "g61-anfrage-erledigt": () => `Garage-61-Anfrage als erledigt markiert: ${b.name || b.discordId}`,
    "fahrer-sperren": () => `Fahrer gesperrt: ${b.name || b.discordId}, ${b.bis ? `bis ${String(b.bis).split("-").reverse().join(".")}` : "bis auf Weiteres"}`,
    "fahrer-entsperren": () => `Sperre aufgehoben: ${b.name || b.discordId}`,
    "fahrer-loeschen": () => `Fahrerprofil gelöscht: ${b.name || b.discordId}`,
    "strafe-loeschen": () => `Strafe gelöscht in ${serie(b.serie)}`,
    "einstufung-setzen": () => `Einstufung geändert in ${serie(b.serie)}`,
    "fahrer-aus-serie": () => `Fahrer aus Serie entfernt: ${serie(b.serie)}`,
    "fahrer-aus-rennen": () => `Fahrer aus Rennen genommen: ${rennen(b.rennen)}`,
    "profil-bearbeiten": () => `Fahrerprofil geändert: ${(b.profil || {}).iracingName}${b.bildEntfernen ? ", Profilbild entfernt" : ""}`,
    "nummer-bestaetigen": () => `Startnummer bestätigt: ${b.name}, neu #${b.nummer}`,
    "nummer-ablehnen": () => `Startnummer abgelehnt: ${b.name}, gewünscht #${b.nummer}`,
    "nummern-sperren": () => `Startnummern gesperrt: ${b.nummern}${b.grund ? ` (${b.grund})` : ""}`,
    "nummern-freigeben": () => `Startnummern wieder freigegeben: ${Nummern.text({ von: b.von, bis: b.bis })}`,
    "g61-sichtung-test": () => "",
    "anfrage-entscheiden": () => `Beitrittsanfrage ${b.ja === true ? "freigegeben" : "abgelehnt"} in ${serie(b.serie)}: ${b.name || b.discordId}`,
    "gast-entscheiden": () => `Gastanfrage ${b.ja === true ? "freigegeben" : "abgelehnt"} für ${rennen(b.rennen)}: ${b.name || b.discordId}`,
    "gast-liga": () => `Gast ${b.schritt === "entfernt" ? "aus der iRacing-Liga entfernt" : "in die iRacing-Liga aufgenommen"}: ${b.name || b.discordId}`,
    "gast-liga-link": () => `Link zur iRacing-Liga ${String(b.link || "").trim() ? "gesetzt" : "entfernt"}`,
    "community-entscheiden": () => `Community-Rennen ${b.ja === true ? `freigegeben (${b.stewarding === "darkline" ? "Stewarding durch Darkline" : "auf eigene Verantwortung"}${b.sponsored === true ? ", Darkline Sponsored" : ""})` : "abgelehnt"}: ${b.titel || b.id}`,
    "community-aenderung-entscheiden": () => `Änderung eines Community-Rennens ${b.ja === true ? "freigegeben" : "abgelehnt"}: ${b.titel || b.id}`,
    "community-absagen": () => `Community-Rennen abgesagt: ${b.titel || b.id}`,
    "community-ergebnis-loeschen": () => `Ergebnis eines Community-Rennens gelöscht: ${b.titel || b.id}`,
    "community-banner-weg": () => `Banner eines Community-Rennens entfernt: ${b.titel || b.id}`,
    "fahrzeug-entscheiden": () => {
      const p = b.protokoll || {};
      const wer = p.name || b.discordId || "";
      const wechsel = p.von || p.nach ? `${p.von || "?"} → ${p.nach || "?"}` : "";
      return `Fahrzeugwechsel ${b.ja === true ? "bestätigt" : "abgelehnt"} in ${serie(b.serie)}${wer ? `: ${wer}` : ""}${wechsel ? `, ${wechsel}` : ""}`;
    },
    "fahrzeug-setzen": () => {
      const p = b.protokoll || {};
      const wer = p.name || b.discordId || "";
      return `Fahrzeug gesetzt in ${serie(b.serie)}${wer ? `: ${wer}` : ""}, ${p.von && p.von !== p.nach ? `${p.von} → ` : ""}${p.nach || b.modell}`;
    },
    "fahrzeug-streichen": () => `Ergebnis wegen Fahrzeug gestrichen in ${serie(b.serie)}`,
    "sichtung-uebernehmen": () => `Klassen aus der Sichtung übernommen: ${serie(b.serie)}`,
    "sichtung-einrichten": () => `Sichtung eingerichtet: ${serie(b.serie)}`,
    "sichtung-zuruecksetzen": () => `Sichtungs-Abgabe zurückgesetzt in ${serie(b.serie)}: ${b.name || b.discordId}, ${b.streckeName || b.strecke}`,
    "sichtung-zuordnen": () => `Garage-61-Fahrer ${b.discordId ? "zugeordnet" : "Zuordnung gelöst"} in ${serie(b.serie)}: ${b.slug}`,
    "team-admin-loeschen": () => `Team gelöscht: ${b.name || b.team}`,
    "team-admin-logo-weg": () => `Teamlogo entfernt: ${b.name || b.team}`,
    "team-admin-entfernen": () => `Fahrer aus Team entfernt: ${b.fahrerName || b.discordId}, ${b.name || b.team}`,
    "team-admin-bearbeiten": () => `Team geändert: ${b.name} (${String(b.kuerzel || "").toUpperCase()})`,
    "vorfall-stimme": async () => `Stimme abgegeben: ${await vorfall()}`,
    "vorfall-urteil": async () => `Urteil zu einem Vorfall (${(b.urteil || {}).art}): ${await vorfall()}`,
    "vorfall-entfernen": () => `Vorfall aus dem Cockpit entfernt: ${rennen(b.rennen)}, ${String(b.titel || "").slice(0, 80)}`,
    "flagline-fertig": () => "Neue Version von Flagline veröffentlicht",
    "report-status": async () => `Report-Status geändert: ${await report()}`,
    "report-uebernehmen": async () => `${b.abgeben ? "Report abgegeben" : "Report übernommen"}: ${await report()}`,
    "report-urteil": async () => `Urteil gesprochen (${(b.urteil || {}).art}): ${await report()}`,
  };
  return texte[b.aktion] ? String(await texte[b.aktion]()).slice(0, 300) : "";
}

// Ein Fehler beim Protokollieren darf die eigentliche Aktion nicht zurückdrehen.
async function protokollieren(s, b, kat) {
  try {
    const text = await protokollText(b, kat);
    if (text) await blobPut(protokollPfad(Date.now(), crypto.randomBytes(3).toString("hex"), { wer: s.name, id: s.id, text }), "1", "text/plain");
  } catch (e) {
    console.error("Liga-Protokoll:", e.message);
  }
}

async function protokollLesen() {
  const alle = (await blobList(PROTOKOLL)).map(leseProtokoll).filter(Boolean).sort((a, b) => b.pfad.localeCompare(a.pfad));
  const alt = alle.slice(MAX_PROTOKOLL).map((e) => e.pfad);
  if (alt.length) await blobDelete(alt).catch((e) => console.error("Liga-Protokoll:", e.message));
  return alle.slice(0, MAX_PROTOKOLL).map(({ pfad, ...e }) => e);
}

// Hinweise für das Cockpit, kurz zwischengespeichert. Nach jeder Änderung der Rennleitung wird neu gerechnet.
let fehlendCache = { bis: 0, wert: null };
const COCKPIT_LEER = { fehlendeErgebnisse: [], pruefungen: [], strafkonten: [], sichtungen: [] };
async function cockpitHinweise(kat) {
  if (fehlendCache.wert && fehlendCache.bis > Date.now()) return fehlendCache.wert;
  const serien = kat.serien.filter((s) => s.status !== "beendet");
  const rennen = kat.rennen.filter((r) => serien.some((s) => s.id === r.serie));
  const ergebnisse = new Map(await Promise.all(serien.map(async (s) => [s.id, await D.ergebnisseLesen(s.id)])));
  const pruefungen = serien.flatMap((s) => ergebnisse.get(s.id).filter((e) => e.pruefung && !e.pruefung.erledigt).map((e) => ({ serie: s.id, serieName: s.name, id: e.id, strecke: e.strecke, start: e.start, noShows: e.pruefung.noShows, incidents: e.pruefung.incidents, fahrzeuge: e.pruefung.fahrzeuge || [], iratings: e.pruefung.iratings || [] })));
  const [reports, katalog] = await Promise.all([R.alleReports(false), Regeln.katalogLesen()]);
  const strafkonten = (await Promise.all(serien.map(async (s) => Strafkonto.konten(s, await D.privatLesen(s.id), reports, katalog)))).flat().map(({ verlauf, ...k }) => k);
  const mitSichtung = serien.filter((s) => s.einstufungArt === "sichtung");
  const sichtungen = mitSichtung.length ? await eintraege().then((alle) => Promise.all(mitSichtung.map((s) => Sichtung.fortschritt(s, alle)))).catch(() => []) : [];
  const wert = { fehlendeErgebnisse: D.rennenOhneErgebnis(rennen, ergebnisse, Date.now()), pruefungen, strafkonten, sichtungen };
  fehlendCache = { bis: Date.now() + 60000, wert };
  return wert;
}

// Die laut Anmeldung erwarteten Starter des Rennens, mit iRacing-ID für den Abgleich mit dem Ergebnis.
// Gaststarter fürs Cockpit: offene Anfragen kommender Rennen und Erinnerungen zur iRacing-Liga.
// Anfragen von Fahrern, die inzwischen in der Season oder schon gemeldet sind, fallen weg.
async function gastDaten(kat) {
  const [anfragen, gaeste, alle] = await Promise.all([Gaeste.alleAnfragen(), Gaeste.alleGaeste(), eintraege()]);
  const jetzt = Date.now();
  const nachId = new Map(kat.rennen.map((r) => [r.id, r]));
  const offen = anfragen.map((a) => ({ a, r: nachId.get(a.rennen) })).filter(({ a, r }) => {
    if (!r || r.status === "abgesagt") return false;
    const start = A.berlinNachUtc(r.datum, r.startzeit);
    if (start === null || start < jetzt) return false;
    return !alle.some((e) => e.discordId === a.discordId && ((e.typ === "serie" && e.serieId === r.serie) || (e.typ === "rennen" && e.rennenId === r.id)));
  }).map(({ a, r }) => {
    const serie = kat.serien.find((x) => x.id === r.serie) || {};
    const [stand] = A.baueRennen([r], alle, { jetzt, schlussMinuten: 60, discordId: "", serien: { [r.serie]: serie } });
    return { ...a, rennenTitel: r.titel || r.strecke || "Rennen", ohneGaeste: !!r.ohneGaeste, serie: r.serie, serieName: serie.name || "", datum: r.datum, startzeit: r.startzeit, plaetze: r.plaetze || 0, gemeldet: stand ? stand.starter.length : 0 };
  });
  return { gastAnfragen: offen, gastHinweise: Gaeste.ligaHinweise(gaeste, { rennen: kat.rennen, alle, serien: kat.serien, jetzt }), iracingLigaLink: (kat.einstellungen || {}).iracingLigaLink || "", iracingLigaNoetig: kat.serien.some((s) => s.status !== "beendet" && Gaeste.brauchtLiga(s)) };
}

async function erwarteteStarter(kat, serie, ergebnis) {
  const rennen = Renntag.rennenZumErgebnis(kat.rennen, serie.id, ergebnis);
  if (!rennen) return [];
  const [stand] = A.baueRennen([rennen], await eintraege(), { jetzt: Date.now(), schlussMinuten: 60, discordId: "", serien: { [serie.id]: serie }, mitIds: true, auchVergangene: true });
  return Promise.all(stand.starter.map(async (f) => { const t = await blobGet(A.profilPfad(f.discordId)); return { name: f.name, discordId: f.discordId, cust: t ? JSON.parse(t).custId : "" }; }));
}

// Daten für Grafik und Nachricht zu einem eingelesenen Ergebnis
async function berichtZumErgebnis(kat, serieId, id) {
  const serie = serieFinden(kat, serieId);
  const ergebnis = (await D.ergebnisseLesen(serieId)).find((e) => e.id === String(id));
  if (!ergebnis) throw new Hinweis("Dieses Ergebnis gibt es nicht.");
  const bericht = Renntag.berichtDaten(serie, ergebnis, await D.tabelleLesen(serieId), kat.rennen);
  if (!bericht) throw new Hinweis("Für dieses Rennen gibt es noch keinen Rennbericht.");
  const stand = R.ergebnisStand(ergebnis.start, { serie, rennen: kat.rennen, reports: await Vorfaelle.mitOffenen(await R.alleReports(true), true), privat: await D.privatLesen(serieId), jetzt: Date.now() });
  // Namen aus dem Ergebnis über die iRacing-ID dem Discord-Konto zuordnen. Ohne Treffer bleibt es beim Namen.
  const { discord } = await gemeldeteFahrer(kat, serieId).catch(() => ({ discord: new Map() }));
  const erwaehnungen = Object.fromEntries((ergebnis.fahrer || []).filter((f) => discord.get(String(f.cust))).map((f) => [f.name, discord.get(String(f.cust))]));
  return { ...bericht, erwaehnungen, vorlaeufig: stand === "vorlaeufig" };
}

// Bildziel „partner:<id>“ führt zum Logo eines Partners.
function partnerZiel(kat, ziel) {
  const m = /^partner:(.+)$/.exec(String(ziel || ""));
  if (!m) return null;
  const partner = (kat.partner || []).find((p) => p.id === m[1]);
  if (!partner) throw new Hinweis("Diesen Partner gibt es nicht.");
  return partner;
}
const partnerErsetzen = (kat, id, neu) => D.partnerSpeichern((kat.partner || []).map((p) => (p.id === id ? neu : p)));

// Bildziel „strecke:<id>“ führt zu einer Strecke der Bibliothek.
function streckeZiel(kat, ziel) {
  const m = /^strecke:(.+)$/.exec(String(ziel || ""));
  if (!m) return null;
  const strecke = kat.strecken.find((s) => s.id === m[1]);
  if (!strecke) throw new Hinweis("Diese Strecke gibt es nicht.");
  return strecke;
}

// Bei Events zählt nur die Platzierung, Strafpunkte hätten dort keine Wirkung.
function keinePunkteBeiEvents(kat, serieId, art) {
  const serie = kat.serien.find((s) => s.id === serieId);
  if (art === "strafpunkte" && serie && serie.typ === "event") throw new Hinweis("Bei Events gibt es keine Strafpunkte. Bitte wähle eine Zeitstrafe oder Disqualifikation.");
  if (art === "strafpunkte" && Community.idAusRennen(serieId)) throw new Hinweis("Bei Community-Rennen gibt es keine Strafpunkte. Bitte wähle eine Verwarnung, Zeitstrafe oder Disqualifikation.");
}

// Rolle einer bestehenden Season geändert: gleich an alle schon gemeldeten Fahrer verteilen. Was nicht klappt, holt der tägliche Lauf nach.
async function rolleVerteilen(serie, kat) {
  const nur = new Set((await eintraege()).filter((e) => e.typ === "serie" && e.serieId === serie.id).map((e) => e.discordId));
  if (!nur.size) return "";
  await Dc.alleAbgleichen({ nur, serien: kat.serien.map((s) => (s.id === serie.id ? serie : s)), bis: Date.now() + 20e3 });
  if (!serie.discordRolle || serie.entwurf) return "";
  const staende = await Promise.all([...nur].map(async (id) => { try { return JSON.parse(await blobGet(A.profilPfad(id))).discord || {}; } catch (e) { return {}; } }));
  const offen = staende.filter((d) => !(d.r || []).includes(serie.discordRolle)).length;
  return offen ? `${offen} von ${nur.size} Fahrern ${offen === 1 ? "hat" : "haben"} die Discord-Rolle noch nicht. Das wird beim nächsten Besuch im Fahrerbereich oder spätestens morgen nachgeholt.` : "";
}

const aktionen = {
  "flagline-teil": (b) => Flagline.teilSpeichern(b),
  "flagline-fertig": (b, kat, s) => Flagline.veroeffentlichen(b, s.name),
  async "serie-speichern"(b, kat) {
    // Die Einrichtung der Sichtung steht im eigenen Menüpunkt. Das Season-Formular schickt sie nicht mit, sie bleibt erhalten.
    const gespeichert = b.id && D.istId(b.id) ? JSON.parse((await blobGet(`liga/daten/serien/${b.id}.json`)) || "{}") : {};
    const sichtung = Object.fromEntries(D.SICHTUNG_FELDER.filter((k) => gespeichert[k] !== undefined && (b.serie || {})[k] === undefined).map((k) => [k, gespeichert[k]]));
    let daten = D.pruefeSerie({ ...sichtung, ...(b.serie || {}) });
    // Automatische Fahrzeugliste gleich beim Speichern holen. Antwortet Garage 61 nicht, bleibt die bisherige Liste, der tägliche Abgleich holt es nach.
    if (daten.modelleKlassen.length) {
      // Bei gleichen Klassen kommen neue Fahrzeuge nur bis zur iRacing-Grenze dazu. Andere Klassen: Liste ganz neu, ohne Stand gilt sie als noch nicht errechnet.
      const gleicheKlassen = [...daten.modelleKlassen].sort().join() === [...(gespeichert.modelleKlassen || [])].sort().join();
      if (!gleicheKlassen) gespeichert.modelleStand = "";
      // Auswahl aus den Kacheln im Cockpit: Was dort an ist, gilt als schon erlaubt und geht neuen, wartenden Fahrzeugen vor.
      const wahl = Array.isArray(b.serie.modelleWahl) ? F.pruefeModelle(b.serie.modelleWahl) : null;
      const stand = { modelle: wahl || gespeichert.modelle || [], modelleWartend: gespeichert.modelleWartend || [], modelleStand: wahl ? "wahl" : gespeichert.modelleStand || "" };
      try { daten = await F.automatisch({ ...daten, ...stand }, null, true); }
      catch (e) { console.warn("Fahrzeugliste:", e.message); daten = { ...daten, modelle: wahl || gespeichert.modelle || daten.modelleZusatz, modelleStand: stand.modelleStand }; }
      if (wahl) daten.modelleStand = gespeichert.modelleStand && JSON.stringify(daten.modelle) === JSON.stringify(gespeichert.modelle || []) ? gespeichert.modelleStand : new Date().toISOString();
    }
    let id = b.id;
    if (id) {
      const bisher = serieFinden(kat, D.brauchtId(id));
      D.nichtUeberschreiben(b.vorher, bisher, ["bildVersion"], "Diese Serie");
      if (bisher.bildVersion) daten.bildVersion = bisher.bildVersion;
    } else {
      id = D.slug(daten.name);
      if (!D.istId(id)) throw new Hinweis("Dieser Name ergibt keine gültige Kennung.");
      if (kat.serien.some((s) => s.id === id)) throw new Hinweis("Eine Serie mit diesem Namen gibt es schon.");
    }
    // Discord-Rolle der Season: neu anlegen oder prüfen, dass sie nichts freischaltet. Eine unveränderte Rolle bleibt, auch wenn Discord gerade nicht antwortet.
    const wahl = b.serie || {};
    if (daten.typ !== "event" && wahl.discordRolle === "neu") daten.discordRolle = await Dc.rolleAnlegen(wahl.discordRolleNeu);
    else if (daten.discordRolle && daten.discordRolle !== (gespeichert.discordRolle || "")) await Dc.rollePruefen(daten.discordRolle);
    await D.serieSpeichern(id, daten);
    // Geänderte Punkte oder Klassen wirken sofort auf die Tabelle.
    if (b.id) await D.tabelleNeu(id, { ...daten, id }, await D.ergebnisseLesen(id), kat.rennen);
    const rollenHinweis = b.id && daten.discordRolle !== (gespeichert.discordRolle || "") ? await rolleVerteilen({ ...daten, id }, kat).catch((e) => { console.warn("Season-Rolle:", e.message); return ""; }) : "";
    const hinweis = [F.grenzHinweis(daten), rollenHinweis].filter(Boolean).join(" ");
    return { id, ...(hinweis ? { hinweis } : {}) };
  },
  async "serie-loeschen"(b, kat) {
    const serie = serieFinden(kat, b.id);
    const rennen = kat.rennen.filter((r) => r.serie === b.id);
    const ids = new Set(rennen.map((r) => r.id));
    const meldungen = (await eintraege()).filter((e) => (e.typ === "serie" && e.serieId === b.id) || (e.typ !== "serie" && ids.has(e.rennenId)));
    const hatDaten = rennen.length || meldungen.length || (await D.ergebnisseLesen(b.id)).length;
    if (hatDaten && serie.status !== "beendet") throw new Hinweis("Diese Serie hat noch Rennen, Meldungen oder Ergebnisse. Setze sie zuerst auf „Beendet“, dann lässt sie sich komplett löschen.");
    if (hatDaten && b.bestaetigung !== serie.name) throw new Hinweis("Bitte bestätige das Löschen mit dem genauen Namen der Serie.");
    if (meldungen.length) await blobDelete(meldungen.map((e) => e.pfad));
    await Promise.all(rennen.map((r) => D.rennenLoeschen(r.id)));
    for (const r of rennen) await Tippspiel.rennenLoeschen(r.id).catch(() => {});
    await Tippspiel.serieLoeschen(b.id).catch(() => {});
    await R.derSerieLoeschen(b.id);
    await Vorfaelle.derSerieLoeschen(b.id);
    await D.serieDatenLoeschen(b.id);
    await Sichtung.derSerieLoeschen(b.id).catch(() => {});
    await Anfragen.derSerieLoeschen(b.id).catch(() => {});
    await D.serieLoeschen(b.id);
    if (serie.bildVersion) await D.bildLoeschen(`serie-${b.id}`);
    return {};
  },
  // Partner (Sponsoren): einmal anlegen, dann an Serie, Klasse oder Rennen auswählen
  async "partner-speichern"(b, kat) {
    const daten = D.pruefePartner(b.partner || {});
    const liste = kat.partner || [];
    let id = b.id;
    if (id) {
      const bisher = liste.find((p) => p.id === id);
      if (!bisher) throw new Hinweis("Diesen Partner gibt es nicht.");
      D.nichtUeberschreiben(b.vorher, bisher, ["logoVersion"], "Dieser Partner");
      await D.partnerSpeichern(liste.map((p) => (p.id === id ? { id, ...daten, ...(p.logoVersion ? { logoVersion: p.logoVersion } : {}) } : p)));
    } else {
      id = D.slug(daten.name);
      if (!D.istId(id)) throw new Hinweis("Dieser Name ergibt keine gültige Kennung.");
      if (liste.some((p) => p.id === id)) throw new Hinweis("Einen Partner mit diesem Namen gibt es schon.");
      await D.partnerSpeichern([...liste, { id, ...daten }]);
    }
    return { id };
  },
  // Zuordnungen an Serien und Rennen bleiben stehen und laufen ins Leere, die Seite zeigt dort dann nichts.
  async "partner-loeschen"(b, kat) {
    const partner = (kat.partner || []).find((p) => p.id === b.id);
    if (!partner) throw new Hinweis("Diesen Partner gibt es nicht.");
    await D.partnerSpeichern(kat.partner.filter((p) => p.id !== b.id));
    if (partner.logoVersion) await D.bildLoeschen(`partner-${b.id}`);
    return {};
  },
  async "partner-verschieben"(b, kat) {
    const liste = [...(kat.partner || [])];
    const i = liste.findIndex((p) => p.id === b.id);
    const j = i + (b.richtung === "hoch" ? -1 : 1);
    if (i < 0) throw new Hinweis("Diesen Partner gibt es nicht.");
    if (j < 0 || j >= liste.length) return {};
    [liste[i], liste[j]] = [liste[j], liste[i]];
    await D.partnerSpeichern(liste);
    return {};
  },
  async "strecke-speichern"(b, kat) {
    const daten = D.pruefeStrecke(b.strecke || {});
    let id = b.id;
    if (id) {
      const bisher = kat.strecken.find((s) => s.id === id);
      if (!bisher) throw new Hinweis("Diese Strecke gibt es nicht.");
      D.nichtUeberschreiben(b.vorher, bisher, ["kartenVersion"], "Diese Strecke");
      if (bisher.kartenVersion) daten.kartenVersion = bisher.kartenVersion;
      if (bisher.g61) daten.g61 = bisher.g61;
    } else {
      id = D.slug([daten.name, daten.variante].filter(Boolean).join(" "));
      if (!D.istId(id)) throw new Hinweis("Dieser Name ergibt keine gültige Kennung.");
      if (kat.strecken.some((s) => s.id === id)) throw new Hinweis("Diese Strecke gibt es schon.");
    }
    await D.streckeSpeichern(id, daten);
    return { id };
  },
  // Geplante Rennen behalten den Streckennamen, nur die Karte entfällt.
  async "strecke-loeschen"(b, kat) {
    const strecke = kat.strecken.find((s) => s.id === b.id);
    if (!strecke) throw new Hinweis("Diese Strecke gibt es nicht.");
    if (!strecke.importiert) await D.streckeLoeschen(b.id);
    await D.streckeAusImportEntfernen(b.id);
    if (strecke.kartenVersion) await D.bildLoeschen(`strecke-${b.id}`);
    return {};
  },
  // Holt alle Strecken aus Garage 61. Eigene Strecken und ihre Karten bleiben unverändert.
  async "strecken-import"(b, kat) {
    const liste = await G.streckenLaden();
    if (!liste.length) throw new Hinweis("Garage 61 hat keine Strecken geliefert.");
    await D.streckenImportSpeichern(liste);
    const gesamt = D.streckenZusammen(kat.strecken.filter((s) => !s.importiert), liste).length;
    return { gelesen: liste.length, neu: Math.max(0, gesamt - kat.strecken.length) };
  },
  // Liefert nur die Linie. Gezeichnet und über „bild-speichern“ abgelegt wird sie im Browser, wie jedes hochgeladene Bild.
  async "strecke-karte"(b, kat) {
    const strecke = kat.strecken.find((s) => s.id === b.id);
    if (!strecke) throw new Hinweis("Diese Strecke gibt es nicht.");
    return G.kartendaten(strecke);
  },
  // Teams: Die Rennleitung kann umbenennen, Mitglieder entfernen und Teams löschen. Gründen und Beitreten bleibt bei den Fahrern.
  async "team-admin-loeschen"(b) {
    await Teams.adminLoeschen(String(b.team || ""));
    return {};
  },
  async "team-admin-logo-weg"(b) {
    await Teams.adminLogoWeg(String(b.team || ""));
    return {};
  },
  async "team-admin-entfernen"(b) {
    await Teams.adminEntfernen(String(b.team || ""), D.brauchtId(String(b.discordId || "")));
    return {};
  },
  async "team-admin-bearbeiten"(b) {
    await Teams.adminBearbeiten(String(b.team || ""), b);
    return {};
  },
  // Korrigiert das Profil eines Fahrers. Es gelten dieselben Prüfungen wie im Fahrerbereich.
  async "profil-bearbeiten"(b, kat) {
    const discordId = D.brauchtId(b.discordId);
    const gespeichert = await blobGet(A.profilPfad(discordId));
    if (!gespeichert) throw new Hinweis("Dieser Fahrer hat noch kein Profil.");
    const bisher = JSON.parse(gespeichert);
    // Die Zustimmung zur Fahrerübersicht gibt nur der Fahrer selbst, die Rennleitung übernimmt sie unverändert.
    // Fehlt die Entscheidung noch, bleibt sie offen (undefined), damit der Fahrer weiter gefragt wird.
    const extras = { ...A.pruefeExtras(b.profil), zeigeBild: !b.bildEntfernen && bisher.zeigeBild !== false, uebersicht: typeof bisher.uebersicht === "boolean" ? bisher.uebersicht : undefined };
    A.nummerPflicht(extras);
    const geaendert = extras.nummer !== bisher.nummer;
    const entscheid = geaendert ? P.nummerEntscheid("bestaetigt", extras.nummer) : null;
    const felder = { ...A.pruefeProfil(b.profil), ...extras, ...(entscheid ? { nummerEntscheid: entscheid } : {}), gespeichert: new Date().toISOString() };
    await P.speichern({ id: discordId, avatar: "" }, { ...bisher, ...felder }, extras);
    // Nur die bearbeiteten Felder, damit z. B. der Discord-Stand aus einem gleichzeitigen Abgleich erhalten bleibt.
    const profil = await D.jsonAendern(A.profilPfad(discordId), (aktuell) => ({ ...(aktuell || bisher), ...felder }));
    // Hat die Rennleitung die Nummer selbst geändert, ist ein offener Antrag erledigt.
    if (geaendert) await P.wunschLoeschen(discordId);
    // Name und Nummer im Liga-Team mitziehen. Ein Fehler hier darf das Speichern nicht verhindern.
    await Teams.mitgliedAktualisieren(discordId, profil).catch((e) => console.warn("Liga: Team aktualisieren:", e.message));
    await Dc.abgleichen(discordId, profil, await eintraege(), kat.serien);
    if (entscheid) await Dc.nachricht(discordId, entscheid.text);
    return { custId: profil.custId };
  },
  // Startnummern, die Fahrer nicht selbst wählen können
  async "nummern-sperren"(b, kat, s) {
    return { nummernSperren: await Nummern.sperren(b.nummern, b.grund, s && s.name) };
  },
  async "nummern-freigeben"(b) {
    return { nummernSperren: await Nummern.freigeben(b.von, b.bis) };
  },
  async "nummer-bestaetigen"(b, kat) {
    const discordId = D.brauchtId(b.discordId);
    const wunsch = await P.wunschLesen(discordId);
    if (!wunsch) throw new Hinweis("Dieser Antrag liegt nicht mehr vor.");
    const gespeichert = await blobGet(A.profilPfad(discordId));
    if (!gespeichert) throw new Hinweis("Dieser Fahrer hat noch kein Profil.");
    const bisher = JSON.parse(gespeichert);
    const extras = { nummer: wunsch.nach, land: bisher.land || "", team: bisher.team || "", kanal: bisher.kanal || "", zeigeBild: bisher.zeigeBild !== false, uebersicht: bisher.uebersicht === true };
    const entscheid = P.nummerEntscheid("bestaetigt", wunsch.nach);
    const felder = { nummer: wunsch.nach, nummerEntscheid: entscheid, gespeichert: new Date().toISOString() };
    await P.speichern({ id: discordId, avatar: "" }, { ...bisher, ...felder }, extras);
    const profil = await D.jsonAendern(A.profilPfad(discordId), (aktuell) => ({ ...(aktuell || bisher), ...felder }));
    await P.wunschLoeschen(discordId);
    await Teams.mitgliedAktualisieren(discordId, profil).catch((e) => console.warn("Liga: Team aktualisieren:", e.message));
    await Dc.abgleichen(discordId, profil, await eintraege(), kat.serien);
    await Dc.nachricht(discordId, entscheid.text);
    return {};
  },
  // Zugriffstest für die Sichtung: Was liefert Garage 61 aus dem Liga-Team? Nur lesen, nichts wird gespeichert.
  // Zeigt Team, Mitglieder, Sessions der letzten 14 Tage und die Felder einer Beispielrunde, damit die Sichtung auf echte Daten passt.
  async "g61-sichtung-test"() {
    const team = process.env.G61_SICHTUNG_TEAM || "darkline-simracing-series";
    const T = "G61_SICHTUNG_TOKEN";
    const schritt = async (name, fn) => { try { return { name, ok: true, daten: await fn() }; } catch (e) { return { name, ok: false, fehler: `${e.status ? `Code ${e.status}: ` : ""}${e.message}` }; } };
    const kurz = (o, tiefe = 0) => (Array.isArray(o) ? (o.length ? [kurz(o[0], tiefe + 1), `… ${o.length} Einträge`] : []) : o && typeof o === "object" ? (tiefe > 2 ? "{…}" : Object.fromEntries(Object.entries(o).slice(0, 40).map(([k, v]) => [k, kurz(v, tiefe + 1)]))) : o);
    const nach = new Date(Date.now() - 14 * 864e5).toISOString();
    const teamInfo = await schritt("Team", async () => { const t = await G61.g61Get(`/teams/${team}`, {}, T); return { name: t.name, slug: t.slug, mitglieder: (t.members || t.drivers || []).map((m) => [m.firstName, m.lastName].filter(Boolean).join(" ") || m.slug || m.name), felder: Object.keys(t) }; });
    const events = await schritt("Sessions (14 Tage)", async () => G61.items(await G61.g61Get("/events", { team, after: nach, before: new Date().toISOString(), limit: 20 }, T)).map((e) => ({ id: e.id, start: e.startedAt, strecke: e.track && e.track.name, variante: e.track && e.track.variant, auto: e.car && e.car.name, runden: e.lapCount, fahrer: (e.drivers || []).length, iracing: !!e.platformEvent, felder: Object.keys(e) })));
    const ersteId = events.ok && events.daten.find((e) => e.runden > 0);
    const beispiel = ersteId ? await schritt("Beispiel-Session", async () => { const ev = await G61.g61Get(`/events/${ersteId.id}`, {}, T); const { laps, ...rest } = ev; return { session: kurz(rest), runden: (laps || []).length, ersteRunde: kurz((laps || [])[0] || null), sessionArten: [...new Set((laps || []).map((l) => l.sessionType))], sauber: (laps || []).filter((l) => l.clean).length }; }) : { name: "Beispiel-Session", ok: false, fehler: "Keine Session mit Runden in den letzten 14 Tagen gefunden. Bitte ein paar Runden fahren und erneut testen." };
    return { g61Test: { team, schritte: [teamInfo, events, beispiel] } };
  },
  // Alle Fahrzeugnamen aus Garage 61 als Vorschlag für die Fahrzeugliste einer Season
  async fahrzeugliste() {
    // Garage-61-Fehler (kein Zugriff, ausgelastet) sollen im Formular lesbar ankommen, nicht als „Technischer Fehler“.
    const liste = await G61.cars().catch((e) => { throw new Hinweis(`Garage 61: ${e.message} Du kannst die Fahrzeuge auch von Hand eintragen.`); });
    const namen = [...new Set([...liste.values()].map((n) => String(n || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de"));
    return { fahrzeuge: namen };
  },
  // Fahrzeugwechsel: Antrag des Fahrers bestätigen oder ablehnen, der Fahrer bekommt eine Direktnachricht.
  async "fahrzeug-entscheiden"(b, kat) {
    const serie = serieFinden(kat, b.serie);
    const discordId = D.brauchtId(b.discordId);
    const vorher = await F.lesen(serie.id, discordId);
    const ja = b.ja === true;
    const grund = String(b.grund || "").trim().slice(0, 300);
    await F.entscheiden(serie, discordId, ja);
    const nach = vorher && vorher.antrag ? vorher.antrag.nach : "";
    // Für das Änderungsprotokoll: wer, von welchem auf welches Fahrzeug. Vom Server gelesen, nicht vom Browser übernommen.
    b.protokoll = { name: (vorher && vorher.name) || "", von: (vorher && vorher.modell) || "", nach };
    await Dc.nachricht(discordId, ja ? `✅ Dein Fahrzeugwechsel in **${serie.name}** ist bestätigt: Ab dem nächsten Rennen fährst du den **${nach}**.` : `❌ Dein Fahrzeugwechsel in **${serie.name}** auf den ${nach} wurde abgelehnt. Du fährst weiter den **${vorher ? vorher.modell : ""}**.${grund ? `\nGrund: ${grund}` : ""}`);
    return {};
  },
  // Beitrittsanfrage einer privaten Season: Freigabe macht daraus eine normale Season-Anmeldung, der Fahrer bekommt in beiden Fällen eine Direktnachricht.
  async "anfrage-entscheiden"(b, kat) {
    const serie = serieFinden(kat, b.serie);
    const discordId = D.brauchtId(b.discordId);
    const anfrage = await Anfragen.lesen(serie.id, discordId);
    if (!anfrage) throw new Hinweis("Diese Anfrage liegt nicht mehr vor.");
    if (b.ja !== true) {
      await Anfragen.loeschen(serie.id, discordId);
      await Dc.nachricht(discordId, Anfragen.ablehnungText(serie, String(b.grund || "").trim().slice(0, 300)));
      return {};
    }
    if (serie.status === "beendet") throw new Hinweis("Diese Season ist beendet.");
    const alle = await eintraege();
    if (!alle.some((e) => e.typ === "serie" && e.serieId === serie.id && e.discordId === discordId)) {
      // Das Fahrzeug aus der Anfrage. Hat die Rennleitung die Liste inzwischen geändert, wird es ohne Fahrzeug übernommen und lässt sich im Fahrerbereich wählen.
      let modell = "";
      try { modell = F.modellPruefen(serie, anfrage.modell || ""); } catch (e) { modell = ""; }
      if (modell) await F.waehlen(serie, discordId, modell, anfrage.name);
      await blobPut(A.mitgliedPfad(serie.id, discordId, anfrage.fahrzeugklasse || "", anfrage.name || "Fahrer"), JSON.stringify({ irating: anfrage.irating ?? null }), "text/plain");
      if (serie.einstufungArt === "sichtung" && !serie.ohneKlassen) await Dc.nachricht(discordId, Sichtung.einladungText(serie, modell)).catch(() => {});
    }
    await Anfragen.loeschen(serie.id, discordId);
    const profilText = await blobGet(A.profilPfad(discordId));
    if (profilText) await Dc.abgleichen(discordId, JSON.parse(profilText), await eintraege(), kat.serien).catch(() => {});
    await Dc.nachricht(discordId, Anfragen.freigabeText(serie));
    return {};
  },
  // Gastanfrage (Reglement 2.2): Freigabe macht daraus eine Einzelmeldung für genau dieses Rennen. Der Fahrer bekommt in beiden Fällen eine Direktnachricht.
  async "gast-entscheiden"(b, kat) {
    const discordId = D.brauchtId(b.discordId);
    const rennen = kat.rennen.find((r) => r.id === b.rennen);
    if (!rennen) throw new Hinweis("Dieses Rennen gibt es nicht mehr.");
    const serie = serieFinden(kat, rennen.serie);
    const anfrage = await Gaeste.anfrageLesen(discordId, rennen.id);
    if (!anfrage) throw new Hinweis("Diese Anfrage liegt nicht mehr vor.");
    if (b.ja !== true) {
      await Gaeste.anfrageLoeschen(discordId, rennen.id);
      await Dc.nachricht(discordId, Gaeste.ablehnungText(serie, rennen, String(b.grund || "").trim().slice(0, 300)));
      return {};
    }
    const start = A.berlinNachUtc(rennen.datum, rennen.startzeit);
    if (rennen.status === "abgesagt" || start === null || start < Date.now()) throw new Hinweis("Dieses Rennen ist abgesagt oder schon gestartet.");
    const alle = await eintraege();
    const schonDa = alle.some((e) => e.discordId === discordId && ((e.typ === "rennen" && e.rennenId === rennen.id) || (e.typ === "serie" && e.serieId === serie.id)));
    if (!schonDa) await blobPut(A.anmeldungPfad(rennen.id, discordId, anfrage.fahrzeugklasse || "", anfrage.name || "Fahrer"), "1", "text/plain");
    await Gaeste.gastSpeichern(rennen.id, discordId, { name: anfrage.name || "Fahrer", custId: anfrage.custId || "", freigegeben: new Date().toISOString(), inLiga: false, entfernt: false });
    await Gaeste.anfrageLoeschen(discordId, rennen.id);
    await Dc.nachricht(discordId, Gaeste.freigabeText(serie, rennen, (kat.einstellungen || {}).iracingLigaLink || ""));
    return {};
  },
  // Erinnerung abhaken: Gast in die iRacing-Liga aufgenommen oder nach dem Rennen wieder entfernt
  async "gast-liga"(b) {
    const discordId = D.brauchtId(b.discordId);
    const rennenId = D.brauchtId(b.rennen);
    const gast = await Gaeste.gastLesen(rennenId, discordId);
    if (!gast) throw new Hinweis("Diesen Gast gibt es nicht mehr.");
    const zeit = new Date().toISOString();
    await Gaeste.gastSpeichern(rennenId, discordId, b.schritt === "entfernt" ? { ...gast, entfernt: zeit } : { ...gast, inLiga: zeit });
    return {};
  },
  // Reihenfolge der Serien auf /liga und im Cockpit. Unbekannte IDs fallen weg, fehlende Serien hängen hinten an.
  async "serien-reihenfolge"(b, kat) {
    const bekannt = new Set(kat.serien.map((s) => s.id));
    const reihe = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(String).filter((id) => bekannt.has(id)))];
    if (!reihe.length) throw new Hinweis("Keine gültige Reihenfolge übergeben.");
    await D.einstellungenSpeichern({ ...(kat.einstellungen || {}), serienReihenfolge: reihe });
    return {};
  },
  // Link zur iRacing-Liga, er steht in der Direktnachricht an freigegebene Gäste. Leer entfernt ihn.
  async "gast-liga-link"(b, kat) {
    const link = Gaeste.ligaLinkPruefen(b.link);
    const { iracingLigaLink, ...rest } = kat.einstellungen || {};
    await D.einstellungenSpeichern(link ? { ...rest, iracingLigaLink: link } : rest);
    return { link };
  },
  // Community-Rennen: Freigabe mit Stewarding und optional „Darkline Sponsored“, oder Ablehnung mit Grund. Der Fahrer bekommt eine Direktnachricht.
  async "community-entscheiden"(b, kat, s) {
    const ja = b.ja === true;
    const antrag = await Community.entscheiden(String(b.id || ""), { ja, stewarding: String(b.stewarding || ""), sponsored: b.sponsored === true, grund: b.grund }, s && s.name);
    // Die Entscheidung gilt auch, wenn die Direktnachricht nicht zugestellt werden kann.
    await Dc.nachricht(antrag.discordId, ja ? Community.freigabeText(antrag) : Community.ablehnungText(antrag, antrag.entscheid.grund)).catch((e) => console.warn("Community-Rennen: Nachricht:", e.message));
    return {};
  },
  // Beantragte Änderung eines Community-Rennens: Bei Freigabe bekommen Veranstalter und alle Gemeldeten eine Direktnachricht.
  async "community-aenderung-entscheiden"(b) {
    const ja = b.ja === true;
    const { vorher, nachher } = await Community.aenderungEntscheiden(String(b.id || ""), ja);
    const grund = String(b.grund || "").trim().slice(0, 300);
    const nachrichten = ja
      ? [{ an: vorher.discordId, text: Community.aenderungFreigabeText(nachher) }, ...Community.gemeldeteIds(nachher, await eintraege()).filter((x) => x !== vorher.discordId).map((an) => ({ an, text: Community.neuerTerminText(nachher) }))]
      : [{ an: vorher.discordId, text: Community.aenderungAbgelehntText(vorher, grund) }];
    for (const n of nachrichten) await Dc.nachricht(n.an, n.text).catch((e) => console.warn("Community-Rennen: Nachricht:", e.message));
    return {};
  },
  // Die Rennleitung sagt ein freigegebenes Community-Rennen ab. Veranstalter, Gemeldete und offene Anfragen werden informiert.
  async "community-absagen"(b, kat, s) {
    const grund = String(b.grund || "").trim().slice(0, 300);
    const a = await Community.adminAbsagen(String(b.id || ""), grund, s && s.name);
    const an = [a.discordId, ...Community.gemeldeteIds(a, await eintraege()), ...(a.anfragen || []).map((x) => x.discordId)].filter((x, i, l) => l.indexOf(x) === i);
    for (const id of an) await Dc.nachricht(id, Community.absageText(a, grund, true)).catch((e) => console.warn("Community-Rennen: Nachricht:", e.message));
    return {};
  },
  // Falsches Ergebnis eines Community-Rennens entfernen. Der Veranstalter kann danach ein neues hochladen.
  async "community-ergebnis-loeschen"(b) {
    await Community.ergebnisLoeschen(String(b.id || ""));
    return {};
  },
  // Unpassender Banner eines Community-Rennens: Die Rennleitung entfernt ihn, der Fahrer bekommt eine Direktnachricht.
  async "community-banner-weg"(b) {
    const antrag = await Community.adminBannerWeg(String(b.id || ""));
    await Dc.nachricht(antrag.discordId, Community.bannerEntferntText(antrag)).catch((e) => console.warn("Community-Rennen: Nachricht:", e.message));
    return {};
  },
  // Die Rennleitung setzt das Fahrzeug direkt, etwa nach einem im Rennen festgestellten Wechsel.
  async "fahrzeug-setzen"(b, kat) {
    const serie = serieFinden(kat, b.serie);
    const discordId = D.brauchtId(b.discordId);
    const vorher = await F.lesen(serie.id, discordId);
    const neu = await F.setzen(serie, discordId, String(b.modell || ""));
    // Für das Änderungsprotokoll: wer, von welchem auf welches Fahrzeug, vom Server gelesen.
    b.protokoll = { name: (neu && neu.name) || (vorher && vorher.name) || "", von: (vorher && vorher.modell) || "", nach: (neu && neu.modell) || String(b.modell || "") };
    return {};
  },
  // Anderes Auto als gemeldet und nicht genehmigt: Das Ergebnis dieses Fahrers wird gestrichen (gewertet wie eine Disqualifikation).
  async "fahrzeug-streichen"(b, kat) {
    serieFinden(kat, b.serie);
    const ergebnis = (await D.ergebnisseLesen(b.serie)).find((e) => e.id === String(b.rennen));
    const fahrer = ergebnis && ergebnis.fahrer.find((f) => f.cust === String(b.cust));
    if (!fahrer) throw new Hinweis("Dieses Ergebnis gibt es nicht mehr.");
    const id = `fz-${ergebnis.id}-${fahrer.cust}`;
    await D.privatAendern(b.serie, (privat) => ((privat.disqualifikationen || []).some((x) => x.id === id) ? undefined : { ...privat, disqualifikationen: [...(privat.disqualifikationen || []), { id, rennen: ergebnis.id, cust: fahrer.cust, name: fahrer.name, grund: `Nicht gemeldetes Fahrzeug (${fahrer.fahrzeug})` }] }));
    await neuBerechnen(kat, b.serie);
    return {};
  },
  async "nummer-ablehnen"(b) {
    const discordId = D.brauchtId(b.discordId);
    const wunsch = await P.wunschLesen(discordId);
    if (!wunsch) throw new Hinweis("Dieser Antrag liegt nicht mehr vor.");
    const entscheid = P.nummerEntscheid("abgelehnt", wunsch.nach, wunsch.von, String(b.grund || "").trim().slice(0, 300));
    await D.jsonAendern(A.profilPfad(discordId), (aktuell) => (aktuell ? { ...aktuell, nummerEntscheid: entscheid } : undefined));
    await P.wunschLoeschen(discordId);
    await Dc.nachricht(discordId, entscheid.text);
    return {};
  },
  // Nur der Anfragen-Kanal: ein Beispiel mit den Knöpfen „Ich kümmere mich“ und „Erledigt“, ohne Ping und ohne andere Kanäle
  async "discord-knopf-test"(b, kat, s) {
    if (!Meldungen.mitBot()) throw new Hinweis("Der Liga-Bot ist noch nicht eingerichtet (LIGA_BOT_TOKEN und LIGA_DISCORD_KANAL_ANFRAGEN in Vercel).");
    const karte = { title: "Test: Anfrage mit Knöpfen", color: 0xd3121b, description: "So kommen ab jetzt alle Anfragen an. Probiert „Ich kümmere mich“ und „Erledigt“ aus.", fields: [{ name: "Ausgelöst von", value: s.name || "Rennleitung", inline: true }], footer: { text: "Nur ein Test, keine echte Anfrage." } };
    const ok = await Meldungen.melden(`test:${Date.now()}`, karte, [], { linkText: "Cockpit öffnen" });
    if (!ok) throw new Hinweis("Der Test kam nicht an. Bitte prüfe, ob der Bot im Anfragen-Kanal schreiben darf.");
    const art = (Object.values((await Meldungen.lesen()).eintraege).sort((x, y) => (x.zeit < y.zeit ? 1 : -1))[0] || {}).art;
    if (art !== "bot") throw new Hinweis("Der Bot konnte nicht posten, der Test kam über den alten Webhook ohne Knöpfe. Bitte prüfe die Rechte des Bots im Anfragen-Kanal.");
    return {};
  },
  // Nur der Report-Kanal: ein Beispiel-Report mit „Ich übernehme“, ohne Ping. Der Knopf ändert dabei keinen echten Report.
  async "discord-report-test"(b, kat, s) {
    if (!Meldungen.mitBot("reports")) throw new Hinweis("Für Reports fehlt noch die Kanal-ID (LIGA_DISCORD_KANAL_REPORTS in Vercel, danach Redeploy).");
    const karte = { ...R.reportKarte({ serie: "GT3 Sprint", rennen: "Rennen 3 · Spa", session: "rennen", zeitstempel: "24:17", stelle: "Runde 5, Kurve 3", von: "Max Beispiel", gegen: "Tom Muster", beschreibung: `So kommen ab jetzt Reports an. Probiert „Ich übernehme“ aus. Ausgelöst von ${s.name || "der Rennleitung"}.` }, true), footer: { text: "Nur ein Test, kein echter Report." } };
    const schluessel = `test-report:${Date.now()}`;
    const ok = await Meldungen.melden(schluessel, karte, [], { typ: "report", bereich: "reports", link: "https://darklineperformance.de/liga-admin#reports" });
    if (!ok) throw new Hinweis("Der Test kam nicht an. Bitte prüfe, ob der Bot im Report-Kanal schreiben darf.");
    if (((await Meldungen.lesen()).eintraege[schluessel] || {}).art !== "bot") throw new Hinweis("Der Bot konnte nicht posten, der Test kam über den alten Webhook ohne Knöpfe. Bitte prüfe die Rechte des Bots im Report-Kanal (Kanal anzeigen, Nachrichten senden, Links einbetten, Nachrichtenverlauf).");
    return {};
  },
  // Testet alle drei Webhooks: Reports, Renntag und Urteile.
  async "discord-test"(b, kat, s) {
    const beispiel = R.reportKarte({ serie: "GT3 Sprint", rennen: "Rennen 3 · Spa", session: "rennen", zeitstempel: "24:17", stelle: "Runde 5, Kurve 3", von: "Max Beispiel", gegen: "Tom Muster", beschreibung: `Beim Anbremsen auf Kurve 3 wurde ich von hinten getroffen und habe mich gedreht. Ausgelöst von ${s.name} über den Knopf „Discord testen“.`, clip: "https://www.twitch.tv/videos/beispiel" }, true);
    // Beispiel wie ein normaler Renntag: Serverstart heute 18:00 Uhr nach Berliner Zeit.
    const start = A.berlinNachUtc(new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date()), "18:00");
    const renntag = Renntag.erinnerungKarte({
      titel: "Rennen 3 · Spa", serieName: "GT3 Sprint", strecke: "Circuit de Spa-Francorchamps", start: new Date(start).toISOString(), schluss: new Date(start - 3600e3).toISOString(),
      plaetze: 24, starter: Array.from({ length: 18 }, () => ({})), warteliste: [{}, {}], training: "70 Min", qualifying: "40 Min", renndauer: "65 Min", fahrzeuge: "GT3 und GT4", zugangNoetig: false,
    });
    // Der echte Rennbericht hängt zusätzlich die im Admin-Bereich gezeichnete Grafik an, der Test kommt ohne aus.
    // Platz 1 in GT3 erwähnt den Auslöser selbst, damit man die Verlinkung im Test sieht.
    const bericht = Renntag.berichtKarte({
      serie: "", serieName: "GT3 Sprint", titel: "Rennen 3 · Spa", strecke: "Circuit de Spa-Francorchamps · Grand Prix", vorlaeufig: true, erwaehnungen: { "Max Beispiel": s.id },
      klassen: [
        { fahrzeugklasse: "GT3", podium: ["Max Beispiel", "Tom Muster", "Lena Probe"], schnellste: { name: "Tom Muster", zeit: "2:18.452" }, aufholer: { name: "Lena Probe", plaetze: 6 } },
        { fahrzeugklasse: "GT4", podium: ["Jonas Test", "Mia Muster", "Paul Probe"], schnellste: { name: "Mia Muster", zeit: "2:31.907" }, aufholer: { name: "Paul Probe", plaetze: 4 } },
      ],
    }, false);
    const urteil = R.urteilKarte({ serieName: "GT3 Sprint", rennenTitel: "Rennen 3 · Spa", gegen: { name: "Max Beispiel", discordId: s.id } }, { art: "strafpunkte", punkte: 3 });
    const ergebnis = await R.webhooksTesten(s.name, { Reports: beispiel, Anfragen: { title: "Beispiel: Startnummer: Änderung beantragt", url: "https://darklineperformance.de/liga-admin", color: 0xd3121b, fields: [{ name: "Fahrer", value: "Max Beispiel", inline: true }, { name: "Bisher", value: "#77", inline: true }, { name: "Neu", value: "#7", inline: true }], footer: { text: "Nur ein Test der Rennleitung." } }, Renntag: [renntag, bericht], Urteile: urteil });
    if (ergebnis.every((x) => x.stand === "fehlt")) throw new Hinweis("Es ist noch kein Discord-Webhook eingerichtet.");
    return { discord: ergebnis };
  },
  // Verschiebt ein Rennen, auf Wunsch auch alle folgenden derselben Serie.
  async "rennen-verschieben"(b, kat) {
    const ziel = rennenFinden(kat, b.id);
    const tage = Number(b.tage);
    if (!Number.isInteger(tage) || tage === 0 || Math.abs(tage) > 365) throw new Hinweis("Bitte gib die Anzahl der Tage als ganze Zahl an, negativ für früher.");
    const zeit = (r) => `${r.datum} ${r.startzeit}`;
    if (!ziel.datum) throw new Hinweis("Dieses Rennen hat noch kein Datum. Trag es im Rennen ein.");
    // Rennen ohne Datum („Termin folgt“) bleiben, wie sie sind.
    const liste = b.folgende ? kat.rennen.filter((r) => r.serie === ziel.serie && r.datum && zeit(r) >= zeit(ziel)) : [ziel];
    await Promise.all(liste.map((r) => { const { id, ...daten } = rennenDaten(r); return D.rennenSpeichern(id, { ...daten, datum: D.datumPlus(r.datum, tage) }); }));
    return { anzahl: liste.length };
  },
  async "rennen-duplizieren"(b, kat) {
    const { id, ...daten } = rennenDaten(rennenFinden(kat, b.id));
    const kopie = { ...daten, titel: `${daten.titel} (Kopie)`.slice(0, 80), datum: daten.datum ? D.datumPlus(daten.datum, 7) : "", status: "geplant" };
    const neu = D.neueRennenId(kopie);
    await D.rennenSpeichern(neu, kopie);
    return { id: neu };
  },
  // Setzt das Session-Passwort für alle kommenden Rennen einer Serie.
  async "passwort-setzen"(b, kat) {
    serieFinden(kat, b.serie);
    const passwort = String(b.passwort || "").trim().slice(0, 60);
    const heute = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
    const liste = kat.rennen.filter((r) => r.serie === b.serie && r.status !== "abgesagt" && String(r.datum) >= heute);
    if (!liste.length) throw new Hinweis("Diese Serie hat keine kommenden Rennen.");
    await Promise.all(liste.map((r) => { const { id, ...daten } = rennenDaten(r); return D.rennenSpeichern(id, { ...daten, passwort }); }));
    return { anzahl: liste.length };
  },
  // Legt alle Rennen einer Saison auf einmal an. Erst wenn jede Zeile gültig ist, wird gespeichert.
  async "saison-planen"(b, kat) {
    serieFinden(kat, b.serie);
    const liste = Array.isArray(b.rennen) ? b.rennen : [];
    if (!liste.length || liste.length > 60) throw new Hinweis("Bitte plane zwischen 1 und 60 Rennen auf einmal.");
    const daten = liste.map((r) => D.pruefeRennen({ ...r, serie: b.serie }, kat.serien.map((s) => s.id)));
    await Promise.all(daten.map((r) => D.rennenSpeichern(D.neueRennenId(r), r)));
    return { anzahl: daten.length };
  },
  // ziel ist „uebersicht“ für das Titelbild der Liga oder die Kennung einer Serie
  async "bild-speichern"(b, kat) {
    const buf = D.pruefeBild(b.daten);
    const version = Date.now();
    const partner = partnerZiel(kat, b.ziel);
    const strecke = streckeZiel(kat, b.ziel);
    if (partner) {
      await D.bildSpeichern(`partner-${partner.id}`, buf);
      await partnerErsetzen(kat, partner.id, { ...partner, logoVersion: version });
    } else if (strecke) {
      const { id, ...daten } = strecke;
      await D.bildSpeichern(`strecke-${id}`, buf);
      await D.streckeSpeichern(id, { ...daten, kartenVersion: version });
    } else if (b.ziel === "uebersicht") {
      await D.bildSpeichern("uebersicht", buf);
      await D.einstellungenSpeichern({ ...kat.einstellungen, kopfbildVersion: version });
    } else {
      const { id, ...serie } = serieFinden(kat, b.ziel);
      await D.bildSpeichern(`serie-${id}`, buf);
      await D.serieSpeichern(id, { ...serie, bildVersion: version });
    }
    return { version };
  },
  async "bild-loeschen"(b, kat) {
    const partner = partnerZiel(kat, b.ziel);
    const strecke = streckeZiel(kat, b.ziel);
    if (partner) {
      const { logoVersion, ...rest } = partner;
      await D.bildLoeschen(`partner-${partner.id}`);
      await partnerErsetzen(kat, partner.id, rest);
    } else if (strecke) {
      const { id, kartenVersion, ...daten } = strecke;
      await D.bildLoeschen(`strecke-${id}`);
      await D.streckeSpeichern(id, daten);
    } else if (b.ziel === "uebersicht") {
      await D.bildLoeschen("uebersicht");
      const { kopfbildVersion, ...rest } = kat.einstellungen;
      await D.einstellungenSpeichern(rest);
    } else {
      const { id, bildVersion, ...serie } = serieFinden(kat, b.ziel);
      await D.bildLoeschen(`serie-${id}`);
      await D.serieSpeichern(id, serie);
    }
    return {};
  },
  async "rennen-speichern"(b, kat) {
    const daten = D.pruefeRennen(b.rennen || {}, kat.serien.map((s) => s.id));
    let id = b.id;
    if (id) {
      const bisher = kat.rennen.find((r) => r.id === id);
      if (!bisher) throw new Hinweis("Dieses Rennen gibt es nicht.");
      D.nichtUeberschreiben(b.vorher, bisher, ["streckenBild", "streckenInfo", "streckenHinweise"], "Dieses Rennen");
    } else id = D.neueRennenId(daten);
    // Streckenhinweise aus dem Rennen-Formular: erst prüfen, dann an der Strecke speichern. Alle anderen Angaben der Strecke bleiben.
    if (b.hinweise) {
      const strecke = kat.strecken.find((s) => s.id === daten.streckeId);
      if (!strecke) throw new Hinweis("Diese Strecke gibt es nicht mehr. Bitte wähle die Strecke neu aus.");
      const { id: streckeId, ...rest } = strecke;
      D.nichtUeberschreiben({ hinweise: String(b.hinweise.vorher || "").trim() }, { hinweise: String(rest.hinweise || "").trim() }, [], "Die Streckenhinweise");
      await D.streckeSpeichern(streckeId, { ...rest, hinweise: D.pruefeStrecke({ ...rest, hinweise: b.hinweise.text }).hinweise });
    }
    // Ob das Briefing vorläufig ist, steht nur im Menüpunkt „Briefing“ und bleibt hier unverändert.
    Object.assign(daten, briefingFelder(kat.rennen.find((r) => r.id === id), daten.briefing));
    await D.rennenSpeichern(id, daten);
    // Wird ein Rennen zur Sichtung, wieder zum Wertungsrennen oder einer anderen Serie zugeordnet, ändert sich die Tabelle.
    const vorher = kat.rennen.find((r) => r.id === id);
    if (vorher && (!!vorher.sichtung !== daten.sichtung || vorher.serie !== daten.serie)) {
      const rennen = [...kat.rennen.filter((r) => r.id !== id), { ...daten, id }];
      for (const s of new Set([daten.serie, vorher.serie])) await D.tabelleNeu(s, serieFinden(kat, s), await D.ergebnisseLesen(s), rennen);
    }
    return { id };
  },
  async "rennen-loeschen"(b, kat) {
    if (!kat.rennen.some((r) => r.id === b.id)) throw new Hinweis("Dieses Rennen gibt es nicht.");
    // Einzelmeldungen und Abmeldungen gehören zum Rennen und gehen mit. Eingelesene Ergebnisse sind getrennt gespeichert und bleiben.
    const meldungen = (await eintraege()).filter((e) => e.typ !== "serie" && e.rennenId === b.id);
    // Ohne das Sichtungsrennen würde sein Ergebnis plötzlich in der Tabelle zählen.
    const weg = kat.rennen.find((r) => r.id === b.id);
    if (weg.sichtung && (await D.ergebnisseLesen(weg.serie)).some((e) => D.istSichtung(e, [weg], weg.serie))) throw new Hinweis("Zu diesem Sichtungsrennen gibt es ein eingelesenes Ergebnis. Lösche zuerst das Ergebnis, sonst würde es in der Tabelle zählen. Bereits übernommene Klassen bleiben erhalten.");
    if (meldungen.length) await blobDelete(meldungen.map((e) => e.pfad));
    await Gaeste.anfragenDesRennens(b.id).catch(() => {});
    await Gaeste.gaesteDesRennens(b.id).catch(() => {});
    await Briefing.rennenLoeschen(b.id).catch(() => {});
    await Tippspiel.rennenLoeschen(b.id).catch(() => {});
    await D.rennenLoeschen(b.id);
    return {};
  },
  // Rechnet die Tabelle mit der Datei, ohne etwas zu speichern.
  async "ergebnis-vorschau"(b, kat) {
    const serie = serieFinden(kat, b.serie);
    const eingelesen = leseErgebnis(b.datei);
    const { gemeldet, stamm } = await gemeldeteFahrer(kat, b.serie, eingelesen);
    const { ergebnis: abgeglichen, fremde, fehlend } = D.abgleichen(eingelesen, gemeldet, b.zugelassen, stamm);
    const vorhanden = await D.ergebnisseLesen(b.serie);
    const neu = { ...abgeglichen, ...renndaten(vorhanden.find((e) => e.id === abgeglichen.id), stamm) };
    const bisher = vorhanden.filter((e) => e.id !== neu.id);
    const sichtung = D.istSichtung(neu, kat.rennen, b.serie);
    const wertung = D.wertungsErgebnisse([...bisher, neu], kat.rennen, b.serie);
    const { warnungen, ...tabelle } = wertung.length ? berechneTabelle(wertung, serie, await D.privatLesen(b.serie)) : { warnungen: [], klassen: [], gesamt: [], rennen: [] };
    // Nur Hinweise zeigen, die mit dieser Datei neu dazukommen, nicht die zu früheren Rennen.
    const wertungBisher = D.wertungsErgebnisse(bisher, kat.rennen, b.serie);
    const bekannt = new Set(wertungBisher.length ? berechneTabelle(wertungBisher, serie, await D.privatLesen(b.serie)).warnungen : []);
    const t = new Date(neu.start).getTime();
    const geplant = kat.rennen.filter((r) => r.serie === b.serie && r.status !== "abgesagt" && r.datum).map((r) => ({ titel: r.titel || "", strecke: r.strecke || "", ms: A.berlinNachUtc(r.datum, r.startzeit) })).filter((r) => r.ms !== null && Math.abs(r.ms - t) <= 12 * 3600e3).sort((x, y) => Math.abs(x.ms - t) - Math.abs(y.ms - t))[0];
    const planRennen = geplant ? { titel: geplant.titel, strecke: geplant.strecke, start: new Date(geplant.ms).toISOString() } : null;
    // Nichts geplant: Vielleicht gehört die Datei zu einer anderen Season, dann schlägt das Cockpit den Wechsel vor.
    const andere = geplant ? null : kat.rennen.filter((r) => r.serie !== b.serie && r.status !== "abgesagt" && r.datum && kat.serien.some((s) => s.id === r.serie)).map((r) => ({ serie: r.serie, titel: r.titel || "", ab: Math.abs(A.berlinNachUtc(r.datum, r.startzeit) - t) })).filter((r) => r.ab <= 3 * 3600e3).sort((x, y) => x.ab - y.ab)[0] || null;
    return { offiziell: !!neu.offiziell, andereSeason: andere ? { id: andere.serie, name: serieFinden(kat, andere.serie).name, titel: andere.titel } : null,
      fahrer: neu.fahrer.map((f) => ({ name: f.name, gesamt: f.gesamt, start: f.start, runden: f.runden, incidents: f.incidents, gast: !!f.gast })),
      sichtung, warnungen: warnungen.filter((w) => !bekannt.has(w) && !w.startsWith(`Rennen ${neu.id} ist ein offizielles`)), tabelle, planRennen, ersetzt: bisher.length !== vorhanden.length, fremde, fehlend, gaeste: neu.fahrer.filter((f) => f.gast).map((f) => f.name), rennen: { id: neu.id, strecke: neu.strecke, start: neu.start, gesamt: eingelesen.fahrer.length, gewertet: neu.fahrer.length } };
  },
  async "ergebnis-veroeffentlichen"(b, kat) {
    const serie = serieFinden(kat, b.serie);
    // Nicht gemeldete Fahrer werden nicht gewertet und auch nicht gespeichert.
    const eingelesen = leseErgebnis(b.datei);
    const { gemeldet, stamm, discord } = await gemeldeteFahrer(kat, b.serie, eingelesen);
    const { ergebnis } = D.abgleichen(eingelesen, gemeldet, b.zugelassen, stamm);
    if (!ergebnis.fahrer.length) throw new Hinweis("Keiner der Fahrer in dieser Datei ist für diese Serie gemeldet. Prüfe die Serie und die Datei oder lasse einzelne Fahrer als Gast zu.");
    // Ein Fehler bei der Zusatzprüfung darf das Veröffentlichen nicht verhindern.
    const fahrzeuge =(serie.modelle || []).length ? F.abweichungen(ergebnis, discord, await F.derSerie(b.serie).catch(() => new Map())) : [];
    const vorhanden = await D.ergebnisseLesen(b.serie);
    const iratings = await mitAnmeldung(serie, D.ueberGrenze(serie, ergebnis, vorhanden, stamm), discord).catch(() => []);
    const pruefung = D.pruefungNachRennen(ergebnis, await erwarteteStarter(kat, serie, ergebnis).catch(() => []), fahrzeuge, iratings);
    // Wird eine korrigierte Datei erneut eingelesen, bleibt die Markierung für die verkürzte Distanz erhalten.
    const bisher = vorhanden.find((e) => e.id === ergebnis.id);
    await D.ergebnisSpeichern(b.serie, { ...ergebnis, ...(pruefung ? { pruefung } : {}), ...renndaten(bisher, stamm) });
    const warnungen = (await neuBerechnen(kat, b.serie)) || [];
    const berichtOffen = !!process.env.LIGA_DISCORD_WEBHOOK && !(await Renntag.berichtSchonGepostet(ergebnis.id));
    return { warnungen, ergebnisId: ergebnis.id, berichtOffen };
  },
  async "reglement-speichern"(b) {
    await Regeln.reglementSpeichern(Regeln.pruefeReglement(b.reglement));
    return {};
  },
  // Reglement 4.4: Unter 75 % der ausgeschriebenen Renndauer gibt es nur anteilige Platzpunkte, unter 25 % keine. Das entscheidet die Rennleitung.
  async "ergebnis-distanz"(b, kat) {
    serieFinden(kat, b.serie);
    const ergebnis = (await D.ergebnisseLesen(b.serie)).find((e) => e.id === String(b.id));
    if (!ergebnis) throw new Hinweis("Dieses Ergebnis gibt es nicht.");
    if (!["voll", "halb", "keine"].includes(b.distanz)) throw new Hinweis("Bitte wähle, wie viel der Renndauer gefahren wurde.");
    await D.ergebnisSpeichern(b.serie, { ...ergebnis, verkuerzt: b.distanz === "halb", ohnePunkte: b.distanz === "keine" });
    await neuBerechnen(kat, b.serie);
    return {};
  },
  // Bereits gesprochene Urteile bleiben unverändert, sie speichern ihr Strafmaß selbst.
  async "katalog-speichern"(b) {
    await Regeln.katalogSpeichern(Regeln.pruefeKatalog(b.katalog));
    return {};
  },
  // Nur den Text und „vorläufig“ ändern, direkt im Menüpunkt „Briefing“. Alle anderen Angaben des Rennens bleiben.
  async "briefing-speichern"(b, kat) {
    const bisher = rennenFinden(kat, b.rennen);
    D.nichtUeberschreiben({ briefing: glatt(b.vorher) }, { briefing: glatt(bisher.briefing) }, [], "Dieses Briefing");
    if (b.warVorlaeufig !== undefined) D.nichtUeberschreiben({ v: !!b.warVorlaeufig }, { v: !!bisher.briefingVorlaeufig }, [], "Dieses Briefing");
    if (glatt(b.briefing).length > 10000) throw new Hinweis("Das Briefing ist zu lang, möglich sind 10.000 Zeichen.");
    const { id, ...daten } = rennenDaten(bisher);
    const briefing = glatt(b.briefing);
    const { briefingGeaendert, briefingVorlaeufig, briefingEndgueltig, ...rest } = daten;
    await D.rennenSpeichern(id, { ...rest, briefing, ...briefingFelder(bisher, briefing, b.vorlaeufig) });
    return { id };
  },
  // Alle Starter ohne bestätigtes Briefing per Direktnachricht erinnern
  "briefing-erinnern": async (b, kat) => ({ versand: await Briefing.vonHand(kat, b.rennen) }),
  // Probelauf: geht nur an die Rennleitung
  "briefing-test": async (b, kat, s) => ({ versand: await Briefing.test(kat, b.rennen, s.id) }),
  async "flaggen-speichern"(b) {
    await Regeln.flaggenSpeichern(Regeln.pruefeFlaggen(b.flaggen));
    return {};
  },
  // Vor Ablauf der Fristen von Hand freigeben. Offene Reports und Einsprüche gehen vor.
  async "ergebnis-endgueltig"(b, kat) {
    const serie = serieFinden(kat, b.serie);
    const ergebnis = (await D.ergebnisseLesen(b.serie)).find((e) => e.id === String(b.id));
    if (!ergebnis) throw new Hinweis("Dieses Ergebnis gibt es nicht.");
    const offen = (await Vorfaelle.mitOffenen(await R.alleReports(true), true)).some((r) => r.serie === serie.id && Math.abs(new Date(r.start) - new Date(ergebnis.start)) <= 12 * 3600e3 && (!r.urteil || ((r.einsprueche || []).length > 0 && !r.endgueltig)));
    if (offen) throw new Hinweis("Zu diesem Rennen sind noch Reports, Vorfälle oder Einsprüche offen. Entscheide sie zuerst.");
    await D.privatAendern(b.serie, (privat) => ({ ...privat, endgueltig: [...new Set([...(privat.endgueltig || []), ergebnis.start])] }));
    return {};
  },
  async "bericht-daten"(b, kat) {
    return { bericht: await berichtZumErgebnis(kat, b.serie, b.id) };
  },
  // bild ist die im Browser gezeichnete Grafik. Ohne sie geht die Nachricht als reiner Text raus.
  async "bericht-posten"(b, kat) {
    if (!process.env.LIGA_DISCORD_WEBHOOK) throw new Hinweis("Der Discord-Webhook der Liga ist noch nicht eingerichtet.");
    const bericht = await berichtZumErgebnis(kat, b.serie, b.id);
    const bild = b.bild ? D.pruefeBild(b.bild) : null;
    if (!(await Renntag.berichtPosten(bericht, String(b.id), bild))) throw new Hinweis("Discord hat die Nachricht nicht angenommen. Bitte prüfe den Webhook.");
    return {};
  },
  async "pruefung-erledigt"(b, kat) {
    serieFinden(kat, b.serie);
    const ergebnis = (await D.ergebnisseLesen(b.serie)).find((e) => e.id === String(b.id));
    if (!ergebnis || !ergebnis.pruefung) throw new Hinweis("Diese Prüfung gibt es nicht.");
    await D.ergebnisSpeichern(b.serie, { ...ergebnis, pruefung: { ...ergebnis.pruefung, erledigt: true } });
    return {};
  },
  async "report-stimme"(b, kat, s) {
    const stimme = R.pruefeStimme(b.stimme || {});
    await Regeln.strafePruefen(stimme);
    await R.aendern(b.id, (report) => {
      darfEntscheiden(report, s);
      if (report.urteil) throw new Hinweis("Dieser Report ist bereits entschieden.");
      keinePunkteBeiEvents(kat, report.serie, stimme.art);
      R.stimmeSetzen(report, s, stimme);
    });
    return {};
  },
  async "ergebnis-loeschen"(b, kat) {
    serieFinden(kat, b.serie);
    await D.ergebnisLoeschen(b.serie, b.id);
    await neuBerechnen(kat, b.serie);
    return {};
  },
  // Strafe ohne Report: Strafpunkte (Standard), Zeitstrafe oder Disqualifikation für ein Rennen
  async "strafe-hinzufuegen"(b, kat) {
    serieFinden(kat, b.serie);
    const art = ["zeit", "dsq", "verwarnung", "sperre", "gespraech"].includes(b.art) ? b.art : "punkte";
    if (art === "punkte") keinePunkteBeiEvents(kat, b.serie, "strafpunkte");
    const punkte = Number(b.punkte);
    const sekunden = Number(b.sekunden);
    if (art === "punkte" && (!Number.isInteger(punkte) || punkte < 1 || punkte > 1000)) throw new Hinweis("Bitte gib die Strafpunkte als ganze Zahl an.");
    if (art === "zeit" && (!Number.isInteger(sekunden) || sekunden < 1 || sekunden > 3600)) throw new Hinweis("Bitte gib die Zeitstrafe in ganzen Sekunden an.");
    const ergebnis = (await D.ergebnisseLesen(b.serie)).find((e) => e.id === String(b.rennen));
    const gestartet = ergebnis && ergebnis.fahrer.find((f) => f.cust === String(b.cust));
    // Nicht startberechtigt (Reglement 4.5): betrifft nur gemeldete Fahrer, die im Rennen gefehlt haben. Es zählt dann nicht als Streichergebnis.
    let fahrer = gestartet;
    if ((art === "sperre" || art === "gespraech") && ergebnis) {
      if (gestartet) throw new Hinweis("Dieser Fahrer ist in dem Rennen gestartet. „Nicht startberechtigt“ gilt nur für Fahrer, die gefehlt haben.");
      const { gemeldet } = await gemeldeteFahrer(kat, b.serie);
      fahrer = gemeldet.has(String(b.cust)) ? { cust: String(b.cust), name: gemeldet.get(String(b.cust)) } : null;
      if (fahrer && ((await D.privatLesen(b.serie)).rennsperren || []).some((x) => x.rennen === ergebnis.id && x.cust === fahrer.cust)) throw new Hinweis("Das ist für dieses Rennen schon eingetragen.");
    }
    if (!fahrer) throw new Hinweis("Bitte wähle Rennen und Fahrer aus.");
    const grund = String(b.grund || "").trim().slice(0, 200);
    if (art === "dsq" && !grund) throw new Hinweis("Bitte gib einen Grund für die Disqualifikation an.");
    const strafe = { id: `${Date.now()}`, rennen: ergebnis.id, cust: fahrer.cust, name: fahrer.name, grund };
    await D.privatAendern(b.serie, (privat) => (art === "zeit" ? { ...privat, zeitstrafen: [...(privat.zeitstrafen || []), { ...strafe, sekunden }] }
      : art === "dsq" ? { ...privat, disqualifikationen: [...(privat.disqualifikationen || []), strafe] }
        // Verwarnungen ändern die Wertung nicht, sie stehen nur in der Liste und in der Akte.
        : art === "verwarnung" ? { ...privat, verwarnungen: [...(privat.verwarnungen || []), strafe] }
          : art === "sperre" || art === "gespraech" ? { ...privat, rennsperren: [...(privat.rennsperren || []), { ...strafe, anlass: art }] }
            : { ...privat, strafen: [...privat.strafen, { ...strafe, punkte }] }));
    if (art !== "verwarnung") await neuBerechnen(kat, b.serie);
    return {};
  },
  async "strafe-loeschen"(b, kat) {
    serieFinden(kat, b.serie);
    await D.privatAendern(b.serie, (privat) => {
      const alle = [...privat.strafen, ...(privat.zeitstrafen || []), ...(privat.disqualifikationen || []), ...(privat.verwarnungen || []), ...(privat.rennsperren || [])];
      if (alle.some((s) => s.id === String(b.id) && s.reportId)) throw new Hinweis("Diese Strafe gehört zu einem Report. Bitte ändere dort das Urteil.");
      // Auch eine gestrichene Wertung (etwa wegen eines nicht gemeldeten Fahrzeugs) lässt sich so zurücknehmen.
      const ohne = (l) => (l || []).filter((s) => s.id !== String(b.id));
      return { ...privat, strafen: ohne(privat.strafen), zeitstrafen: ohne(privat.zeitstrafen), disqualifikationen: ohne(privat.disqualifikationen), verwarnungen: ohne(privat.verwarnungen), rennsperren: ohne(privat.rennsperren) };
    });
    await neuBerechnen(kat, b.serie);
    return {};
  },
  async "einstufung-setzen"(b, kat) {
    const serie = serieFinden(kat, b.serie);
    if (!/^\d+$/.test(String(b.cust || ""))) throw new Hinweis("Für diesen Fahrer fehlt die iRacing-ID.");
    if (b.klasse && !serie.klassen.some((k) => k.id === b.klasse)) throw new Hinweis("Diese Klasse gibt es nicht.");
    await D.privatAendern(b.serie, (privat) => {
      const einstufung = { ...privat.einstufung };
      if (b.klasse) einstufung[b.cust] = b.klasse; else delete einstufung[b.cust];
      return { ...privat, einstufung };
    });
    await neuBerechnen(kat, b.serie);
    return {};
  },
  // Einrichtung der Sichtung einer Season: Zeitraum, Strecken, Runden, Wertung, Grenzen und Steckbrief.
  async "sichtung-einrichten"(b, kat) {
    const bisher = serieFinden(kat, D.brauchtId(b.serie));
    D.nichtUeberschreiben(b.vorher, bisher, ["bildVersion"], "Diese Season");
    const gespeichert = JSON.parse((await blobGet(`liga/daten/serien/${b.serie}.json`)) || "null");
    if (!gespeichert) throw new Hinweis("Diese Season gibt es nicht.");
    const e = b.einrichtung || {};
    const daten = D.pruefeSerie({ ...gespeichert, ...Object.fromEntries(D.SICHTUNG_FELDER.map((k) => [k, e[k]])), einstufungArt: "sichtung" });
    if (daten.einstufungArt !== "sichtung") throw new Hinweis("Eine Season ohne Klassen braucht keine Sichtung.");
    if (gespeichert.bildVersion) daten.bildVersion = gespeichert.bildVersion;
    await D.serieSpeichern(b.serie, daten);
    return {};
  },
  // Stand für den Menüpunkt „Sichtung“. Liest Garage 61, speichert nichts.
  async "sichtung-stand"(b, kat) {
    const serie = serieFinden(kat, b.serie);
    if (serie.einstufungArt !== "sichtung") throw new Hinweis("Diese Season wird nach iRating eingestuft.");
    return { sichtung: await Sichtung.adminStand(serie, await eintraege(), await D.privatLesen(serie.id)) };
  },
  async "sichtung-zuruecksetzen"(b, kat) {
    const serie = serieFinden(kat, b.serie);
    await Sichtung.zuruecksetzen(serie.id, D.brauchtId(String(b.discordId || "")), String(b.strecke || ""));
    return {};
  },
  // Garage-61-Fahrer, deren Name nicht eindeutig passt, ordnet die Rennleitung von Hand zu. Leere Discord-ID löst die Zuordnung.
  async "sichtung-zuordnen"(b, kat) {
    serieFinden(kat, b.serie);
    const slug = String(b.slug || "").trim().slice(0, 100);
    if (!slug) throw new Hinweis("Unbekannter Garage-61-Fahrer.");
    const discordId = b.discordId ? D.brauchtId(String(b.discordId)) : "";
    await D.privatAendern(b.serie, (privat) => {
      const zuordnung = { ...(privat.sichtungZuordnung || {}) };
      if (discordId) zuordnung[slug] = discordId; else delete zuordnung[slug];
      return { ...privat, sichtungZuordnung: zuordnung };
    });
    return {};
  },
  // Übernimmt den Klassenvorschlag aus der Sichtung für alle Fahrer, die jede Strecke abgegeben haben. Einzelne lassen sich danach von Hand ändern.
  async "sichtung-uebernehmen"(b, kat) {
    const serie = serieFinden(kat, b.serie);
    if (serie.einstufungArt !== "sichtung") throw new Hinweis("Diese Season wird nach iRating eingestuft. Stelle sie zuerst auf Sichtung um.");
    const fahrer = await Sichtung.seasonFahrer(serie, await eintraege());
    const { fahrer: liste } = Sichtung.vorschlag(serie, fahrer, await Sichtung.lesenAlle(serie.id));
    const mitVorschlag = liste.filter((f) => f.vorschlag && f.cust);
    if (!mitVorschlag.length) throw new Hinweis("Noch hat kein Fahrer für jede Strecke ein Ergebnis abgegeben.");
    await D.privatAendern(b.serie, (privat) => ({ ...privat, einstufung: { ...privat.einstufung, ...Object.fromEntries(mitVorschlag.map((f) => [f.cust, f.vorschlag])) } }));
    await neuBerechnen(kat, b.serie);
    return { anzahl: mitVorschlag.length };
  },
  async "report-status"(b, kat, s) {
    await R.aendern(b.id, (report) => {
      darfEntscheiden(report, s);
      if (report.urteil) throw new Hinweis("Dieser Report ist bereits entschieden.");
      report.status = b.status === "pruefung" ? "pruefung" : "offen";
    });
    return {};
  },
  async "report-uebernehmen"(b, kat, s) {
    await R.aendern(b.id, (report) => {
      darfEntscheiden(report, s);
      R.uebernehmen(report, s, typeof b.bisher === "string" ? b.bisher : undefined, !!b.abgeben);
    });
    return {};
  },
  async "report-notiz"(b, kat, s) {
    await R.aendern(b.id, (report) => {
      darfEntscheiden(report, s);
      if (typeof b.notizenVorher === "string" && b.notizenVorher !== (report.notizen || "")) throw D.konflikt("Die Notizen hat inzwischen jemand anderes geändert. Dein Text steht noch im Feld, der neue Stand darunter. Speicherst du noch einmal, ersetzt dein Text ihn.");
      report.notizen = String(b.notizen || "").slice(0, 5000);
    });
    return {};
  },
  async "report-urteil"(b, kat, s) {
    const report = await R.lesen(b.id);
    darfEntscheiden(report, s);
    const urteil = R.pruefeUrteil(b.urteil || {});
    await Regeln.strafePruefen(urteil, report.urteil);
    // Stewards entscheiden nur nach einer Mehrheit der Stimmen und nur in deren Sinn. Direkt (ohne Mehrheit) oder ein bestehendes Urteil ändern darf nur ein Liga-Admin.
    if (istSteward(s)) {
      if (report.urteil) throw new Hinweis("Ein gesprochenes Urteil kann nur ein Liga-Admin ändern.");
      const m = R.mehrheit(report.stimmen || []);
      if (!m) throw new Hinweis("Als Steward kannst du erst entscheiden, wenn mindestens 2 Stimmen gleich sind. Ohne Mehrheit entscheidet ein Liga-Admin.");
      if (!R.gleicheStrafe(m, urteil)) throw new Hinweis("Als Steward musst du so entscheiden, wie die Mehrheit abgestimmt hat.");
    }
    keinePunkteBeiEvents(kat, report.serie, urteil.art);
    // Community-Rennen: Das Urteil wirkt auf das hochgeladene Ergebnis des Rennens, eine Season-Tabelle gibt es nicht.
    const cId = Community.idAusRennen(report.serie);
    if (cId) {
      const a = (await Community.alle(true)).find((x) => x.id === cId);
      if (!a) throw new Hinweis("Dieses Community-Rennen gibt es nicht mehr.");
      const strafend = R.istStrafend(urteil);
      const lg = Community.alsLigaErgebnis(a);
      const fahrer = strafend && lg ? lg.fahrer.find((f) => f.cust === String(b.cust)) : null;
      if (strafend && !fahrer) throw new Hinweis(lg ? "Bitte wähle den Fahrer aus, für den die Strafe gilt." : "Für eine Strafe muss der Veranstalter zuerst das Ergebnis hochladen.");
      if (strafend || a.ergebnis) await Community.urteilAnwenden(a.id, report.id, urteil, fahrer ? { cust: fahrer.cust } : null);
      const einspruecheC = ((await R.alleReports(true)).find((r) => r.id === report.id) || {}).einsprueche || [];
      let vorherC;
      const entschiedenC = await R.aendern(report.id, (r) => {
        vorherC = r.urteil;
        r.urteil = { ...urteil, ...(fahrer ? { rennen: lg.id, cust: fahrer.cust, name: fahrer.name } : {}), von: s.name, zeit: new Date().toISOString() };
        r.status = "entschieden";
        r.endgueltig = einspruecheC.length > 0;
      });
      await R.discordMelden(entschiedenC, urteil, vorherC);
      return { warnungen: [] };
    }
    let ziel = null;
    if (R.istStrafend(urteil)) {
      const ergebnis = (await D.ergebnisseLesen(report.serie)).find((e) => e.id === String(b.ergebnis));
      const fahrer = ergebnis && ergebnis.fahrer.find((f) => f.cust === String(b.cust));
      if (!fahrer) throw new Hinweis("Bitte wähle das eingelesene Ergebnis und den Fahrer aus, für den die Strafe gilt.");
      ziel = { rennen: ergebnis.id, cust: fahrer.cust, name: fahrer.name };
    }
    await D.privatAendern(report.serie, (privat) => R.urteilAnwenden(privat, report.id, urteil, ziel));
    const einsprueche = ((await R.alleReports(true)).find((r) => r.id === report.id) || {}).einsprueche || [];
    let vorher;
    const entschieden = await R.aendern(report.id, (r) => {
      vorher = r.urteil;
      r.urteil = { ...urteil, ...(ziel || {}), von: s.name, zeit: new Date().toISOString() };
      r.status = "entschieden";
      // Nach geprüftem Einspruch ist das Urteil endgültig.
      r.endgueltig = einsprueche.length > 0;
    });
    const warnungen = (await neuBerechnen(kat, report.serie)) || [];
    await Vorfaelle.nachziehen(entschieden);
    await R.discordMelden(entschieden, urteil, vorher);
    return { warnungen: warnungen.filter((w) => w.startsWith("Zeitstrafe")) };
  },
  /* ---------- Vorfälle aus RaceWarden ---------- */
  async "vorfall-stimme"(b, kat, s) {
    await Regeln.strafePruefen(R.pruefeStimme(b.stimme || {}));
    await Vorfaelle.aendern(b.rennen, b.id, (v) => {
      darfVorfall(v, s);
      keinePunkteBeiEvents(kat, v.serie, (b.stimme || {}).art);
      Vorfaelle.stimmen(v, b.fall, s, b.stimme || {});
    });
    return {};
  },
  async "vorfall-notiz"(b, kat, s) {
    await Vorfaelle.aendern(b.rennen, b.id, (v) => { darfVorfall(v, s); Vorfaelle.notizSetzen(v, s, { cockpit: String(b.notiz || "").trim().slice(0, 1000) }); });
    return {};
  },
  async "vorfall-entfernen"(b, kat, s) {
    darfVorfall(await Vorfaelle.lesen(b.rennen, b.id), s);
    await Vorfaelle.entfernen(b.rennen, b.id, !istSteward(s));
    return {};
  },
  // Wie bei Reports: Stewards entscheiden nach einer Mehrheit und in deren Sinn, ein Liga-Admin auch ohne.
  async "vorfall-urteil"(b, kat, s) {
    const v = await Vorfaelle.lesen(b.rennen, b.id), fall = Vorfaelle.fallVon(v, b.fall), e = b.urteil || {}, frei = e.art === "kein-vergehen";
    darfVorfall(v, s);
    serieFinden(kat, v.serie);
    if (fall.reportId) throw new Hinweis("Dieses Urteil steht schon bei den Reports. Bitte ändere es dort.");
    const urteil = R.pruefeUrteil({ ...e, begruendung: frei ? "Kein Vergehen" : e.begruendung });
    await Regeln.strafePruefen(urteil);
    const gegen = frei ? null : Vorfaelle.gegenWen(v, e.gegen);
    if (istSteward(s)) {
      if (fall.urteil) throw new Hinweis("Ein gesprochenes Urteil kann nur ein Liga-Admin ändern.");
      const m = Vorfaelle.mehrheit(fall.stimmen);
      if (!m) throw new Hinweis("Als Steward kannst du erst entscheiden, wenn mindestens 2 Stimmen gleich sind. Ohne Mehrheit entscheidet ein Liga-Admin.");
      if (!R.gleicheStrafe(m, urteil) || (gegen && m.gegen !== gegen.nr)) throw new Hinweis("Als Steward musst du so entscheiden, wie die Mehrheit abgestimmt hat.");
    }
    keinePunkteBeiEvents(kat, v.serie, urteil.art);
    let ziel = null;
    if (R.istStrafend(urteil)) {
      const ab = (x) => Math.abs(new Date(x.start) - new Date(v.start));
      const ergebnis = (await D.ergebnisseLesen(v.serie)).filter((x) => ab(x) <= 12 * 3600e3).sort((x, y) => ab(x) - ab(y))[0];
      if (!ergebnis) throw new Hinweis("Für eine Strafe muss das Rennergebnis zuerst unter „Ergebnisse“ eingelesen werden. Eure Stimmen bleiben gespeichert.");
      const fahrer = gegen.cust && ergebnis.fahrer.find((f) => f.cust === gegen.cust);
      if (!fahrer) throw new Hinweis(`${gegen.name} steht nicht im eingelesenen Ergebnis dieses Rennens.`);
      ziel = { rennen: ergebnis.id, cust: fahrer.cust, name: fahrer.name };
    }
    const fertig = { ...urteil, ...(ziel || {}), von: s.name, zeit: new Date().toISOString() };
    const report = gegen ? Vorfaelle.alsReport(v, fall, gegen, fertig) : null;
    if (report) {
      await D.privatAendern(v.serie, (privat) => R.urteilAnwenden(privat, report.id, urteil, ziel));
      await R.speichern(report);
    }
    await Vorfaelle.aendern(v.rennen, v.id, (x) => Object.assign(Vorfaelle.fallVon(x, fall.id), { urteil: fertig, gegen: gegen ? gegen.nr : "", ...(report ? { reportId: report.id } : {}) }));
    if (!report) return { warnungen: [] };
    const warnungen = (await neuBerechnen(kat, v.serie)) || [];
    await R.discordMelden(report, urteil, null);
    return { warnungen: warnungen.filter((w) => w.startsWith("Zeitstrafe")) };
  },
  async "fahrer-aus-serie"(b, kat) {
    serieFinden(kat, b.serie);
    const alle = await eintraege();
    const ids = new Set(kat.rennen.filter((r) => r.serie === b.serie).map((r) => r.id));
    const weg = alle.filter((e) => e.discordId === String(b.discordId) && ((e.typ === "serie" && e.serieId === b.serie) || (e.typ !== "serie" && ids.has(e.rennenId))));
    if (weg.length) await blobDelete(weg.map((e) => e.pfad));
    await F.loeschen(b.serie, String(b.discordId)).catch(() => {});
    await A.nachrueckerMelden(serieFinden(kat, b.serie), alle, alle.filter((e) => !weg.includes(e))).catch((e) => console.warn("Nachrücker:", e.message));
    return {};
  },
  async "fahrer-aus-rennen"(b, kat) {
    if (!kat.rennen.some((r) => r.id === b.rennen)) throw new Hinweis("Dieses Rennen gibt es nicht.");
    const alle = await eintraege();
    const direkt = alle.filter((e) => e.typ === "rennen" && e.rennenId === b.rennen && e.discordId === String(b.discordId));
    if (direkt.length) await blobDelete(direkt.map((e) => e.pfad));
    if (alle.some((e) => e.typ === "serie" && e.discordId === String(b.discordId) && kat.rennen.some((r) => r.id === b.rennen && r.serie === e.serieId))) await blobPut(A.abmeldungPfad(b.rennen, String(b.discordId)), "1", "text/plain");
    return {};
  },
  // Sperre für neue Anmeldungen. Bestehende Anmeldungen bleiben, die Rennleitung nimmt den Fahrer bei Bedarf selbst heraus.
  // Offene Garage-61-Anfrage von Hand schließen, etwa wenn ein früheres Mitglied wieder ausgetreten ist
  async "g61-anfrage-erledigt"(b) {
    const discordId = D.brauchtId(String(b.discordId || ""));
    await Sichtung.g61Zuruecksetzen(A.profilPfad(discordId));
    return {};
  },
  async "fahrer-sperren"(b, kat, s) {
    const discordId = D.brauchtId(String(b.discordId || ""));
    const sperre = await Sperren.setzen(discordId, b, s && s.name);
    await Dc.nachricht(discordId, Sperren.sperrText(sperre)).catch(() => {});
    return {};
  },
  async "fahrer-entsperren"(b) {
    const discordId = D.brauchtId(String(b.discordId || ""));
    await Sperren.aufheben(discordId);
    await Dc.nachricht(discordId, Sperren.aufhebText()).catch(() => {});
    return {};
  },
  // Profil ganz löschen: Meldungen, Anfragen, Team, Startnummer, öffentliches und privates Profil.
  // Gefahrene Ergebnisse, Strafen und Reports bleiben mit dem iRacing-Namen, damit sich alte Wertungen nicht ändern. Eine Sperre bleibt ebenfalls.
  async "fahrer-loeschen"(b, kat) {
    const discordId = D.brauchtId(String(b.discordId || ""));
    const text = await blobGet(A.profilPfad(discordId));
    const profil = text ? JSON.parse(text) : null;
    const alle = await eintraege();
    const weg = alle.filter((e) => e.discordId === discordId);
    if (!profil && !weg.length) throw new Hinweis("Zu diesem Fahrer gibt es nichts mehr zu löschen.");
    if (weg.length) await blobDelete(weg.map((e) => e.pfad));
    const rest = alle.filter((e) => !weg.includes(e));
    for (const serie of kat.serien) {
      if (weg.some((e) => e.typ === "serie" && e.serieId === serie.id)) await A.nachrueckerMelden(serie, alle, rest).catch((e) => console.warn("Nachrücker:", e.message));
      await F.loeschen(serie.id, discordId).catch(() => {});
    }
    for (const serieId of await Anfragen.eigene(kat.serien, discordId).catch(() => new Set())) await Anfragen.loeschen(serieId, discordId).catch(() => {});
    for (const rennenId of await Gaeste.eigeneAnfragen(discordId).catch(() => new Set())) await Gaeste.anfrageLoeschen(discordId, rennenId).catch(() => {});
    // Team: verlassen, als letztes Mitglied wird das Team gelöscht
    const team = Teams.teamVon(await Teams.alle(true).catch(() => []), discordId);
    if (team) await ((team.mitglieder || []).length > 1 ? Teams.adminEntfernen(team.id, discordId) : Teams.adminLoeschen(team.id)).catch((e) => console.warn("Liga: Team beim Löschen:", e.message));
    // Discord-Rollen der Seasons abnehmen, solange das Profil den Discord-Stand noch kennt
    if (profil) await Dc.abgleichen(discordId, profil, rest, kat.serien, { sofort: true }).catch(() => {});
    await P.profilLoeschen(discordId).catch((e) => console.warn("Liga: öffentliches Profil:", e.message));
    await P.wunschLoeschen(discordId).catch(() => {});
    // Vor dem Profil: Klappt das nicht, lässt sich das Löschen wiederholen.
    await Verlauf.fahrerLoeschen(discordId);
    await Briefing.fahrerLoeschen(discordId);
    await Tippspiel.fahrerLoeschen(discordId);
    await blobDelete([A.profilPfad(discordId)]);
    return {};
  },
};

function gleicheHerkunft(req) {
  try {
    return new URL(req.headers.origin).host === (req.headers["x-forwarded-host"] || req.headers.host);
  } catch (e) {
    return false;
  }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const s = getLigaAdminSession(req);
  // Zuletzt im Cockpit gesehen (höchstens alle 10 Minuten gespeichert). „status“ fragt auch die Navigation auf der Liga-Seite ab, das zählt nicht.
  if (s && !(req.method === "GET" && (req.query || {}).nur === "status")) await Aktivitaet.gesehen(s).catch((e) => console.warn("Cockpit-Aktivität:", e.message));
  if (req.method === "GET") {
    if (!s) return res.status(200).json({ angemeldet: false });
    if ((req.query || {}).nur === "status") return res.status(200).json({ angemeldet: true });
    if ((req.query || {}).nur === "stand") return res.status(200).json({ angemeldet: true, stand: (await Promise.all([R.stand(), Vorfaelle.stand()])).join("|") });
    if (istSteward(s) && ["protokoll", "fahrerprotokoll", "flaglineprotokoll", "flaglineprotokoll-pdf", "teams", "zugang", "discordrollen"].includes((req.query || {}).nur)) return res.status(403).json({ error: NUR_LEITUNG });
    // Wer Zugriff auf die Rennleitung hat, nur für die volle Rennleitung und nur beim Öffnen des Protokolls
    if ((req.query || {}).nur === "zugang") {
      const [zugang, aktivitaet] = await Promise.all([Dc.zugangLesen(), Aktivitaet.lesen().catch(() => ({}))]);
      return res.status(200).json({ angemeldet: true, zugang, aktivitaet });
    }
    // Auswahl der Discord-Rolle im Season-Formular, erst beim Öffnen geholt
    if ((req.query || {}).nur === "discordrollen") return res.status(200).json({ angemeldet: true, ...(await Dc.saisonRollen()) });
    // Das Protokoll wird nur beim Öffnen des Bereichs geholt.
    if ((req.query || {}).nur === "protokoll") return res.status(200).json({ angemeldet: true, protokoll: await protokollLesen().catch(() => []) });
    // Was Fahrer im Fahrerbereich geändert haben. Ein Lesefehler soll nicht wie ein leeres Protokoll aussehen.
    if ((req.query || {}).nur === "fahrerprotokoll") return res.status(200).json({ angemeldet: true, eintraege: await Verlauf.lesen() });
    // Wer hat im Rennen über Flagline was ausgelöst? Als Liste und als PDF.
    if ((req.query || {}).nur === "flaglineprotokoll") return res.status(200).json({ angemeldet: true, rennen: await FlaglineProtokoll.ansicht(await D.katalog(true, true)) });
    if ((req.query || {}).nur === "flaglineprotokoll-pdf") return FlaglineProtokoll.pdfSenden(req, res, s, await D.katalog(true, true));
    // Flagline, das PC-Programm der Stewards: Stand und Stücke zum Herunterladen
    if ((req.query || {}).nur === "flagline") return res.status(200).json({ angemeldet: true, flagline: await Flagline.ansicht() });
    if ((req.query || {}).nur === "flagline-teil") return Flagline.teilSenden(req, res);
    const kat = await D.katalog(true, true);
    // Alle registrierten Fahrer, erst beim Öffnen der Ansicht geholt
    if ((req.query || {}).nur === "fahrer") return res.status(200).json({ angemeldet: true, fahrer: await alleFahrer(kat), ...(istSteward(s) ? {} : { nummernSperren: await Nummern.lesen().catch(() => null) }) });
    // Teams für die Rennleitung: mit Discord-IDs zum Verwalten, ohne Einladungscode
    if ((req.query || {}).nur === "teams") {
      const teams = (await Teams.alle(true)).map((t) => ({ id: t.id, name: t.name, kuerzel: t.kuerzel, farbe: t.farbe, logo: t.logo || "", erstellt: t.erstellt, anfragen: (t.anfragen || []).length, mitglieder: (t.mitglieder || []).map((m) => ({ discordId: m.discordId, name: m.name, nummer: m.nummer || null, chef: m.discordId === t.chef })) })).sort((a, b) => a.name.localeCompare(b.name, "de"));
      return res.status(200).json({ angemeldet: true, teams });
    }
    if ((req.query || {}).akte) {
      const privatJeSerie = await Promise.all(kat.serien.map(async (x) => ({ serie: x.id, serieName: x.name, privat: await D.privatLesen(x.id) })));
      let discordId = String(req.query.discord || "");
      if (!D.istId(discordId) && /^\d{1,9}$/.test(String(req.query.cust || ""))) {
        const { blobInhalte } = require("./blob");
        const treffer = (await blobInhalte("liga/fahrer/").catch(() => [])).find(([, t]) => { try { return String(JSON.parse(t).custId) === String(req.query.cust); } catch (e) { return false; } });
        if (treffer) discordId = treffer[0].replace(/^liga\/fahrer\//, "").replace(/\.json$/, "");
      }
      const text = D.istId(discordId) ? await blobGet(A.profilPfad(discordId)) : null;
      const p = text ? JSON.parse(text) : null;
      const profil = p ? { iracingName: p.iracingName, custId: p.custId, irating: p.irating, iratingFormula: p.iratingFormula ?? null, nummer: p.nummer ?? "", land: p.land || "", team: p.team || "", kanal: p.kanal || "", hatBild: !!((await P.angabenVon(fahrerKennung(p.custId)).catch(() => null)) || {}).bild } : null;
      const cust = String(req.query.cust || (p && p.custId) || "");
      // Für die Maßnahmen in der Akte: Sperre, Seasons des Fahrers und Rennen, in denen er ein Ergebnis hat
      const [sperre, alle, ergebnisseJe] = await Promise.all([
        D.istId(discordId) ? Sperren.lesen(discordId).catch(() => null) : null,
        D.istId(discordId) ? eintraege() : [],
        cust ? Promise.all(kat.serien.map(async (x) => [x, await D.ergebnisseLesen(x.id).catch(() => [])])) : [],
      ]);
      const seasons = kat.serien.filter((x) => alle.some((e) => e.discordId === discordId && e.typ === "serie" && e.serieId === x.id)).map((x) => ({ id: x.id, name: x.name, status: x.status || "" }));
      const rennen = ergebnisseJe.flatMap(([x, liste]) => liste.filter((e) => e.fahrer.some((f) => f.cust === cust)).map((e) => ({ serie: x.id, serieName: x.name, event: x.typ === "event", id: e.id, strecke: e.strecke, start: e.start }))).sort((a, b) => String(b.start).localeCompare(String(a.start)));
      return res.status(200).json({ ...R.fahrerAkte(await R.alleReports(true), privatJeSerie, { cust, discordId }), profil, sperre, seasons, rennen, konten: cust ? await kontenZuFahrer(kat, privatJeSerie, cust) : [], discordId: D.istId(discordId) ? discordId : "" });
    }
    const details = D.istId((req.query || {}).serie) && kat.serien.some((x) => x.id === req.query.serie) ? await serienDetails(kat, req.query.serie) : null;
    const alleReports = await R.alleReports(true);
    // Community-Rennen: Ergebnis aus dem Antrag im Format der Liga-Ergebnisse, für Kontext und Strafauswahl
    const communityListe = alleReports.some((r) => Community.idAusRennen(r.serie)) ? await Community.alle(true).catch(() => []) : [];
    const communityErgebnis = (serie) => { const a = communityListe.find((x) => Community.rennenId(x) === serie); return a ? Community.alsLigaErgebnis(a) : null; };
    const ergebnisseJe = new Map(await Promise.all([...new Set(alleReports.map((r) => r.serie))].filter((x) => D.istId(x)).map(async (id) => [id, Community.idAusRennen(id) ? [communityErgebnis(id)].filter(Boolean) : await D.ergebnisseLesen(id).catch(() => [])])));
    const reports = alleReports.map((r) => ({ ...r, ichBeteiligt: R.beteiligt(r, s.id), ichBearbeiter: !!(r.bearbeiter && r.bearbeiter.id === s.id), stimmen: R.stimmenSicht(r, s.id), kontext: R.rennKontext(r, ergebnisseJe.get(r.serie) || []), ...(Community.idAusRennen(r.serie) ? { communityErgebnis: communityErgebnis(r.serie) } : {}) }));
    const vorfaelle = await Vorfaelle.fuerCockpit(s, alleReports);
    // Discord nachziehen: Garage-61-Anfragen schließen, wenn der Fahrer im Team ist, und fällige Report-Erinnerungen
    await Meldungen.regelmaessig().catch((e) => console.warn("Liga-Meldungen:", e.message));
    // Wer hat das Briefing bestätigt? Für Rennleitung und Stewards gleich.
    const briefing = await Briefing.fuerCockpit(kat).catch((e) => { console.warn("Briefing:", e.message); return { briefings: [], briefingLauf: "" }; });
    // Stewards bekommen nur, was sie für Reports und zum Nachlesen brauchen, ohne Hinweise der Rennleitung. Von den Anträgen sehen sie nur Fahrzeug- und Nummernwechsel, eigene sind markiert.
    const wechsel = await wechselAntraege(kat);
    if (istSteward(s)) for (const x of [...wechsel.nummernWuensche, ...wechsel.fahrzeugAntraege]) x.eigen = String(x.discordId) === String(s.id);
    if (istSteward(s)) return res.status(200).json({ angemeldet: true, rolle: "steward", name: s.name, ...briefing, serien: kat.serien, rennen: kat.rennen, strecken: kat.strecken, katalog: await Regeln.katalogCockpit(), reglement: await Regeln.reglementLesen(), flaggen: await Regeln.flaggenLesen(), ...COCKPIT_LEER, ...wechsel, beitrittsAnfragen: [], communityAntraege: [], communityAenderungen: [], communityKommend: [], communityErgebnisse: [], details, reports, vorfaelle, kopfbildVersion: kat.einstellungen.kopfbildVersion || 0 });
    return res.status(200).json({ angemeldet: true, rolle: "leitung", name: s.name, ...briefing, serien: kat.serien, rennen: kat.rennen, strecken: kat.strecken, katalog: await Regeln.katalogCockpit(), reglement: await Regeln.reglementLesen(), flaggen: await Regeln.flaggenLesen(), ...(await cockpitHinweise(kat).catch(() => COCKPIT_LEER)), ...wechsel, beitrittsAnfragen: (await Anfragen.alle().catch(() => [])).filter((a) => kat.serien.some((x) => x.id === a.serie)).map((a) => ({ ...a, serieName: kat.serien.find((x) => x.id === a.serie).name })), ...(await gastDaten(kat).catch(() => ({ gastAnfragen: [], gastHinweise: [], iracingLigaLink: "" }))), ...(await Promise.all([Community.alle(true), eintraege()]).then(([liste, meldungen]) => ({ communityAntraege: Community.offeneFuerCockpit(liste, kat), communityAenderungen: Community.aenderungenFuerCockpit(liste, kat), communityKommend: Community.kommendeFuerCockpit(liste, meldungen), communityErgebnisse: Community.ergebnisseFuerCockpit(liste, alleReports) })).catch(() => ({ communityAntraege: [], communityAenderungen: [], communityKommend: [], communityErgebnisse: [] }))), gesperrt: await gesperrteFahrer().catch(() => []), details, reports, vorfaelle, kopfbildVersion: kat.einstellungen.kopfbildVersion || 0, partner: kat.partner || [] });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Nicht erlaubt" });
  if (!gleicheHerkunft(req)) return res.status(403).json({ error: "Anfrage abgelehnt." });
  const body = req.body && typeof req.body === "object" ? req.body : {};
  if (body.aktion === "logout") {
    clearLigaAdminSession(res);
    return res.status(200).json({ angemeldet: false });
  }
  if (!s) return res.status(401).json({ error: "Bitte melde dich erneut an." });
  if (!Object.prototype.hasOwnProperty.call(aktionen, body.aktion)) return res.status(400).json({ error: "Unbekannte Aktion." });
  if (istSteward(s) && !STEWARD_AKTIONEN.has(body.aktion)) return res.status(403).json({ error: NUR_LEITUNG });
  if (istSteward(s) && WECHSEL_AKTIONEN.has(body.aktion) && String(body.discordId) === String(s.id)) return res.status(403).json({ error: "Über deinen eigenen Antrag entscheidet jemand anderes." });
  const kat = await D.katalog(true, true);
  // Das Protokoll nutzt den Stand von vor der Aktion, damit Namen auch nach einem Löschen auffindbar sind. Eingetragen wird nur bei Erfolg.
  const antwort = await aktionen[body.aktion](body, kat, s);
  fehlendCache = { bis: 0, wert: null };
  // Die passende Anfrage im Discord als erledigt markieren. Ein Fehler dort ändert nichts an der Entscheidung.
  await Meldungen.nachAktion(body, s.name);
  await protokollieren(s, body, kat);
  // Gespeichert ist schon. Klappt der Abgleich nicht, holt ihn der tägliche Lauf nach.
  if (TERMIN_AKTIONEN.has(body.aktion)) await DiscordEvents.abgleichen({ erzwingen: true }).catch((e) => console.warn("Discord-Events:", e.message));
  return res.status(200).json({ ok: true, ...antwort });
};
Object.assign(module.exports, { protokollPfad, leseProtokoll, protokollText, alleFahrer, serienDetails, istSteward, STEWARD_AKTIONEN });
