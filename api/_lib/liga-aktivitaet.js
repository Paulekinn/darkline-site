// Wann war jemand aus Rennleitung oder Stewards zuletzt im Cockpit?
//   liga/daten/cockpit-aktivitaet.json   { <discordId>: { name, rolle, login, gesehen } }
// Gespeichert wird nur der letzte Zeitpunkt je Person, kein Verlauf. „Gesehen“ wird höchstens alle 10 Minuten geschrieben,
// damit nicht jeder Klick den Speicher beschreibt.
const D = require("./liga-daten");
const { blobGet } = require("./blob");

const PFAD = "liga/daten/cockpit-aktivitaet.json";
const ABSTAND_MS = 10 * 60e3;
// Je Server-Instanz: wann zuletzt geschrieben, damit nicht jede Anfrage erst die Datei liest
const zuletzt = new Map();

const eintrag = (alt, s, jetzt, login) => ({
  ...(alt || {}),
  name: s.name || (alt && alt.name) || "",
  rolle: s.rolle === "steward" ? "steward" : "leitung",
  gesehen: jetzt,
  ...(login ? { login: jetzt } : {}),
});

// Beim Login über Discord
async function login(s, jetzt = new Date().toISOString()) {
  if (!s || !D.istId(String(s.id || ""))) return;
  await D.jsonAendern(PFAD, (a) => ({ ...a, [s.id]: eintrag(a[s.id], s, jetzt, true) }), () => ({}));
  zuletzt.set(s.id, Date.parse(jetzt));
}

// Bei Anfragen im Cockpit, höchstens alle 10 Minuten
async function gesehen(s, jetzt = Date.now()) {
  if (!s || !D.istId(String(s.id || ""))) return;
  if (jetzt - (zuletzt.get(s.id) || 0) < ABSTAND_MS) return;
  zuletzt.set(s.id, jetzt);
  const iso = new Date(jetzt).toISOString();
  await D.jsonAendern(PFAD, (a) => {
    const alt = a[s.id];
    if (alt && alt.gesehen && jetzt - Date.parse(alt.gesehen) < ABSTAND_MS) return undefined;
    return { ...a, [s.id]: eintrag(alt, s, iso, false) };
  }, () => ({}));
}

async function lesen() {
  const t = await blobGet(PFAD);
  return t ? JSON.parse(t) : {};
}

module.exports = { login, gesehen, lesen, ABSTAND_MS };
