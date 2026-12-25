// Vorfälle, die Stewards aus RaceWarden ins Cockpit schicken. Eigener Bereich neben den Reports der Fahrer.
//   liga/daten/vorfaelle/<rennen>/<id>.json     Vorfall, Beteiligte, Notizen der Stewards, Fälle mit Stimmen und Urteil
// Fahrer sehen davon nichts. Erst ein Urteil mit Verwarnung oder Strafe legt einen entschiedenen Report an, von dort laufen
// Fahrerbereich, Strafpunktekonto und Tabelle wie bei jedem anderen Report. „Kein Vergehen“ bleibt hier.
// Ein Vorfall hat mindestens einen Fall. Werden mehrere Fahrer bestraft, bekommt jeder einen eigenen.
// Ein Massencrash ist eine Gruppe: Jedes Fahrzeug darin bekommt ein eigenes Ticket, das ist ein Fall mit festem Fahrer in „fuer“.
const { blobPut, blobGet, blobDelete, blobList, blobInhalte } = require("./blob");
const D = require("./liga-daten");
const A = require("./liga-anmeldung");
const R = require("./liga-reports");
const { Hinweis } = D;

const V = "liga/daten/vorfaelle/";
const MAX_JE_RENNEN = 200;
const MAX_FAELLE = 40;
const NAH_S = 4;             // wie in RaceWarden: so weit dürfen die Zeiten zweier PCs für denselben Vorfall auseinanderliegen
const text = (v, max) => String(v ?? "").trim().slice(0, max);

function pfad(rennen, id) {
  if (!D.istId(rennen) || !D.istId(id)) throw new Hinweis("Diesen Vorfall gibt es nicht.");
  return `${V}${rennen}/${id}.json`;
}
const auspacken = (liste) => liste.map(([p, inhalt]) => ({ id: p.split("/").pop().slice(0, -5), ...JSON.parse(inhalt) })).filter((v) => !v.entfernt);
const zuRennen = async (rennen) => auspacken(await blobInhalte(`${V}${rennen}/`));

let cache = { bis: 0, wert: null };
const verwerfen = () => { cache = { bis: 0, wert: null }; };
async function alle(frisch) {
  if (!frisch && cache.wert && cache.bis > Date.now()) return cache.wert;
  const wert = auspacken(await blobInhalte(V));
  cache = { bis: Date.now() + 15000, wert };
  return wert;
}

async function lesen(rennen, id) {
  const t = await blobGet(pfad(rennen, id));
  const v = t && JSON.parse(t);
  if (!v || v.entfernt) throw new Hinweis("Diesen Vorfall gibt es nicht mehr.");
  return { id, ...v };
}
// Ändert einen Vorfall, ohne gleichzeitige Stimmen oder Notizen anderer zu überschreiben.
async function aendern(rennen, id, aenderung) {
  let ergebnis;
  await D.jsonAendern(pfad(rennen, id), async (alt) => {
    if (!alt || alt.entfernt) throw new Hinweis("Diesen Vorfall gibt es nicht mehr.");
    ergebnis = { id, ...alt };
    await aenderung(ergebnis);
    const { id: _, ...daten } = ergebnis;
    return daten;
  });
  verwerfen();
  return ergebnis;
}

/* ---------- Derselbe Vorfall auf verschiedenen PCs ---------- */
const nummern = (v) => (Array.isArray(v.autos) ? v.autos : Object.keys(v.autos));
function passt(a, b) {
  const x = nummern(a), y = nummern(b);
  if (a.session !== b.session || !!a.manuell !== !!b.manuell) return false;
  if (a.manuell) return Math.abs(a.t - b.t) < 0.5 && x.length === y.length && x.every((n) => y.includes(n));
  return a.t <= b.tEnde + NAH_S && b.t <= a.tEnde + NAH_S && x.some((n) => y.includes(n));
}
function treffer(liste, v) {
  const m = liste.filter((x) => passt(x, v)), genau = m.filter((x) => Math.abs(x.t - v.t) <= 1.5);
  return genau.length ? genau : m;
}

