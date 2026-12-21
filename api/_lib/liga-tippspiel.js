// Tippspiel zu den Rennen einer Season (/tippspiel). Mitspielen kann jeder mit Discord-Login, auch ohne Fahrerprofil.
//   liga-tipps/tipp/<serie>/<rennen>/<discordId>      { name, p: { <Wertung>: [pid, pid, pid] }, r: { <Fahrzeugklasse>: pid }, joker, namen, zeit }
//   liga-tipps/feld/<rennen>@<start>                  Starter je Wertung beim Serverstart, danach ändert eine Abmeldung nichts mehr
//   liga-tipps/post/<rennen>@<start>/<discordId>      { fehlt: [pid], versuche }   Direktnachricht über abgemeldete Fahrer ist raus
//   liga-tipps/koenig/<serie>.json                    { zeit, rolle, hat: [discordId], liste: [{ id, name, platz, punkte, genau }] }   die ersten drei der beendeten Season
// Punkte werden nie gespeichert, sondern immer aus Tipps und Tabelle gerechnet: Urteile der Rennleitung wirken dadurch von selbst.
// pid ist dieselbe anonyme Fahrerkennung wie in der Tabelle.
const { blobGet, blobGetMitStand, blobPut, blobPutWenn, blobDelete, blobList, blobInhalte } = require("./blob");
const { getLigaSession, fahrerKennung } = require("./session");
const A = require("./liga-anmeldung");
const D = require("./liga-daten");
const { Hinweis } = D;

const WURZEL = "liga-tipps/";
const TIPP = `${WURZEL}tipp/`;
const FELD = `${WURZEL}feld/`;
const POST = `${WURZEL}post/`;
const KOENIG = `${WURZEL}koenig/`;
const LINK = "https://darklineperformance.de";
const TAG = 24 * 3600e3;
// Das erste Rennen öffnet eine Woche vorher, jedes weitere mit dem Ergebnis des vorherigen, spätestens drei Tage vor dem Start.
const VORLAUF_ERSTES = 7 * TAG;
const VORLAUF_WEITERE = 3 * TAG;
const PODIUM_AB = 6; // darunter wird nur der Sieger getippt
const PUNKTE = { genau: 5, podium: 2, komplett: 5, runde: 3 };
const TAGE_AUFHEBEN = 395;
// Nach dem Ende der Season rechnet der Lauf die ersten drei noch so lange nach, falls ein spätes Urteil das Ergebnis ändert.
const NACHRECHNEN = 60 * TAG, NACHRECHNEN_ALLE = 6 * 3600e3;
const FARBE_KOENIG = 0x3fd277;
const VERSUCHE = 3;
const BUDGET = 25e3;

const json = (t) => { try { return JSON.parse(t); } catch (e) { return null; } };
const tippPfad = (serie, rennen, id) => `${TIPP}${serie}/${rennen}/${id}`;
const koenigPfad = (serie) => `${KOENIG}${serie}.json`;
const termin = (r) => `${r.id}@${r.startMs}`;

/* ---------- Regeln (ohne Speicher) ---------- */

const aktiv = (s) => s.typ !== "event" && s.typ !== "community" && !s.entwurf && !s.ohneTippspiel && s.status !== "geplant";

const rennenDer = (kat, serieId) => kat.rennen.filter((r) => r.serie === serieId && !r.sichtung)
  .map((r) => ({ ...r, startMs: A.berlinNachUtc(r.datum, r.startzeit) })).filter((r) => r.startMs !== null).sort((a, b) => a.startMs - b.startMs);

// Ergebnis in der Tabelle: höchstens zwölf Stunden neben dem Serverstart, bei mehreren das nächste
function ergebnisZu(r, tabelle) {
  const nah = ((tabelle && tabelle.rennen) || []).map((e) => ({ e, d: Math.abs(new Date(e.start).getTime() - r.startMs) })).filter((x) => x.d <= 12 * 3600e3).sort((a, b) => a.d - b.d)[0];
  return nah ? nah.e : null;
}

