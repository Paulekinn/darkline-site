// Briefing bestätigen: Jeder Starter muss das Briefing vor dem Rennen im Fahrerbereich lesen und bestätigen.
//   liga-briefing/ja/<rennen>/<discordId>               { zeit }                   bestätigt
//   liga-briefing/post/<rennen>@<start>/<stufe>/<discordId>  { zeit, stand, versuche }  Erinnerung 24 oder 2 Stunden vorher
//   liga-briefing/post/<rennen>@<start>/hand/<discordId>    { zeit, stand }       von der Rennleitung von Hand erinnert
//   liga-briefing/post/<rennen>@<start>/leitung         { zeit }                   Liste an die Rennleitung ist raus
//   liga-briefing/post/<rennen>@<start>/vorlaeufig      { zeit }                   Warnung „noch vorläufig“ ist raus
//   liga-briefing/lauf                                  Zeitpunkt des letzten Laufs, fürs Cockpit
// Alle Fristen zählen bis zum Serverstart (eingetragene Startzeit), wie beim Anmeldeschluss. Vom Rennen ausschließen kann nur die Rennleitung,
// hier wird niemand automatisch abgemeldet. Community-Rennen haben kein verpflichtendes Briefing.
const { blobGet, blobGetMitStand, blobPut, blobPutWenn, blobDelete, blobList, blobInhalte } = require("./blob");
const A = require("./liga-anmeldung");
const D = require("./liga-daten");
const { Hinweis } = D;

const WURZEL = "liga-briefing/";
const JA = `${WURZEL}ja/`;
const POST = `${WURZEL}post/`;
const LAUF = `${WURZEL}lauf`;
const LINK = "https://darklineperformance.de";
const STUNDE = 3600e3;
const TAGE = 90;
// So lange gilt ein angefangener oder fehlgeschlagener Versand als belegt, danach versucht es der nächste Lauf noch einmal.
const WARTEN = 4 * 60e3;
const VERSUCHE = 4;
const BUDGET = 40e3;
// Von Hand: frühestens nach dieser Zeit bekommt derselbe Fahrer die nächste Erinnerung, auch bei doppeltem Klick oder zwei Leuten im Cockpit.
const PAUSE = 30 * 60e3;

const jaPfad = (rennen, id) => `${JA}${rennen}/${id}`;
// Der Start gehört zum Pfad: Wird ein Rennen verschoben, gehen alle Nachrichten zum neuen Termin noch einmal raus.
const termin = (r) => `${r.id}@${new Date(r.start).getTime()}`;
const postPfad = (r, stufe, id) => `${POST}${termin(r)}/${stufe}/${id}`;
const leitungPfad = (r) => `${POST}${termin(r)}/leitung`;
const meldung = (r) => `briefing:${termin(r)}`;
const vorlaeufigPfad = (r) => `${POST}${termin(r)}/vorlaeufig`;
const vorlaeufigMeldung = (r) => `briefing-vorlaeufig:${termin(r)}`;
// So lange vor dem Start warnt der Bot die Rennleitung, wenn das Briefing noch vorläufig ist
const WARNEN = 48;
const json = (t) => { try { return JSON.parse(t); } catch (e) { return null; } };
const uhr = (t) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }).format(new Date(t));
const tag = (t) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
const datum = (t) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", weekday: "short", day: "2-digit", month: "2-digit" }).format(new Date(t));
const wann = (t, jetzt) => `${tag(t) === tag(jetzt) ? "heute" : tag(t) === tag(jetzt + 24 * STUNDE) ? "morgen" : `am ${datum(t)}`} um ${uhr(t)} Uhr`;

/* ---------- Regeln (ohne Speicher) ---------- */

// Vorläufig: Die Fahrer sehen den Text schon, bestätigen und erinnert werden erst mit der endgültigen Fassung.
const vorlaeufig = (r) => !!r.briefingVorlaeufig && !!String(r.briefing || "").trim();
const pflicht = (r) => !!String(r.briefing || "").trim() && !r.briefingVorlaeufig && r.status !== "abgesagt" && r.serieTyp !== "community";