// Notizen eines Stewards zu diesem Vorfall, aus seiner Liste in RaceWarden. null = der Vorfall steht nicht in seiner Liste.
function notizenAus(liste, v) {
  const m = treffer(liste, v);
  if (!m.length) return null;
  return { text: [...new Set(m.map((x) => x.notiz).filter(Boolean))].join("\n").slice(0, 1000), autos: Object.assign({}, ...m.map((x) => x.notizen || {})) };
}
function notizSetzen(v, wer, neu) {
  const war = (v.notizen || {})[wer.id] || {}, n = { ...war, ...neu, name: wer.name };
  v.notizen = { ...v.notizen };
  if (n.text || n.cockpit || Object.keys(n.autos || {}).length) v.notizen[wer.id] = n;
  else delete v.notizen[wer.id];
}

/* ---------- RaceWarden ---------- */
const zeitText = (t) => { const s = Math.max(0, Math.floor(t)), z = (x) => String(x).padStart(2, "0"), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? `${h}:${z(m)}:${z(s % 60)}` : `${m}:${z(s % 60)}`; };
const sessionArt = (typ) => (/race/i.test(typ) ? "rennen" : /qual/i.test(typ) ? "qualifying" : "training");

// Ticket für ein Fahrzeug. Ein Fall, den noch niemand angefasst hat, wird dafür übernommen. Gibt den Fall zurück.
function ticketAnlegen(v, nr) {
  const x = fahrerVon(v, nr), da = v.faelle.find((f) => f.fuer === x.nr || (f.urteil && f.gegen === x.nr));
  delete x.nahe;
  if (da) return da;
  let f = v.faelle.find((y) => !y.fuer && !y.urteil && !y.stimmen.length);
  if (f) f.fuer = x.nr;
  else {
    if (v.faelle.length >= MAX_FAELLE) throw new Hinweis("Zu diesem Vorfall gibt es schon sehr viele Tickets.");
    f = { id: String(Math.max(...v.faelle.map((y) => +y.id)) + 1), fuer: x.nr, stimmen: [], urteil: null };
    v.faelle.push(f);
  }
  return f;
}