// Stand jedes Rennens: abgesagt, spaeter, offen, laeuft, wartet (gefahren, Ergebnis fehlt) oder ausgewertet
function staende(rennen, serie, tabelle, jetzt) {
  const gefahren = rennen.filter((r) => r.status !== "abgesagt");
  return new Map(rennen.map((r) => {
    if (r.status === "abgesagt") return [r.id, { status: "abgesagt" }];
    const ergebnis = ergebnisZu(r, tabelle);
    if (jetzt >= r.startMs) return [r.id, ergebnis ? { status: "ausgewertet", ergebnis } : { status: jetzt < r.startMs + A.sessionMinuten(r) * 60e3 ? "laeuft" : "wartet" }];
    const i = gefahren.indexOf(r);
    const ab = r.startMs - (i ? VORLAUF_WEITERE : VORLAUF_ERSTES);
    const offen = serie.status !== "beendet" && (jetzt >= ab || (i > 0 && !!ergebnisZu(gefahren[i - 1], tabelle)));
    return [r.id, offen ? { status: "offen" } : { status: "spaeter", oeffnet: new Date(ab).toISOString(), nachErgebnis: i > 0 }];
  }));
}

// Wertungen eines Rennens mit ihren Startern. starter: [{ pid, name, nummer, fz, klasse, platz }]
function feldBauen(serie, starter) {
  const klassen = serie.ohneKlassen || !(serie.klassen || []).length ? [{ id: "offen", name: "" }] : serie.klassen;
  const fzNamen = (serie.fahrzeugklassen || []).length ? serie.fahrzeugklassen : [""];
  const fzKey = (fz) => D.slug(fz) || "alle";
  const gruppen = fzNamen.flatMap((fz) => klassen.map((k) => {
    const fahrer = starter.filter((f) => f.fz === fz && f.klasse === k.id).map(({ pid, name, nummer, platz }) => ({ pid, name, nummer, platz }))
      .sort((a, b) => (a.platz || 999) - (b.platz || 999) || (a.nummer || 9999) - (b.nummer || 9999) || a.name.localeCompare(b.name, "de"));
    return { key: `${fzKey(fz)}.${k.id}`, fz: fzKey(fz), klasse: k.id, name: [fzNamen.length > 1 || !k.name ? fz : "", k.name].filter(Boolean).join(" ") || "Alle Fahrer", plaetze: fahrer.length < PODIUM_AB ? 1 : 3, fahrer };
  })).filter((g) => g.fahrer.length > 1);
  return { gruppen, runden: fzNamen.map((fz) => ({ key: fzKey(fz), name: fz || "Alle Fahrer" })).filter((x) => gruppen.some((g) => g.fz === x.key)) };
}

// Podium je Wertung und schnellste Runde je Fahrzeugklasse aus dem Rennergebnis der Tabelle.
// iRacing nennt die Fahrzeugklassen anders als die Season, deshalb zählt der Block, in dem die meisten Starter der Klasse stehen.
function auswertung(ergebnis, feld) {
  const bloecke = (ergebnis && ergebnis.ergebnisse) || [];
  const namen = {};
  bloecke.forEach((b) => b.zeilen.forEach((z) => { if (z.pid) namen[z.pid] = z.name; }));
  const blockVon = (fz) => {
    const pids = new Set(feld.gruppen.filter((g) => g.fz === fz).flatMap((g) => g.fahrer.map((f) => f.pid)));
    return bloecke.map((b) => ({ b, n: b.zeilen.filter((z) => pids.has(z.pid)).length })).filter((x) => x.n).sort((a, b) => b.n - a.n).map((x) => x.b)[0] || null;
  };
  const klasseVon = (b, z) => (String(z.klasse).startsWith(`${b.fahrzeugId}-`) ? String(z.klasse).slice(String(b.fahrzeugId).length + 1) : String(z.klasse));
  const podien = Object.fromEntries(feld.gruppen.map((g) => {
    const b = blockVon(g.fz);
    const zeilen = b ? b.zeilen.filter((z) => !z.gast && z.wertung && klasseVon(b, z) === g.klasse) : [];
    return [g.key, [1, 2, 3].slice(0, g.plaetze).map((p) => (zeilen.find((z) => z.wertung.platz === p) || {}).pid || null)];
  }));
  const runden = Object.fromEntries(feld.runden.map(({ key }) => {
    const b = blockVon(key);
    const mit = b ? b.zeilen.filter((z) => !z.gast && z.besteRunde > 0 && z.wertung && z.wertung.status !== "DSQ") : [];
    return [key, mit.length ? mit.reduce((x, y) => (y.besteRunde < x.besteRunde ? y : x)).pid || null : null];
  }));
  return { podien, runden, namen };
}

