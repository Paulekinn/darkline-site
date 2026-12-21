// Öffentliche Fahrerprofile. Die freiwilligen Angaben stehen im Dateinamen, damit eine einzige Abfrage alle Profile liefert:
//   liga/fahrerprofile/<kennung>~<angaben base64url>
// Die Kennung ist anonym, Discord-ID und iRacing-ID stehen hier nicht. "o" ist nur ein Prüfwert, wem der Eintrag gehört, und wird nie ausgeliefert.
const crypto = require("crypto");
const { blobPut, blobGet, blobDelete, blobList, blobInhalte } = require("./blob");
const D = require("./liga-daten");
const { fahrerKennung } = require("./session");
const { Hinweis } = D;
const { eventErfolge } = require("./liga-events");
const Nummern = require("./liga-nummern");

const PREFIX = "liga/fahrerprofile/";
const PID = /^[0-9a-f]{16}$/;

const profilPfad = (pid, daten) => `${PREFIX}${pid}~${Buffer.from(JSON.stringify(daten), "utf8").toString("base64url")}`;

function leseProfil(blob) {
  const m = new RegExp(`^${PREFIX}([0-9a-f]{16})~([A-Za-z0-9_-]+)$`).exec(blob.pathname || "");
  if (!m) return null;
  try {
    return { pfad: blob.pathname, pid: m[1], ...JSON.parse(Buffer.from(m[2], "base64url").toString("utf8")) };
  } catch (e) {
    return null;
  }
}

// Was öffentlich sichtbar ist. Der Name steht nur bei Fahrern drin, die der Fahrerübersicht zugestimmt haben ("v").
const oeffentlich = (p) => (p ? { nummer: p.n || null, land: p.l || "", team: p.t || "", kanal: p.k || "", bild: p.b || "", ...(p.v === 1 && p.m ? { uebersicht: true, name: p.m } : {}) } : null);

// Zusatz für die Starterliste: Startnummer und Land wie im öffentlichen Starterfeld der Season, der Profil-Link nur nach Zustimmung zur Fahrerübersicht
const starterAngaben = (p) => {
  const o = oeffentlich(p) || {};
  return { ...(o.uebersicht ? { pid: p.pid } : {}), ...(o.nummer ? { nummer: o.nummer } : {}), ...(o.land ? { land: o.land } : {}) };
};

const avatarUrl = (id, hash) => (/^\d{5,25}$/.test(String(id)) && /^(a_)?[0-9a-f]{32}$/.test(String(hash)) ? `https://cdn.discordapp.com/avatars/${id}/${hash}.webp?size=256` : null);

let cache = { bis: 0, wert: null };
async function alleProfile(frisch) {
  if (!frisch && cache.wert && cache.bis > Date.now()) return cache.wert;
  const wert = (await blobList(PREFIX)).map(leseProfil).filter(Boolean);
  cache = { bis: Date.now() + 30000, wert };
  return wert;
}

async function oeffentlicheProfile() {
  try {
    return Object.fromEntries((await alleProfile(false)).map((p) => [p.pid, oeffentlich(p)]));
  } catch (e) {
    return {}; // Ohne Zusatzangaben bleibt die Seite trotzdem nutzbar.
  }
}

// Holt das Discord-Bild auf den eigenen Speicher, damit Besucher keine Verbindung zu Discord aufbauen.
async function avatarSichern(pid, s) {
  const url = avatarUrl(s.id, s.avatar);
  if (!url) return false;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return false;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 3 * 1024 * 1024 || !D.bildTyp(buf)) return false;
    await D.bildSpeichern(`fahrer-${pid}`, buf);
    return true;
  } catch (e) {
    console.warn("Liga: Discord-Bild konnte nicht übernommen werden:", e.message);
    return false;
  }
}

const besitzerVon = (s) => crypto.createHash("sha256").update(`liga-besitzer:${s.id}:${process.env.SESSION_SECRET}`).digest("hex").slice(0, 16);
const bildVeraltet = (p, besitzer, version) => !!p && p.o === besitzer && !!version && p.b !== version;

// Ein fehlgeschlagener Abruf wird pro Funktionsinstanz nur einmal versucht, damit der Fahrerbereich nicht jedes Mal wartet.
const bildVersuche = new Set();