// Wird das Briefing mehr als 24 Stunden vor dem Start geändert, zählt eine ältere Bestätigung nicht mehr: Die Erinnerungen kommen ja noch.
// Spätere Änderungen machen niemanden ungültig, sonst flöge wegen eines Tippfehlers kurz vor dem Start das halbe Feld raus.
// endgueltig: Seitdem ist das Briefing nicht mehr vorläufig. Was davor bestätigt wurde, zählt nie, auch nicht kurz vor dem Start.
function gueltig(zeit, geaendert, start, endgueltig) {
  if (!zeit || (endgueltig && new Date(zeit) < new Date(endgueltig))) return false;
  const z = new Date(zeit).getTime(), g = geaendert ? new Date(geaendert).getTime() : 0;
  return z >= g || g >= new Date(start).getTime() - 24 * STUNDE;
}

// Welche Erinnerung ist dran? "24", "2" oder null. Wer die erste verpasst hat, bekommt nur noch die zweite.
function stufe(start, jetzt) {
  const rest = new Date(start).getTime() - jetzt;
  return rest <= 0 || rest > 24 * STUNDE ? null : rest > 2 * STUNDE ? "24" : "2";
}

// Angaben für den Fahrerbereich, nur für eigene Rennen
function fuerFahrer(r, zeit) {
  if (!r.ich || !pflicht(r)) return { briefingPflicht: false };
  const ok = gueltig(zeit, r.briefingGeaendert, r.start, r.briefingEndgueltig);
  return {
    briefingPflicht: true, briefingBestaetigt: ok ? zeit : "", briefingFrist: new Date(new Date(r.start).getTime() - STUNDE).toISOString(),
    // Seit der Bestätigung geändert: sagt dem Fahrer, dass er noch einmal hineinschauen soll
    briefingNeu: !!zeit && !!r.briefingGeaendert && new Date(zeit) < new Date(r.briefingGeaendert),
  };
}

/* ---------- Bestätigen ---------- */

// Eigene Bestätigungen: Map Rennen → Zeitpunkt
async function eigene(discordId) {
  return new Map((await blobInhalte(JA)).map(([p, t]) => [p.slice(JA.length).split("/"), json(t)]).filter(([[, id], e]) => id === String(discordId) && e).map(([[rennen], e]) => [rennen, e.zeit]));
}

// r: Rennen aus baueRennen. fassung: Stand des Briefings, den der Fahrer vor sich hatte.
async function bestaetigen(discordId, r, fassung, jetzt = Date.now()) {
  if (!r || !r.ich) throw new Hinweis("Du bist für dieses Rennen nicht gemeldet.");
  if (vorlaeufig(r)) throw new Hinweis("Das Briefing ist noch vorläufig. Bestätigen kannst du es, sobald die endgültige Fassung da ist.");
  if (!pflicht(r)) throw new Hinweis("Für dieses Rennen gibt es noch kein Briefing zum Bestätigen.");
  if (jetzt >= new Date(r.start).getTime()) throw new Hinweis("Das Rennen hat schon begonnen, das Briefing lässt sich nicht mehr bestätigen.");
  if (String(fassung || "") !== String(r.briefingGeaendert || "")) throw new Hinweis("Das Briefing wurde gerade geändert. Bitte lade die Seite neu und lies die neue Fassung.");
  const alt = json(await blobGet(jaPfad(r.id, discordId)));
  // Doppelter Klick: Der erste Zeitpunkt bleibt stehen.
  if (alt && new Date(alt.zeit) >= new Date(r.briefingGeaendert || 0)) return false;
  await blobPut(jaPfad(r.id, discordId), JSON.stringify({ zeit: new Date(jetzt).toISOString() }), "application/json");
  return true;
}

/* ---------- Stand je Rennen ---------- */

// Alle Rennen mit Startern, die in den nächsten „voraus“ Stunden starten (oder vor höchstens „zurueck“ Stunden gestartet sind)
async function rennenImFenster(kat, jetzt, voraus, zurueck = 0) {
  const serien = Object.fromEntries(kat.serien.map((s) => [s.id, s]));
  const passend = kat.rennen.filter((r) => {
    const start = A.berlinNachUtc(r.datum, r.startzeit), s = serien[r.serie];
    return start !== null && start - jetzt <= voraus * STUNDE && jetzt - start < zurueck * STUNDE + 1 && r.status !== "abgesagt" && s && s.status !== "beendet" && s.status !== "geplant";
  });
  if (!passend.length) return [];
  const alle = (await blobList(A.PREFIX)).map(A.leseEintrag).filter(Boolean);
  return A.baueRennen(passend, alle, { jetzt, schlussMinuten: 60, discordId: "", serien, mitIds: true, auchVergangene: true });
}