// Punkte eines Tipps: je Wertung [P1, P2, P3] und Bonus, je Fahrzeugklasse die schnellste Runde. Der Joker verdoppelt nur die Summe.
function punkteFuer(tipp, feld, erg, joker = tipp.joker) {
  let summe = 0, genau = 0;
  const p = Object.fromEntries(feld.gruppen.map((g) => {
    const podium = erg.podien[g.key] || [];
    const je = podium.map((soll, i) => { const n = ((tipp.p || {})[g.key] || [])[i]; return !n ? 0 : n === soll ? PUNKTE.genau : podium.includes(n) ? PUNKTE.podium : 0; });
    const bonus = g.plaetze === 3 && je.every((x) => x === PUNKTE.genau) ? PUNKTE.komplett : 0;
    genau += je.filter((x) => x === PUNKTE.genau).length;
    summe += je.reduce((a, b) => a + b, 0) + bonus;
    return [g.key, { je, bonus }];
  }));
  const r = Object.fromEntries(feld.runden.map(({ key }) => { const n = (tipp.r || {})[key]; const w = n && n === erg.runden[key] ? PUNKTE.runde : 0; summe += w; return [key, w]; }));
  return { summe: summe * (joker ? 2 : 1), genau, p, r };
}

// Rangliste: Punkte, dann genaue Treffer. Bei völligem Gleichstand teilen sich Tipper den Platz.
function rangliste(eintraege) {
  const l = [...eintraege].sort((a, b) => b.punkte - a.punkte || b.genau - a.genau || a.name.localeCompare(b.name, "de"));
  l.forEach((e, i) => { const v = l[i - 1]; e.platz = v && v.punkte === e.punkte && v.genau === e.genau ? v.platz : i + 1; });
  return l;
}

// Fahrer im Tipp, die nicht (mehr) in ihrer Wertung starten
function fehlende(tipp, feld) {
  const weg = [];
  const name = (pid) => (tipp.namen || {})[pid] || "Fahrer";
  feld.gruppen.forEach((g) => ((tipp.p || {})[g.key] || []).slice(0, g.plaetze).forEach((pid, i) => { if (pid && !g.fahrer.some((f) => f.pid === pid)) weg.push({ pid, name: name(pid), wo: `${g.name}, P${i + 1}` }); }));
  feld.runden.forEach(({ key, name: fz }) => { const pid = (tipp.r || {})[key]; if (pid && !feld.gruppen.some((g) => g.fz === key && g.fahrer.some((f) => f.pid === pid))) weg.push({ pid, name: name(pid), wo: `schnellste Runde ${fz}` }); });
  return weg;
}

// Prüft einen eingeschickten Tipp gegen das Starterfeld. Leere Plätze sind erlaubt.
function pruefeTipp(body, feld) {
  const p = {}, r = {}, namen = {};
  const roh = (o) => (o && typeof o === "object" && !Array.isArray(o) ? o : {});
  for (const g of feld.gruppen) {
    const liste = Array.isArray(roh(body.p)[g.key]) ? roh(body.p)[g.key] : [];
    const wahl = Array.from({ length: g.plaetze }, (_, i) => (liste[i] ? String(liste[i]) : null));
    const gesetzt = wahl.filter(Boolean);
    if (new Set(gesetzt).size !== gesetzt.length) throw new Hinweis(`${g.name}: Du hast einen Fahrer doppelt getippt.`);
    for (const pid of gesetzt) {
      const f = g.fahrer.find((x) => x.pid === pid);
      if (!f) throw new Hinweis(`${g.name}: Ein getippter Fahrer startet nicht mehr. Bitte lade die Seite neu und wähle einen anderen.`);
      namen[pid] = f.name;
    }
    if (gesetzt.length) p[g.key] = wahl;
  }
  for (const { key, name } of feld.runden) {
    const pid = roh(body.r)[key];
    if (!pid) continue;
    const f = feld.gruppen.filter((g) => g.fz === key).flatMap((g) => g.fahrer).find((x) => x.pid === String(pid));
    if (!f) throw new Hinweis(`Schnellste Runde ${name}: Der getippte Fahrer startet nicht mehr. Bitte lade die Seite neu und wähle einen anderen.`);
    r[key] = f.pid; namen[f.pid] = f.name;
  }
  return { p, r, namen, leer: !Object.keys(p).length && !Object.keys(r).length };
}

/* ---------- Speicher ---------- */

