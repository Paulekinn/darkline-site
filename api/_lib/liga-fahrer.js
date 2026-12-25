// Fahrerbereich der Liga. GET: Dashboard · POST { aktion }: profil, anmelden, abmelden, gast-anfragen, gast-anfrage-zurueck, serie-anmelden, serie-abmelden, serie-anfragen, serie-anfrage-zurueck, community-beantragen, community-zurueck, team-…, logout
// Ligafahrer haben ein eigenes Cookie (dpm_liga) und damit keinen Zugang zum Teambereich.
const { getLigaSession, clearLigaSession, fahrerKennung, kalenderSchluessel } = require("./session");
const P = require("./liga-profil");
const { blobPut, blobGet, blobDelete, blobList } = require("./blob");
const A = require("./liga-anmeldung");
const D = require("./liga-daten");
const { Hinweis } = D;
const R = require("./liga-reports");
const Dc = require("./liga-discord");
const F = require("./liga-fahrzeuge");
const Sichtung = require("./liga-sichtung");
const Anfragen = require("./liga-anfragen");
const Gaeste = require("./liga-gaeste");
const Teams = require("./liga-teams");
const Community = require("./liga-community");
const Sperren = require("./liga-sperren");
const Meldungen = require("./liga-meldungen");
const Verlauf = require("./liga-verlauf");
const Briefing = require("./liga-briefing");
const Strafkonto = require("./liga-strafkonto");
const Regeln = require("./liga-regeln");
// Garage-61-Anfrage im Discord: Link zum Team und der Name für den Abgleich mit der Mitgliederliste
const g61Extra = (name) => ({ name, link: Sichtung.teamLink(), linkText: "In Garage 61 öffnen" });
// Was ein gesperrter Fahrer nicht mehr darf: sich zu Seasons, Rennen und Community-Rennen anmelden oder selbst eines beantragen
const SPERR_AKTIONEN = new Set(["anmelden", "gast-anfragen", "serie-anmelden", "serie-anfragen", "community-beantragen", "community-teilnahme-anfragen"]);
const COMMUNITY_AKTIONEN = new Set(["community-beantragen", "community-zurueck", "community-banner", "community-banner-weg", "community-teilnahme-anfragen", "community-teilnahme-zurueck", "community-teilnahme-entscheiden", "community-bearbeiten", "community-aenderung", "community-aenderung-zurueck", "community-absagen", "community-ergebnis", "community-ergebnis-loeschen"]);
// Aktionen des Veranstalters, die ein Discord-Event eines gesponserten Rennens ändern
const COMMUNITY_DISCORD = new Set(["community-absagen", "community-bearbeiten", "community-banner", "community-banner-weg"]);
// Reports gibt es nur bei Community-Rennen, für die Darkline das Stewarding übernimmt.
const katFuerReports = (kat, liste) => mitCommunity(kat, (liste || []).filter(Community.darklineStewarding));
// Freigegebene Community-Rennen kommen nur im Speicher zum Katalog dazu: für Rennliste, Anmeldung und Überschneidungen.
// Reports, Seasons und Discord-Rollen arbeiten weiter mit dem reinen Liga-Katalog.
function mitCommunity(kat, liste) {
  const c = Community.alsKatalog(liste || []);
  return { ...kat, serien: [...kat.serien, ...c.serien], rennen: [...kat.rennen, ...D.hinweiseAnhaengen(c.rennen, kat.strecken)] };
}
const TEAM_AKTIONEN = new Set(["team-gruenden", "team-beitreten", "team-anfragen", "team-anfrage-zurueck", "team-anfrage-entscheiden", "team-verlassen", "team-entfernen", "team-bearbeiten", "team-link-neu", "team-chef", "team-aufloesen", "team-logo", "team-logo-weg"]);
const { klasseFuer } = require("../../assets/liga-wertung.js");

const SCHLUSS_MINUTEN = 60;
const serienMap = (liste) => Object.fromEntries(liste.map((s) => [s.id, s]));

// Kurzer Zwischenspeicher pro Funktionsinstanz, nach eigenen Änderungen wird neu gelesen.
let liste = { bis: 0, wert: null };
async function eintraege(frisch) {
  if (!frisch && liste.wert && liste.bis > Date.now()) return liste.wert;
  const wert = (await blobList(A.PREFIX)).map(A.leseEintrag).filter(Boolean);
  liste = { bis: Date.now() + 15000, wert };
  return wert;
}
// Die Liste kann einer gerade geschriebenen Datei kurz hinterherhinken, deshalb wird der neue Stand direkt gemerkt.
const merke = (wert) => { liste = { bis: Date.now() + 15000, wert }; return wert; };
const jetztEintrag = (pathname) => A.leseEintrag({ pathname, uploadedAt: new Date().toISOString() });

async function profilLesen(id) {
  const t = await blobGet(A.profilPfad(id));
  return t ? JSON.parse(t) : null;
}

const optionen = (s, kat) => ({ jetzt: Date.now(), schlussMinuten: SCHLUSS_MINUTEN, discordId: s.id, serien: serienMap(kat.serien) });

// Rennen mit Discord-IDs, inklusive vergangener: nur intern für die Report-Prüfung
const rennenFuerReports = (s, kat, alle) => A.baueRennen(kat.rennen, alle, { ...optionen(s, kat), mitIds: true, auchVergangene: true });

// Reports für den Fahrerbereich: eigene Fälle, alle Urteile und die meldbaren Rennen
async function reportDaten(s, katLiga, alle, frisch) {
  const jetzt = Date.now();
  const kat = katFuerReports(katLiga, await Community.alle(frisch).catch(() => []));
  const serien = serienMap(kat.serien);
  const reports = await R.alleReports(frisch);
  const sicht = reports.map((r) => R.sichtFahrer(r, r.einsprueche, s.id, jetzt, serien[r.serie]));
  return {
    ...(() => {
      const rennen = rennenFuerReports(s, kat, alle);
      return { meldbar: R.meldbareRennen(rennen, jetzt, serien), cooldownBis: R.cooldownBis(rennen, jetzt), naechstes: R.naechstesFenster(rennen, jetzt, serien) };
    })(),
    meine: sicht.filter((r) => r.beteiligt),
    urteile: sicht.filter((r) => r.urteil).slice(0, 50),
  };
}

