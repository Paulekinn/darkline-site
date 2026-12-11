// Liga-Sperren: Ein gesperrter Fahrer kann sich nicht zu Seasons, Rennen oder Community-Rennen anmelden.
// Die Sperre liegt getrennt vom Fahrerprofil unter der Discord-ID. So gilt sie weiter, wenn das Profil gelöscht wird und sich jemand neu registriert.
//   liga/sperren/<discordId>.json  { grund, bis: "YYYY-MM-DD" | "", seit, von }
const { blobPut, blobGet, blobDelete, blobInhalte } = require("./blob");
const D = require("./liga-daten");
const { Hinweis } = D;

const PREFIX = "liga/sperren/";
const pfad = (discordId) => `${PREFIX}${D.brauchtId(discordId)}.json`;

// Heute in Berlin als YYYY-MM-DD. Eine Sperre „bis 20.12.“ gilt den ganzen 20. Dezember.
const heute = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
const aktiv = (sperre) => !!sperre && (!sperre.bis || sperre.bis >= heute());

async function lesen(discordId) {
  if (!D.istId(String(discordId || ""))) return null;
  const t = await blobGet(pfad(discordId));
  const s = t ? JSON.parse(t) : null;
  return aktiv(s) ? s : null;
}

// Alle laufenden Sperren als Map Discord-ID → Sperre, für die Fahrerliste im Cockpit
async function alle() {
  const liste = await blobInhalte(PREFIX).catch(() => []);
  return new Map(liste.map(([p, t]) => [p.slice(PREFIX.length).replace(/\.json$/, ""), JSON.parse(t)]).filter(([, s]) => aktiv(s)));
}

function pruefe(eingabe) {
  const grund = String(eingabe.grund || "").trim().slice(0, 300);
  if (!grund) throw new Hinweis("Bitte gib einen Grund für die Sperre an. Der Fahrer bekommt ihn zu sehen.");
  const bis = String(eingabe.bis || "").trim();
  if (bis && !/^\d{4}-\d{2}-\d{2}$/.test(bis)) throw new Hinweis("Bitte wähle ein gültiges Enddatum oder lass das Feld leer.");
  if (bis && bis < heute()) throw new Hinweis("Das Enddatum liegt in der Vergangenheit.");
  return { grund, bis };
}

async function setzen(discordId, eingabe, von) {
  const sperre = { ...pruefe(eingabe), seit: new Date().toISOString(), von: String(von || "") };
  await blobPut(pfad(discordId), JSON.stringify(sperre), "application/json");
  return sperre;
}
const aufheben = (discordId) => blobDelete([pfad(discordId)]);

const datumDe = (iso) => iso.split("-").reverse().join(".");
const dauerText = (s) => (s.bis ? `bis einschließlich ${datumDe(s.bis)}` : "bis auf Weiteres");
const sperrText = (s) => `⛔ Die Rennleitung hat dich ${dauerText(s)} für Anmeldungen in der Darkline Simracing Series gesperrt.\nGrund: ${s.grund}\nBestehende Anmeldungen klärt die Rennleitung mit dir. Bei Fragen melde dich im Discord bei der Rennleitung.`;
const aufhebText = () => "✅ Die Rennleitung hat deine Sperre aufgehoben. Du kannst dich wieder zu Seasons und Rennen anmelden: https://darklineperformance.de/fahrerbereich";
// Meldung im Fahrerbereich, wenn ein gesperrter Fahrer sich anmelden will
const hinweisText = (s) => `Du bist ${dauerText(s)} für Anmeldungen gesperrt. Grund: ${s.grund}`;

module.exports = { lesen, alle, setzen, aufheben, aktiv, sperrText, aufhebText, hinweisText, dauerText };
