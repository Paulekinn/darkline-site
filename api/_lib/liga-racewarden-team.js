// Gemeinsame Liste der Stewards in RaceWarden: Vorfälle, Haken und Notizen eines Rennens. Nur für Stewards und Rennleitung, Fahrer sehen davon nichts.
//   liga/daten/racewarden/<rennen>/<discordId>~<geraet>.json        was dieser Steward auf diesem PC festgehalten hat
//   liga/daten/racewarden-da/<rennen>/<discordId>~<geraet>.json     wer gerade da ist, welchen Vorfall er offen hat und welche Ansagen von diesem PC schon raus sind
//   liga/daten/racewarden-zu/<aufzeichnung>.json                    zu welchem Ligarennen eine Aufzeichnung gehört. Wählt einer das Rennen, finden es die anderen von selbst
// Jeder PC schreibt nur seine eigene Datei, deshalb kann niemand die Einträge eines anderen überschreiben. Zusammengeführt wird in RaceWarden.
const crypto = require("crypto");
const { blobPut, blobGet, blobDelete, blobList, blobInhalte } = require("./blob");
const D = require("./liga-daten");
const Vorfaelle = require("./liga-vorfaelle");

const LISTE = "liga/daten/racewarden/";
const DA = "liga/daten/racewarden-da/";
const ZU = "liga/daten/racewarden-zu/";
const DA_S = 150;            // so lange gilt jemand nach dem letzten Lebenszeichen als anwesend
const BEHALTEN_TAGE = 90;
const MAX_VORFAELLE = 600;
const MAX_ZEICHEN = 700e3;

const text = (v, max) => String(v ?? "").trim().slice(0, max);
const zahl = (v, von, bis) => (typeof v === "number" && Number.isFinite(v) ? Math.min(bis, Math.max(von, v)) : von);
const objekt = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const NUMMER = /^\d{1,4}$/;
const kennung = (pfad) => crypto.createHash("sha256").update(pfad).digest("hex").slice(0, 12);

const jeAuto = (o, wert) => Object.fromEntries(Object.entries(objekt(o)).filter(([nr]) => NUMMER.test(nr)).slice(0, 80).map(([nr, x]) => [nr, wert(x)]).filter(([, x]) => x !== null));
const auto = (a) => {
  const x = objekt(a), k = objekt(x.kontakt);
  return {
    gruende: Object.fromEntries(Object.entries(objekt(x.gruende)).filter(([g, t]) => /^[a-z]{2,20}$/.test(g) && Number.isFinite(t)).slice(0, 12)),
    punkte: zahl(x.punkte, 0, 999), punkteStand: zahl(x.punkteStand, 0, 999), runde: zahl(x.runde, -1, 9999), vierX: x.vierX === true,
    ...("kontakt" in x ? { kontakt: NUMMER.test(k.auto) ? { auto: k.auto, m: zahl(k.m, 0, 99) } : null } : {}),
  };
};

// Baut jeden Eintrag neu auf. Was hier nicht steht, wird nicht gespeichert.
function pruefeVorfall(e, jetzt) {
  const v = objekt(e);
  if (!Number.isInteger(v.session) || v.session < 0 || v.session > 99 || !Number.isFinite(v.t)) return null;
  const wann = (z) => zahl(z, 0, jetzt);        // niemand kann in der Zukunft abhaken und damit alle späteren Haken übertrumpfen
  const status = Array.isArray(v.status) && ["offen", "pruefen", "erledigt"].includes(v.status[0]) ? [v.status[0], wann(v.status[1])] : null;
  const notiz = text(v.notiz, 1000);
  return {
    session: v.session, typ: text(v.typ, 30), t: zahl(v.t, 0, 1e6), tEnde: zahl(v.tEnde, 0, 1e6), runde: zahl(v.runde, -1, 9999), pct: zahl(v.pct, 0, 1), stufe: zahl(v.stufe, 1, 3),
    massencrash: v.massencrash === true, manuell: v.manuell === true, autos: jeAuto(v.autos, auto), nahe: (Array.isArray(v.nahe) ? v.nahe : []).filter((n) => NUMMER.test(n)).slice(0, 80),
    haken: jeAuto(v.haken, (h) => (Array.isArray(h) ? [h[0] === true, wann(h[1])] : null)), notizen: jeAuto(v.notizen, (n) => text(n, 1100) || null),
    ...(status ? { status } : {}), ...(notiz ? { notiz } : {}),
  };
}

// „Chat aus“ und die Ansagen zu Boxenfenster und Quali gelten für alle. Die PCs schicken das Alter in Sekunden, weil ihre Uhren verschieden gehen.
const ANSAGEN = ["chat_aus", "auf", "bald", "zu", "q_frei", "q_ende", "q_zeit"];
const QUALI_ARTEN = ["klasse", "klasse_um", "wertung", "wertung_um", "alle"];
const qualiFelder = (x) => (x.was.startsWith("q_") ? { gruppe: text(x.gruppe, 40), min: zahl(x.min, 1, 240), art: QUALI_ARTEN.includes(x.art) ? x.art : "klasse", ...(Number.isFinite(x.start) ? { start: zahl(x.start, 0, 86400) } : {}) } : {});
const pruefeAnsagen = (liste, jetzt) => (Array.isArray(liste) ? liste : []).slice(-30).map(objekt).filter((x) => ANSAGEN.includes(x.was) && Number.isInteger(x.session) && x.session >= 0 && x.session <= 99 && Number.isFinite(x.t))
  .map((x) => ({ was: x.was, session: x.session, t: zahl(x.t, 0, 1e6), auto: x.auto === true, zeit: jetzt - zahl(x.vor, 0, 1e7), ...qualiFelder(x) }));