// Tabellen der laufenden Serien, kurz zwischengespeichert. Ohne Tabelle fehlt nur die Karte, der Fahrerbereich bleibt nutzbar.
let tabellen = { bis: 0, wert: null };
async function laufendeTabellen(kat) {
  if (tabellen.wert && tabellen.bis > Date.now()) return tabellen.wert;
  const wert = new Map(await Promise.all(kat.serien.filter((x) => x.status !== "beendet").map(async (x) => [x.id, await D.tabelleLesen(x.id).catch(() => null)])));
  tabellen = { bis: Date.now() + 30000, wert };
  return wert;
}

// Seasons mit Sichtung, in denen der Fahrer gemeldet ist
const sichtungSerien = (kat, alle, discordId) => kat.serien.filter((x) => x.einstufungArt === "sichtung" && x.status !== "beendet" && alle.some((e) => e.typ === "serie" && e.serieId === x.id && e.discordId === discordId));

// Eigenes Strafpunktekonto je laufender Season, in der der Fahrer gemeldet ist (Reglement 8.5). Nur er selbst und die Rennleitung sehen es.
async function eigeneKonten(kat, alle, discordId, profil) {
  const seasons = !profil || !profil.custId ? [] : kat.serien.filter((x) => x.nachReglement && x.typ !== "event" && x.status !== "beendet" && alle.some((e) => e.typ === "serie" && e.serieId === x.id && e.discordId === discordId));
  if (!seasons.length) return [];
  const [reports, katalog] = await Promise.all([R.alleReports(false), Regeln.katalogLesen()]);
  return Promise.all(seasons.map(async (x) => {
    const [privat, ergebnisse] = await Promise.all([D.privatLesen(x.id), D.ergebnisseLesen(x.id)]);
    return Strafkonto.eigenes(Strafkonto.konten(x, privat, reports, katalog, ergebnisse), profil.custId, x);
  }));
}

