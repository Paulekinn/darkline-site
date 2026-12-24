// Protokoll der Befehle aus Flagline: Wer hat im Rennen was ausgelöst? Dient als Beleg, deshalb gibt es kein Ändern und kein Löschen von Hand.
//   liga/daten/flagline-protokoll/<Zeit>~<Aufzeichnung>~<Discord-ID>~<Kennung>.json
// Der Name kommt aus der geprüften Anmeldung und die Uhrzeit vom Server, nie aus dem Programm.
// Jedes angemeldete Flagline meldet außerdem, wenn iRacing Gelb oder Grün zeigt. So fällt auch ein Safety Car auf, das niemand über Flagline ausgelöst hat.
const { blobPutWenn, blobDelete, blobList, blobInhalte } = require("./blob");
const D = require("./liga-daten");
const Pdf = require("./liga-strafen-pdf");

const PREFIX = "liga/daten/flagline-protokoll/";
const TAGE = 180;
const JE_AUFRUF = 50;
const SPAETESTENS_S = 7 * 86400;      // so lange darf ein Eintrag ohne Internet liegen bleiben
const GELB_NACH_S = 20;               // so lange nach dem Befehl gilt die gelbe Flagge als seine Folge
const BEFEHLE = {
  sc: "Gelb ausgelöst, Safety Car raus", sc_ende: "Safety Car reingeholt", sc_plus: "Safety Car eine Runde länger", chat_aus: "Chat ausgeschaltet, Text und Voice",
  auf: "Ansage „Boxenfenster offen“", zu: "Ansage „Boxenfenster geschlossen“",
  q_frei: "Quali: Anstellen erlaubt", q_ende: "Quali: Runde beenden angesagt",
  cockpit: "Vorfall ins Cockpit geschickt", cockpit_weg: "Vorfall aus dem Cockpit zurückgeholt",
  start: "Rennstart für das Boxenfenster von Hand gesetzt", start_weg: "Rennstart von Hand zurückgenommen", reifen: "Reifenwechsel von Hand bestätigt", reifen_weg: "Bestätigten Reifenwechsel zurückgenommen",
  nachricht: "Nachricht an einen Fahrer", dt: "Drive-Through vergeben", sg: "Stop-and-Go 10 Sekunden vergeben", dq: "Fahrer disqualifiziert", raus: "Fahrer vom Server entfernt", strafe_weg: "Strafe zurückgenommen", ende: "Fahrer ans Ende der Schlange geschickt",
};
const STRAFEN = ["dt", "sg", "dq", "raus"];
// Das meldet Flagline selbst, sobald sich die schwarze Flagge ändert. Es ist keine Handlung einer Person.
const FOLGEN = { strafe_fertig: "Strafe erledigt, schwarze Flagge ist weg", strafe_ohne: "Keine schwarze Flagge nach der Strafe gesehen", strafe_dq: "Strafe nicht erledigt, Fahrer disqualifiziert" };
const GESEHEN = ["gelb", "gruen"];
const MUSTER = new RegExp(`^${PREFIX}(\\d{15})~([a-f0-9]{24})~(\\d+)~([a-f0-9]{16})\\.json$`);

