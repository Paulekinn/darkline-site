// Verbindung für Flagline, das PC-Programm der Stewards. Es liest Rennen, Fahrer mit Wertung und Reports.
// Schreiben kann es nur in die gemeinsame Liste der Stewards (liga-racewarden-team.js) einzelne Vorfälle ins Cockpit schicken (liga-vorfaelle.js) und Befehle protokollieren (liga-flagline-protokoll.js), nie in Reports oder Urteile.
//
// Anmeldung:
//   1. Flagline öffnet im Browser ?r=racewarden&port=…&state=…&pruef=…   (pruef = SHA-256 eines Geheimnisses, das nur das Programm kennt)
//   2. Anmelden mit Discord wie im Cockpit, dann „Verbinden“ drücken
//   3. Der Browser geht mit einem Code (2 Minuten gültig) zurück an das Programm auf demselben PC
//   4. Flagline tauscht Code und Geheimnis gegen einen Schlüssel (30 Tage). Ein mitgelesener Code allein nützt nichts.
// Die Discord-Rolle wird bei jeder Abfrage geprüft. Wer sie verliert, hat sofort keinen Zugriff mehr.
const crypto = require("crypto");
const { appendCookie, readCookie, getLigaAdminSession, signieren, signiertLesen } = require("./session");
const D = require("./liga-daten");
const A = require("./liga-anmeldung");
const R = require("./liga-reports");
const Flagline = require("./liga-flagline");
const Protokoll = require("./liga-flagline-protokoll");
const { klassenFarbwert } = require("./liga-farben");

const TAGE = 30;
const KEKS = "rw_anfrage";
const jetztS = () => Math.floor(Date.now() / 1000);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const liste = (name) => String(process.env[name] || "").split(",").map((x) => x.trim()).filter(Boolean);