async function aufraeumen() {
  const grenze = Date.now() - BEHALTEN_TAGE * 864e5;
  const alt = (await Promise.all([blobList(LISTE), blobList(DA), blobList(ZU)])).flat().filter((d) => Date.parse(d.uploadedAt) < grenze).map((d) => d.pathname);
  if (alt.length) await blobDelete(alt);
}

// Alle Listen zu einer Aufzeichnung mit ihrem Steward, für die Notizen an einem Vorfall im Cockpit
const listen = async (rennen, aufzeichnung) => (await blobInhalte(`${LISTE}${rennen}/`)).map(([p, t]) => ({ wer: { id: p.split("/").pop().split("~")[0] }, ...JSON.parse(t) }))
  .filter((x) => x.aufzeichnung === aufzeichnung).map((x) => ({ wer: { ...x.wer, name: x.name }, vorfaelle: x.vorfaelle }));

const AUFZEICHNUNG = /^[\w-]{3,120}$/;
const gehoertZu = async (aufzeichnung) => (AUFZEICHNUNG.test(String(aufzeichnung || "")) ? JSON.parse((await blobGet(`${ZU}${aufzeichnung}.json`)) || "{}").rennen || null : null);

// Ein Aufruf für alles: eigene Einträge abgeben, geänderte der anderen abholen, zeigen wer da ist und was im Cockpit liegt.
module.exports = async (b, s) => {
  if (!D.istId(b.rennen) || !/^[a-f0-9]{16}$/.test(String(b.geraet || "")) || !AUFZEICHNUNG.test(String(b.aufzeichnung || ""))) throw new D.Hinweis("Bitte wähle ein Rennen aus.");
  const jetzt = Date.now() / 1000, eigene = `${s.id}~${b.geraet}.json`, ordner = `${LISTE}${b.rennen}/`, da = `${DA}${b.rennen}/`;
  const vorfaelle = Array.isArray(b.vorfaelle) ? b.vorfaelle.slice(0, MAX_VORFAELLE).map((v) => pruefeVorfall(v, jetzt)).filter(Boolean) : null;
  if (vorfaelle) {
    const inhalt = JSON.stringify({ name: s.name, aufzeichnung: b.aufzeichnung, vorfaelle });
    if (inhalt.length > MAX_ZEICHEN) throw new D.Hinweis("Die Liste ist zu groß zum Teilen.");
    if ((await blobGet(ordner + eigene)) === null) {
      if (!(await D.katalog(true, true)).rennen.some((r) => r.id === b.rennen)) throw new D.Hinweis("Dieses Rennen gibt es nicht mehr. Bitte wähle ein anderes.");
      await aufraeumen();
    }
    await blobPut(ordner + eigene, inhalt, "application/json");
    if ((await gehoertZu(b.aufzeichnung)) !== b.rennen) await blobPut(`${ZU}${b.aufzeichnung}.json`, JSON.stringify({ rennen: b.rennen }), "application/json");
  }
  const o = objekt(b.offen);
  const offen = Number.isInteger(o.session) && Number.isFinite(o.t) ? { session: o.session, t: o.t, autos: (Array.isArray(o.autos) ? o.autos : []).filter((n) => NUMMER.test(n)).slice(0, 80), manuell: o.manuell === true } : null;
  await blobPut(da + eigene, JSON.stringify({ name: s.name, aufzeichnung: b.aufzeichnung, zeit: jetzt, offen, ansagen: pruefeAnsagen(b.ansagen, jetzt), auto: Number.isFinite(b.auto) ? jetzt - zahl(b.auto, 0, 1e9) : null }), "application/json");

  const [dateien, anwesend, cockpit] = await Promise.all([blobList(ordner), blobInhalte(da), Vorfaelle.fuerRaceWarden(b.rennen, b.aufzeichnung, s, vorfaelle)]);
  const kennt = objekt(b.kennt), fremd = dateien.filter((d) => d.pathname !== ordner + eigene);
  const andere = await Promise.all(fremd.map(async (d) => {
    const id = kennung(d.pathname);
    if (kennt[id] === d.uploadedAt) return { id, stand: d.uploadedAt };
    const x = JSON.parse((await blobGet(d.pathname)) || "{}");
    // Eine andere Aufzeichnung: Dieser Steward hat wohl das falsche Rennen gewählt oder schaut ein anderes Replay
    return { id, stand: d.uploadedAt, name: x.name || "", vorfaelle: x.aufzeichnung === b.aufzeichnung ? x.vorfaelle : [] };
  }));
  const uebrige = anwesend.filter(([p]) => p !== da + eigene).map(([, t]) => JSON.parse(t)).filter((x) => x.aufzeichnung === b.aufzeichnung);
  // Nur einer sagt von selbst an: wer es zuletzt eingeschaltet hat und noch da ist
  const ansager = uebrige.filter((x) => Number.isFinite(x.auto) && jetzt - x.zeit < DA_S).sort((x, y) => y.auto - x.auto)[0];
  return {
    ansagen: uebrige.flatMap((x) => (x.ansagen || []).map(({ zeit, ...a }) => ({ ...a, vor: Math.max(0, jetzt - zeit), name: x.name }))),
    ansager: ansager ? { name: ansager.name, vor: Math.max(0, jetzt - ansager.auto) } : null,
    jetzt: Date.now() / 1000, andere, cockpit,
    da: anwesend.filter(([p]) => !p.startsWith(`${da}${s.id}~`)).map(([, t]) => JSON.parse(t)).filter((x) => jetzt - x.zeit < DA_S).map((x) => ({ name: x.name, offen: x.aufzeichnung === b.aufzeichnung ? x.offen : null })),
  };
};
Object.assign(module.exports, { pruefeVorfall, pruefeAnsagen, listen, gehoertZu });
