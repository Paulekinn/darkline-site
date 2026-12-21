// Abzeichen auf dem Fahrerprofil. Alles wird bei jedem Abruf aus den öffentlichen Tabellen und den Community-Rennen gerechnet,
// es gibt also nichts zu speichern und nichts zu vergeben: Ein neues Ergebnis oder eine Strafe ändert die Abzeichen sofort mit.
// Season-Abzeichen (Champion, Rookie, Fairplay, Weiße Weste, Volle Season) gibt es erst, wenn die Season beendet ist.
// Serien mit Haken „Testlauf“ bleiben ganz außen vor.

// Reihenfolge und Texte. stufen: Grenzen für Bronze, Silber, Gold.
const KATALOG = [
  { id: "erster-start", gruppe: "meilenstein", titel: "Erster Start", text: "Das erste Liga-Rennen gefahren.", erklaerung: "Gibt es für dein erstes gewertetes Rennen, in einer Season oder bei einem Event." },
  { id: "stammgast", gruppe: "meilenstein", titel: "Stammgast", text: "Viele Liga-Rennen gefahren.", stufen: [10, 25, 50], erklaerung: "Zählt alle gewerteten Starts in Seasons und Events. Bronze ab 10, Silber ab 25 und Gold ab 50 Starts." },
  { id: "erste-punkte", gruppe: "meilenstein", titel: "Erste Punkte", text: "Zum ersten Mal in die Punkte gefahren.", erklaerung: "Das erste Rennen, in dem du Punkte holst." },
  { id: "erstes-podium", gruppe: "meilenstein", titel: "Erstes Podium", text: "Zum ersten Mal auf dem Podium.", erklaerung: "Das erste Mal unter den ersten drei deiner Klasse." },
  { id: "erster-sieg", gruppe: "meilenstein", titel: "Erster Sieg", text: "Das erste Rennen gewonnen.", erklaerung: "Dein erster Sieg in deiner Klasse." },
  { id: "volle-season", gruppe: "meilenstein", titel: "Volle Season", text: "Jedes Rennen einer Season gefahren.", erklaerung: "Jedes Rennen einer Season gefahren. Kommt, sobald die Season beendet ist. Events zählen nicht." },
  { id: "saubere-weste", gruppe: "fahrkoennen", titel: "Saubere Weste", text: "Ein Rennen ohne Incident beendet.", erklaerung: "Ein Rennen ohne einen einzigen Incident beendet. Gibt es für jedes solche Rennen." },
  { id: "weisse-weste", gruppe: "fahrkoennen", titel: "Weiße Weste", text: "Eine ganze Season ohne Strafe.", erklaerung: "Eine Season mit mindestens 3 Rennen ohne Strafpunkte, Zeitstrafe oder Disqualifikation. Kommt, sobald die Season beendet ist." },
  { id: "schnellste-runde", gruppe: "fahrkoennen", titel: "Schnellste Runde", text: "Die schnellste Runde der Klasse gefahren.", erklaerung: "Die schnellste Rennrunde deiner Klasse gefahren. Gibt es für jedes solche Rennen." },
  { id: "aufholjagd", gruppe: "fahrkoennen", titel: "Aufholjagd", text: "10 oder mehr Plätze im Rennen gutgemacht.", erklaerung: "Mindestens 10 Plätze weiter vorn ins Ziel gekommen, als du gestartet bist. Gezählt wird über das ganze Feld." },
  { id: "start-ziel-sieg", gruppe: "fahrkoennen", titel: "Start-Ziel-Sieg", text: "Von der Pole aus gewonnen.", erklaerung: "Von der Pole Position deiner Klasse gestartet und gewonnen." },
  { id: "hattrick", gruppe: "fahrkoennen", titel: "Hattrick", text: "Drei Siege hintereinander.", erklaerung: "Drei Siege in drei Rennen hintereinander, über alle Serien. Danach beginnt die Zählung neu." },
  { id: "ankommer", gruppe: "fahrkoennen", titel: "Ankommer", text: "10 Rennen in Folge ins Ziel gekommen.", erklaerung: "Zehn Rennen in Folge ohne Ausfall und ohne Disqualifikation beendet. Danach beginnt die Zählung neu." },
  { id: "champion", gruppe: "saison", titel: "Champion", text: "Eine Klasse einer Season gewonnen.", erklaerung: "Die Wertung deiner Klasse in einer Season gewonnen. Kommt, sobald die Season beendet ist." },
  { id: "vizemeister", gruppe: "saison", titel: "Vizemeister", text: "Zweiter einer Klasse in einer Season.", erklaerung: "Zweiter der Wertung deiner Klasse in einer Season. Kommt, sobald die Season beendet ist." },
  { id: "rookie", gruppe: "saison", titel: "Rookie of the Season", text: "Bester Neuling einer Klasse in seiner ersten Season.", erklaerung: "Der bestplatzierte Fahrer einer Klasse, dessen erstes Liga-Rennen in dieser Season war. In der ersten Season der Liga gibt es keinen Rookie, weil dort alle neu sind." },
  { id: "fairplay", gruppe: "saison", titel: "Fairplay-Preis", text: "Die wenigsten Incidents pro Runde einer Season.", erklaerung: "Die wenigsten Incidents pro gefahrener Runde einer Season, über alle Klassen. Du musst mindestens die Hälfte der Rennen gefahren sein, und es müssen mindestens drei Fahrer infrage kommen." },
  { id: "teamplayer", gruppe: "gemeinschaft", titel: "Teamplayer", text: "Mit dem eigenen Liga-Team ein Teamrennen gefahren.", erklaerung: "Mit deinem Liga-Team ein Community-Rennen in der Teamwertung gefahren." },
  { id: "veranstalter", gruppe: "gemeinschaft", titel: "Veranstalter", text: "Ein eigenes Community-Rennen ausgerichtet.", erklaerung: "Ein eigenes Community-Rennen ausgerichtet, das freigegeben wurde und ein Ergebnis hat." },
  { id: "tippkoenig", gruppe: "gemeinschaft", titel: "Tippkönig", text: "Das Tippspiel einer Season gewonnen.", erklaerung: "Nach dem letzten Rennen einer Season die meisten Punkte im Tippspiel. Kommt, sobald die Season beendet ist. Dafür musst du nicht selbst mitfahren." },
  { id: "gruendungsmitglied", gruppe: "gemeinschaft", titel: "Gründungsmitglied", text: "In der ersten Season der Liga dabei.", erklaerung: "In der ersten Season der Liga mindestens ein Rennen gefahren. Dieses Abzeichen kann später niemand mehr bekommen." },
];
const GRUPPEN = [["meilenstein", "Meilensteine"], ["fahrkoennen", "Fahrkönnen"], ["saison", "Saison und Titel"], ["gemeinschaft", "Gemeinschaft"]];
const STUFEN = ["bronze", "silber", "gold"];