/* ---------- Seite im Browser ---------- */
function seite(res, code, titel, inhalt) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("X-Frame-Options", "DENY");
  return res.status(code).send(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${titel}</title>
<style>@font-face{font-family:Archivo;src:url(/assets/fonts/archivo-fa839703.woff2) format("woff2");font-weight:400 900;font-stretch:62% 125%}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#262b31;color:#f3f4f1;font:17px/1.5 Archivo,"Segoe UI",sans-serif;padding:24px}
main{max-width:480px;width:100%}h1{font-size:27px;line-height:1.2;margin:0 0 12px}p{margin:0 0 14px;color:#c6ccd2}strong{color:#f3f4f1}
ul{margin:0 0 22px;padding-left:20px;color:#c6ccd2}button,a.k{display:inline-block;font:inherit;font-weight:650;border:0;border-radius:5px;padding:12px 22px;background:#d3121b;color:#fff;cursor:pointer;text-decoration:none}
button:hover,a.k:hover{background:#b80f17}:focus-visible{outline:2px solid #ffcf33;outline-offset:3px}.klein{font-size:15px;margin:18px 0 0}</style></head><body><main>${inhalt}</main></body></html>`);
}

const FEHLER = {
  abgebrochen: "Du hast die Anmeldung bei Discord abgebrochen.",
  "keine-rolle": "Dein Discord-Konto hat keine Rolle als Steward oder Rennleitung. Bitte wende dich an einen Liga-Admin.",
  "kein-mitglied": "Du bist mit diesem Discord-Konto nicht auf unserem Server.",
};
const nochmal = (res, code, text) => seite(res, code, "Flagline", `<h1>Das hat nicht geklappt</h1><p>${esc(text)}</p><p>Drücke in Flagline noch einmal auf „Mit Discord anmelden“.</p>`);

// Nur Angaben, wie Flagline sie schickt. Zurück geht es immer an 127.0.0.1, nie an eine andere Adresse.
function anfrageLesen(q) {
  const port = Number(q.port);
  return Number.isInteger(port) && port >= 1024 && port <= 65535 && /^[\w-]{20,60}$/.test(String(q.state || "")) && /^[\w-]{43}$/.test(String(q.pruef || "")) ? { port, state: String(q.state), pruef: String(q.pruef) } : null;
}
const keksLesen = (req) => anfrageLesen(Object.fromEntries(new URLSearchParams(decodeURIComponent(readCookie(req, KEKS)))));

function verbindenSeite(req, res) {
  const q = req.query || {};
  if (q.fehler) return nochmal(res, 400, FEHLER[q.fehler] || "Die Anmeldung bei Discord ist fehlgeschlagen.");
  const neu = anfrageLesen(q);
  const anfrage = neu || keksLesen(req);
  if (!anfrage) return nochmal(res, 400, "Diese Seite öffnet Flagline von selbst.");
  if (neu) appendCookie(res, `${KEKS}=${encodeURIComponent(new URLSearchParams(neu).toString())}; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=900`);
  const s = getLigaAdminSession(req);
  if (!s) return res.redirect(302, "/api/discord-login?ziel=racewarden");
  return seite(res, 200, "Flagline verbinden", `<h1>Flagline verbinden?</h1><p>Du bist angemeldet als <strong>${esc(s.name)}</strong> (${s.rolle === "steward" ? "Steward" : "Rennleitung"}).</p>
<p>Flagline darf dann auf diesem PC:</p><ul><li>Rennen, gemeldete Fahrer und Reports lesen</li><li>Vorfälle, Haken und Notizen mit den anderen Stewards teilen, mit deinem Namen</li><li>Vorfälle ins Cockpit schicken, wenn du auf „Ins Cockpit“ drückst</li><li>Safety Car, Ansagen, Nachrichten an Fahrer, Strafen und andere Befehle mit deinem Namen und der Uhrzeit protokollieren, sichtbar für die Rennleitung</li></ul>
<form method="post" action="/api/liga?r=racewarden&amp;was=verbinden"><button>Verbinden</button></form><p class="klein">Abgestimmt und entschieden wird weiter nur im Cockpit.</p>`);
}

function gleicheHerkunft(req) {
  try { return new URL(req.headers.origin).host === (req.headers["x-forwarded-host"] || req.headers.host); } catch (e) { return false; }
}

function verbinden(req, res) {
  const s = getLigaAdminSession(req);
  const anfrage = keksLesen(req);
  if (!gleicheHerkunft(req) || !s || !anfrage) return nochmal(res, 400, "Die Anmeldung ist abgelaufen.");
  appendCookie(res, `${KEKS}=; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  const code = signieren("racewarden-code", { id: s.id, name: s.name, rolle: s.rolle === "steward" ? "steward" : "leitung", pruef: anfrage.pruef, exp: jetztS() + 120 });
  return res.redirect(303, `http://127.0.0.1:${anfrage.port}/verbunden?${new URLSearchParams({ code, state: anfrage.state })}`);
}

function tauschen(req, res) {
  const b = req.body && typeof req.body === "object" ? req.body : {};
  const c = signiertLesen("racewarden-code", b.code);
  const pruef = crypto.createHash("sha256").update(String(b.geheimnis || "")).digest("base64url");
  if (!c || c.pruef !== pruef) return res.status(400).json({ error: "Die Anmeldung ist abgelaufen. Bitte melde dich noch einmal an." });
  return res.status(200).json({ schluessel: signieren("racewarden", { id: c.id, name: c.name, rolle: c.rolle, team: true, exp: jetztS() + TAGE * 86400 }), name: c.name, rolle: c.rolle });
}

/* ---------- Zugang ---------- */
// Rolle in Discord, kurz gemerkt. null = Discord nicht erreichbar, dann gilt die Rolle aus der Anmeldung.
const rollen = new Map();
async function rolleHeute(id) {
  const war = rollen.get(id);
  if (war && war.bis > Date.now()) return war.rolle;
  const { DISCORD_BOT_TOKEN: token, DISCORD_GUILD_ID: server } = process.env;
  if (!token || !server) return null;
  let rolle = null;
  try {
    const a = await fetch(`https://discord.com/api/v10/guilds/${server}/members/${id}`, { headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(4000) });
    if (a.status === 404) rolle = "";
    else if (a.ok) {
      const hat = (await a.json()).roles || [];
      rolle = hat.some((r) => liste("LIGA_ADMIN_ROLE_IDS").includes(r)) ? "leitung" : hat.some((r) => liste("LIGA_STEWARD_ROLE_IDS").includes(r)) ? "steward" : "";
    }
  } catch (e) { /* Discord antwortet nicht */ }
  if (rolle !== null) rollen.set(id, { rolle, bis: Date.now() + 5 * 60e3 });
  return rolle;
}

async function anmeldung(req) {
  const s = signiertLesen("racewarden", (/^Bearer (.+)$/.exec(req.headers.authorization || "") || [])[1]);
  if (!s) return null;
  const heute = await rolleHeute(s.id);
  return heute === "" ? null : { id: s.id, name: s.name, rolle: heute || s.rolle, team: s.team === true };
}

/* ---------- Daten ---------- */
const TAG = 864e5;
function rennenListe(kat) {
  const jetzt = Date.now();
  return kat.rennen.map((r) => ({ r, ms: A.berlinNachUtc(r.datum, r.startzeit), serie: kat.serien.find((s) => s.id === r.serie) }))
    .filter((x) => x.serie && x.ms !== null && x.r.status !== "abgesagt" && x.ms > jetzt - 60 * TAG && x.ms < jetzt + 45 * TAG)
    .sort((a, b) => a.ms - b.ms)
    .map(({ r, ms, serie }) => ({ id: r.id, titel: r.titel || r.strecke || "Rennen", serie: serie.name, strecke: r.strecke || "", start: new Date(ms).toISOString() }));
}

// Ohne Discord-IDs, Notizen und Stimmen. Die bleiben im Cockpit.
function reportSicht(r, id) {
  const person = (p) => ({ name: p.name, cust: String(p.cust || "") });
  const u = r.urteil;
  return {
    id: r.id, erstellt: r.erstellt, status: u ? "entschieden" : r.status === "pruefung" ? "pruefung" : "offen", session: r.session || "", zeitstempel: r.zeitstempel || "", stelle: r.stelle || "", beschreibung: r.beschreibung || "", clip: r.clip || "",
    von: person(r.von), gegen: person(r.gegen), bearbeiter: (r.bearbeiter || {}).name || "", beteiligt: R.beteiligt(r, id),
    urteil: !u ? "" : u.art === "kein-vergehen" ? "Kein Vergehen" : u.art === "verwarnung" ? "Verwarnung" : R.strafeText(u),
  };
}
const reportsZu = async (rennen, id) => (await R.alleReports(true)).filter((r) => r.rennen === rennen).map((r) => reportSicht(r, id));

// Fahrer der Season mit ihrer Wertung (PRO, AM …), Schlüssel ist die iRacing-ID
async function fahrerZu(kat, serieId) {
  const { fahrer } = await require("./liga-admin").serienDetails(kat, serieId);
  const klassen = new Map((kat.serien.find((s) => s.id === serieId).klassen || []).map((k) => [k.id, k]));
  return fahrer.filter((f) => f.custId).map((f) => {
    const k = klassen.get(f.klasseFest || f.klasseAuto);
    return { cust: String(f.custId), name: f.name, wertung: k && k.id !== "offen" ? { name: k.name, farbe: klassenFarbwert(k) } : null };
  });
}

// Was Flagline schreiben darf. Jede Funktion bekommt die geprüften Angaben zur Person.
const SCHREIBEN = {
  team: (b, s) => require("./liga-racewarden-team")(b, s),
  vorfall: (b, s) => require("./liga-vorfaelle").senden(b, s),
  protokoll: (b, s) => Protokoll.annehmen(b, s),
  "vorfall-zurueck": (b) => (b.ticket ? require("./liga-vorfaelle").ticketEntfernen(b.rennen, b.id, b.ticket) : require("./liga-vorfaelle").entfernen(b.rennen, b.id, false)),
};
async function schreiben(req, res, was) {
  const s = await anmeldung(req);
  if (!s) return res.status(401).json({ error: "Bitte melde dich neu an." });
  // Wer sich verbunden hat, als Flagline nur lesen durfte, hat dem Teilen noch nicht zugestimmt
  if (!s.team) return res.status(403).json({ error: "Melde dich unter „Reports“ einmal ab und wieder an, dann teilt Flagline Haken und Notizen mit den anderen Stewards." });
  try {
    return res.status(200).json((await SCHREIBEN[was](req.body && typeof req.body === "object" ? req.body : {}, s)) || {});
  } catch (e) {
    if (e instanceof D.Hinweis) return res.status(400).json({ error: e.message });
    throw e;
  }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const q = req.query || {};
  if (req.method === "POST") {
    if (q.was === "verbinden") return verbinden(req, res);
    if (q.was === "tausch") return tauschen(req, res);
    if (Object.prototype.hasOwnProperty.call(SCHREIBEN, q.was)) return schreiben(req, res, q.was);
    return res.status(405).json({ error: "Nicht erlaubt" });
  }
  if (req.method !== "GET") return res.status(405).json({ error: "Nicht erlaubt" });
  if (!q.was) return verbindenSeite(req, res);

  const s = await anmeldung(req);
  if (!s) return res.status(401).json({ error: "Bitte melde dich neu an." });
  // Neue Version des Programms
  if (q.was === "update") return res.status(200).json(await Flagline.stand());
  if (q.was === "update-teil") return Flagline.teilSenden(req, res);
  const ich = { name: s.name, rolle: s.rolle };
  // Regelmäßige Abfrage: Nur wenn sich ein Report geändert hat, werden alle gelesen.
  if (q.was === "reports") {
    if (!D.istId(q.rennen)) return res.status(400).json({ error: "Bitte wähle ein Rennen aus." });
    const stand = await R.stand();
    return res.status(200).json(q.stand === stand ? { ich, stand } : { ich, stand, reports: await reportsZu(q.rennen, s.id) });
  }
  const kat = await D.katalog(true, true);
  if (q.was === "liste") return res.status(200).json({ ich, rennen: rennenListe(kat) });
  if (q.was === "rennen") {
    const rennen = rennenListe(kat).find((r) => r.id === q.rennen);
    if (!rennen) return res.status(404).json({ error: "Dieses Rennen gibt es nicht mehr. Bitte wähle ein anderes." });
    const stand = await R.stand();
    const [fahrer, reports] = await Promise.all([fahrerZu(kat, kat.rennen.find((r) => r.id === q.rennen).serie), reportsZu(q.rennen, s.id)]);
    return res.status(200).json({ ich, rennen, fahrer, stand, reports });
  }
  return res.status(404).json({ error: "Nicht gefunden" });
};