// Starter mit Bestätigung und Erinnerungen
async function standJe(r) {
  const [ja, post] = await Promise.all([blobInhalte(`${JA}${r.id}/`), blobInhalte(`${POST}${termin(r)}/`)]);
  const zeiten = new Map(ja.map(([p, t]) => [p.split("/").pop(), (json(t) || {}).zeit]));
  const gesendet = new Map(post.map(([p, t]) => [p.slice(`${POST}${termin(r)}/`.length), json(t) || {}]));
  return r.starter.map((f) => {
    const zeit = zeiten.get(f.discordId) || "", ok = gueltig(zeit, r.briefingGeaendert, r.start, r.briefingEndgueltig);
    return { name: f.name, discordId: f.discordId, klasse: f.fahrzeugklasse || "", zeit: ok ? zeit : "", veraltet: !!zeit && !ok, post: { 24: gesendet.get(`24/${f.discordId}`) || null, 2: gesendet.get(`2/${f.discordId}`) || null, hand: gesendet.get(`hand/${f.discordId}`) || null } };
  });
}

const spaet = (f, r) => !!f.zeit && new Date(f.zeit).getTime() > new Date(r.start).getTime() - STUNDE;
// Kam die letzte Erinnerung an? "zu" heißt: Der Fahrer lässt keine Direktnachrichten vom Server zu.
const letztePost = (f) => Object.entries(f.post).filter(([, p]) => p).sort(([, a], [, b]) => new Date(b.zeit) - new Date(a.zeit))[0] || null;
function postText(f) {
  const [art, letzte] = letztePost(f) || [];
  if (!letzte) return "nicht erinnert";
  return letzte.stand === "ok" ? (art === "hand" ? `von Hand erinnert, ${datum(letzte.zeit)} ${uhr(letzte.zeit)} Uhr` : `erinnert um ${uhr(letzte.zeit)} Uhr`) : letzte.stand === "zu" ? "Direktnachricht nicht zustellbar" : "Erinnerung fehlgeschlagen";
}

/* ---------- Texte ---------- */

const direktlink = (id) => `${LINK}/fahrerbereich?briefing=${encodeURIComponent(id)}`;
// veraltet: Der Fahrer hatte schon bestätigt, danach wurde das Briefing geändert
function erinnerungText(r, art, jetzt, veraltet = false) {
  const grund = veraltet ? "das Briefing wurde nach deiner Bestätigung geändert. Deine alte Bestätigung gilt nicht mehr" : "du hast das Briefing noch nicht bestätigt";
  const nochmal = veraltet ? "Bitte lies die neue Fassung und bestätige sie" : "Bitte hol das";
  const ende = veraltet ? "" : " nach";
  const name = [r.serieName, r.titel].filter(Boolean).join(": ");
  const frist = new Date(r.start).getTime() - STUNDE;
  const weg = `👉 ${direktlink(r.id)}\nDer Link öffnet das Briefing direkt. Darunter ist der Knopf **„Gelesen und bestätigt“**.`;
  // Von der Rennleitung ausgelöst, auch Tage vorher möglich
  if (art === "hand") return `📣 **Erinnerung der Rennleitung: ${veraltet ? "Briefing geändert, bitte neu bestätigen" : "Bitte Briefing bestätigen"} · ${name}**\nDein Rennen startet ${wann(r.start, jetzt)} (Serverstart), und ${grund}. ${nochmal} ${jetzt < frist ? `spätestens bis **${uhr(frist)} Uhr**${tag(frist) === tag(jetzt) ? "" : " am Renntag"}` : "**sofort**"}${ende}. **Ohne Bestätigung wirst du vom Rennen ausgeschlossen.**\n\n${weg}`;
  if (art === "24") return `📋 **${veraltet ? "Briefing geändert, bitte neu bestätigen" : "Bitte Briefing bestätigen"} · ${name}**\nDein Rennen startet ${wann(r.start, jetzt)} (Serverstart). ${veraltet ? "Das Briefing wurde nach deiner Bestätigung geändert, deine alte Bestätigung gilt nicht mehr. Bitte lies die neue Fassung und bestätige sie" : "Lies vorher das Briefing und bestätige es"} im Fahrerbereich, spätestens bis ${uhr(frist)} Uhr am Renntag.\n\n${weg}`;
  return `⚠️ **Letzte Erinnerung: ${veraltet ? "Briefing geändert, bitte neu bestätigen" : "Briefing nicht bestätigt"} · ${name}**\nDein Rennen startet ${wann(r.start, jetzt)} (Serverstart), und ${grund}. ${nochmal} ${jetzt < frist ? `bis **${uhr(frist)} Uhr**` : "**sofort**"}${ende}. **Ohne Bestätigung wirst du vom Rennen ausgeschlossen.**\n\n${weg}`;
}