// b: { rennen, aufzeichnung, vorfall (wie in der gemeinsamen Liste), titel, fahrer: { Startnummer: { name, cust } }, tickets: [Startnummern], sonst ein Fall für alle }
async function senden(b, s) {
  const { pruefeVorfall, listen } = require("./liga-racewarden-team");
  const e = pruefeVorfall(b.vorfall, Date.now() / 1000);
  if (!D.istId(b.rennen) || !/^[\w-]{3,120}$/.test(String(b.aufzeichnung || "")) || !e) throw new Hinweis("Bitte wähle ein Rennen aus.");
  if (!Object.keys(e.autos).length) throw new Hinweis("Dieser Vorfall hat noch keinen beteiligten Fahrer.");
  const tickets = Array.isArray(b.tickets) ? [...new Set(b.tickets.map(String))] : null;
  if (tickets && (!tickets.length || !tickets.every((nr) => nr in e.autos || e.nahe.includes(nr)))) throw new Hinweis("Dieser Fahrer war an dem Vorfall nicht beteiligt.");
  const kat = await D.katalog(true, true), r = kat.rennen.find((x) => x.id === b.rennen), serie = r && kat.serien.find((x) => x.id === r.serie);
  const ms = serie ? A.berlinNachUtc(r.datum, r.startzeit) : null;
  if (ms === null) throw new Hinweis("Dieses Rennen gibt es nicht mehr. Bitte wähle ein anderes.");
  const da = async () => (await zuRennen(b.rennen)).filter((v) => v.aufzeichnung === b.aufzeichnung);
  const vorhanden = await da();
  const schon = treffer(vorhanden, e)[0];
  if (schon && !tickets) return { id: schon.id, schon: schon.von.name };
  if (!schon && vorhanden.length >= MAX_JE_RENNEN) throw new Hinweis("Zu diesem Rennen liegen schon sehr viele Vorfälle im Cockpit. Entscheidet zuerst einige davon.");

  // Über die iRacing-ID kommt das Discord-Konto dazu, damit niemand über sich selbst abstimmt und der Fahrer sein Urteil sieht
  const [{ fahrer: gemeldet }, je] = await Promise.all([require("./liga-admin").serienDetails(kat, serie.id), listen(b.rennen, b.aufzeichnung)]);
  const beteiligte = [...Object.keys(e.autos).map((nr) => [nr, false]), ...e.nahe.filter((nr) => !(nr in e.autos)).map((nr) => [nr, true])].map(([nr, nahe]) => {
    const f = (b.fahrer && typeof b.fahrer === "object" && b.fahrer[nr]) || {}, cust = /^\d{1,12}$/.test(String(f.cust)) && +f.cust > 0 ? String(f.cust) : "";
    const liga = cust ? gemeldet.find((x) => String(x.custId) === cust) : null;
    return { nr, name: liga ? liga.name : text(f.name, 60) || `Startnummer ${nr}`, cust, discordId: liga ? liga.discordId : "", ...(nahe ? { nahe } : {}) };
  });
  // Kommt ein Ticket zu einem Vorfall, der schon im Cockpit liegt, wächst er um Fahrer, die erst später dazukamen
  const ergaenzen = (id) => aendern(b.rennen, id, (x) => {
    beteiligte.forEach((n) => { const da = x.beteiligte.find((y) => y.nr === n.nr); if (!da) x.beteiligte.push(n); else if (!n.nahe) delete da.nahe; });
    x.autos = [...new Set([...x.autos, ...Object.keys(e.autos)])];
    x.massencrash = x.massencrash || e.massencrash;
    tickets.forEach((nr) => ticketAnlegen(x, nr));
  });
  if (schon) { await ergaenzen(schon.id); return { id: schon.id, schon: schon.von.name, tickets }; }
  const v = {
    rennen: r.id, rennenTitel: r.titel || r.strecke || "Rennen", serie: serie.id, serieName: serie.name, serieFarbe: serie.farbe || "rot", start: new Date(ms).toISOString(),
    aufzeichnung: b.aufzeichnung, erstellt: new Date().toISOString(), von: { id: s.id, name: s.name }, titel: text(b.titel, 60) || "Vorfall",
    session: e.session, art: sessionArt(e.typ), t: e.t, tEnde: e.tEnde, runde: e.runde, pct: e.pct, massencrash: e.massencrash, manuell: e.manuell, autos: Object.keys(e.autos), beteiligte,
    notizen: {}, faelle: [{ id: "1", stimmen: [], urteil: null }],
  };
  (tickets || []).forEach((nr) => ticketAnlegen(v, nr));
  je.forEach((l) => { const n = l.wer.id !== s.id && notizenAus(l.vorfaelle, v); if (n) notizSetzen(v, l.wer, n); });
  notizSetzen(v, s, notizenAus([e], v) || {});
  const id = R.neueId();
  await blobPut(pfad(b.rennen, id), JSON.stringify(v), "application/json");
  verwerfen();
  // Schicken zwei im selben Moment, bleibt nur der erste
  const erster = treffer(await da(), v).sort((x, y) => x.id.localeCompare(y.id))[0];
  if (erster && erster.id !== id) { await blobDelete([pfad(b.rennen, id)]); if (tickets) await ergaenzen(erster.id); return { id: erster.id, schon: erster.von.name, ...(tickets ? { tickets } : {}) }; }
  return { id, ...(tickets ? { tickets } : {}) };
}