// Beim Öffnen des Fahrerbereichs: nach dem Login steht das aktuelle Discord-Bild bereit, das Profil muss dafür nicht neu gespeichert werden.
async function bildNachziehen(s, profil) {
  if (!profil || profil.zeigeBild !== true || !s.avatar) return;
  const pid = fahrerKennung(profil.custId);
  const version = String(s.avatar).slice(-8);
  const p = (await alleProfile(false)).find((x) => x.pid === pid);
  if (!bildVeraltet(p, besitzerVon(s), version) || bildVersuche.has(`${pid}:${version}`)) return;
  bildVersuche.add(`${pid}:${version}`);
  if (!await avatarSichern(pid, s)) return;
  const { pfad, pid: kennung, ...daten } = p;
  await blobPut(profilPfad(pid, { ...daten, b: version }), "1", "text/plain");
  await blobDelete([pfad]);
  cache = { bis: 0, wert: null };
}

function pruefeKonflikte(alle, pid, besitzer, nummer) {
  if (alle.some((p) => p.pid === pid && p.o !== besitzer)) throw new Hinweis("Diese iRacing-ID gehört bereits zu einem anderen Profil. Bitte wende dich an die Rennleitung.");
  if (nummer && alle.some((p) => p.n === nummer && p.o !== besitzer)) throw new Hinweis(`Die Startnummer ${nummer} ist schon vergeben. Bitte wähle eine andere.`);
}

/* ---------- Anträge auf eine andere Startnummer: Der Fahrer stellt sie, die Rennleitung bestätigt oder lehnt ab ---------- */
const WUNSCH_PREFIX = "liga/nummernwuensche/";
const wunschPfad = (discordId) => `${WUNSCH_PREFIX}${discordId}`;

async function wunschLesen(discordId) {
  const t = await blobGet(wunschPfad(discordId));
  return t ? JSON.parse(t) : null;
}
const wuenscheLesen = async () => (await blobInhalte(WUNSCH_PREFIX)).map(([, t]) => JSON.parse(t)).sort((a, b) => String(a.seit).localeCompare(String(b.seit)));
const wunschLoeschen = (discordId) => blobDelete([wunschPfad(discordId)]);

// Eine beantragte Nummer ist für alle anderen reserviert.
const istBeantragt = (wuensche, nummer, discordId) => wuensche.some((w) => w.nach === nummer && w.discordId !== discordId);

// Die Entscheidung der Rennleitung, wie sie der Fahrer im Fahrerbereich und per Direktnachricht liest.
function nummerEntscheid(art, nummer, bisher, grund) {
  const text = art === "abgelehnt"
    ? `Die Rennleitung hat deine Änderung der Startnummer auf #${nummer} abgelehnt. Du fährst weiter mit #${bisher}.${grund ? ` Grund: ${grund}` : ""}`
    : `Die Rennleitung hat deine Startnummer auf #${nummer} geändert.`;
  return { art, text, zeit: new Date().toISOString() };
}

// Gibt true zurück, wenn der Antrag neu ist. Wer denselben Antrag noch einmal speichert, löst keine weitere Meldung aus.
async function wunschSetzen(s, name, von, nach, text) {
  const [alle, wuensche] = await Promise.all([alleProfile(true), wuenscheLesen()]);
  if (alle.some((p) => p.n === nach && p.o !== besitzerVon(s)) || istBeantragt(wuensche, nach, s.id)) throw new Hinweis(`Die Startnummer ${nach} ist schon vergeben. Bitte wähle eine andere.`);
  if (wuensche.some((w) => w.discordId === s.id && w.nach === nach)) return false;
  await Nummern.pruefeWahl(nach);
  const grund = require("./liga-fahrzeuge").begruendung(text);
  await blobPut(wunschPfad(s.id), JSON.stringify({ discordId: s.id, name, von, nach, grund, seit: new Date().toISOString() }), "application/json");
  return true;
}