const zeilen = (liste, max) => `${liste.slice(0, max).join("\n")}${liste.length > max ? `\n… und ${liste.length - max} weitere, siehe Cockpit` : ""}`;
function leitungKarte(r, stand, jetzt) {
  const offen = stand.filter((f) => !f.zeit), nach = stand.filter((f) => spaet(f, r));
  return {
    title: (offen.length ? `Briefing nicht bestätigt: ${offen.length} von ${stand.length} Startern` : `Briefing: alle ${stand.length} Starter haben bestätigt`).slice(0, 256),
    url: `${LINK}/liga-admin`, color: offen.length ? 0xd3121b : 0x1fa64a,
    description: `**${[r.serieName, r.titel].filter(Boolean).join(": ")}** · Serverstart ${datum(r.start)} um ${uhr(r.start)} Uhr${offen.length ? `\n\n${zeilen(offen.map((f) => `• <@${f.discordId}> ${f.name}${f.klasse ? ` (${f.klasse})` : ""} · ${postText(f)}`), 30)}` : ""}`,
    ...(nach.length ? { fields: [{ name: "Nachträglich bestätigt", value: zeilen(nach.map((f) => `${f.name}, ${uhr(f.zeit)} Uhr`), 15).slice(0, 1024), inline: false }] } : {}),
    footer: { text: `Stand ${uhr(jetzt)} Uhr.${offen.length ? " Bestätigt jemand nach, ändert sich diese Liste. Ausschließen müsst ihr selbst." : ""}` },
  };
}

/* ---------- Lauf: Erinnerungen und Liste ---------- */

// Reserviert einen Versand, bevor er losgeht: Zwei gleichzeitige Läufe schreiben niemandem doppelt.
async function reservieren(pfad, jetzt) {
  const { text, stand } = await blobGetMitStand(pfad);
  const alt = text ? json(text) : null;
  if (alt && (alt.stand === "ok" || alt.stand === "zu" || alt.versuche >= VERSUCHE || jetzt - new Date(alt.zeit).getTime() < WARTEN)) return null;
  const neu = { zeit: new Date(jetzt).toISOString(), stand: "offen", versuche: ((alt && alt.versuche) || 0) + 1 };
  return (await blobPutWenn(pfad, JSON.stringify(neu), "application/json", stand)) ? neu : null;
}

const offenePost = (f, art, jetzt) => { const p = f.post[art]; return !p || (p.stand !== "ok" && p.stand !== "zu" && p.versuche < VERSUCHE && jetzt - new Date(p.zeit).getTime() >= WARTEN); };

async function erinnern(r, stand, jetzt, bis) {
  const art = stufe(r.start, jetzt);
  if (!art) return 0;
  const Dc = require("./liga-discord");
  if (!Dc.aktiv()) return 0;
  const offen = stand.filter((f) => !f.zeit && offenePost(f, art, jetzt));
  let gesendet = 0;
  for (let i = 0; i < offen.length && Date.now() < bis; i += 3) {
    await Promise.all(offen.slice(i, i + 3).map(async (f) => {
      const pfad = postPfad(r, art, f.discordId);
      const platz = await reservieren(pfad, jetzt);
      if (!platz) return;
      const code = await Dc.nachrichtCode(f.discordId, erinnerungText(r, art, jetzt, f.veraltet));
      // 403: Der Fahrer lässt keine Direktnachrichten zu. Alles andere versucht der nächste Lauf noch einmal.
      const ergebnis = code === 200 ? "ok" : code === 403 ? "zu" : "fehler";
      if (ergebnis === "ok") gesendet++;
      const p = { ...platz, stand: ergebnis };
      f.post[art] = p;
      await blobPut(pfad, JSON.stringify(p), "application/json");
    }));
  }
  return gesendet;
}