// Zurückziehen geht, solange niemand abgestimmt hat. Ein Liga-Admin darf auch danach noch, aber nie nach einem Urteil.
async function entfernen(rennen, id, leitung) {
  await aendern(rennen, id, (v) => {
    if (v.faelle.some((f) => f.urteil)) throw new Hinweis("Zu diesem Vorfall gibt es schon ein Urteil.");
    if (!leitung && v.faelle.some((f) => f.stimmen.length)) throw new Hinweis("Zu diesem Vorfall hat schon jemand abgestimmt. Entfernen kann ihn nur noch ein Liga-Admin im Cockpit.");
    v.entfernt = true;
  });
  await blobDelete([pfad(rennen, id)]);
  verwerfen();
}

// Nur das Ticket eines Fahrzeugs zurückziehen. War es das letzte, verschwindet der ganze Vorfall.
async function ticketEntfernen(rennen, id, nr) {
  let letztes = false;
  await aendern(rennen, id, (v) => {
    const f = v.faelle.find((x) => x.fuer === String(nr));
    if (!f) throw new Hinweis("Dieses Ticket gibt es nicht mehr.");
    if (f.stimmen.length || f.urteil) throw new Hinweis("Zu diesem Ticket hat schon jemand abgestimmt.");
    letztes = v.faelle.length < 2;
    if (!letztes) v.faelle = v.faelle.filter((x) => x !== f);
  });
  if (letztes) await entfernen(rennen, id, false);
}

const URTEIL = { "kein-vergehen": "Kein Vergehen", verwarnung: "Verwarnung" };
const urteilText = (v, f) => { if (f.fuer) return `${f.fuer} ${fahrerVon(v, f.fuer).name}: ${URTEIL[f.urteil.art] || R.strafeText(f.urteil)}`; const g = f.gegen && v.beteiligte.find((x) => x.nr === f.gegen); return `${URTEIL[f.urteil.art] || R.strafeText(f.urteil)}${g ? ` gegen ${g.nr} ${g.name}` : ""}`; };
const entschieden = (v) => v.faelle.every((f) => f.urteil);

// Stand im Cockpit für die Liste in RaceWarden. eigene: was der Steward gerade abgegeben hat, seine Notizen ziehen im Cockpit nach.
async function fuerRaceWarden(rennen, aufzeichnung, s, eigene) {
  const liste = (await zuRennen(rennen)).filter((v) => v.aufzeichnung === aufzeichnung);
  for (const v of eigene ? liste.filter((x) => !entschieden(x)) : []) {
    const n = notizenAus(eigene, v), war = (v.notizen || {})[s.id] || {};
    if (!n || (n.text === (war.text || "") && JSON.stringify(n.autos) === JSON.stringify(war.autos || {}))) continue;
    await aendern(rennen, v.id, (x) => notizSetzen(x, s, n)).catch((e) => { if (!(e instanceof Hinweis)) throw e; });
  }
  return liste.map((v) => ({
    id: v.id, session: v.session, t: v.t, tEnde: v.tEnde, autos: v.autos, manuell: !!v.manuell, von: v.von.name, stimmen: Math.max(...v.faelle.map((f) => f.stimmen.length)), entschieden: entschieden(v),
    urteil: v.faelle.filter((f) => f.urteil).map((f) => urteilText(v, f)).join(", "),
    tickets: v.faelle.filter((f) => f.fuer).map((f) => ({ nr: f.fuer, stimmen: f.stimmen.length, urteil: f.urteil ? URTEIL[f.urteil.art] || R.strafeText(f.urteil) : "" })),
  }));
}

/* ---------- Cockpit ---------- */
const fahrerVon = (v, nr) => {
  const f = v.beteiligte.find((x) => x.nr === String(nr || ""));
  if (!f) throw new Hinweis("Bitte wähle aus, gegen welchen Fahrer.");
  return f;
};
const fallVon = (v, id) => {
  const f = v.faelle.find((x) => x.id === String(id));
  if (!f) throw new Hinweis("Diesen Fall gibt es nicht mehr.");
  return f;
};
// Beteiligt ist, wer im Vorfall steckt, und wer nur in der Nähe war, sobald jemand gegen ihn stimmt.
const beteiligt = (v, discordId) => v.beteiligte.some((x) => x.discordId === discordId && (!x.nahe || v.faelle.some((f) => f.fuer === x.nr || f.gegen === x.nr || f.stimmen.some((y) => y.gegen === x.nr))));