async function starterVon(kat, serie, rennen, tabelle, jetzt) {
  const [dateien, profilTexte, wertung] = await Promise.all([blobList(A.PREFIX), blobInhalte("liga/fahrer/"), require("./liga-oeffentlich").wertungsklassen(serie)]);
  const eintraege = dateien.map(A.leseEintrag).filter(Boolean);
  const profile = new Map(profilTexte.map(([pfad, t]) => [pfad.slice("liga/fahrer/".length).replace(/\.json$/, ""), json(t)]));
  const platz = new Map(((tabelle && tabelle.klassen) || []).flatMap((k) => k.fahrer.map((f) => [f.pid, f.pos])));
  const ids = new Set(rennen.map((r) => r.id));
  const fz = serie.fahrzeugklassen || [];
  const gebaut = A.baueRennen(kat.rennen.filter((r) => ids.has(r.id)), eintraege, { jetzt, schlussMinuten: 60, discordId: "", serien: { [serie.id]: serie }, mitIds: true, auchVergangene: true });
  return new Map(gebaut.map((r) => {
    const starter = r.starter.filter((e) => !e.gast).map((e) => {
      const p = profile.get(e.discordId);
      const pid = p && p.custId ? fahrerKennung(p.custId) : "";
      return { pid, name: (p && p.iracingName) || e.name, nummer: (p && p.nummer) || null, fz: fz.length > 1 ? e.fahrzeugklasse : fz[0] || "", klasse: serie.ohneKlassen || !(serie.klassen || []).length ? "offen" : wertung ? wertung(e.discordId) : serie.klassen[0].id, platz: platz.get(pid) || null };
    });
    const bereit = starter.filter((f) => f.pid && f.klasse);
    return [r.id, { ...feldBauen(serie, bereit), ohneKlasse: starter.length - bereit.length }];
  }));
}

async function tippsDer(serieId) {
  const je = new Map();
  for (const [pfad, t] of await blobInhalte(`${TIPP}${serieId}/`)) {
    const [rennen, id] = pfad.slice(`${TIPP}${serieId}/`.length).split("/"), tipp = json(t);
    if (!tipp || !id) continue;
    if (!je.has(rennen)) je.set(rennen, new Map());
    je.get(rennen).set(id, tipp);
  }
  return je;
}

// Starterfeld je gewünschtem Rennen: nach dem Start das festgehaltene, sonst das aktuelle. Fehlt nach dem Start eines, wird es jetzt festgehalten.
async function felder(kat, serie, rennen, tabelle, jetzt) {
  const fest = new Map();
  await Promise.all(rennen.filter((r) => jetzt >= r.startMs).map(async (r) => { const f = json(await blobGet(`${FELD}${termin(r)}`)); if (f) fest.set(r.id, f); }));
  const rest = rennen.filter((r) => !fest.has(r.id));
  if (!rest.length) return fest;
  const neu = await starterVon(kat, serie, rest, tabelle, jetzt);
  for (const r of rest) {
    const f = neu.get(r.id) || { gruppen: [], runden: [], ohneKlasse: 0 };
    if (jetzt >= r.startMs) await blobPutWenn(`${FELD}${termin(r)}`, JSON.stringify(f), "application/json", null);
    fest.set(r.id, f);
  }
  return fest;
}

/* ---------- Rangliste der Season ---------- */

// Ein Joker je Tipper und Season: Gibt es durch einen Zufall zwei, zählt der des früheren Rennens.
function saison(rennen, stand, tipps, feld, bis) {
  const gewertet = rennen.filter((r) => stand.get(r.id).status === "ausgewertet" && tipps.has(r.id));
  const ende = bis ? gewertet.filter((r) => r.startMs <= bis.startMs) : gewertet;
  const joker = new Set(), je = new Map(), punkte = new Map();
  let vorher = null;
  ende.forEach((r, i) => {
    if (i === ende.length - 1) vorher = new Map(rangliste([...je].map(([id, e]) => ({ id, ...e }))).map((e) => [e.id, e.platz]));
    const f = feld.get(r.id), erg = auswertung(stand.get(r.id).ergebnis, f);
    for (const e of je.values()) e.letzte = 0;
    for (const [id, t] of tipps.get(r.id)) {
      const mitJoker = !!t.joker && !joker.has(id);
      if (mitJoker) joker.add(id);
      const w = punkteFuer(t, f, erg, mitJoker);
      const e = je.get(id) || { punkte: 0, genau: 0, letzte: 0 };
      je.set(id, { name: t.name, punkte: e.punkte + w.summe, genau: e.genau + w.genau, letzte: w.summe });
      punkte.set(`${r.id}/${id}`, { ...w, joker: mitJoker });
    }
  });
  return { liste: rangliste([...je].map(([id, e]) => ({ id, ...e }))).map((e) => ({ ...e, vorher: (vorher && vorher.get(e.id)) || null })), punkte, letztes: ende[ende.length - 1] || null };
}