async function antwort(res, s, profil, alle, kat, frisch, extra = {}) {
  const pid = profil ? fahrerKennung(profil.custId) : "";
  // Fahrzeug je Season mit Fahrzeugwahl, in der der Fahrer gemeldet ist
  const mitWahl = kat.serien.filter((x) => (x.modelle || []).length && x.status !== "beendet" && alle.some((e) => e.typ === "serie" && e.serieId === x.id && e.discordId === s.id));
  // Die Abfragen hängen nicht voneinander ab und laufen deshalb gleichzeitig.
  const [oeffentlich, wunsch, tabellen, reports, fahrzeuge, sichtungOffen, anfragen, imTeam, teams, community, gastAnfragen, sperre, briefings, profile, strafkonten] = await Promise.all([
    pid ? P.angabenVon(pid).catch(() => null) : null,
    P.wunschLesen(s.id).catch(() => null),
    profil ? laufendeTabellen(kat) : null,
    reportDaten(s, kat, alle, frisch),
    Promise.all(mitWahl.map(async (x) => { const f = await F.lesen(x.id, s.id).catch(() => null); return [x.id, f ? { modell: f.modell, antrag: f.antrag ? f.antrag.nach : "", freiUebrig: F.freiUebrig(x, f), wechsel: (f.wechsel || []).length } : null]; })),
    // Offene Strecken in laufenden Sichtungen, damit der Reiter auffällt. Ein Fehler hier blendet nur den Hinweis aus.
    Promise.all(sichtungSerien(kat, alle, s.id).map((x) => Sichtung.offeneStrecken(x, s.id).catch(() => 0))).then((n) => n.reduce((a, b) => a + b, 0)),
    Anfragen.eigene(kat.serien, s.id).catch(() => new Set()),
    // Garage-61-Team: kurz zwischengespeichert, ohne Antwort bleibt der Stand offen (null).
    profil ? Sichtung.imTeam(profil.iracingName) : false,
    Teams.alle(frisch).catch(() => []),
    Community.alle(frisch).catch(() => []),
    Gaeste.eigeneAnfragen(s.id).catch(() => new Set()),
    Sperren.lesen(s.id).catch(() => null),
    // Ohne Antwort (null) blendet der Fahrerbereich die Pflicht aus, statt jemanden fälschlich zu mahnen.
    Briefing.eigene(s.id).catch((e) => { console.warn("Briefing:", e.message); return null; }),
    // Öffentliche Angaben für die Starterliste. Ohne Antwort stehen dort nur die Namen.
    P.alleProfile(false).catch(() => []),
    eigeneKonten(kat, alle, s.id, profil).catch((e) => { console.warn("Strafpunktekonto:", e.message); return []; }),
  ]);
  const meinTeam = Teams.teamVon(teams, s.id);
  // Eigene Abzeichen mit Fortschritt. Ein Fehler blendet nur die Karte aus.
  const abzeichen = pid ? await P.abzeichenVon(kat.serien, pid, community, Community.wertung).catch((e) => { console.warn("Liga: Abzeichen:", e.message); return null; }) : null;
  // Im Garage-61-Team: einmal im Profil vermerken, damit ein späterer Austritt nicht wie eine offene Anfrage aussieht
  if (imTeam === true && Sichtung.g61DrinNoetig(profil)) {
    await Sichtung.g61DrinMerken(A.profilPfad(s.id)).catch(() => {});
    await Meldungen.abschliessen(`g61:${s.id}`, "team", "Garage 61").catch(() => {});
  }
  // Rennliste mit Community-Rennen. Intern mit Discord-IDs gebaut, damit Teamrennen das Teamkürzel zeigen können, ausgeliefert ohne.
  const katMit = mitCommunity(kat, community);
  const nachAntrag = new Map(community.map((a) => [Community.rennenId(a), a]));
  const ohneId = ({ discordId, quelle, ...f }) => f;
  const profilVon = new Map(profile.map((p) => [p.o, p]));
  const angaben = (discordId) => P.starterAngaben(profilVon.get(P.besitzerVon({ id: discordId })));
  const rennen = A.baueRennen(katMit.rennen, alle, { ...optionen(s, katMit), mitIds: true, gastAnfragen })
    .filter((r) => (serienMap(kat.serien)[r.serie] || {}).status !== "beendet")
    .map((r) => {
      const a = nachAntrag.get(r.id);
      const mitTeam = (f) => { const t = a && a.art === "team" ? Teams.teamVon(teams, f.discordId) : null; return { ...ohneId(f), ...angaben(f.discordId), ...(t ? { team: t.kuerzel } : {}) }; };
      return { ...r, ...(briefings ? Briefing.fuerFahrer(r, briefings.get(r.id)) : {}), starter: r.starter.map(mitTeam), warteliste: r.warteliste.map(mitTeam), ich: r.ich ? { ...r.ich, discordId: undefined } : null, ...(a ? { community: Community.info(a, s.id) } : {}) };
    });
  return res.status(200).json({
    ...extra,
    sichtung: sichtungSerien(kat, alle, s.id).map((x) => x.id),
    sichtungOffen,
    fahrzeuge: Object.fromEntries(fahrzeuge.filter(([, f]) => f)),
    angemeldet: true,
    sperre: sperre ? { grund: sperre.grund, bis: sperre.bis || "", text: Sperren.hinweisText(sperre) } : null,
    kalender: `/liga-kalender/${kalenderSchluessel(s.id)}`,
    fahrer: { name: s.name, profil, pid, oeffentlich, nummerWunsch: (wunsch || {}).nach || null },
    g61: { link: Sichtung.teamLink(), imTeam, gemeldet: Sichtung.g61Gemeldet(profil) },
    // Liga-Team: das eigene (als Teamchef mit Verwaltung), offene Anfragen und alle Teams zum Anfragen
    team: meinTeam ? Teams.eigeneSicht(meinTeam, s.id, oeffentlich && pid ? { [pid]: oeffentlich } : {}) : null,
    teamAnfragen: teams.filter((t) => (t.anfragen || []).some((a) => a.discordId === s.id)).map((t) => t.id),
    teams: Teams.kurzliste(teams),
    teamMax: Teams.MAX_MITGLIEDER,
    // Community-Rennen: eigene Anträge und Streckennamen als Vorschläge fürs Formular
    community: { antraege: Community.eigene(community, s.id, alle), vorlaufTage: Community.VORLAUF_TAGE, aenderungVorlaufTage: Community.AENDERUNG_VORLAUF_TAGE, standardPlaetze: Community.STANDARD_PLAETZE, strecken: [...new Set(kat.strecken.map((x) => x.name).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de")) },
    abzeichen,
    meineKarten: profil ? A.eigeneKarten(kat.serien, tabellen, profil.iracingName, pid) : [],
    serien: A.baueSerien(kat.serien, alle, { discordId: s.id, profil, klasseFuer, anfragen }),
    // Termine beendeter Serien gehören nicht mehr in den Fahrerbereich.
    rennen,
    reports,
    strafkonten,
  });
}

async function reportMelden(s, profil, body, alle, kat) {
  if (!profil) throw new Hinweis("Bitte fülle zuerst dein Fahrerprofil aus.");
  const meldbar = R.meldbareRennen(rennenFuerReports(s, kat, alle), Date.now(), serienMap(kat.serien)).find((r) => r.id === body.rennen);
  if (!meldbar) throw new Hinweis("Für dieses Rennen kannst du gerade keinen Vorfall melden.");
  const stand = rennenFuerReports(s, kat, alle).find((r) => r.id === body.rennen);
  const gegner = stand.starter.find((f) => f.name === body.gegen && f.discordId !== s.id);
  if (!gegner) throw new Hinweis("Bitte wähle den beteiligten Fahrer aus.");
  const daten = R.pruefeMeldung(body);
  const reports = await R.alleReports(true);
  if (reports.filter((r) => r.rennen === stand.id && r.von.discordId === s.id).length >= R.MAX_JE_RENNEN) throw new Hinweis("Du hast für dieses Rennen die höchste Anzahl an Reports erreicht. Bitte wende dich an die Rennleitung.");
  const gegnerProfilText = await blobGet(A.profilPfad(gegner.discordId));
  const gegnerProfil = gegnerProfilText ? JSON.parse(gegnerProfilText) : null;
  const reportId = R.neueId();
  await R.speichern({
    id: reportId, rennen: stand.id, rennenTitel: stand.titel, serie: stand.serie, serieName: stand.serieName, serieFarbe: stand.serieFarbe, start: stand.start, erstellt: new Date().toISOString(),
    von: { discordId: s.id, name: profil.iracingName, cust: profil.custId },
    gegen: { discordId: gegner.discordId, name: gegner.name, cust: gegnerProfil ? gegnerProfil.custId : "" },
    ...daten, status: "offen", notizen: "", urteil: null, endgueltig: false,
  });
  await R.teamMelden(R.reportKarte({ serie: stand.serieName, rennen: stand.titel, session: daten.session, zeitstempel: daten.zeitstempel, stelle: daten.stelle, von: profil.iracingName, gegen: gegner.name, beschreibung: daten.beschreibung, clip: daten.clip }), { stewards: true, schluessel: `report:${reportId}`, extra: { typ: "report", link: "https://darklineperformance.de/liga-admin#reports" } });
}

async function reportEinspruch(s, profil, body, kat) {
  const report = await R.lesen(body.id);
  const einsprueche = (await R.alleReports(true)).find((r) => r.id === body.id);
  const sicht = R.sichtFahrer(report, einsprueche ? einsprueche.einsprueche : [], s.id, Date.now(), serienMap(kat.serien)[report.serie]);
  if (!sicht.kannEinspruch) throw new Hinweis("Für dieses Urteil ist kein Einspruch mehr möglich.");
  const text = String(body.text || "").trim().slice(0, 2000);
  if (text.length < 10) throw new Hinweis("Bitte begründe deinen Einspruch in mindestens einem Satz.");
  await R.einspruchSpeichern(report.id, s.id, { discordId: s.id, name: profil ? profil.iracingName : s.name, text, zeit: new Date().toISOString() });
  await R.teamMelden(R.einspruchKarte({ serie: report.serieName, rennen: report.rennenTitel, von: profil ? profil.iracingName : s.name, gegen: report.gegen.name, text }), { stewards: true, schluessel: `einspruch:${report.id}`, extra: { typ: "einspruch", link: "https://darklineperformance.de/liga-admin#reports" } });
}

// Schreibende Anfragen müssen von der eigenen Seite kommen.
function gleicheHerkunft(req) {
  try {
    return new URL(req.headers.origin).host === (req.headers["x-forwarded-host"] || req.headers.host);
  } catch (e) {
    return false;
  }
}

function fahrzeugklasseWaehlen(klassen, gewaehlt) {
  if (klassen.length < 2) return klassen[0] || "";
  if (!klassen.includes(gewaehlt)) throw new Hinweis("Bitte wähle deine Fahrzeugklasse aus.");
  return gewaehlt;
}

function rennenPruefen(s, kat, alle, id) {
  const rennen = kat.rennen.find((r) => r.id === id);
  if (!rennen) throw new Hinweis("Dieses Rennen gibt es nicht.");
  const stand = A.baueRennen(kat.rennen, alle, optionen(s, kat)).find((r) => r.id === id);
  if (!stand || !stand.offen) return { rennen, stand: null };
  return { rennen, stand };
}

// Ältere Profile haben eventuell noch keine Startnummer.
function profilVollstaendig(profil) {
  if (!profil) throw new Hinweis("Bitte fülle zuerst dein Fahrerprofil aus.");
  if (!profil.nummer) throw new Hinweis("Bitte trage zuerst eine Startnummer in deinem Profil ein.");
}
// Formula-Serie mit Klassen nach iRating: ohne Formula-iRating gibt es keine Klasse.
function formulaIratingPruefen(serie, profil) {
  if (A.formulaIratingNoetig(serie) && A.iratingFuer(profil, "Formula") === null) throw new Hinweis("Diese Season wird nach Formula-iRating eingestuft. Bitte trage es zuerst in deinem Profil ein.");
}

// iRating-Grenze der Season. Geprüft wird nur beim Anmelden, spätere Änderungen am iRating haben keine Folgen (Reglement 2.1).
function iratingGrenzePruefen(serie, profil) {
  const grund = A.iratingSperre(serie, profil);
  if (grund) throw new Hinweis(grund);
}
// Inhalt der Season-Anmeldung: das iRating zu diesem Zeitpunkt, zum Nachprüfen durch die Rennleitung
const anmeldeStand = (serie, profil) => JSON.stringify({ irating: A.iratingFuer(profil, serie.kategorie) });

async function anmelden(s, profil, body, alle, kat, communityListe = []) {
  profilVollstaendig(profil);
  const { rennen, stand } = rennenPruefen(s, kat, alle, body.rennen);
  // Community-Rennen: iRating-Grenzen, Liga-Team bei Teamrennen, bei Freigabe nur über eine Anfrage
  const cId = Community.idAusRennen(rennen.id);
  if (cId) Community.direktAnmeldenPruefen(communityListe.find((a) => a.id === cId), s.id, profil, Teams.teamVon(await Teams.alle(false).catch(() => []), s.id));
  if (!stand) throw new Hinweis("Die Anmeldung für dieses Rennen ist geschlossen.");
  if (stand.ich) return alle;
  if (stand.anmeldungFolgt) throw new Hinweis("Die Anmeldung für diese Serie ist noch nicht geöffnet.");
  if (stand.anmeldungZu) throw new Hinweis("Die Anmeldung für diese Serie ist geschlossen.");
  if (stand.nurFreigegeben) throw new Hinweis("Diese Season ist privat. Bitte stelle zuerst eine Beitrittsanfrage.");
  // Bei Events meldet man sich je Rennen an, dort gilt die Grenze hier. In einer Season wurde sie schon bei der Season-Anmeldung geprüft.
  const event = kat.serien.find((x) => x.id === rennen.serie && x.typ === "event");
  if (event) iratingGrenzePruefen(event, profil);
  if (stand.gastNoetig) throw new Hinweis(rennen.ohneGaeste ? "Du bist nicht in dieser Season, und in diesem Rennen sind keine Gaststarter zugelassen. Melde dich für die Season an." : "Du bist nicht in dieser Season. Melde dich für die Season an oder stelle für dieses Rennen eine Gastanfrage, die Rennleitung gibt dich dann frei.");
  const parallel = A.kollisionen(kat.rennen, rennen.id, alle, optionen(s, kat));
  if (parallel.length) throw new Hinweis(`Dieses Rennen überschneidet sich mit: ${parallel.join(", ")}. Melde dich dort zuerst ab.`);
  // Wer sich abgemeldet hatte und zurückkommt, wird als neue Meldung hinten eingereiht und verdrängt keinen Nachrücker. Die Abmeldung bleibt bestehen.
  const klassen = (serienMap(kat.serien)[rennen.serie] || {}).fahrzeugklassen || [];
  const pfad = A.anmeldungPfad(rennen.id, s.id, fahrzeugklasseWaehlen(klassen, String(body.fahrzeugklasse || "")), profil.iracingName);
  await blobPut(pfad, "1", "text/plain");
  return merke([...alle, jetztEintrag(pfad)]);
}

async function abmelden(s, body, alle, kat) {
  const { rennen, stand } = rennenPruefen(s, kat, alle, body.rennen);
  if (!stand) throw new Hinweis("Die Abmeldung ist online nicht mehr möglich. Bitte melde dich im Discord bei der Rennleitung.");
  if (!stand.ich) return alle;
  if (stand.ich.quelle === "serie") {
    const pfad = A.abmeldungPfad(rennen.id, s.id);
    await blobPut(pfad, "1", "text/plain");
    return merke([...alle, jetztEintrag(pfad)]);
  }
  const eigene = alle.filter((e) => e.typ === "rennen" && e.rennenId === rennen.id && e.discordId === s.id);
  if (eigene.length) await blobDelete(eigene.map((e) => e.pfad));
  return merke(alle.filter((e) => !eigene.includes(e)));
}

async function serieAnmelden(s, profil, body, alle, kat) {
  profilVollstaendig(profil);
  const serie = kat.serien.find((x) => x.id === body.serie);
  if (!serie) throw new Hinweis("Diese Serie gibt es nicht.");
  if (serie.status === "geplant") throw new Hinweis("Die Anmeldung für diese Serie ist noch nicht geöffnet.");
  if (serie.anmeldungOffen === false || serie.status === "beendet") throw new Hinweis("Die Anmeldung für diese Serie ist geschlossen.");
  if (alle.some((e) => e.typ === "serie" && e.serieId === serie.id && e.discordId === s.id)) return alle;
  if (serie.aufAnfrage) throw new Hinweis("Diese Season ist privat. Bitte stelle eine Beitrittsanfrage, die Rennleitung gibt dich dann frei.");
  formulaIratingPruefen(serie, profil);
  iratingGrenzePruefen(serie, profil);
  // Das Fahrzeug wird vor der Anmeldung geprüft, damit niemand ohne Auto in der Season steht.
  F.modellPruefen(serie, String(body.modell || ""));
  F.klassePruefen(serie, String(body.modell || ""), fahrzeugklasseWaehlen(serie.fahrzeugklassen || [], String(body.fahrzeugklasse || "")));
  const pfad = A.mitgliedPfad(serie.id, s.id, fahrzeugklasseWaehlen(serie.fahrzeugklassen || [], String(body.fahrzeugklasse || "")), profil.iracingName);
  await F.waehlen(serie, s.id, String(body.modell || ""), profil.iracingName);
  await blobPut(pfad, anmeldeStand(serie, profil), "text/plain");
  // Bei Sichtung: Direktnachricht mit Team-Link und Steckbrief. Scheitert sie, bleibt die Anmeldung gültig.
  if (serie.einstufungArt === "sichtung" && !serie.ohneKlassen) await Dc.nachricht(s.id, Sichtung.einladungText(serie, F.modellPruefen(serie, String(body.modell || "")))).catch(() => {});
  return merke([...alle, jetztEintrag(pfad)]);
}

// Private Season: Anfrage mit denselben Angaben wie eine Anmeldung. Die Rennleitung bekommt eine Meldung im Discord.
async function serieAnfragen(s, profil, body, alle, kat) {
  profilVollstaendig(profil);
  const serie = kat.serien.find((x) => x.id === body.serie);
  if (!serie || !serie.aufAnfrage) throw new Hinweis("Für diese Serie gibt es keine Beitrittsanfrage.");
  if (serie.status === "geplant") throw new Hinweis("Die Anmeldung für diese Serie ist noch nicht geöffnet.");
  if (serie.anmeldungOffen === false || serie.status === "beendet") throw new Hinweis("Die Anmeldung für diese Serie ist geschlossen.");
  if (alle.some((e) => e.typ === "serie" && e.serieId === serie.id && e.discordId === s.id)) return;
  if (await Anfragen.lesen(serie.id, s.id)) return;
  formulaIratingPruefen(serie, profil);
  iratingGrenzePruefen(serie, profil);
  F.klassePruefen(serie, String(body.modell || ""), fahrzeugklasseWaehlen(serie.fahrzeugklassen || [], String(body.fahrzeugklasse || "")));
  const anfrage = {
    name: profil.iracingName, custId: profil.custId || "", irating: A.iratingFuer(profil, serie.kategorie) ?? profil.irating ?? null,
    fahrzeugklasse: fahrzeugklasseWaehlen(serie.fahrzeugklassen || [], String(body.fahrzeugklasse || "")),
    modell: F.modellPruefen(serie, String(body.modell || "")),
    nachricht: String(body.nachricht || "").trim().replace(/\s+/g, " ").slice(0, 300),
  };
  await Anfragen.speichern(serie.id, s.id, anfrage);
  await R.teamMelden(Anfragen.meldungKarte(serie, anfrage), { schluessel: `beitritt:${serie.id}:${s.id}` }).catch(() => {});
  return true;
}

// Gaststart (Reglement 2.2): Anfrage für ein einzelnes Rennen einer offenen Season. Die Rennleitung bekommt eine Meldung im Discord.
async function gastAnfragen(s, profil, body, alle, kat) {
  profilVollstaendig(profil);
  const { rennen, stand } = rennenPruefen(s, kat, alle, body.rennen);
  if (!stand) throw new Hinweis("Die Anmeldung für dieses Rennen ist geschlossen.");
  if (stand.ich) return;
  if (stand.anmeldungFolgt) throw new Hinweis("Die Anmeldung für diese Serie ist noch nicht geöffnet.");
  if (stand.anmeldungZu) throw new Hinweis("Die Anmeldung für diese Serie ist geschlossen.");
  if (stand.nurFreigegeben) throw new Hinweis("Diese Season ist privat. Gäste für einzelne Rennen gibt es dort nicht.");
  if (!stand.gastNoetig) throw new Hinweis("Für dieses Rennen brauchst du keine Gastanfrage.");
  if (rennen.ohneGaeste) throw new Hinweis("In diesem Rennen sind keine Gaststarter zugelassen. Melde dich für die Season an oder frag für ein anderes Rennen an.");
  if (await Gaeste.anfrageLesen(s.id, rennen.id)) return;
  const parallel = A.kollisionen(kat.rennen, rennen.id, alle, optionen(s, kat));
  if (parallel.length) throw new Hinweis(`Dieses Rennen überschneidet sich mit: ${parallel.join(", ")}. Melde dich dort zuerst ab.`);
  const serie = serienMap(kat.serien)[rennen.serie] || {};
  formulaIratingPruefen(serie, profil);
  const anfrage = {
    name: profil.iracingName, custId: profil.custId || "", irating: A.iratingFuer(profil, serie.kategorie) ?? profil.irating ?? null,
    fahrzeugklasse: fahrzeugklasseWaehlen(serie.fahrzeugklassen || [], String(body.fahrzeugklasse || "")),
    nachricht: String(body.nachricht || "").trim().replace(/\s+/g, " ").slice(0, 300),
  };
  await Gaeste.anfrageSpeichern(s.id, rennen.id, anfrage);
  await R.teamMelden(Gaeste.meldungKarte(serie, rennen, anfrage), { schluessel: `gast:${rennen.id}:${s.id}` }).catch(() => {});
  return true;
}

async function serieAbmelden(s, body, alle, kat) {
  const serie = kat.serien.find((x) => x.id === body.serie);
  if (!serie) throw new Hinweis("Diese Serie gibt es nicht.");
  const rennen = kat.rennen.filter((r) => r.serie === serie.id);
  const stand = A.baueRennen(rennen, alle, optionen(s, kat));
  // Ein Rennen kurz vor dem Start darf nicht durch den Austritt aus der Serie seine Starterliste ändern.
  if (stand.some((r) => !r.offen && r.status !== "abgesagt" && r.ich)) throw new Hinweis("Eines deiner Rennen startet gleich. Bitte melde dich dafür im Discord bei der Rennleitung ab.");
  const ids = new Set(rennen.map((r) => r.id));
  const weg = alle.filter((e) => e.discordId === s.id && ((e.typ === "serie" && e.serieId === serie.id) || (e.typ !== "serie" && ids.has(e.rennenId))));
  if (weg.length) await blobDelete(weg.map((e) => e.pfad));
  await F.loeschen(serie.id, s.id).catch(() => {});
  const rest = alle.filter((e) => !weg.includes(e));
  await A.nachrueckerMelden(serie, alle, rest).catch((e) => console.warn("Nachrücker:", e.message));
  return merke(rest);
}

// Eine geänderte Startnummer wird nicht übernommen, sondern geht als Antrag an die Rennleitung. Die erste Nummer darf der Fahrer selbst wählen.
// spur.wunsch und spur.grund: neu beantragte Nummer und Begründung, für das Fahrer-Protokoll
async function profilSpeichern(s, bisher, eingaben, spur = {}) {
  const grunddaten = A.pruefeProfil(eingaben);
  const eingabe = A.pruefeExtras(eingaben);
  A.nummerPflicht(eingabe);
  const wunsch = bisher && bisher.nummer && eingabe.nummer !== bisher.nummer ? eingabe.nummer : null;
  const extras = wunsch ? { ...eingabe, nummer: bisher.nummer } : eingabe;
  // Gesperrte Nummern gelten nur für eine neue Wahl. Wer seine Nummer schon hat, behält sie.
  if (!(bisher && bisher.nummer)) await require("./liga-nummern").pruefeWahl(extras.nummer);
  const neu = wunsch ? await P.wunschSetzen(s, grunddaten.iracingName, bisher.nummer, wunsch, (eingaben || {}).nummerGrund) : false;
  const felder = { ...grunddaten, ...extras, discordId: s.id, gespeichert: new Date().toISOString() };
  // Discord-Stand und Nummernentscheid kommen aus dem aktuellen Profil, sie schreiben der Abgleich und die Rennleitung.
  const mitStand = (p) => ({ ...felder, ...(p && p.discord ? { discord: p.discord } : {}), ...(p && p.nummerEntscheid ? { nummerEntscheid: p.nummerEntscheid } : {}), ...(p && p.g61Anfrage ? { g61Anfrage: p.g61Anfrage } : {}), ...(p && p.g61Drin ? { g61Drin: p.g61Drin } : {}) });
  await P.speichern(s, mitStand(bisher), extras).catch(async (e) => {
    if (neu) await P.wunschLoeschen(s.id).catch(() => {});
    throw e;
  });
  const profil = await D.jsonAendern(A.profilPfad(s.id), (aktuell) => {
    // Hat die Rennleitung die Nummer gerade geändert, würde das Speichern sie zurückdrehen.
    if ((aktuell && aktuell.nummer) !== (bisher && bisher.nummer)) throw new Hinweis("Die Rennleitung hat gerade dein Profil geändert. Bitte lade die Seite neu.");
    return mitStand(aktuell);
  });
  if (bisher && !wunsch) {
    await P.wunschLoeschen(s.id);
    await Meldungen.abschliessen(`nummer:${s.id}`, "zurueck").catch(() => {});
  }
  // Name und Nummer im Liga-Team aktuell halten. Ein Fehler hier darf das Speichern nicht verhindern.
  await Teams.mitgliedAktualisieren(s.id, profil).catch((e) => console.warn("Liga: Team aktualisieren:", e.message));
  if (neu) Object.assign(spur, { wunsch, grund: F.begruendung(eingaben.nummerGrund) });
  if (neu) await R.teamMelden({ title: "Startnummer: Änderung beantragt", url: "https://darklineperformance.de/liga-admin", color: 0xd3121b, fields: [{ name: "Fahrer", value: grunddaten.iracingName, inline: true }, { name: "Bisher", value: `#${bisher.nummer}`, inline: true }, { name: "Neu", value: `#${wunsch}`, inline: true }, { name: "Begründung", value: spur.grund }] }, { schluessel: `nummer:${s.id}` });
  return profil;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const s = getLigaSession(req);
  if (req.method === "GET") {
    if (!s) return res.status(200).json({ angemeldet: false });
    if ((req.query || {}).nur === "status") return res.status(200).json({ angemeldet: true, leitung: !!s.leitung });
    // Einladungslink: welches Team steckt hinter dem Code? Beigetreten wird erst nach Bestätigung per POST.
    if ((req.query || {}).nur === "einladung") {
      const code = String(req.query.code || "");
      const team = /^[0-9a-f]{16}$/.test(code) ? (await Teams.alle(true)).find((t) => t.einladung === code) : null;
      return res.status(200).json({ angemeldet: true, team: team ? Teams.kurzliste([team])[0] : null });
    }
    // Sichtung: nur die eigenen Werte, erst beim Öffnen der Ansicht, weil dafür Garage 61 gelesen wird.
    if ((req.query || {}).nur === "sichtung") {
      const [alle, kat] = await Promise.all([eintraege(false), D.katalog(false)]);
      return res.status(200).json({ angemeldet: true, sichtung: await Sichtung.fahrerStand(sichtungSerien(kat, alle, s.id), alle, s.id) });
    }
    // Mit Discord-Abgleich wird frisch gelesen: Eine veraltete Liste würde einem gerade gemeldeten Fahrer die Rolle wieder nehmen.
    const [gespeichert, gelesen, katalog] = await Promise.all([profilLesen(s.id), eintraege(Dc.aktiv()), D.katalog(false)]);
    // Profilbild (öffentliches Profil) und Discord-Stand (privates Profil) schreiben in verschiedene Einträge und dürfen gleichzeitig laufen.
    const [, abgeglichen] = await Promise.all([
      P.bildNachziehen(s, gespeichert).catch((e) => console.warn("Liga: Profilbild:", e.message)),
      Dc.abgleichen(s.id, gespeichert, gelesen, katalog.serien),
    ]);
    return await antwort(res, s, abgeglichen, gelesen, katalog, false);
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Nicht erlaubt" });
  if (!gleicheHerkunft(req)) return res.status(403).json({ error: "Anfrage abgelehnt." });
  const body = req.body && typeof req.body === "object" ? req.body : {};
  if (body.aktion === "logout") {
    clearLigaSession(res);
    return res.status(200).json({ angemeldet: false });
  }
  if (!s) return res.status(401).json({ error: "Bitte melde dich erneut an." });

  if (SPERR_AKTIONEN.has(body.aktion)) {
    const sperre = await Sperren.lesen(s.id);
    if (sperre) throw new Hinweis(Sperren.hinweisText(sperre));
  }
  const [profilVorher, alleVorher, kat] = await Promise.all([profilLesen(s.id), eintraege(true), D.katalog(false)]);
  let profil = profilVorher;
  let alle = alleVorher;
  const extra = {};
  // Für das Fahrer-Protokoll: Stand vor der Aktion und was sie zurückgibt
  const vorher = { profil: profilVorher, alle: alleVorher };
  let ergebnisAktion;
  // Beitritt zum Garage-61-Team: Der Fahrer hat bestätigt, dass er die Anfrage dort abgeschickt hat. Erst dann bekommt die Rennleitung eine Meldung.
  // Ohne Bestätigung (ältere, noch offene Seiten melden schon den Klick) passiert nichts. Mit Season (aus der Sichtung) steht sie in der Meldung.
  if (body.aktion === "g61-team") {
    if (!profil || body.bestaetigt !== true) return res.status(200).json({ ok: false });
    const imTeam = (await Sichtung.imTeam(profil.iracingName)) === true;
    if (!imTeam && !Sichtung.g61Gemeldet(profil)) {
      let neu = false;
      await D.jsonAendern(A.profilPfad(s.id), (aktuell) => {
        neu = false;
        if (!aktuell || Sichtung.g61Gemeldet(aktuell)) return undefined;
        neu = true;
        return { ...aktuell, g61Anfrage: new Date().toISOString() };
      });
      const serie = sichtungSerien(kat, alle, s.id).find((x) => x.id === body.serie);
      const karte = serie ? Sichtung.teamAnfrageKarte(serie, profil.iracingName) : Sichtung.teamBeitrittKarte(profil.iracingName, profil.nummer);
      if (neu) await R.teamMelden(karte, { schluessel: `g61:${s.id}`, extra: g61Extra(profil.iracingName) }).catch(() => {});
      if (neu) await Verlauf.merken(s, body, vorher, { profil, alle, kat, ergebnis: true });
    }
    return res.status(200).json({ ok: true, imTeam });
  }
  if (body.aktion === "profil") {
    ergebnisAktion = {};
    profil = await profilSpeichern(s, profil, body.profil, ergebnisAktion);
  } else if (body.aktion === "nummer-gelesen") {
    if (profil && profil.nummerEntscheid) {
      profil = await D.jsonAendern(A.profilPfad(s.id), (aktuell) => {
        if (!aktuell) return undefined;
        const { nummerEntscheid, ...rest } = aktuell;
        return rest;
      }) || profil;
    }
  } else if (body.aktion === "uebersicht") {
    // Antwort auf die einmalige Frage zur Fahrerübersicht. Öffentliches und privates Profil bekommen dieselbe Entscheidung.
    if (!profil) throw new Hinweis("Bitte fülle zuerst dein Fahrerprofil aus.");
    const ja = body.ja === true;
    const extras = { nummer: profil.nummer, land: profil.land || "", team: profil.team || "", kanal: profil.kanal || "", zeigeBild: profil.zeigeBild !== false, uebersicht: ja };
    await P.speichern(s, { ...profil, uebersicht: ja }, extras);
    profil = (await D.jsonAendern(A.profilPfad(s.id), (aktuell) => (aktuell ? { ...aktuell, uebersicht: ja } : undefined))) || profil;
  } else if (body.aktion === "anmelden" || body.aktion === "abmelden") {
    // Auch Community-Rennen: Sie kommen für diese Aktion zum Katalog dazu.
    const communityListe = await Community.alle(true).catch(() => []);
    vorher.community = communityListe;
    const katMit = mitCommunity(kat, communityListe);
    alle = body.aktion === "anmelden" ? await anmelden(s, profil, body, alle, katMit, communityListe) : await abmelden(s, body, alle, katMit);
  } else if (body.aktion === "briefing-bestaetigen") {
    // Frisch gelesen, damit niemand eine Fassung bestätigt, die gerade ersetzt wurde
    const katFrisch = await D.katalog(true);
    const r = A.baueRennen(katFrisch.rennen, alle, optionen(s, katFrisch)).find((x) => x.id === body.rennen);
    ergebnisAktion = await Briefing.bestaetigen(s.id, r, body.fassung);
    await Briefing.listeAktualisieren(r.id).catch((e) => console.warn("Briefing-Liste:", e.message));
  } else if (body.aktion === "gast-anfragen") {
    ergebnisAktion = await gastAnfragen(s, profil, body, alle, kat);
  } else if (body.aktion === "gast-anfrage-zurueck") {
    if (kat.rennen.some((r) => r.id === body.rennen)) {
      ergebnisAktion = !!(await Gaeste.anfrageLesen(s.id, body.rennen).catch(() => null));
      await Gaeste.anfrageLoeschen(s.id, body.rennen);
      await Meldungen.abschliessen(`gast:${body.rennen}:${s.id}`, "zurueck").catch(() => {});
    }
  } else if (body.aktion === "serie-anmelden") {
    alle = await serieAnmelden(s, profil, body, alle, kat);
  } else if (body.aktion === "serie-abmelden") {
    alle = await serieAbmelden(s, body, alle, kat);
  } else if (body.aktion === "serie-anfragen") {
    ergebnisAktion = await serieAnfragen(s, profil, body, alle, kat);
  } else if (body.aktion === "serie-anfrage-zurueck") {
    if (kat.serien.some((x) => x.id === body.serie)) {
      ergebnisAktion = !!(await Anfragen.lesen(body.serie, s.id).catch(() => null));
      await Anfragen.loeschen(body.serie, s.id);
      await Meldungen.abschliessen(`beitritt:${body.serie}:${s.id}`, "zurueck").catch(() => {});
    }
  } else if (body.aktion === "fahrzeug-wechseln") {
    const serie = kat.serien.find((x) => x.id === body.serie);
    if (!serie || serie.status === "beendet") throw new Hinweis("Diese Season gibt es nicht oder sie ist beendet.");
    const { art, eintrag } = await F.wechseln(serie, s.id, String(body.modell || ""), body.grund);
    ergebnisAktion = { art, eintrag };
    if (art === "antrag") await R.teamMelden({ title: "Fahrzeugwechsel beantragt", url: "https://darklineperformance.de/liga-admin", color: 0xd3121b, fields: [{ name: "Fahrer", value: (profil && profil.iracingName) || s.name, inline: true }, { name: "Season", value: serie.name, inline: true }, { name: "Von → Nach", value: `${eintrag.modell} → ${eintrag.antrag.nach}` }, { name: "Begründung", value: eintrag.antrag.grund }] }, { schluessel: `fahrzeug:${serie.id}:${s.id}` }).catch(() => {});
    extra.fahrzeugWechsel = art;
  } else if (body.aktion === "sichtung-abgeben") {
    const serie = sichtungSerien(kat, alle, s.id).find((x) => x.id === body.serie);
    if (!serie) throw new Hinweis("Du bist für keine Season mit dieser Sichtung angemeldet.");
    await Sichtung.abgebenAusGarage(serie, alle, s.id, String(body.strecke || ""));
    extra.sichtungAbgegeben = true;
  } else if (body.aktion === "report-melden") {
    vorher.community = await Community.alle(true).catch(() => []);
    await reportMelden(s, profil, body, alle, katFuerReports(kat, vorher.community));
  } else if (body.aktion === "report-einspruch") {
    await reportEinspruch(s, profil, body, kat);
  } else if (COMMUNITY_AKTIONEN.has(body.aktion)) {
    // Meldung an die Rennleitung und Direktnachrichten dürfen scheitern, gespeichert ist dann trotzdem.
    const teams = await Teams.alle(false).catch(() => []);
    vorher.community = await Community.alle(false).catch(() => []);
    const ergebnis = await Community.aktion(body.aktion, s.id, profil, body, { kat, eintraege: alle, team: Teams.teamVon(teams, s.id), teamVon: (id) => Teams.teamVon(teams, id) });
    ergebnisAktion = ergebnis;
    if (ergebnis && ergebnis.eintrag) alle = merke([...alle, jetztEintrag(ergebnis.eintrag)]);
    if (ergebnis && ergebnis.karte) await R.teamMelden(ergebnis.karte, { schluessel: ergebnis.schluessel || "" }).catch(() => {});
    // Zurückgezogen oder abgesagt: die offene Anfrage im Discord grau markieren
    const zurueck = { "community-zurueck": "community", "community-absagen": "community", "community-aenderung-zurueck": "community-aenderung" }[body.aktion];
    if (zurueck) await Meldungen.abschliessen(`${zurueck}:${String(body.id || "")}`, "zurueck").catch(() => {});
    for (const n of (ergebnis && ergebnis.nachrichten) || []) await Dc.nachricht(n.an, n.text).catch(() => {});
    // Gesponserte Rennen stehen als Discord-Event im Server: Absage, Banner und Beschreibung dort gleich nachziehen.
    if (COMMUNITY_DISCORD.has(body.aktion) && ((await Community.alle(false).catch(() => [])).find((a) => a.id === String(body.id || "")) || {}).entscheid?.sponsored) {
      await require("./discord-events").abgleichen({ erzwingen: true }).catch((e) => console.warn("Discord-Events:", e.message));
    }
  } else if (TEAM_AKTIONEN.has(body.aktion)) {
    // Die Direktnachricht an Teamchef oder Fahrer darf scheitern, die Aktion gilt trotzdem.
    vorher.teams = await Teams.alle(true).catch(() => []);
    const nachricht = await Teams.aktion(body.aktion, s.id, profil, body);
    if (nachricht) await Dc.nachricht(nachricht.an, nachricht.text).catch(() => {});
  } else {
    return res.status(400).json({ error: "Unbekannte Aktion." });
  }
  await Verlauf.merken(s, body, vorher, { profil, alle, kat, ergebnis: ergebnisAktion });
  profil = await Dc.abgleichen(s.id, profil, alle, kat.serien);
  return await antwort(res, s, profil, alle, kat, true, extra);
};