// Gleich ist eine Stimme nur, wenn Entscheidung und Fahrer übereinstimmen.
function mehrheit(stimmen) {
  const m = R.mehrheit(stimmen.map((x) => ({ ...x, art: `${x.art}|${x.gegen || ""}` })));
  if (!m) return null;
  const [art, gegen] = m.art.split("|");
  return { ...m, art, gegen };
}

const doppelt = (v, fall, nr) => { if (v.faelle.some((f) => f !== fall && f.fuer === nr)) throw new Hinweis("Für diesen Fahrer gibt es in diesem Vorfall ein eigenes Ticket. Stimmt bitte dort ab."); if (v.faelle.some((f) => f !== fall && f.urteil && f.gegen === nr)) throw new Hinweis("Gegen diesen Fahrer habt ihr in diesem Vorfall schon entschieden."); };
function stimmen(v, fallId, wer, e) {
  const f = fallVon(v, fallId), stimme = R.pruefeStimme(e);
  if (f.urteil) throw new Hinweis("Darüber ist schon entschieden.");
  if (stimme.art !== "kein-vergehen") { stimme.gegen = fahrerVon(v, f.fuer || e.gegen).nr; doppelt(v, f, stimme.gegen); }
  R.stimmeSetzen(f, wer, stimme);
}
function fallNeu(v) {
  if (v.faelle.length >= Math.min(MAX_FAELLE, v.beteiligte.length)) throw new Hinweis("Mehr Fahrer gibt es in diesem Vorfall nicht.");
  if (v.faelle.some((f) => !f.urteil && !f.stimmen.length)) throw new Hinweis("Es gibt schon einen Fall ohne Stimme. Stimmt zuerst dort ab.");
  v.faelle.push({ id: String(Math.max(...v.faelle.map((f) => +f.id)) + 1), stimmen: [], urteil: null });
}
function fallWeg(v, id) {
  const f = fallVon(v, id);
  if (f.stimmen.length || f.urteil || v.faelle.length < 2) throw new Hinweis("Entfernen geht nur, solange niemand abgestimmt hat.");
  v.faelle = v.faelle.filter((x) => x !== f);
}

// Der entschiedene Report zu einem Urteil mit Folgen. Die Kennung steht fest, damit nie zwei Strafen für denselben Fall entstehen.
const reportId = (v, f) => `rw-${v.id}-${f.id}`;
function alsReport(v, f, gegen, urteil) {
  return {
    id: reportId(v, f), quelle: "racewarden", vorfall: v.id, rennen: v.rennen, rennenTitel: v.rennenTitel, serie: v.serie, serieName: v.serieName, serieFarbe: v.serieFarbe, start: v.start, erstellt: urteil.zeit,
    von: { discordId: "", name: "Rennleitung", cust: "" }, gegen: { discordId: gegen.discordId, name: gegen.name, cust: gegen.cust },
    session: v.art, zeitstempel: zeitText(v.t), stelle: v.runde > 0 ? `Runde ${v.runde}` : "", beschreibung: `Von der Rennleitung untersuchter Vorfall: ${v.titel}.`, clip: "",
    stimmen: f.stimmen.map(({ gegen: _, ...x }) => x), status: "entschieden", notizen: "", urteil, endgueltig: false,
  };
}
// Ändert ein Liga-Admin später das Urteil im Report, steht es auch hier richtig.
async function nachziehen(report) {
  if (report.quelle !== "racewarden") return;
  await aendern(report.rennen, report.vorfall, (v) => { const f = v.faelle.find((x) => reportId(v, x) === report.id); if (f) f.urteil = report.urteil; }).catch((e) => { if (!(e instanceof Hinweis)) throw e; });
}