const istLiga = (s) => (s.typ || "liga") !== "event";
const beendet = (s) => s.status === "beendet";
const frueher = (a, b) => String(a.start).localeCompare(String(b.start));

// Alle Rennen eines Fahrers über alle Serien, mit den Zahlen aus dem Rennergebnis (Start, Ziel, Incidents)
function rennenVon(serien, tabellen, pid) {
  return serien.flatMap((s) => {
    const t = tabellen.get(s.id);
    if (!t || !Array.isArray(t.klassen)) return [];
    return t.klassen.flatMap((k) => (k.fahrer || []).filter((f) => f.pid === pid).flatMap((f) => (f.rennen || []).map((r, i) => {
      const rennen = (t.rennen || [])[i];
      if (!r || !rennen) return null;
      const block = (rennen.ergebnisse || []).find((b) => b.fahrzeugId === k.fahrzeugId) || {};
      const z = (block.zeilen || []).find((x) => x.pid === pid) || {};
      return { s, serie: s.id, klasse: k.name, start: rennen.start, platz: r.platz, status: r.status, punkte: r.punkte, pole: !!r.pole, schnellste: !!r.schnellsteRunde, strafe: r.strafe || 0, zeitstrafe: r.zeitstrafe || 0, startPos: z.start ?? null, zielPos: z.ziel ?? null, incidents: z.incidents ?? null };
    }).filter(Boolean)));
  }).sort(frueher);
}