/* ---------- Seite ---------- */

const jokerBei = (rennen, tipps, id, ausser) => rennen.find((r) => r.id !== ausser && r.status !== "abgesagt" && ((tipps.get(r.id) || new Map()).get(id) || {}).joker) || null;

async function lesen(req, s, jetzt = Date.now()) {
  const q = req.query || {};
  const kat = await D.katalog(false);
  const mitTipps = new Set((await blobList(TIPP)).map((b) => b.pathname.slice(TIPP.length).split("/")[0]));
  const serien = kat.serien.filter((x) => aktiv(x) && rennenDer(kat, x.id).length && (x.status !== "beendet" || mitTipps.has(x.id)));
  const antwort = { angemeldet: !!s, name: s ? s.name : "", serien: serien.map(({ id, name, status }) => ({ id, name, beendet: status === "beendet" })), punkteRegeln: PUNKTE, podiumAb: PODIUM_AB };
  if (!serien.length) return antwort;
  // Ohne Auswahl die Season, in der als Nächstes gefahren wird
  const naechstes = (x) => (rennenDer(kat, x.id).find((r) => r.status !== "abgesagt" && r.startMs > jetzt - 12 * 3600e3) || { startMs: Infinity }).startMs;
  const serie = serien.find((x) => x.id === q.serie) || serien.reduce((a, b) => (naechstes(b) < naechstes(a) ? b : a));
  const rennen = rennenDer(kat, serie.id);
  const [tabelle, tipps] = await Promise.all([D.tabelleLesen(serie.id), tippsDer(serie.id)]);
  const stand = staende(rennen, serie, tabelle, jetzt);
  const mit = (status) => rennen.filter((r) => stand.get(r.id).status === status);
  const r = rennen.find((x) => x.id === q.rennen && !["abgesagt"].includes(stand.get(x.id).status))
    || mit("laeuft")[0] || mit("offen")[0] || mit("wartet").pop() || mit("ausgewertet").pop() || mit("spaeter")[0] || rennen[0];
  const st = stand.get(r.id);
  const brauchen = [...new Set([...(st.status === "abgesagt" ? [] : [r]), ...rennen.filter((x) => stand.get(x.id).status === "ausgewertet" && tipps.has(x.id))])];
  const feld = await felder(kat, serie, brauchen, tabelle, jetzt);
  const f = feld.get(r.id) || { gruppen: [], runden: [], ohneKlasse: 0 };
  const alle = saison(rennen, stand, tipps, feld, null);
  const sicht = st.status === "ausgewertet" ? saison(rennen, stand, tipps, feld, r) : alle;
  const hier = tipps.get(r.id) || new Map();
  const mein = s ? hier.get(s.id) || null : null;
  Object.assign(antwort, {
    serie: { id: serie.id, name: serie.name, testlauf: !!serie.testlauf, kategorie: serie.kategorie, typ: serie.typ, fahrzeugklassen: serie.fahrzeugklassen || [], bildVersion: serie.bildVersion || 0 },
    rennenListe: rennen.map((x, i) => ({ id: x.id, nr: i + 1, titel: x.titel, start: new Date(x.startMs).toISOString(), status: stand.get(x.id).status, getippt: !!s && !!(tipps.get(x.id) || new Map()).get(s.id), punkte: s ? (alle.punkte.get(`${x.id}/${s.id}`) || {}).summe ?? null : null })),
    rennen: { id: r.id, titel: r.titel, strecke: r.strecke || "", start: new Date(r.startMs).toISOString(), status: st.status, oeffnet: st.oeffnet || "", nachErgebnis: !!st.nachErgebnis, ...f, tipper: hier.size },
    jokerBei: s ? (jokerBei(rennen, tipps, s.id, r.id) || {}).titel || "" : "",
    // Abgemeldete Fahrer fallen aus dem Tipp, solange man noch neu tippen kann
    mein: mein ? { p: mein.p, r: mein.r, joker: !!mein.joker, zeit: mein.zeit, namen: mein.namen || {}, fehlt: st.status === "offen" ? fehlende(mein, f) : [] } : null,
  });
  if (serie.status === "beendet") antwort.koenig = ((json(await blobGet(koenigPfad(serie.id))) || {}).liste || []).filter((e) => e.platz === 1).map(({ name, punkte }) => ({ name, punkte }));
  if (st.status === "ausgewertet") {
    const erg = auswertung(st.ergebnis, f);
    antwort.ergebnis = erg;
    if (mein) antwort.punkte = sicht.punkte.get(`${r.id}/${s.id}`) || null;
  }
  // Namen der Tipper und was die Community tippt, gibt es nur angemeldet. Tipps der anderen erst nach dem eigenen.
  if (s) {
    // Titel aus anderen, beendeten Seasons zeigt die Tabelle als Symbol neben dem Namen.
    const frueher = await titel().catch(() => new Map());
    const titelVon = (id) => (frueher.get(id) || []).filter((x) => x !== serie.id).map((x) => kat.serien.find((y) => y.id === x && y.status === "beendet" && !y.ohneTippspiel)).filter(Boolean).map((x) => x.name);
    antwort.tabelle = sicht.liste.map(({ id, ...e }) => ({ ...e, ich: id === s.id, titel: titelVon(id) }));
    antwort.tabelleNach = sicht.letztes ? sicht.letztes.titel : "";
    if (mein || jetzt >= r.startMs) antwort.trend = trend(hier, f);
  }
  return antwort;
}