// Speichert die öffentlichen Angaben eines Fahrers. Wirft einen Hinweis, wenn iRacing-ID oder Startnummer schon vergeben sind.
async function speichern(s, profil, extras) {
  const [alle, wuensche] = await Promise.all([alleProfile(true), wuenscheLesen()]);
  const pid = fahrerKennung(profil.custId);
  const besitzer = besitzerVon(s);
  pruefeKonflikte(alle, pid, besitzer, extras.nummer);
  if (extras.nummer && istBeantragt(wuensche, extras.nummer, s.id)) throw new Hinweis(`Die Startnummer ${extras.nummer} ist schon vergeben. Bitte wähle eine andere.`);
  const eigene = alle.filter((p) => p.o === besitzer);
  const vorher = eigene.find((p) => p.pid === pid);
  let bild = (vorher && vorher.b) || "";
  if (extras.zeigeBild) {
    const version = String(s.avatar || "").slice(-8);
    if (version && version !== bild && await avatarSichern(pid, s)) bild = version;
  } else {
    if (bild) await D.bildLoeschen(`fahrer-${pid}`).catch(() => {});
    bild = "";
  }
  const uebersicht = extras.uebersicht === true && !!profil.iracingName;
  const pfad = profilPfad(pid, { o: besitzer, n: extras.nummer, l: extras.land, t: extras.team, k: extras.kanal, b: bild, ...(uebersicht ? { v: 1, m: String(profil.iracingName).slice(0, 40) } : {}) });
  await blobPut(pfad, "1", "text/plain");
  // Alte Einträge weg, auch wenn sich die iRacing-ID geändert hat
  const veraltet = eigene.filter((p) => p.pfad !== pfad);
  if (veraltet.length) await blobDelete(veraltet.map((p) => p.pfad));
  for (const p of veraltet) if (p.pid !== pid && p.b) await D.bildLoeschen(`fahrer-${p.pid}`).catch(() => {});
  cache = { bis: 0, wert: null };
}

// Öffentliches Profil eines Fahrers ganz entfernen, samt gespeichertem Profilbild (Löschen durch die Rennleitung)
async function profilLoeschen(discordId) {
  const besitzer = besitzerVon({ id: discordId });
  const eigene = (await alleProfile(true)).filter((p) => p.o === besitzer);
  if (eigene.length) await blobDelete(eigene.map((p) => p.pfad));
  for (const p of eigene) if (p.b) await D.bildLoeschen(`fahrer-${p.pid}`).catch(() => {});
  cache = { bis: 0, wert: null };
}

async function angabenVon(pid) {
  return oeffentlich((await alleProfile(false)).find((p) => p.pid === pid));
}

// Alles zu einem Fahrer über alle Serien: Karten, Bilanz und Ergebnisverlauf
function fahrerAkte(serien, tabellen, pid) {
  const treffer = serien.flatMap((s) => {
    const t = tabellen.get(s.id);
    if (!t || !Array.isArray(t.klassen)) return [];
    return t.klassen.flatMap((k) => k.fahrer.filter((f) => f.pid === pid && f.karte).map((f) => ({ s, t, k, f })));
  });
  if (!treffer.length) return null;
  const verlauf = treffer.flatMap(({ s, t, k, f }) => f.rennen.map((r, i) => r && t.rennen[i] && {
    serie: s.id, serieName: s.name, serieFarbe: s.farbe || "rot", event: s.typ === "event", klasse: k.name, nr: t.rennen[i].nr, strecke: t.rennen[i].strecke, start: t.rennen[i].start,
    platz: r.platz, status: r.status, punkte: r.punkte, pole: r.pole, schnellsteRunde: r.schnellsteRunde, strafe: r.strafe, gestrichen: r.gestrichen, zeitstrafe: r.zeitstrafe,
  }).filter(Boolean)).sort((a, b) => String(b.start).localeCompare(String(a.start)));
  const anzahl = (bedingung) => verlauf.filter(bedingung).length;
  return {
    name: treffer[0].f.name,
    bilanz: { starts: verlauf.length, siege: anzahl((r) => r.platz === 1), podien: anzahl((r) => r.platz !== null && r.platz <= 3), poles: anzahl((r) => r.pole), schnellste: anzahl((r) => r.schnellsteRunde), ausfaelle: anzahl((r) => r.status !== "OK") },
    erfolge: eventErfolge(serien, tabellen, pid),
    karten: treffer.map(({ s, t, k, f }) => ({ pid, serie: s.id, serieName: s.name, serieTyp: s.typ || "liga", serieInfo: { typ: s.typ || "liga", kategorie: s.kategorie || "Sports_Car", fahrzeugklassen: s.fahrzeugklassen || [] }, bildVersion: s.bildVersion || 0, rennenGesamt: t.rennenGesamt, klasseId: k.id, klasse: k.name, offen: k.offen, min: k.min, max: k.max, farbe: k.farbe || require("./liga-anmeldung").klassenFarbeAus(s, k), name: f.name, pos: f.pos, punkte: f.punkte, rennen: f.rennen, karte: f.karte })),
    verlauf,
  };
}

