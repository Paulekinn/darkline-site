// Discord-Rollen und Servername der Fahrer. Ohne DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, LIGA_ROLLE_INTERESSENT und LIGA_ROLLE_FAHRER passiert nichts.
// Was in Discord angekommen ist, steht im privaten Profil unter "discord". Ein fehlgeschlagener Aufruf wird deshalb beim nächsten Öffnen des Fahrerbereichs nachgeholt.
// Ein Fehler hier darf nie eine Anmeldung oder das Speichern eines Profils verhindern.
const A = require("./liga-anmeldung");
const D = require("./liga-daten");

const API = "https://discord.com/api/v10";
const MAX_NAME = 32;

function zugang() {
  const { DISCORD_BOT_TOKEN: token, DISCORD_GUILD_ID: server, LIGA_ROLLE_INTERESSENT: interessent, LIGA_ROLLE_FAHRER: fahrer } = process.env;
  return token && server && interessent && fahrer ? { token, server, interessent, fahrer } : null;
}
const aktiv = () => !!zugang();

const servername = (nummer, name) => `#${nummer} ${name}`.slice(0, MAX_NAME).trim();
const istLaufendeLiga = (s) => !!s && s.typ !== "event" && s.typ !== "community" && s.status !== "beendet";

// Der gewünschte Stand: Vollständiges Profil gibt die Rolle Interessent und den Fahrernamen, die Nummer davor nur eine laufende Liga.
function soll(discordId, profil, alle, serien) {
  const komplett = !!(profil.iracingName && profil.custId && profil.nummer);
  const nachId = new Map(serien.map((s) => [s.id, s]));
  const fahrer = komplett && alle.some((e) => e.typ === "serie" && e.discordId === discordId && istLaufendeLiga(nachId.get(e.serieId)));
  const name = !komplett ? "" : fahrer ? servername(profil.nummer, profil.iracingName) : String(profil.iracingName).slice(0, MAX_NAME).trim();
  const r = komplett ? saisonRollenVon(discordId, alle, nachId) : [];
  return { i: komplett, f: fahrer, n: name, ...(r.length ? { r } : {}) };
}

// Eigene Discord-Rollen der Seasons, für die der Fahrer gemeldet ist. Nach dem Saisonende bleiben sie, damit die Fahrer erreichbar sind.
function saisonRollenVon(discordId, alle, nachId) {
  const rollen = alle.filter((e) => e.typ === "serie" && e.discordId === discordId).map((e) => nachId.get(e.serieId))
    .filter((s) => s && s.typ !== "event" && !s.entwurf && s.discordRolle).map((s) => s.discordRolle);
  return [...new Set(rollen)].sort();
}

// Nötige Schritte vom bisherigen zum gewünschten Stand. Die Rolle Interessent wird nur vergeben, nie entzogen.
function schritte(vorher, ziel) {
  const liste = [];
  if (ziel.i && !vorher.i) liste.push({ art: "interessent", weg: false, neu: { i: true } });
  if (ziel.f !== !!vorher.f) liste.push({ art: "fahrer", weg: !ziel.f, neu: { f: ziel.f } });
  // Season-Rollen: Entzogen wird nur, was die Website selbst vergeben hat (steht unter "r").
  const hat = vorher.r || [], will = ziel.r || [];
  will.filter((x) => !hat.includes(x)).forEach((rolle) => liste.push({ art: "saison", rolle, weg: false }));
  hat.filter((x) => !will.includes(x)).forEach((rolle) => liste.push({ art: "saison", rolle, weg: true }));
  if (ziel.n && vorher.n !== ziel.n) liste.push({ art: "name", wert: ziel.n, neu: { n: ziel.n } });
  return liste;
}

// Der gemerkte Stand nach einem geglückten Schritt
function nachSchritt(stand, s) {
  if (s.art !== "saison") return { ...stand, ...s.neu };
  const { r = [], ...rest } = stand;
  const neu = s.weg ? r.filter((x) => x !== s.rolle) : [...r, s.rolle].sort();
  return neu.length ? { ...rest, r: neu } : rest;
}