const COCKPIT = `${LINK}/liga-admin#briefing`;
const fertig = (jetzt) => ({ status: "erledigt", ergebnisText: "", ergebnis: "briefing", erledigt: new Date(jetzt).toISOString() });
// Eine Stunde vor dem Start: Wer fehlt noch? Einmal je Rennen an Rennleitung und Stewards.
async function leitungMelden(r, stand, jetzt) {
  const start = new Date(r.start).getTime();
  if (!stand.length || jetzt < start - STUNDE || jetzt >= start) return false;
  if (!(await blobPutWenn(leitungPfad(r), JSON.stringify({ zeit: new Date(jetzt).toISOString() }), "application/json", null))) return false;
  const M = require("./liga-meldungen");
  const karte = leitungKarte(r, stand, jetzt);
  // Haben alle bestätigt, steht die Liste gleich als erledigt da und pingt niemanden
  const alle = stand.every((f) => f.zeit);
  const geklappt = await M.melden(meldung(r), karte, alle ? [] : M.leitungsRollen(), { typ: "briefing", bereich: "briefing", link: COCKPIT, ...(alle ? fertig(jetzt) : {}) });
  if (!geklappt) await blobDelete([leitungPfad(r)]).catch(() => {});
  return geklappt;
}

// Noch vorläufig, obwohl das Rennen bald startet: einmal an die Rennleitung. Stewards können es nicht ändern und werden nicht erwähnt.
function vorlaeufigKarte(r, jetzt) {
  const start = new Date(r.start).getTime(), frist = start - 24 * STUNDE;
  return {
    title: "Briefing ist noch vorläufig", url: COCKPIT, color: 0xf5c518,
    description: `**${[r.serieName, r.titel].filter(Boolean).join(": ")}** · Serverstart ${datum(start)} um ${uhr(start)} Uhr\n\nSo kann kein Fahrer bestätigen, und es gehen keine Erinnerungen raus. Bitte macht das Briefing im Cockpit ${jetzt < frist ? `bis **${datum(frist)}, ${uhr(frist)} Uhr** endgültig, dann kommen beide Erinnerungen pünktlich` : "**sofort** endgültig, die Erinnerungen haben schon begonnen"}.`,
  };
}
async function vorlaeufigMelden(r, jetzt) {
  if (!(await blobPutWenn(vorlaeufigPfad(r), JSON.stringify({ zeit: new Date(jetzt).toISOString() }), "application/json", null))) return false;
  const M = require("./liga-meldungen");
  const geklappt = await M.melden(vorlaeufigMeldung(r), vorlaeufigKarte(r, jetzt), M.leitungsRollen().slice(0, 1), { typ: "briefing", bereich: "briefing", link: COCKPIT });
  if (!geklappt) await blobDelete([vorlaeufigPfad(r)]).catch(() => {});
  return geklappt;
}
// Inzwischen endgültig: Die Warnung im Discord wird grün. Wird das Briefing noch einmal vorläufig, warnt der Bot neu.
async function vorlaeufigErledigt(r, jetzt) {
  if (!(await blobGet(vorlaeufigPfad(r)))) return;
  await require("./liga-meldungen").setzen(vorlaeufigMeldung(r), { status: "erledigt", ergebnis: "endgueltig", wer: "", erledigt: new Date(jetzt).toISOString() }, (e) => e.status !== "erledigt");
  await blobDelete([vorlaeufigPfad(r)]);
}

// Nach einer späten Bestätigung die Liste im Discord nachziehen, auch wenn sie schon im Archiv liegt. Vor der Meldung gibt es nichts zu tun.
async function listeAktualisieren(rennenId, jetzt = Date.now()) {
  const M = require("./liga-meldungen");
  const r = (await rennenImFenster(await D.katalog(false), jetzt, 2)).find((x) => x.id === rennenId);
  if (!r || !(await blobGet(leitungPfad(r)))) return;
  const stand = await standJe(r);
  await M.setzen(meldung(r), (e) => ({ karte: leitungKarte(r, stand, jetzt), ...(!e.archiviert && stand.every((f) => f.zeit) ? fertig(jetzt) : {}) }), (e) => e.archiviert || e.status !== "erledigt");
}