const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const dauer = (s) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(Math.floor(s) % 60).padStart(2, "0")}`;
const berlin = (ms, mehr) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric", ...mehr }).format(new Date(ms));
const mitUhr = (ms) => berlin(ms, { hour: "2-digit", minute: "2-digit", second: "2-digit" });

function pruefe(e) {
  if (!e || typeof e !== "object" || !(Object.prototype.hasOwnProperty.call(BEFEHLE, e.art) || Object.prototype.hasOwnProperty.call(FOLGEN, e.art) || GESEHEN.includes(e.art))) return null;
  if (!/^[a-f0-9]{16}$/.test(String(e.id || "")) || !/^[a-f0-9]{24}$/.test(String(e.aufzeichnung || "")) || !Number.isInteger(e.session) || !Number.isFinite(e.t)) return null;
  return {
    art: e.art, rennen: D.istId(e.rennen) ? e.rennen : "", strecke: text(e.strecke, 80), session: Math.min(99, Math.max(0, e.session)), sessionName: text(e.sessionName, 30),
    t: Math.min(1e6, Math.max(0, e.t)), auto: e.auto === true, bei: text(e.bei, 220), programm: text(e.programm, 12),
  };
}

// Nimmt neue Einträge an. Derselbe Eintrag ein zweites Mal ändert nichts, vorhandene werden nie überschrieben.
async function annehmen(b, s, jetzt = Date.now()) {
  const da = [], liste = (Array.isArray(b.eintraege) ? b.eintraege : []).slice(0, JE_AUFRUF);
  const schon = liste.length ? new Set((await blobList(PREFIX)).map((z) => MUSTER.exec(z.pathname)).filter((m) => m && m[3] === s.id).map((m) => m[4])) : new Set();
  for (const roh of liste) {
    const e = pruefe(roh), id = String((roh || {}).id || "");
    if (e && !schon.has(id)) {
      const vor = Math.min(SPAETESTENS_S, Math.max(0, Number(roh.vor) || 0)), zeit = Math.round(jetzt - vor * 1000);
      await blobPutWenn(`${PREFIX}${String(zeit).padStart(15, "0")}~${roh.aufzeichnung}~${s.id}~${id}.json`, JSON.stringify({ name: s.name, rolle: s.rolle, ...e, empfangen: jetzt }), "application/json", null);
    }
    da.push(id);      // auch Unbrauchbares bestätigen, sonst schickt das Programm es endlos
  }
  return { da };
}

async function alle(aufzeichnung, jetzt = Date.now()) {
  return (await blobInhalte(PREFIX)).map(([p, inhalt]) => {
    const m = MUSTER.exec(p);
    if (!m || Number(m[1]) < jetzt - TAGE * 864e5 || (aufzeichnung && m[2] !== aufzeichnung)) return null;
    try { return { ...JSON.parse(inhalt), zeit: Number(m[1]), aufzeichnung: m[2], person: m[3] }; } catch (e) { return null; }
  }).filter(Boolean).sort((a, b) => a.zeit - b.zeit);
}

// Macht aus den Meldungen aller PCs eine Liste zum Lesen, das Älteste zuerst.
function zeilen(eintraege) {
  const flaggen = [];
  eintraege.filter((e) => GESEHEN.includes(e.art)).forEach((e) => {
    const f = flaggen.find((x) => x.art === e.art && x.session === e.session && Math.abs(x.t - e.t) < 6);
    if (!f) flaggen.push({ ...e, von: [e.name] });
    else { if (!f.von.includes(e.name)) f.von.push(e.name); f.t = Math.min(f.t, e.t); f.zeit = Math.min(f.zeit, e.zeit); }
  });
  const befehle = eintraege.filter((e) => !GESEHEN.includes(e.art));
  // Jeder Befehl erklärt nur die erste gelbe Flagge danach. Kommt kurz darauf noch eine, war das jemand anderes.
  flaggen.sort((a, b) => a.t - b.t);
  const folge = new Map(befehle.filter((e) => e.art === "sc").map((e) => [e, flaggen.find((f) => f.art === "gelb" && f.session === e.session && f.t >= e.t - 3 && f.t <= e.t + GELB_NACH_S)]));
  const erklaert = new Set(folge.values());
  const basis = (e) => ({ nr: e.session, s: e.t, zeit: new Date(e.zeit).toISOString(), session: e.sessionName, t: dauer(e.t) });
  const spaet = (e) => (e.empfangen - e.zeit > 60e3 ? `Erst um ${berlin(e.empfangen, { hour: "2-digit", minute: "2-digit" })} Uhr übertragen.` : "");
  const aus = befehle.map((e) => {
    if (FOLGEN[e.art]) return { ...basis(e), ms: e.zeit, wer: "", rolle: "", was: FOLGEN[e.art], hinweis: [e.bei, `Gemeldet vom Flagline von ${e.name}.`, spaet(e)].filter(Boolean).join(" "), art: "ablauf" };
    const f = folge.get(e);
    const hinweis = [e.auto && "Von Flagline selbst geschickt, eingeschaltet auf dem PC dieses Stewards.", e.bei,
      e.art === "sc" && (f ? `iRacing zeigte bei ${dauer(f.t)} Gelb.` : "iRacing hat danach keine gelbe Flagge gemeldet."), spaet(e)].filter(Boolean).join(" ");
    return { ...basis(e), ms: e.zeit, wer: e.name, rolle: e.rolle === "steward" ? "Steward" : "Rennleitung", was: BEFEHLE[e.art], hinweis, art: e.art === "sc" ? "gelb" : STRAFEN.includes(e.art) ? "strafe" : "befehl" };
  });
  flaggen.forEach((f) => {
    if (erklaert.has(f)) return;
    const gesehen = `Gemeldet vom Flagline von ${f.von.join(", ")}.`;
    aus.push(f.art === "gelb"
      ? { ...basis(f), ms: f.zeit, wer: "Unbekannt", rolle: "", was: "Gelbe Flagge ohne Befehl aus Flagline", hinweis: `Direkt in iRacing ausgelöst, von iRacing selbst oder aus einer alten Version von Flagline. ${gesehen}`, art: "fremd" }
      : { ...basis(f), ms: f.zeit, wer: "", rolle: "", was: "Wieder Grün", hinweis: "", art: "ablauf" });
  });
  // Nach der Rennzeit: Die Uhrzeiten mehrerer PCs können sich um Sekundenbruchteile überholen
  return aus.sort((a, b) => a.nr - b.nr || a.s - b.s || a.ms - b.ms).map(({ ms, nr, s, ...z }) => z);
}

function kopf(eintraege, kat) {
  const erster = eintraege[0], id = (eintraege.find((e) => e.rennen) || {}).rennen, r = id && kat.rennen.find((x) => x.id === id), serie = r && kat.serien.find((x) => x.id === r.serie);
  return { aufzeichnung: erster.aufzeichnung, titel: r ? r.titel || r.strecke || "Rennen" : "Ohne Ligarennen", serie: serie ? serie.name : "", strecke: erster.strecke, beginn: new Date(erster.zeit).toISOString() };
}

// Alle Rennen mit ihren Einträgen, das neueste zuerst
async function ansicht(kat) {
  const je = new Map();
  (await alle()).forEach((e) => je.set(e.aufzeichnung, [...(je.get(e.aufzeichnung) || []), e]));
  return [...je.values()].map((l) => ({ ...kopf(l, kat), zeilen: zeilen(l) })).sort((a, b) => b.beginn.localeCompare(a.beginn));
}

/* ---------- PDF ---------- */
const SPALTEN = [["Uhrzeit", 92], ["Session", 70], ["Zeit in Session", 66], ["Wer", 130], ["Was", 180], ["Hinweis", 224]];
function pdf(k, liste, wer, jetzt = Date.now()) {
  const { dokument, umbrechen, SCHWARZ, GRAU, ROT, RAND, BREIT } = Pdf;
  const name = [k.titel, k.serie].filter(Boolean).join(", "), tag = berlin(k.beginn);
  const d = dokument(`Flagline-Protokoll ${name}, ${tag}`, `DSRS · Flagline-Protokoll · ${name} · ${tag}`);
  const absatz = (t, groesse, farbe) => umbrechen(t, BREIT, groesse).forEach((z) => { d.text(z, RAND, d.y, { groesse, farbe }); d.y += groesse * 1.4; });
  d.y += d.logo(RAND, d.y, 200) + 14;
  d.text("Flagline-Protokoll", RAND, d.y, { groesse: 18, fett: true });
  d.y += 25;
  umbrechen(`${name} · ${k.strecke} · ${tag}`, BREIT, 11, true).forEach((z) => { d.text(z, RAND, d.y, { groesse: 11, fett: true }); d.y += 15; });
  d.y += 3;
  absatz(`Erstellt am ${mitUhr(jetzt)} Uhr von ${wer}. Maßgeblich ist das Protokoll im Cockpit.`, 9, GRAU);
  absatz("Die Namen stammen aus der Anmeldung mit Discord, die Uhrzeiten von der Ligaseite (deutsche Zeit). Einträge lassen sich im Cockpit weder ändern noch löschen. Befehle, die jemand direkt in iRacing eintippt, kann Flagline keiner Person zuordnen. Eine gelbe Flagge ohne Befehl aus Flagline ist deshalb eigens markiert.", 9, GRAU);
  d.y += 8;
  const tabelle = () => {
    d.flaeche(RAND, d.y, BREIT, 16, "0.1 0.1 0.1");
    let x = RAND;
    SPALTEN.forEach(([t, b]) => { d.text(t, x + 4, d.y + 4.5, { groesse: 7.5, fett: true, farbe: "1 1 1" }); x += b; });
    d.y += 16;
  };
  tabelle();
  liste.forEach((z) => {
    const rot = ["gelb", "fremd", "strafe"].includes(z.art);
    const felder = [mitUhr(z.zeit), z.session || "–", z.t, z.wer ? `${z.wer}${z.rolle ? ` (${z.rolle})` : ""}` : "–", z.was, z.hinweis || "–"].map((t, s) => umbrechen(t, SPALTEN[s][1] - 8, 8.5, s === 3 || s === 4));
    const h = Math.max(...felder.map((f) => f.length)) * 10.5 + 7;
    if (d.platz(h)) tabelle();
    let x = RAND;
    felder.forEach((f, s) => { f.forEach((t, n) => d.text(t, x + 4, d.y + 4 + n * 10.5, { fett: s === 3 || s === 4, farbe: rot && s === 4 ? ROT : SCHWARZ })); x += SPALTEN[s][1]; });
    d.y += h;
    d.linie(d.y);
  });
  return d.fertig();
}

async function pdfSenden(req, res, s, kat) {
  const nr = String((req.query || {}).aufzeichnung || "");
  const liste = /^[a-f0-9]{24}$/.test(nr) ? await alle(nr) : [];
  if (!liste.length) return res.status(404).json({ error: "Zu diesem Rennen gibt es kein Protokoll." });
  const k = kopf(liste, kat);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="Flagline-Protokoll_${k.titel.normalize("NFD").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "Rennen"}_${new Date(k.beginn).toISOString().slice(0, 10)}.pdf"`);
  return res.status(200).send(pdf(k, zeilen(liste), s.name));
}

async function aufraeumen(jetzt = Date.now()) {
  const alt = (await blobList(PREFIX)).map((z) => z.pathname).filter((p) => { const m = MUSTER.exec(p); return m && Number(m[1]) < jetzt - TAGE * 864e5; });
  if (alt.length) await blobDelete(alt);
}

module.exports = { annehmen, ansicht, zeilen, pdf, pdfSenden, aufraeumen, PREFIX, TAGE };