// Erstes Rennen je Fahrer über alle Tabellen, für Rookies
function ersteRennen(serien, tabellen) {
  const erste = new Map();
  for (const s of serien) {
    const t = tabellen.get(s.id);
    if (!t || !Array.isArray(t.klassen)) continue;
    for (const k of t.klassen) for (const f of k.fahrer || []) (f.rennen || []).forEach((r, i) => {
      const start = r && (t.rennen || [])[i] && t.rennen[i].start;
      if (start && f.pid && (!erste.has(f.pid) || String(start) < erste.get(f.pid).start)) erste.set(f.pid, { start, serie: s.id });
    });
  }
  return erste;
}

// Zählt, wie oft eine Serie von n Treffern in Folge erreicht wurde. Danach beginnt die Zählung neu.
// lauf: der laufende Zähler nach dem letzten Rennen, für den Fortschritt.
function serienInFolge(liste, treffer, n) {
  let lauf = 0, anzahl = 0, zuletzt = null;
  for (const r of liste) {
    lauf = treffer(r) ? lauf + 1 : 0;
    if (lauf === n) { anzahl++; zuletzt = r.start; lauf = 0; }
  }
  return { anzahl, zuletzt, lauf };
}

// Die Season mit dem frühesten Rennen der Liga
const ersteSeasonVon = (serien, tabellen) => serien.filter(istLiga).map((s) => ({ s, t: tabellen.get(s.id) })).filter(({ t }) => t && (t.rennen || []).length)
  .sort((a, b) => frueher(a.t.rennen[0], b.t.rennen[0]))[0];

// Rookie je Klasse und Fairplay-Preis der beendeten Seasons, für Abzeichen und Hall of Fame.
// serien: ohne Testläufe. Ergebnis: Map Serie → { rookies: [{ klasse, fahrer }], fairplay: [fahrer] }
function seasonPreise(serien, tabellen) {
  const erste = ersteRennen(serien, tabellen);
  const ersteSeason = ersteSeasonVon(serien, tabellen);
  const preise = new Map();
  for (const s of serien.filter((x) => istLiga(x) && beendet(x))) {
    const t = tabellen.get(s.id);
    if (!t || !Array.isArray(t.klassen) || !(t.rennen || []).length) continue;
    const klassen = t.klassen.filter((k) => (k.fahrer || []).length);
    // Rookie: der bestplatzierte Fahrer der Klasse, dessen erstes Rennen überhaupt in dieser Season war.
    // In der ersten Season sind alle neu, dort gibt es keinen Rookie.
    const rookies = ersteSeason && ersteSeason.s.id === s.id ? [] : klassen.map((k) => ({
      klasse: k.name, fahrer: k.fahrer.filter((x) => x.pid && (erste.get(x.pid) || {}).serie === s.id).sort((a, b) => a.pos - b.pos)[0],
    })).filter((r) => r.fahrer);
    // Fairplay: wer mindestens die Hälfte der Rennen gefahren ist, mit den wenigsten Incidents pro Runde (bei Gleichstand alle)
    const mindestens = Math.ceil(t.rennen.length / 2);
    const kandidaten = klassen.flatMap((k) => k.fahrer).filter((x) => x.pid && x.incidentsProRunde !== null && x.incidentsProRunde !== undefined && (x.rennen || []).filter(Boolean).length >= mindestens);
    const bester = Math.min(...kandidaten.map((x) => x.incidentsProRunde));
    preise.set(s.id, { rookies, fairplay: kandidaten.length >= 3 ? kandidaten.filter((x) => x.incidentsProRunde === bester) : [] });
  }
  return preise;
}