async function ausfuehren(z, discordId, s) {
  const mitglied = `${API}/guilds/${z.server}/members/${discordId}`;
  const url = s.art === "name" ? mitglied : `${mitglied}/roles/${s.art === "saison" ? s.rolle : z[s.art]}`;
  const methode = s.art === "name" ? "PATCH" : s.weg ? "DELETE" : "PUT";
  const senden = () => fetch(url, {
    method: methode,
    headers: { Authorization: `Bot ${z.token}`, ...(s.art === "name" ? { "Content-Type": "application/json" } : {}) },
    ...(s.art === "name" ? { body: JSON.stringify({ nick: s.wert }) } : {}),
    signal: AbortSignal.timeout(4000),
  });
  let r = await senden();
  // Discord bremst bei vielen Rollen hintereinander: kurz warten und einmal wiederholen
  if (r.status === 429 && r.headers) {
    const sekunden = Number(r.headers.get("retry-after"));
    if (sekunden > 0 && sekunden <= 5) { await new Promise((f) => setTimeout(f, sekunden * 1000 + 100)); r = await senden(); }
  }
  // Rolle in Discord gelöscht oder Fahrer nicht mehr da: Es gibt nichts mehr wegzunehmen.
  if (s.art === "saison" && s.weg && r.status === 404) return true;
  if (!r.ok) console.warn(`Liga: Discord lehnt ${s.art} ab (Code ${r.status}).`);
  return r.ok;
}

// Das Mitglied in Discord. null: nicht (mehr) auf dem Server. undefined: Discord hat nicht geantwortet.
async function mitgliedLesen(z, discordId) {
  try {
    const r = await fetch(`${API}/guilds/${z.server}/members/${discordId}`, { headers: { Authorization: `Bot ${z.token}` }, signal: AbortSignal.timeout(4000) });
    if (r.status === 404) return null;
    if (!r.ok) return undefined;
    const m = await r.json();
    return m && m.joined_at ? { seit: String(m.joined_at), nick: m.nick || "" } : undefined;
  } catch (e) {
    return undefined;
  }
}

// Wer den Server verlässt, verliert dort Rollen und Namen. Der gemerkte Stand stimmt dann nicht mehr.
// Merkmal ist das Beitrittsdatum ("seit"), nicht die Rolle: Die Rolle Interessent vergibt auch das Discord-Onboarding.
// Neues Beitrittsdatum: alles wird erneut gesetzt. Profile von vor dieser Prüfung haben noch kein Datum. Passt dort der
// Name, wird nur das Datum übernommen, sonst einmal alles neu gesetzt.
// Pro Funktionsinstanz höchstens alle 10 Minuten je Fahrer, damit nicht jeder Seitenaufruf Discord fragt.
const PRUEF_ABSTAND = 10 * 60 * 1000;
const geprueft = new Map();
function nachPruefung(vorher, m) {
  if (!m) return vorher;
  if (vorher.seit === m.seit) return vorher;
  if (!vorher.seit && vorher.n && m.nick === vorher.n) return { ...vorher, seit: m.seit };
  return { seit: m.seit };
}
async function gemerkterStand(z, discordId, vorher, sofort) {
  if (!vorher.i) return vorher;
  if (!sofort && (geprueft.get(discordId) || 0) > Date.now() - PRUEF_ABSTAND) return vorher;
  geprueft.set(discordId, Date.now());
  return nachPruefung(vorher, await mitgliedLesen(z, discordId));
}

// Gibt das Profil mit dem neuen Discord-Stand zurück. Ist alles aktuell, geht höchstens eine Prüfanfrage an Discord.
async function abgleichen(discordId, profil, alle, serien, { sofort = false } = {}) {
  const z = zugang();
  if (!z || !profil) return profil;
  try {
    const ziel = soll(discordId, profil, alle, serien);
    let vorher = profil.discord || {};
    let offen = schritte(vorher, ziel);
    if (!offen.length) {
      vorher = await gemerkterStand(z, discordId, vorher, sofort);
      offen = schritte(vorher, ziel);
    }
    // Nur das Beitrittsdatum ist neu: merken, ohne Discord zu ändern.
    if (!offen.length && vorher.seit !== (profil.discord || {}).seit) {
      return (await D.jsonAendern(A.profilPfad(discordId), (aktuell) => (aktuell ? { ...aktuell, discord: vorher } : undefined))) || profil;
    }
    if (!offen.length) return profil;
    geprueft.set(discordId, Date.now());
    let neu = { ...vorher };
    for (const s of offen) if (await ausfuehren(z, discordId, s).catch((e) => { console.warn("Liga: Discord nicht erreichbar:", e.message); return false; })) neu = nachSchritt(neu, s);
    if (JSON.stringify(neu) === JSON.stringify(vorher)) return profil;
    // Discord antwortet in Sekunden. Gespeichert wird deshalb nur der Discord-Stand am aktuellen Profil, damit eine Änderung in der Zwischenzeit erhalten bleibt.
    // Wurde das Profil inzwischen gelöscht, wird es nicht neu angelegt.
    return (await D.jsonAendern(A.profilPfad(discordId), (aktuell) => (aktuell ? { ...aktuell, discord: neu } : undefined))) || profil;
  } catch (e) {
    console.warn("Liga: Discord-Abgleich fehlgeschlagen:", e.message);
    return profil;
  }
}