function trend(tipps, feld) {
  return Object.fromEntries(feld.gruppen.map((g) => {
    const zahl = new Map();
    for (const t of tipps.values()) { const pid = ((t.p || {})[g.key] || [])[0]; if (pid && g.fahrer.some((x) => x.pid === pid)) zahl.set(pid, (zahl.get(pid) || 0) + 1); }
    const summe = [...zahl.values()].reduce((a, b) => a + b, 0);
    return [g.key, [...zahl].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([pid, n]) => ({ pid, prozent: Math.round((n / summe) * 100) }))];
  }));
}

async function tippen(s, body, jetzt = Date.now()) {
  const kat = await D.katalog(false);
  const roh = kat.rennen.find((x) => x.id === String(body.rennen || ""));
  const serie = roh && kat.serien.find((x) => x.id === roh.serie);
  const rennen = serie && aktiv(serie) ? rennenDer(kat, serie.id) : [];
  const r = rennen.find((x) => x.id === (roh || {}).id);
  if (!r) throw new Hinweis("Für dieses Rennen gibt es kein Tippspiel.");
  const tabelle = await D.tabelleLesen(serie.id);
  const { status } = staende(rennen, serie, tabelle, jetzt).get(r.id);
  if (status === "abgesagt") throw new Hinweis("Dieses Rennen ist abgesagt.");
  if (status === "spaeter") throw new Hinweis("Für dieses Rennen kannst du noch nicht tippen.");
  if (status !== "offen") throw new Hinweis("Der Server ist schon gestartet, Tipps sind jetzt gesperrt.");
  const [feld, tipps] = await Promise.all([felder(kat, serie, [r], tabelle, jetzt), tippsDer(serie.id)]);
  const { leer, ...tipp } = pruefeTipp(body, feld.get(r.id));
  const joker = body.joker === true;
  const schon = joker && jokerBei(rennen, tipps, s.id, r.id);
  if (schon) throw new Hinweis(`Deinen Joker für diese Season hast du schon bei „${schon.titel}“ gesetzt.`);
  if (leer) return void await blobDelete([tippPfad(serie.id, r.id, s.id)]);
  await blobPut(tippPfad(serie.id, r.id, s.id), JSON.stringify({ name: String(s.name || "Tipper").slice(0, 40), ...tipp, joker, zeit: new Date(jetzt).toISOString() }), "application/json");
}

function gleicheHerkunft(req) {
  try { return new URL(req.headers.origin).host === (req.headers["x-forwarded-host"] || req.headers.host); } catch (e) { return false; }
}

async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  const s = getLigaSession(req);
  if (req.method === "GET") return res.status(200).json(await lesen(req, s));
  if (req.method !== "POST") return res.status(405).json({ error: "Nicht erlaubt" });
  if (!gleicheHerkunft(req)) return res.status(403).json({ error: "Anfrage abgelehnt." });
  if (!s) return res.status(401).json({ error: "Bitte melde dich zuerst mit Discord an." });
  const body = req.body && typeof req.body === "object" ? req.body : {};
  if (body.aktion === "tippen") await tippen(s, body);
  else if (body.aktion === "loeschen") await fahrerLoeschen(s.id);
  else return res.status(400).json({ error: "Unbekannte Aktion." });
  return res.status(200).json({ ok: true });
}