// ctx: { serien, tabellen, pid, community: Liste der Community-Rennen, wertung: Funktion für deren Ergebnis, veranstalterPid: (antrag) => pid, tippTitel: Set der Seasons, in denen der Fahrer Tippkönig wurde }
function berechne({ serien: alleSerien, tabellen, pid, community = [], wertung = () => [], veranstalterPid = () => null, tippTitel = new Set() }) {
  // Testläufe (Pre-Test) zählen nicht: weder ihre Rennen noch als erste Season der Liga.
  const serien = alleSerien.filter((s) => !s.testlauf);
  const rennen = rennenVon(serien, tabellen, pid);
  const ligaRennen = rennen.filter((r) => istLiga(r.s));
  const erhalten = new Map();
  // n: wie oft, datum: zuletzt erreicht, details: Seasons oder Klassen im Text
  const gib = (id, datum, detail, stufe) => {
    const e = erhalten.get(id) || { id, anzahl: 0, datum: "", details: [] };
    e.anzahl++;
    if (datum && String(datum) > e.datum) e.datum = String(datum);
    if (detail && !e.details.includes(detail)) e.details.push(detail);
    if (stufe) e.stufe = stufe;
    erhalten.set(id, e);
  };
  const erstes = (bedingung) => rennen.find(bedingung);

  // Meilensteine (Seasons und Events zählen wie in der Bilanz)
  if (rennen.length) gib("erster-start", rennen[0].start);
  const stammgast = KATALOG.find((k) => k.id === "stammgast").stufen;
  const stufe = stammgast.filter((g) => rennen.length >= g).length;
  if (stufe) erhalten.set("stammgast", { id: "stammgast", anzahl: 1, datum: rennen[stammgast[stufe - 1] - 1].start, details: [`${rennen.length} Starts`], stufe: STUFEN[stufe - 1], naechste: stammgast[stufe] || null });
  const punkte = erstes((r) => r.punkte > 0);
  if (punkte) gib("erste-punkte", punkte.start);
  const podium = erstes((r) => r.platz !== null && r.platz <= 3);
  if (podium) gib("erstes-podium", podium.start);
  const sieg = erstes((r) => r.platz === 1);
  if (sieg) gib("erster-sieg", sieg.start);

  // Fahrkönnen je Rennen
  for (const r of rennen) {
    const ok = r.status === "OK";
    if (ok && r.incidents === 0) gib("saubere-weste", r.start);
    if (r.schnellste) gib("schnellste-runde", r.start);
    if (ok && r.startPos && r.zielPos && r.startPos - r.zielPos >= 10) gib("aufholjagd", r.start);
    if (r.pole && r.platz === 1) gib("start-ziel-sieg", r.start);
  }
  const hattrick = serienInFolge(rennen, (r) => r.platz === 1, 3);
  if (hattrick.anzahl) erhalten.set("hattrick", { id: "hattrick", anzahl: hattrick.anzahl, datum: hattrick.zuletzt, details: [] });
  const ankommer = serienInFolge(rennen, (r) => r.status === "OK", 10);
  if (ankommer.anzahl) erhalten.set("ankommer", { id: "ankommer", anzahl: ankommer.anzahl, datum: ankommer.zuletzt, details: [] });

  // Gründungsmitglied: in der ersten Season der Liga gestartet (die Season mit dem frühesten Rennen)
  const ersteSeason = ersteSeasonVon(serien, tabellen);

  // Beendete Seasons (ohne Events)
  const preise = seasonPreise(serien, tabellen);
  for (const s of serien.filter((x) => istLiga(x) && beendet(x))) {
    const t = tabellen.get(s.id);
    if (!t || !Array.isArray(t.klassen) || !(t.rennen || []).length) continue;
    const { rookies, fairplay } = preise.get(s.id);
    const ende = t.rennen[t.rennen.length - 1].start;
    const eigene = ligaRennen.filter((r) => r.serie === s.id);
    const klassen = t.klassen.filter((k) => (k.fahrer || []).length);
    const mehrere = klassen.length > 1;
    for (const k of klassen) {
      const f = k.fahrer.find((x) => x.pid === pid);
      if (!f) continue;
      const wo = mehrere ? `${s.name} · ${k.name}` : s.name;
      if (f.pos === 1) gib("champion", ende, wo);
      if (f.pos === 2) gib("vizemeister", ende, wo);
      if (rookies.some((r) => r.fahrer === f)) gib("rookie", ende, wo);
    }
    if (tippTitel.has(s.id) && !s.ohneTippspiel) gib("tippkoenig", ende, s.name);
    if (!eigene.length) continue;
    if (eigene.length >= t.rennen.length) gib("volle-season", ende, s.name);
    if (eigene.length >= 3 && eigene.every((r) => !r.strafe && !r.zeitstrafe && r.status !== "DSQ")) gib("weisse-weste", ende, s.name);
    if (fairplay.some((x) => x.pid === pid)) gib("fairplay", ende, s.name);
  }

  if (ersteSeason && ligaRennen.some((r) => r.serie === ersteSeason.s.id)) gib("gruendungsmitglied", ersteSeason.t.rennen[0].start, ersteSeason.s.name);

  // Community-Rennen: als Teil eines Liga-Teams gefahren, oder selbst ausgerichtet
  for (const a of community.filter((x) => x.status === "freigegeben" && x.ergebnis)) {
    if (a.ergebnis.team && wertung(a).some((z) => z.ligaTeam && (z.fahrer || []).some((f) => f.pid === pid))) gib("teamplayer", a.start, a.titel);
    if (veranstalterPid(a) === pid) gib("veranstalter", a.start, a.titel);
  }

  const fortschritt = fortschrittVon({ serien, tabellen, rennen, ligaRennen, erhalten, stufe, hattrick, ankommer });
  const liste = KATALOG.map((k) => {
    const e = erhalten.get(k.id);
    return e ? { ...e, gruppe: k.gruppe, titel: k.titel, text: k.text } : null;
  }).filter(Boolean);
  return { erhalten: liste, moeglich: KATALOG.length, gruppen: GRUPPEN.map(([id, name]) => ({ id, name })), fortschritt };
}

