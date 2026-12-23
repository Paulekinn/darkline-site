// Updates für Flagline, das PC-Programm der Stewards. Die Exe liegt in Stücken im privaten Speicher, weil eine Anfrage auf Vercel höchstens 4,5 MB groß sein darf.
//   flagline/aktuell.json      { kopf, signatur, teile, von, am }   kopf ist der unterschriebene Text { nr, version, sha256, groesse, neu }
//   flagline/<nr>/<teil>       Stück der Exe
// Angenommen wird nur, was mit dem geheimen Schlüssel unterschrieben ist. Flagline prüft dieselbe Unterschrift noch einmal, bevor es sich austauscht.
const crypto = require("crypto");
const { blobPut, blobGet, blobGetBinaer, blobDelete, blobList } = require("./blob");
const D = require("./liga-daten");
const S = require("./flagline-schluessel");

const AKTUELL = "flagline/aktuell.json";
const STUECK = 2_400_000;
const HOECHSTENS = 40_000_000;
const pfad = (nr, teil) => `flagline/${nr}/${String(teil).padStart(2, "0")}`;
const istNr = (n) => Number.isSafeInteger(n) && n > 2e11 && n < 1e13;      // JJJJMMTTHHMM

const lesen = async () => JSON.parse((await blobGet(AKTUELL)) || "null");

function kopfPruefen(text, signatur) {
  let gut = false;
  try { gut = !!S.schluessel && crypto.verify("sha256", Buffer.from(String(text)), S.schluessel, Buffer.from(String(signatur), "base64")); } catch (e) { /* unlesbar */ }
  if (!gut) throw new D.Hinweis("Diese Datei ist nicht richtig unterschrieben. Nimm die Datei „Flagline-Update.flagline“ aus dem Ordner „fertig“.");
  return JSON.parse(text);
}

// Für das Programm: unterschriebener Kopf und Zahl der Stücke
async function stand() {
  const a = await lesen();
  return a ? { kopf: a.kopf, signatur: a.signatur, teile: a.teile } : {};
}
// Für das Cockpit
async function ansicht() {
  const a = await lesen();
  if (!a) return null;
  const k = JSON.parse(a.kopf);
  return { nr: k.nr, version: k.version || "", neu: k.neu, groesse: k.groesse, teile: a.teile, von: a.von, am: a.am };
}

async function teilSenden(req, res) {
  const { nr, teil } = req.query || {}, a = await lesen();
  const n = Number(teil);
  if (!a || String(JSON.parse(a.kopf).nr) !== String(nr) || !Number.isInteger(n) || n < 0 || n >= a.teile) return res.status(404).json({ error: "Diese Version gibt es nicht mehr. Bitte versuche es noch einmal." });
  const daten = await blobGetBinaer(pfad(nr, n));
  if (!daten) return res.status(404).json({ error: "Die neue Version ist unvollständig." });
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/octet-stream");
  res.end(daten);
}

async function teilSpeichern(b) {
  const k = kopfPruefen(b.kopf, b.signatur), daten = Buffer.from(String(b.daten || ""), "base64");
  if (!istNr(k.nr) || !(k.groesse > 0 && k.groesse <= HOECHSTENS)) throw new D.Hinweis("Diese Datei ist beschädigt.");
  if (!Number.isInteger(b.teil) || b.teil < 0 || b.teil >= Math.ceil(k.groesse / STUECK) || !daten.length || daten.length > STUECK) throw new D.Hinweis("Das Hochladen hat nicht geklappt. Bitte versuche es noch einmal.");
  const a = await lesen();
  if (a && JSON.parse(a.kopf).nr >= k.nr) throw new D.Hinweis("Diese oder eine neuere Version ist schon veröffentlicht.");
  await blobPut(pfad(k.nr, b.teil), daten, "application/octet-stream");
}

async function veroeffentlichen(b, wer) {
  const k = kopfPruefen(b.kopf, b.signatur), a = await lesen(), vorher = a ? JSON.parse(a.kopf).nr : 0;
  if (vorher >= k.nr) throw new D.Hinweis("Diese oder eine neuere Version ist schon veröffentlicht.");
  const teile = Math.ceil(k.groesse / STUECK), hash = crypto.createHash("sha256");
  let groesse = 0;
  for (let i = 0; i < teile; i++) {
    const t = await blobGetBinaer(pfad(k.nr, i));
    if (!t) throw new D.Hinweis("Das Hochladen war nicht vollständig. Bitte versuche es noch einmal.");
    groesse += t.length;
    hash.update(t);
  }
  if (groesse !== k.groesse || hash.digest("hex") !== k.sha256) throw new D.Hinweis("Die hochgeladene Datei ist beschädigt. Bitte versuche es noch einmal.");
  await blobPut(AKTUELL, JSON.stringify({ kopf: b.kopf, signatur: b.signatur, teile, von: wer, am: new Date().toISOString() }), "application/json");
  // Die vorige Version bleibt liegen, falls gerade jemand lädt. Ältere und abgebrochene Uploads verschwinden.
  const alt = (await blobList("flagline/")).map((x) => x.pathname).filter((p) => /^flagline\/\d+\//.test(p) && ![String(k.nr), String(vorher)].includes(p.split("/")[1]));
  if (alt.length) await blobDelete(alt).catch((e) => console.warn("Flagline aufräumen:", e.message));
}

module.exports = { STUECK, stand, ansicht, teilSenden, teilSpeichern, veroeffentlichen };