/* ---------- Von Hand: Erinnern und Testen ---------- */

async function rennenFuerVersand(kat, id, jetzt) {
  const r = (await rennenImFenster({ ...kat, serien: kat.serien.filter((s) => !s.entwurf) }, jetzt, 30 * 24)).find((x) => x.id === String(id));
  if (!r || new Date(r.start).getTime() <= jetzt) throw new Hinweis("Für dieses Rennen lässt sich nichts verschicken. Es hat schon begonnen, ist weiter als 30 Tage weg oder die Season läuft noch nicht.");
  if (vorlaeufig(r)) throw new Hinweis("Das Briefing ist noch vorläufig. Erinnern könnt ihr erst, wenn es endgültig ist.");
  if (!pflicht(r)) throw new Hinweis("Für dieses Rennen steht noch kein Briefing.");
  if (!require("./liga-discord").aktiv()) throw new Hinweis("Der Discord-Bot ist nicht eingerichtet, es wurde nichts verschickt.");
  return r;
}

// Alle Starter ohne Bestätigung noch einmal anschreiben
async function vonHand(kat, id, jetzt = Date.now()) {
  const r = await rennenFuerVersand(kat, id, jetzt);
  const Dc = require("./liga-discord"), bis = Date.now() + BUDGET;
  const offen = (await standJe(r)).filter((f) => !f.zeit);
  const zahl = { gesendet: 0, zu: 0, fehler: 0, gerade: 0 };
  for (let i = 0; i < offen.length; i += 3) {
    if (Date.now() >= bis) { zahl.fehler += offen.length - i; break; }
    await Promise.all(offen.slice(i, i + 3).map(async (f) => {
      const letzte = letztePost(f);
      if (letzte && letzte[1].stand === "ok" && jetzt - new Date(letzte[1].zeit).getTime() < PAUSE) return void zahl.gerade++;
      const pfad = postPfad(r, "hand", f.discordId);
      const { text, stand } = await blobGetMitStand(pfad);
      const alt = text ? json(text) : null;
      const platz = { zeit: new Date(jetzt).toISOString(), stand: "offen" };
      if ((alt && alt.stand === "offen" && jetzt - new Date(alt.zeit).getTime() < WARTEN) || !(await blobPutWenn(pfad, JSON.stringify(platz), "application/json", stand))) return void zahl.gerade++;
      const code = await Dc.nachrichtCode(f.discordId, erinnerungText(r, "hand", jetzt, f.veraltet));
      const ergebnis = code === 200 ? "ok" : code === 403 ? "zu" : "fehler";
      zahl[ergebnis === "ok" ? "gesendet" : ergebnis]++;
      await blobPut(pfad, JSON.stringify({ ...platz, stand: ergebnis }), "application/json");
    }));
  }
  return { offen: offen.length, ...zahl };
}

// Probelauf: beide Erinnerungen als Direktnachricht an den, der klickt, und die Liste ohne Erwähnung in den Kanal der Rennleitung.
// Kein Fahrer bekommt etwas, und es wird nichts gemerkt: Die echten Erinnerungen laufen danach unverändert.
async function test(kat, id, discordId, jetzt = Date.now()) {
  const r = await rennenFuerVersand(kat, id, jetzt);
  const Dc = require("./liga-discord"), M = require("./liga-meldungen");
  const start = new Date(r.start).getTime();
  const codes = [];
  for (const h of ["24", "2"]) codes.push(await Dc.nachrichtCode(discordId, `🧪 **TEST, nur an dich.** So sieht die Erinnerung ${h} Stunden vorher aus:\n\n${erinnerungText(r, h, start - h * STUNDE)}`));
  const stand = await standJe(r);
  const karte = leitungKarte(r, stand, jetzt);
  if (!stand.length) karte.title = "Briefing: noch keine Starter gemeldet";
  const kanal = await M.meldenWeg(`briefing-test:${r.id}:${jetzt}`, { ...karte, title: `🧪 TEST · ${karte.title}`.slice(0, 256), footer: { text: "Nur ein Test. Kein Fahrer wurde angeschrieben. Die echte Liste kommt 1 Stunde vor dem Serverstart." } }, [], { typ: "briefing", bereich: "briefing", link: COCKPIT }).catch(() => "");
  return { dm: codes.every((c) => c === 200) ? "ok" : codes.includes(403) ? "zu" : "fehler", kanal };
}