const sekunden = (z) => String(z || "").split(":").reduce((n, x) => n * 60 + Number(x), 0);
// Reports von Fahrern, die denselben Vorfall meinen könnten: beide beteiligt, oder einer davon zur selben Zeit
function passendeReports(v, reports) {
  const dabei = (p) => !!p.cust && v.beteiligte.some((x) => x.cust === String(p.cust));
  return reports.filter((r) => r.rennen === v.rennen && r.quelle !== "racewarden" && (!r.session || r.session === v.art)).filter((r) => {
    const a = dabei(r.von), b = dabei(r.gegen), nah = r.zeitstempel && Math.abs(sekunden(r.zeitstempel) - v.t) <= 60;
    return (a && b) || (nah && (a || b));
  }).map((r) => ({ id: r.id, von: r.von.name, gegen: r.gegen.name, ort: R.vorfallOrt(r), urteil: r.urteil ? URTEIL[r.urteil.art] || R.strafeText(r.urteil) : "" }));
}

// Was das Cockpit bekommt. Wer selbst beteiligt ist, sieht weder Notizen noch Stimmen noch ein internes Ergebnis.
function sicht(v, s, reports) {
  const ich = beteiligt(v, s.id), { notizen, faelle, von, ...rest } = v;
  return {
    ...rest, von: von.name, zeit: zeitText(v.t), ichBeteiligt: ich, entschieden: entschieden(v),
    reports: ich ? [] : passendeReports(v, reports),
    notizen: ich ? [] : Object.entries(notizen || {}).map(([id, n]) => ({ name: n.name, ich: id === s.id, text: n.text || "", cockpit: n.cockpit || "", autos: n.autos || {} })),
    faelle: faelle.map((f) => {
      if (ich) return { id: f.id, fuer: f.fuer || "", urteil: null, stimmen: { anzahl: 0, noetig: R.STIMMEN_NOETIG, eigene: null, liste: null, mehrheit: null } };
      const eigene = f.stimmen.find((x) => x.von === s.id) || null;
      return { id: f.id, fuer: f.fuer || "", gegen: f.gegen || "", urteil: f.urteil, report: f.urteil && f.urteil.art !== "kein-vergehen" || f.reportId ? reportId(v, f) : "",
        stimmen: { anzahl: f.stimmen.length, noetig: R.STIMMEN_NOETIG, eigene, liste: eigene || f.urteil ? f.stimmen.map(({ von: _, ...x }) => x) : null, mehrheit: eigene ? mehrheit(f.stimmen) : null } };
    }),
  };
}
const fuerCockpit = async (s, reports) => (await alle(true)).map((v) => sicht(v, s, reports)).sort((a, b) => String(b.start).localeCompare(String(a.start)) || a.session - b.session || a.t - b.t);

// Solange ein Vorfall offen ist, bleibt das Ergebnis vorläufig, genau wie bei einem offenen Report.
const mitOffenen = async (reports, frisch) => [...reports, ...(await alle(frisch)).filter((v) => !entschieden(v)).map((v) => ({ serie: v.serie, start: v.start, urteil: null }))];

async function stand() {
  const d = await blobList(V);
  return `${d.length}:${d.map((b) => b.uploadedAt).sort().pop() || ""}`;
}
async function derSerieLoeschen(serieId) {
  const weg = (await alle(true)).filter((v) => v.serie === serieId).map((v) => pfad(v.rennen, v.id));
  if (weg.length) await blobDelete(weg);
  verwerfen();
}

module.exports = { senden, entfernen, ticketAnlegen, ticketEntfernen, fuerRaceWarden, lesen, aendern, notizSetzen, beteiligt, fahrerVon, fallVon, mehrheit, doppelt, stimmen, fallNeu, fallWeg, alsReport, nachziehen, zeitText, fuerCockpit, mitOffenen, stand, derSerieLoeschen };