// Was als Nächstes erreichbar ist, nur für den eigenen Fahrerbereich. Mit wert und ziel als Balken, ohne als reiner Hinweis.
// Sortiert: am nächsten am Ziel zuerst, Hinweise zuletzt.
function fortschrittVon({ serien, tabellen, rennen, ligaRennen, erhalten, stufe, hattrick, ankommer }) {
  const art = (id) => { const k = KATALOG.find((x) => x.id === id); return { id, titel: k.titel, gruppe: k.gruppe }; };
  const liste = [];
  const balken = (id, wert, ziel, text, extra = {}) => { if (wert > 0 && wert < ziel) liste.push({ ...art(id), wert, ziel, text, ...extra }); };
  if (!rennen.length) return [];
  // Stammgast: bis zur nächsten Stufe
  const stufen = KATALOG.find((k) => k.id === "stammgast").stufen;
  if (stufe < stufen.length) balken("stammgast", rennen.length, stufen[stufe], `${stufen[stufe] - rennen.length} ${stufen[stufe] - rennen.length === 1 ? "Start" : "Starts"} bis ${["Bronze", "Silber", "Gold"][stufe]}`, { stufe: STUFEN[stufe] });
  balken("ankommer", ankommer.lauf, 10, `${ankommer.lauf} von 10 Rennen in Folge ins Ziel`);
  balken("hattrick", hattrick.lauf, 3, `${hattrick.lauf} von 3 Siegen in Folge`);
  // Laufende Seasons: bisher kein Rennen verpasst, bisher ohne Strafe
  for (const s of serien.filter((x) => istLiga(x) && !beendet(x))) {
    const t = tabellen.get(s.id);
    const gefahren = t && Array.isArray(t.rennen) ? t.rennen.length : 0;
    const eigene = ligaRennen.filter((r) => r.serie === s.id);
    const gesamt = Math.max(Number(s.rennenGesamt) || 0, gefahren);
    if (!eigene.length || !gesamt) continue;
    if (eigene.length >= gefahren) balken("volle-season", eigene.length, gesamt, `${s.name}: bisher kein Rennen verpasst`);
    if (eigene.every((r) => !r.strafe && !r.zeitstrafe && r.status !== "DSQ")) balken("weisse-weste", eigene.length, Math.max(3, gesamt), `${s.name}: bisher ohne Strafe`);
  }
  liste.sort((a, b) => b.wert / b.ziel - a.wert / a.ziel);
  // Noch kein Podium oder Sieg: das bisher beste Ergebnis als Ansporn
  const platzierungen = rennen.map((r) => r.platz).filter((p) => p !== null && p !== undefined);
  const bestes = platzierungen.length ? Math.min(...platzierungen) : null;
  const ziel = !erhalten.has("erstes-podium") ? "erstes-podium" : !erhalten.has("erster-sieg") ? "erster-sieg" : "";
  if (ziel && bestes) liste.push({ ...art(ziel), text: `Bestes Ergebnis bisher: P${bestes}` });
  return liste;
}

// ?r=abzeichen: alle Abzeichen mit Erklärung für die Übersichtsseite
function katalog(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Nicht erlaubt" });
  res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  return res.status(200).json({ gruppen: GRUPPEN.map(([id, name]) => ({ id, name })), abzeichen: KATALOG });
}

module.exports = { KATALOG, GRUPPEN, istLiga, beendet, seasonPreise, berechne, rennenVon, serienInFolge, katalog };