async function lauf(jetzt = Date.now()) {
  const bis = Date.now() + BUDGET;
  await blobPut(LAUF, new Date(jetzt).toISOString(), "text/plain").catch(() => {});
  const ergebnis = { erinnert: 0, gemeldet: 0 };
  const rennen = await rennenImFenster(await D.katalog(true), jetzt, WARNEN);
  // Ein Fehler bei der Warnung darf die Erinnerungen an die Fahrer nicht aufhalten.
  for (const r of rennen) {
    try {
      if (vorlaeufig(r) && r.serieTyp !== "community") { if (await vorlaeufigMelden(r, jetzt)) ergebnis.gemeldet++; } else await vorlaeufigErledigt(r, jetzt);
    } catch (e) { console.warn("Briefing-Warnung:", e.message); }
    if (!pflicht(r) || new Date(r.start).getTime() - jetzt > 24 * STUNDE) continue;
    const stand = await standJe(r);
    ergebnis.erinnert += await erinnern(r, stand, jetzt, bis);
    if (await leitungMelden(r, stand, jetzt)) ergebnis.gemeldet++;
  }
  return ergebnis;
}
const takt = async (req, res) => res.status(200).json({ ok: true, ...(await lauf()) });

/* ---------- Cockpit ---------- */

// Rennen der nächsten 30 und der letzten 7 Tage mit der Liste, wer noch fehlt
async function fuerCockpit(kat, jetzt = Date.now()) {
  const sichtbar = { ...kat, serien: kat.serien.filter((s) => !s.entwurf) };
  const [rennen, letzter] = await Promise.all([rennenImFenster(sichtbar, jetzt, 30 * 24, 7 * 24), blobGet(LAUF)]);
  const briefings = await Promise.all(rennen.map(async (r) => {
    const stand = pflicht(r) ? await standJe(r) : [];
    return {
      rennen: r.id, titel: r.titel, serie: r.serie, serieName: r.serieName, start: r.start, fehlt: !pflicht(r) && !vorlaeufig(r), vorlaeufig: vorlaeufig(r), gesamt: r.starter.length, bestaetigt: stand.filter((f) => f.zeit).length,
      offen: stand.filter((f) => !f.zeit).map((f) => ({ name: f.name, discordId: f.discordId, klasse: f.klasse, post: letztePost(f) || stufe(r.start, jetzt) || new Date(r.start).getTime() <= jetzt ? postText(f) : "", postStand: (letztePost(f) || [, {}])[1].stand || "" })),
      ja: stand.filter((f) => f.zeit).map((f) => ({ name: f.name, discordId: f.discordId, klasse: f.klasse, zeit: f.zeit })),
      spaet: stand.filter((f) => spaet(f, r)).map((f) => ({ name: f.name, discordId: f.discordId, zeit: f.zeit })),
    };
  }));
  return { briefings, briefingLauf: letzter || "" };
}

/* ---------- Aufräumen ---------- */

async function loeschenWenn(bedingung) {
  const weg = (await blobList(WURZEL)).filter((z) => z.pathname !== LAUF && bedingung(z)).map((z) => z.pathname);
  if (weg.length) await blobDelete(weg);
  return weg.length;
}
const aufraeumen = (jetzt = Date.now()) => loeschenWenn((z) => new Date(z.uploadedAt).getTime() < jetzt - TAGE * 24 * STUNDE);
const fahrerLoeschen = (discordId) => loeschenWenn((z) => z.pathname.endsWith(`/${discordId}`));
const rennenLoeschen = (rennenId) => loeschenWenn((z) => z.pathname.startsWith(`${JA}${rennenId}/`) || z.pathname.startsWith(`${POST}${rennenId}@`));

module.exports = { pflicht, gueltig, stufe, fuerFahrer, eigene, bestaetigen, erinnerungText, leitungKarte, vonHand, test, lauf, takt, listeAktualisieren, fuerCockpit, aufraeumen, fahrerLoeschen, rennenLoeschen, jaPfad, postPfad, WURZEL };