/* ---------- Lauf alle 10 Minuten: Feld beim Start festhalten, abgemeldete Fahrer melden ---------- */

const wann = (t) => `${new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", weekday: "short", day: "2-digit", month: "2-digit" }).format(new Date(t))} um ${new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }).format(new Date(t))} Uhr`;
function abmeldungText(serie, r, weg) {
  const eine = weg.length === 1;
  return [
    `🎯 **Tippspiel: In deinem Tipp ist ${eine ? "ein Platz" : "etwas"} frei geworden** · ${serie.name}: ${r.titel}`,
    ...weg.map((w) => `• **${w.name}** (${w.wo}) startet nicht mehr in dieser Wertung.`),
    "",
    `Bis **${wann(r.startMs)}** kannst du neu tippen, dein übriger Tipp bleibt stehen:`,
    `👉 ${LINK}/tippspiel?serie=${encodeURIComponent(serie.id)}&rennen=${encodeURIComponent(r.id)}`,
  ].join("\n");
}

async function lauf(jetzt = Date.now()) {
  const bis = Date.now() + BUDGET;
  const ergebnis = { festgehalten: 0, benachrichtigt: 0 };
  const getippt = new Set((await blobList(TIPP)).map((b) => b.pathname.slice(TIPP.length).split("/").slice(0, 2).join("/")));
  if (!getippt.size) return ergebnis;
  const kat = await D.katalog(true);
  const Dc = require("./liga-discord");
  for (const serie of kat.serien.filter((x) => aktiv(x) && x.status === "beendet" && !x.testlauf && [...getippt].some((g) => g.startsWith(`${x.id}/`)))) {
    await kroenen(kat, serie, jetzt).catch((e) => console.error("Tippkönig:", e.message));
  }
  for (const serie of kat.serien.filter((x) => aktiv(x) && x.status !== "beendet")) {
    const rennen = rennenDer(kat, serie.id).filter((r) => r.status !== "abgesagt" && getippt.has(`${serie.id}/${r.id}`) && r.startMs > jetzt - TAG);
    if (!rennen.length) continue;
    const feld = await felder(kat, serie, rennen, await D.tabelleLesen(serie.id), jetzt);
    ergebnis.festgehalten += rennen.filter((r) => jetzt >= r.startMs).length;
    if (!Dc.aktiv()) continue;
    const tipps = await tippsDer(serie.id);
    for (const r of rennen.filter((x) => jetzt < x.startMs)) for (const [id, tipp] of tipps.get(r.id) || []) {
      const weg = fehlende(tipp, feld.get(r.id));
      if (!weg.length || Date.now() > bis) continue;
      const pfad = `${POST}${termin(r)}/${id}`;
      const { text, stand } = await blobGetMitStand(pfad);
      const alt = json(text) || { fehlt: [], versuche: 0 };
      const neu = weg.filter((w) => !alt.fehlt.includes(w.pid));
      if (!neu.length || alt.versuche >= VERSUCHE) continue;
      // Erst vormerken, dann senden: Zwei gleichzeitige Läufe schreiben niemandem doppelt.
      if (!(await blobPutWenn(pfad, JSON.stringify({ fehlt: weg.map((w) => w.pid), versuche: 0 }), "application/json", stand))) continue;
      const code = await Dc.nachrichtCode(id, abmeldungText(serie, r, neu));
      if (code === 200) ergebnis.benachrichtigt++;
      // 403: lässt keine Direktnachrichten zu. Alles andere versucht der nächste Lauf noch einmal.
      else if (code !== 403) await blobPut(pfad, JSON.stringify({ fehlt: alt.fehlt, versuche: alt.versuche + 1 }), "application/json");
    }
  }
  return ergebnis;
}

/* ---------- Tippkönig einer beendeten Season ---------- */