let tabellenCache = { bis: 0, wert: null };
async function alleTabellen(serien) {
  if (tabellenCache.wert && tabellenCache.bis > Date.now()) return tabellenCache.wert;
  const wert = new Map(await Promise.all(serien.map(async (s) => [s.id, await D.tabelleLesen(s.id).catch(() => null)])));
  tabellenCache = { bis: Date.now() + 30000, wert };
  return wert;
}

// Registrierter Fahrer ohne gewertetes Rennen: nur mit Zustimmung zur Fahrerübersicht öffentlich
const leereAkte = (p) => ({ name: p.m, bilanz: { starts: 0, siege: 0, podien: 0, poles: 0, schnellste: 0, ausfaelle: 0 }, erfolge: [], karten: [], verlauf: [] });
const inUebersicht = (p) => !!p && p.v === 1 && !!p.m;

// Fahrerübersicht: alle Fahrer mit gewerteten Rennen (Namen stehen ohnehin in den Tabellen) und alle, die der Übersicht zugestimmt haben.
function fahrerListe(serien, tabellen, profile, teamJe = new Map()) {
  const je = new Map();
  const eintrag = (pid, name) => je.get(pid) || je.set(pid, { pid, name, starts: 0, siege: 0, podien: 0, serien: new Map() }).get(pid);
  for (const s of serien) {
    const t = tabellen.get(s.id);
    if (!t || !Array.isArray(t.klassen)) continue;
    for (const k of t.klassen) for (const f of k.fahrer || []) {
      if (!PID.test(String(f.pid || "")) || !f.karte) continue;
      const e = eintrag(f.pid, f.name);
      for (const r of f.rennen || []) {
        if (!r) continue;
        e.starts++;
        if (r.platz === 1) e.siege++;
        if (r.platz !== null && r.platz <= 3) e.podien++;
      }
      if (s.status !== "beendet") e.serien.set(s.id, { id: s.id, name: s.name, farbe: s.farbe || "rot", typ: s.typ || "liga" });
    }
  }
  const nachPid = new Map(profile.map((p) => [p.pid, p]));
  for (const p of profile) if (inUebersicht(p)) eintrag(p.pid, p.m);
  // Teammitglieder stehen ohnehin öffentlich auf der Teamseite
  for (const [pid, t] of teamJe) if (t.mitgliedName && !je.has(pid)) eintrag(pid, t.mitgliedName);
  return [...je.values()].map((e) => {
    const o = oeffentlich(nachPid.get(e.pid)) || {};
    return { pid: e.pid, name: e.name, nummer: o.nummer || null, land: o.land || "", team: o.team || "", ligaTeam: teamJe.has(e.pid) ? (({ mitgliedName, ...t }) => t)(teamJe.get(e.pid)) : null, bild: o.bild || "", starts: e.starts, siege: e.siege, podien: e.podien, serien: [...e.serien.values()] };
  }).sort((a, b) => (a.nummer || 1000) - (b.nummer || 1000) || String(a.name).localeCompare(String(b.name), "de"));
}

// Einzelbilanz je anonymer Kennung aus allen Tabellen, für die Mitgliederkacheln der Teamseite
async function bilanzJePid() {
  const { serien } = await D.katalog(false);
  return new Map(fahrerListe(serien, await alleTabellen(serien), []).map((f) => [f.pid, { starts: f.starts, siege: f.siege, podien: f.podien }]));
}

// ?r=fahrerliste
async function liste(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Nicht erlaubt" });
  const { serien, rennen } = await D.katalog(false);
  const Teams = require("./liga-teams");
  // Gemeldete Fahrer über alle nicht beendeten Seasons und Events, jeder einmal (dieselbe Zahl wie auf der Liga-Startseite)
  const gemeldet = require("./liga-oeffentlich").anmeldezahlen(serien, rennen || []).then((z) => z.fahrerGesamt, () => null);
  const [tabellen, profile, teams, gemeldetZahl] = await Promise.all([alleTabellen(serien), alleProfile(false).catch(() => []), Teams.alle(false).catch(() => []), gemeldet]);
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=120");
  return res.status(200).json({ fahrer: fahrerListe(serien, tabellen, profile, Teams.nachPid(teams)), gemeldet: gemeldetZahl, ruhmeshalle: require("./liga-ruhmeshalle").hatInhalt(serien, tabellen) });
}