// Täglich über /api/wach: alle Profile mit Discord-Stand prüfen, damit wiederkehrende Mitglieder Rolle und Namen auch ohne Besuch der Website zurückbekommen.
// Drei gleichzeitig, damit Discord nicht bremst. Gibt die Zahl der neu gesetzten Fahrer zurück.
// Mit „nur“ (Set von Discord-IDs) nur diese Fahrer, mit „bis“ (Zeitpunkt) hört der Lauf rechtzeitig auf. Den Rest holt der tägliche Lauf nach.
async function alleAbgleichen({ nur = null, serien = null, bis = Infinity } = {}) {
  if (!zugang()) return 0;
  const { blobList, blobInhalte } = require("./blob");
  const [profile, alle, kat] = await Promise.all([blobInhalte("liga/fahrer/"), blobList(A.PREFIX), serien ? { serien } : D.katalog(false)]);
  const eintraege = alle.map(A.leseEintrag).filter(Boolean);
  const liste = profile.map(([pfad, text]) => {
    const m = /^liga\/fahrer\/(\d{5,25})\.json$/.exec(pfad);
    try { return m ? [m[1], JSON.parse(text)] : null; } catch (e) { return null; }
  }).filter((x) => x && x[1] && (nur ? nur.has(x[0]) : x[1].discord && x[1].discord.i));
  let neu = 0;
  for (let i = 0; i < liste.length && Date.now() < bis; i += 3) {
    await Promise.all(liste.slice(i, i + 3).map(async ([id, profil]) => {
      const danach = await abgleichen(id, profil, eintraege, kat.serien, { sofort: true });
      if (danach !== profil) neu++;
    }));
  }
  return neu;
}

// Direktnachricht an einen Fahrer. Sie kann scheitern, wenn er Nachrichten vom Server gesperrt hat. Der Hinweis im Fahrerbereich bleibt davon unberührt.
// nachrichtCode liefert den Grund als HTTP-Code: 200 zugestellt, 403 vom Fahrer gesperrt, 0 nicht eingerichtet oder nicht erreichbar.
const nachricht = async (discordId, text) => (await nachrichtCode(discordId, text)) === 200;
async function nachrichtCode(discordId, text) {
  const z = zugang();
  if (!z) return 0;
  const senden = (url, daten) => fetch(url, { method: "POST", headers: { Authorization: `Bot ${z.token}`, "Content-Type": "application/json" }, body: JSON.stringify(daten), signal: AbortSignal.timeout(4000) });
  try {
    const kanal = await senden(`${API}/users/@me/channels`, { recipient_id: discordId });
    if (!kanal.ok) { console.warn(`Liga: Discord öffnet keine Direktnachricht (Code ${kanal.status}).`); return kanal.status; }
    const r = await senden(`${API}/channels/${(await kanal.json()).id}/messages`, { content: String(text).slice(0, 1900), allowed_mentions: { parse: [] } });
    if (!r.ok) console.warn(`Liga: Discord lehnt die Direktnachricht ab (Code ${r.status}).`);
    return r.ok ? 200 : r.status;
  } catch (e) {
    console.warn("Liga: Direktnachricht fehlgeschlagen:", e.message);
    return 0;
  }
}

const rollenListe = (wert) => String(wert || "").split(",").map((x) => x.trim()).filter(Boolean);