// Hält die ersten drei fest, damit sie in der Hall of Fame bleiben, wenn die Tipps nach gut einem Jahr gelöscht werden, und vergibt die Discord-Rolle.
async function kroenen(kat, serie, jetzt) {
  const pfad = koenigPfad(serie.id);
  const alt = json(await blobGet(pfad));
  const rennen = rennenDer(kat, serie.id);
  const letztes = Math.max(0, ...rennen.map((r) => r.startMs));
  if (alt && (jetzt - new Date(alt.zeit).getTime() < NACHRECHNEN_ALLE || jetzt - letztes > NACHRECHNEN)) return;
  const [tabelle, tipps] = await Promise.all([D.tabelleLesen(serie.id), tippsDer(serie.id)]);
  const stand = staende(rennen, serie, tabelle, jetzt);
  const feld = await felder(kat, serie, rennen.filter((r) => stand.get(r.id).status === "ausgewertet" && tipps.has(r.id)), tabelle, jetzt);
  const liste = saison(rennen, stand, tipps, feld, null).liste.filter((e) => e.platz <= 3 && e.punkte > 0).map(({ id, name, platz, punkte, genau }) => ({ id, name, platz, punkte, genau }));
  if (!liste.length && !alt) return;
  const Dc = require("./liga-discord");
  let { rolle = "", hat = [] } = alt || {};
  const koenige = liste.filter((e) => e.platz === 1).map((e) => e.id);
  if (Dc.aktiv() && (koenige.some((id) => !hat.includes(id)) || hat.some((id) => !koenige.includes(id)))) {
    if (!rolle) rolle = (await Dc.ehrenrolle(`Tippkönig ${serie.name}`, FARBE_KOENIG)) || "";
    if (rolle) {
      for (const id of koenige.filter((x) => !hat.includes(x))) if (await Dc.rolleSetzen(id, rolle, false)) hat = [...hat, id];
      for (const id of hat.filter((x) => !koenige.includes(x))) if (await Dc.rolleSetzen(id, rolle, true)) hat = hat.filter((x) => x !== id);
    }
  }
  await blobPut(pfad, JSON.stringify({ zeit: new Date(jetzt).toISOString(), rolle, hat, liste }), "application/json");
}

// Für die Hall of Fame: Map Serie → [{ name, platz, punkte, genau }], ohne Discord-IDs
async function koenige() {
  return new Map((await blobInhalte(KOENIG)).map(([pfad, t]) => [pfad.slice(KOENIG.length).replace(/\.json$/, ""), ((json(t) || {}).liste || []).map(({ name, platz, punkte, genau }) => ({ name, platz, punkte, genau }))]));
}

// Wer schon Tippkönig war: Map Discord-ID → [Serie]. Nur für den Server, die IDs gehen nie nach außen.
async function titel() {
  const je = new Map();
  for (const [pfad, t] of await blobInhalte(KOENIG)) for (const e of (json(t) || {}).liste || []) {
    if (e.platz === 1) je.set(e.id, [...(je.get(e.id) || []), pfad.slice(KOENIG.length).replace(/\.json$/, "")]);
  }
  return je;
}

/* ---------- Aufräumen ---------- */

async function loeschenWenn(bedingung) {
  const weg = (await blobList(WURZEL)).filter(bedingung).map((z) => z.pathname);
  if (weg.length) await blobDelete(weg);
  return weg.length;
}
const aufraeumen = (jetzt = Date.now()) => loeschenWenn((z) => !z.pathname.startsWith(KOENIG) && new Date(z.uploadedAt).getTime() < jetzt - TAGE_AUFHEBEN * TAG);
// Wer seine Tipps löscht, verschwindet auch aus der Hall of Fame.
async function fahrerLoeschen(id) {
  for (const [pfad, t] of await blobInhalte(KOENIG)) if (((json(t) || {}).liste || []).some((e) => e.id === id)) await D.jsonAendern(pfad, (k) => (k ? { ...k, liste: k.liste.filter((e) => e.id !== id) } : undefined));
  return loeschenWenn((z) => z.pathname.endsWith(`/${id}`));
}
const serieLoeschen = (id) => blobDelete([koenigPfad(id)]);
const rennenLoeschen = (id) => loeschenWenn((z) => (z.pathname.startsWith(TIPP) && z.pathname.split("/")[3] === id) || z.pathname.startsWith(`${FELD}${id}@`) || z.pathname.startsWith(`${POST}${id}@`));

module.exports = handler;
Object.assign(module.exports, { aktiv, staende, feldBauen, auswertung, punkteFuer, rangliste, fehlende, pruefeTipp, abmeldungText, lesen, tippen, lauf, aufraeumen, fahrerLoeschen, rennenLoeschen, serieLoeschen, titel, koenige, koenigPfad, tippPfad });