// Abzeichen eines Fahrers. Den Veranstalter eines Community-Rennens findet die Besitzerkennung seines Profils.
async function abzeichenVon(serien, pid, community, wertung) {
  const [tabellen, profile, titel] = await Promise.all([alleTabellen(serien), alleProfile(false).catch(() => []), require("./liga-tippspiel").titel().catch(() => new Map())]);
  const besitzer = new Map(profile.map((p) => [p.o, p.pid]));
  const tippTitel = new Set([...titel].filter(([id]) => besitzer.get(besitzerVon({ id })) === pid).flatMap(([, seasons]) => seasons));
  return require("./liga-abzeichen").berechne({ serien, tabellen, pid, community, wertung, tippTitel, veranstalterPid: (a) => besitzer.get(besitzerVon({ id: a.discordId })) || null });
}

// ?r=profil&id=<kennung>
async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Nicht erlaubt" });
  const pid = String((req.query || {}).id || "");
  if (!PID.test(pid)) return res.status(404).json({ error: "Nicht gefunden" });
  const { serien } = await D.katalog(false);
  const akte = fahrerAkte(serien, await alleTabellen(serien), pid);
  const Teams = require("./liga-teams");
  const teams = await Teams.alle(false).catch(() => []);
  const team = Teams.teamKurz(Teams.nachPid(teams).get(pid));
  // Community-Rennen als eigener Block, getrennt von Liga-Bilanz und Fahrerkarte. Ein Fehler blendet nur den Block aus.
  const C = require("./liga-community");
  const communityListe = await C.alle(false).catch(() => []);
  const community = communityListe.some((a) => a.ergebnis) ? await Promise.resolve().then(async () => C.fahrerBilanz(communityListe, pid, await require("./liga-reports").alleReports(false).catch(() => []))).catch(() => null) : null;
  const mitCommunity = community && community.starts ? { community } : {};
  // Abzeichen: ein Fehler darin blendet nur den Block aus
  const abzeichen = await abzeichenVon(serien, pid, communityListe, C.wertung).catch((e) => { console.warn("Liga: Abzeichen:", e.message); return null; });
  // Der Fortschritt gehört nur in den eigenen Fahrerbereich.
  const mitAbzeichen = abzeichen ? { abzeichen: { ...abzeichen, fortschritt: undefined } } : {};
  if (!akte) {
    // Ohne Rennen öffentlich: mit Zustimmung zur Fahrerübersicht oder als Mitglied eines Teams (der Beitritt schließt die Nennung ein)
    const p = (await alleProfile(false)).find((x) => x.pid === pid);
    const mitglied = teams.flatMap((t) => t.mitglieder || []).find((m) => m.pid === pid);
    if (!inUebersicht(p) && !mitglied) return res.status(404).json({ error: "Nicht gefunden" });
    res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");
    const profil = { ...(oeffentlich(p) || {}), ...(!p || !p.n ? { nummer: mitglied ? mitglied.nummer : null } : {}) };
    return res.status(200).json({ pid, ...leereAkte({ m: inUebersicht(p) ? p.m : mitglied.name }), profil, team, ...mitCommunity, ...mitAbzeichen });
  }
  res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");
  return res.status(200).json({ pid, ...akte, profil: await angabenVon(pid), team, ...mitCommunity, ...mitAbzeichen });
}

module.exports = handler;
Object.assign(module.exports, { besitzerVon, alleProfile, profilLoeschen, liste, fahrerListe, alleTabellen, bilanzJePid, bildNachziehen, bildVeraltet, oeffentlicheProfile, speichern, angabenVon, abzeichenVon, fahrerAkte, leseProfil, profilPfad, oeffentlich, starterAngaben, avatarUrl, pruefeKonflikte, wunschLesen, wuenscheLesen, wunschLoeschen, wunschSetzen, istBeantragt, nummerEntscheid });