/* ---------- Eigene Discord-Rolle je Season ---------- */
// Nur Rollen, die nichts freischalten: keine Rechte über @everyone hinaus, in keinem Kanal etwas erlaubt, nicht separat angezeigt
// (das sind Team-Rollen), nicht von einem Bot verwaltet und unter der Rolle unseres Bots. So bekommt niemand über eine Anmeldung Zugriff.
function harmloseRollen(rollen, kanaele, { server, botPosition = Infinity, gesperrt = [] }) {
  const recht = (wert) => BigInt(wert || 0);
  const jeder = recht((rollen.find((r) => String(r.id) === String(server)) || {}).permissions);
  const mitKanal = new Set(kanaele.flatMap((k) => k.permission_overwrites || []).filter((o) => recht(o.allow) !== 0n).map((o) => String(o.id)));
  return rollen.filter((r) => String(r.id) !== String(server) && !r.managed && !r.hoist && r.position < botPosition
    && (recht(r.permissions) & ~jeder) === 0n && !mitKanal.has(String(r.id)) && !gesperrt.includes(String(r.id)))
    .map((r) => ({ id: String(r.id), name: r.name })).sort((a, b) => a.name.localeCompare(b.name, "de"));
}

// Auswahl fürs Cockpit: { rollen: wählbare, alle: alle Rollen mit Namen } oder { fehler: true }
async function saisonRollen() {
  const z = zugang();
  if (!z) return { fehler: true };
  const holen = async (pfad) => {
    const r = await fetch(`${API}${pfad}`, { headers: { Authorization: `Bot ${z.token}` }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(`Code ${r.status}`);
    return r.json();
  };
  try {
    const [rollen, kanaele, ich] = await Promise.all([holen(`/guilds/${z.server}/roles`), holen(`/guilds/${z.server}/channels`), holen("/users/@me")]);
    const bot = await holen(`/guilds/${z.server}/members/${ich.id}`);
    const botPosition = Math.max(0, ...rollen.filter((r) => (bot.roles || []).includes(r.id)).map((r) => r.position));
    const gesperrt = [z.interessent, z.fahrer, ...rollenListe(process.env.LIGA_ADMIN_ROLE_IDS), ...rollenListe(process.env.LIGA_STEWARD_ROLE_IDS)];
    return { rollen: harmloseRollen(rollen, kanaele, { server: z.server, botPosition, gesperrt }), alle: rollen.map((r) => ({ id: String(r.id), name: r.name })) };
  } catch (e) {
    console.warn("Liga: Discord-Rollen nicht lesbar:", e.message);
    return { fehler: true };
  }
}

const NICHT_ERREICHBAR = "Discord antwortet gerade nicht. Bitte versuche es gleich noch einmal oder speichere ohne Discord-Rolle.";
async function rollePruefen(id) {
  const stand = await saisonRollen();
  if (stand.fehler) throw new D.Hinweis(NICHT_ERREICHBAR);
  if (!stand.rollen.some((r) => r.id === id)) throw new D.Hinweis("Diese Discord-Rolle kann keine Season-Rolle sein, weil sie Rechte hat oder nicht mehr existiert.");
  return id;
}

// Neue Rolle ohne Rechte, ohne Farbe und nicht von allen erwähnbar. Gibt die ID zurück.
async function rolleAnlegen(eingabe) {
  const name = String(eingabe || "").replace(/\s+/g, " ").replace(/^[@\s]+/, "").trim().slice(0, 40);
  if (name.length < 2) throw new D.Hinweis("Bitte gib der neuen Discord-Rolle einen Namen, zum Beispiel „GT S1“.");
  const stand = await saisonRollen();
  if (stand.fehler) throw new D.Hinweis(NICHT_ERREICHBAR);
  if (stand.alle.some((r) => r.name.toLowerCase() === name.toLowerCase())) throw new D.Hinweis(`Eine Discord-Rolle „${name}“ gibt es schon. Wähle sie aus der Liste oder nimm einen anderen Namen.`);
  const z = zugang();
  const r = await fetch(`${API}/guilds/${z.server}/roles`, {
    method: "POST", headers: { Authorization: `Bot ${z.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name, permissions: "0", color: 0, hoist: false, mentionable: false }), signal: AbortSignal.timeout(6000),
  }).catch(() => null);
  if (!r || !r.ok) { console.warn(`Liga: Discord legt die Rolle nicht an (Code ${r ? r.status : "-"}).`); throw new D.Hinweis("Discord hat die neue Rolle nicht angelegt. Bitte prüfe, ob der Liga-Bot Rollen verwalten darf."); }
  return String((await r.json()).id);
}

// Ehrenrolle, zum Beispiel für den Tippkönig: nimmt die gleichnamige harmlose Rolle oder legt sie an. Gibt die ID zurück oder null.
async function ehrenrolle(name, farbe) {
  const titel = String(name).slice(0, 90);
  const stand = await saisonRollen();
  if (stand.fehler) return null;
  const da = stand.rollen.find((r) => r.name === titel);
  if (da) return da.id;
  if (stand.alle.some((r) => r.name === titel)) { console.warn(`Liga: Die Rolle „${titel}“ hat Rechte und wird nicht vergeben.`); return null; }
  const z = zugang();
  const r = await fetch(`${API}/guilds/${z.server}/roles`, {
    method: "POST", headers: { Authorization: `Bot ${z.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name: titel, permissions: "0", color: farbe, hoist: false, mentionable: false }), signal: AbortSignal.timeout(6000),
  }).catch(() => null);
  if (!r || !r.ok) { console.warn(`Liga: Discord legt die Ehrenrolle nicht an (Code ${r ? r.status : "-"}).`); return null; }
  return String((await r.json()).id);
}
const rolleSetzen = async (discordId, rolle, weg) => { const z = zugang(); return z ? ausfuehren(z, discordId, { art: "saison", rolle, weg }).catch(() => false) : false; };

/* ---------- Wer hat Zugriff auf die Rennleitung? ---------- */

// Ordnet Mitglieder den Rollen der Rennleitung und der Stewards zu. Wer beide hat, gilt als Rennleitung (wie beim Login).
function zugangZuordnen(mitglieder, leitung, stewards, rollenNamen) {
  const nameVon = (m) => m.nick || (m.user || {}).global_name || (m.user || {}).username || "Unbekannt";
  const eintrag = (m, art, ids) => ({ id: m.user.id, name: nameVon(m), avatar: (m.user || {}).avatar || "", bot: !!(m.user || {}).bot, art, rollen: ids.filter((r) => (m.roles || []).includes(r)).map((r) => rollenNamen.get(r) || r) });
  const liste = [];
  for (const m of mitglieder) {
    if (!m || !m.user) continue;
    const r = m.roles || [];
    if (leitung.some((x) => r.includes(x))) liste.push(eintrag(m, "leitung", leitung));
    else if (stewards.some((x) => r.includes(x))) liste.push(eintrag(m, "steward", stewards));
  }
  return liste.sort((a, b) => a.name.localeCompare(b.name, "de"));
}

// Liest alle Mitglieder mit einer der Rollen aus LIGA_ADMIN_ROLE_IDS oder LIGA_STEWARD_ROLE_IDS.
// Das Auflisten braucht beim Bot den „Server Members Intent“. Fehlt er, antwortet Discord mit 403.
async function zugangLesen() {
  const { DISCORD_BOT_TOKEN: token, DISCORD_GUILD_ID: server } = process.env;
  const leitung = rollenListe(process.env.LIGA_ADMIN_ROLE_IDS);
  const stewards = rollenListe(process.env.LIGA_STEWARD_ROLE_IDS);
  if (!token || !server) return { fehler: "zugang" };
  if (!leitung.length) return { fehler: "rollen" };
  const holen = (pfad) => fetch(`${API}/guilds/${server}${pfad}`, { headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(6000) });
  try {
    const rRes = await holen("/roles");
    if (!rRes.ok) return { fehler: "discord", code: rRes.status };
    const rollenNamen = new Map((await rRes.json()).map((r) => [String(r.id), r.name]));
    const mitglieder = [];
    let nach = "0";
    for (let seite = 0; seite < 10; seite++) {
      const m = await holen(`/members?limit=1000&after=${nach}`);
      if (m.status === 403) return { fehler: "intent" };
      if (!m.ok) return { fehler: "discord", code: m.status };
      const teil = await m.json();
      mitglieder.push(...teil);
      if (teil.length < 1000) break;
      nach = teil[teil.length - 1].user.id;
    }
    return {
      mitglieder: zugangZuordnen(mitglieder, leitung, stewards, rollenNamen),
      rollen: { leitung: leitung.map((r) => rollenNamen.get(r) || r), stewards: stewards.map((r) => rollenNamen.get(r) || r) },
    };
  } catch (e) {
    return { fehler: "discord" };
  }
}

module.exports = { ehrenrolle, rolleSetzen, harmloseRollen, saisonRollen, rollePruefen, rolleAnlegen, nachSchritt, zugangLesen, zugangZuordnen, aktiv, abgleichen, alleAbgleichen, nachricht, nachrichtCode, soll, schritte, servername, nachPruefung };
